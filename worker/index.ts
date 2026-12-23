import type { ApiError, LoginResponse, MeResponse, PlayerRef } from '@shared';
import { addressOf, closeSession, isInvite, makeInvite, openSession, sameOrigin, sameText, whoIs } from './auth';
import { archiveOf, classicOf, lobbyOf, PLAYER_HEADER, roomOf, roster, type Env } from './env';
import { ROOM_CODE } from './lobby';

export { Archive } from './classic/archive';
export { ClassicRoom } from './classic/room';
export { Lobby } from './lobby';
export { Room } from './room';

/** Pages and assets get theirs from client/public/_headers. */
const HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

function json(body: LoginResponse | MeResponse | ApiError | { ok: true }, status = 200, cookie?: string): Response {
  const response = Response.json(body, { status, headers: HEADERS });
  if (cookie) response.headers.set('Set-Cookie', cookie);
  return response;
}
const fail = (status: number, error: string) => json({ error }, status);

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (!env.GROUP_CODE || !env.SESSION_SECRET) return fail(500, 'Sunucu ayarları eksik: GROUP_CODE ve SESSION_SECRET gerekli.');
    try {
      return await route(request, env, pathname);
    } catch (e) {
      console.error(e);
      return fail(500, 'Sunucuda bir şey ters gitti. Biraz sonra yeniden dene.');
    }
  },
} satisfies ExportedHandler<Env>;

async function route(request: Request, env: Env, pathname: string): Promise<Response> {
  if (pathname === '/api/login' || pathname === '/api/logout') {
    if (request.method !== 'POST') return fail(405, 'Bu adres yalnız POST kabul eder.');
    if (!sameOrigin(request)) return fail(403, 'Bu istek sitenin dışından geldi.');
    return pathname === '/api/login' ? login(request, env) : json({ ok: true }, 200, closeSession(request));
  }
  if (pathname === '/api/me') {
    const me = await whoIs(request, env);
    return me ? json({ me: await withFace(env, me), invite: await makeInvite(env) }) : fail(401, 'Önce giriş yap.');
  }
  if (pathname.startsWith('/api/ws/')) return socket(request, env, pathname);
  if (pathname.startsWith('/api/klasik/')) return archive(request, env);
  return fail(404, 'Böyle bir adres yok.');
}

async function login(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request, 1_000);
  const { code, invite, playerId } = body ?? {};
  const invited = typeof invite === 'string';
  if ((!invited && typeof code !== 'string') || (playerId !== undefined && typeof playerId !== 'string')) {
    return fail(400, 'Grup kodunu yaz.');
  }
  // Nobody guesses a signature, so invites stay out of the count: an old link must not lock its owner out.
  if (invited) {
    if (!(await isInvite(env, invite))) return fail(401, 'Bu davetin süresi dolmuş. Arkadaşından yenisini iste.');
  } else {
    // Blocked addresses are refused with the right code too, or guessing could simply go on.
    const verdict = await lobbyOf(env).guard(addressOf(request), await sameText((code as string).trim(), env.GROUP_CODE!));
    if (verdict === 'blocked') return fail(429, 'Çok fazla yanlış kod denendi. 10 dakika sonra yeniden dene.');
    if (verdict === 'wrong') return fail(401, 'Kod yanlış. Gruptan doğru kodu iste.');
  }

  if (playerId === undefined) {
    const [online, faces] = await Promise.all([lobbyOf(env).online(), lobbyOf(env).faces()]);
    return json({ players: roster(env).map((x) => ({ ...x, face: faces[x.id] ?? null, taken: online.includes(x.id) })) });
  }
  const me = roster(env).find((x) => x.id === playerId);
  if (!me) return fail(400, 'Bu isim listede yok. Listeden bir isim seç.');
  return json({ me: await withFace(env, me), invite: await makeInvite(env) }, 200, await openSession(request, env, me.id));
}

const withFace = async (env: Env, me: PlayerRef): Promise<PlayerRef> => ({ ...me, face: (await lobbyOf(env).faces())[me.id] ?? null });

async function readJson(request: Request, limit: number): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get('Content-Length') ?? 0) > limit) return null;
  const body = await request.text();
  if (body.length > limit) return null;
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The archive reads and answers by itself: replaying a game takes more time than the worker has on the free plan. */
async function archive(request: Request, env: Env): Promise<Response> {
  const me = await whoIs(request, env);
  if (!me) return fail(401, 'Önce giriş yap.');
  if (request.method !== 'GET' && !sameOrigin(request)) return fail(403, 'Bu istek sitenin dışından geldi.');
  const forwarded = new Request(request);
  forwarded.headers.set(PLAYER_HEADER, me.id);
  const answer = await archiveOf(env).fetch(forwarded);
  const response = new Response(answer.body, answer);
  for (const [name, value] of Object.entries(HEADERS)) response.headers.set(name, value);
  return response;
}

async function socket(request: Request, env: Env, pathname: string): Promise<Response> {
  const me = await whoIs(request, env);
  if (!me) return fail(401, 'Önce giriş yap.');

  const [, kind, name] = pathname.match(/^\/api\/ws\/(room|klasik)\/([^/]+)$/) ?? [];
  const code = name?.toUpperCase();
  const classic = kind === 'klasik';
  if (pathname !== '/api/ws/lobby' && !(code && ROOM_CODE.test(code))) return fail(404, 'Böyle bir masa yok.');
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    // The client asks like this to learn why a connection failed.
    if (code && !(await lobbyOf(env)[classic ? 'hasClassic' : 'hasRoom'](code))) return fail(404, 'Böyle bir masa yok.');
    return fail(426, 'Bu adres WebSocket ister.');
  }
  if (!sameOrigin(request)) return fail(403, 'Bu istek sitenin dışından geldi.');

  const forwarded = new Request(request);
  forwarded.headers.set(PLAYER_HEADER, me.id);
  return (!code ? lobbyOf(env) : classic ? classicOf(env, code) : roomOf(env, code)).fetch(forwarded);
}
