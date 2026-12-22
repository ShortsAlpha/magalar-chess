import type { PlayerRef } from '@shared';
import { networkOf } from './address';
import { roster, type Env } from './env';

const COOKIE = 'masa_oturum';
const SESSION_S = 30 * 24 * 60 * 60;
const INVITE_S = 7 * 24 * 60 * 60;
const text = new TextEncoder();

const toBase64Url = (bytes: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Compares digests, so neither the time taken nor an early exit says anything about the secret. */
export async function sameText(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', text.encode(s))));
  return crypto.subtle.timingSafeEqual(x!, y!);
}

/** The group code is part of the key: changing it logs everyone out. */
async function sign(env: Env, payload: string): Promise<string> {
  const secret = text.encode(`${env.SESSION_SECRET}\n${env.GROUP_CODE}`);
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toBase64Url(await crypto.subtle.sign('HMAC', key, text.encode(payload)));
}

function cookie(request: Request, value: string, maxAge: number): string {
  const { hostname, protocol } = new URL(request.url);
  // Safari refuses Secure cookies on http://localhost.
  const secure = protocol === 'http:' && isLoopback(hostname) ? '' : ' Secure;';
  return `${COOKIE}=${value}; Path=/; HttpOnly;${secure} SameSite=Lax; Max-Age=${maxAge}`;
}

export async function openSession(request: Request, env: Env, playerId: string): Promise<string> {
  const payload = `${playerId}.${Math.floor(Date.now() / 1000) + SESSION_S}`;
  return cookie(request, `${payload}.${await sign(env, payload)}`, SESSION_S);
}

/** For invite links: opens the door like the group code, without giving the code away. */
export async function makeInvite(env: Env): Promise<string> {
  const expires = Math.floor(Date.now() / 1000) + INVITE_S;
  return `${expires}.${await sign(env, `invite:${expires}`)}`;
}

export async function isInvite(env: Env, token: string): Promise<boolean> {
  const [expires, signature, ...rest] = token.split('.');
  if (!expires || !signature || rest.length) return false;
  return (await sameText(signature, await sign(env, `invite:${expires}`))) && Number(expires) > Date.now() / 1000;
}

export const closeSession = (request: Request): string => cookie(request, '', 0);

export async function whoIs(request: Request, env: Env): Promise<PlayerRef | null> {
  const raw = request.headers.get('Cookie')?.split(/;\s*/).find((x) => x.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const [id, expires, signature, ...rest] = raw?.split('.') ?? [];
  if (!id || !expires || !signature || rest.length) return null;
  if (!(await sameText(signature, await sign(env, `${id}.${expires}`)))) return null;
  if (!(Number(expires) > Date.now() / 1000)) return null;
  return roster(env).find((x) => x.id === id) ?? null;
}

const isLoopback = (hostname: string): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(hostname);

/**
 * Whether a request comes from our own pages. Needs no configuration: the origin has to be the host
 * that was asked. Locally a dev proxy may sit in between, so there both only have to be loopback.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  let from: URL;
  try {
    from = new URL(origin);
  } catch {
    return false;
  }
  const to = new URL(request.url);
  return from.host === to.host || (isLoopback(from.hostname) && isLoopback(to.hostname));
}

export const addressOf = (request: Request): string => networkOf(request.headers.get('CF-Connecting-IP') ?? 'local');
