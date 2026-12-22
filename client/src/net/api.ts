import type { ApiError, LoginRequest, LoginResponse, MeResponse } from '@shared';
import { backend } from './backend';

export class Unreachable extends Error {}
export class Refused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await backend.request(path, body === undefined ? undefined : {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Unreachable();
  }
  // A 5xx without our JSON body is the proxy or the edge speaking: the server itself is not there.
  const data = (await res.json().catch(() => null)) as (T & Partial<ApiError>) | null;
  if (res.ok && data) return data;
  if (!data?.error) throw new Unreachable();
  throw new Refused(res.status, data.error);
}

/** Who the cookie says we are, or null when there is no valid session. */
export async function whoAmI(): Promise<MeResponse | null> {
  try {
    return await call<MeResponse>('/api/me');
  } catch (e) {
    if (e instanceof Refused && e.status === 401) return null;
    throw e;
  }
}

/** What opens the door: the group code, or the token of an invite link. */
export type Key = { code: string } | { invite: string };

export const askNames = (key: Key) =>
  call<LoginResponse>('/api/login', key satisfies LoginRequest).then((r) => r.players);

export const login = (key: Key, playerId: string) =>
  call<MeResponse>('/api/login', { ...key, playerId } satisfies LoginRequest);

export const logout = () => call<unknown>('/api/logout', {}).catch(() => undefined);
