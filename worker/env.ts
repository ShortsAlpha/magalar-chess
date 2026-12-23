import { UNFINISHED, type ModeId, type PlayerRef } from '@shared';
import type { Archive } from './classic/archive';
import type { ClassicRoom } from './classic/room';
import type { Lobby } from './lobby';
import type { Room } from './room';

export interface Env {
  ASSETS: Fetcher;
  LOBBY: DurableObjectNamespace<Lobby>;
  ROOM: DurableObjectNamespace<Room>;
  CLASSIC: DurableObjectNamespace<ClassicRoom>;
  ARCHIVE: DurableObjectNamespace<Archive>;
  /** Secrets. PLAYERS is a JSON array of 2 to 8 names; without it a generic roster is used. */
  PLAYERS?: string;
  GROUP_CODE?: string;
  SESSION_SECRET?: string;
  /** Tests only: multiplies how long a table waits for people who are away, e.g. 0.05. */
  WAIT_SCALE?: string;
  /** Tests only: 'open' lets tables play the modes that are not released yet. */
  UNFINISHED_MODES?: string;
}

const DEFAULT_PLAYERS = ['Oyuncu 1', 'Oyuncu 2', 'Oyuncu 3', 'Oyuncu 4', 'Oyuncu 5', 'Oyuncu 6'];

/** Ids follow the position in PLAYERS, and the ledger is kept by id: append names, do not reorder. */
export function roster(env: Env): PlayerRef[] {
  let names: unknown = DEFAULT_PLAYERS;
  if (env.PLAYERS) {
    try {
      names = JSON.parse(env.PLAYERS);
    } catch {
      names = null;
    }
  }
  if (!Array.isArray(names) || names.length < 2 || names.length > 8 || !names.every((x) => typeof x === 'string' && x.trim())) {
    throw new Error('PLAYERS must be a JSON array of 2 to 8 names');
  }
  return names.map((name: string, i) => ({ id: `p${i + 1}`, name: name.trim() }));
}

export const nameOf = (env: Env, id: string): string => roster(env).find((x) => x.id === id)?.name ?? '?';

export const lobbyOf = (env: Env) => env.LOBBY.get(env.LOBBY.idFromName('lobby'));
export const roomOf = (env: Env, code: string) => env.ROOM.get(env.ROOM.idFromName(code));
export const classicOf = (env: Env, code: string) => env.CLASSIC.get(env.CLASSIC.idFromName(code));
export const archiveOf = (env: Env) => env.ARCHIVE.get(env.ARCHIVE.idFromName('archive'));

/** Set by the worker on requests it forwards to an object; anything a client sent there is overwritten. */
export const PLAYER_HEADER = 'x-player-id';

/** Closes a socket that may already be closing. */
export function hangUp(ws: WebSocket, code: number, reason = ''): void {
  try {
    ws.close(code, reason);
  } catch {
    // Already closed.
  }
}

export function send(ws: WebSocket, text: string): void {
  try {
    ws.send(text);
  } catch {
    // The socket is gone; its close event does the rest.
  }
}

/** A mode nobody may play yet. */
export const isClosed = (env: Env, mode: ModeId): boolean => UNFINISHED.includes(mode) && env.UNFINISHED_MODES !== 'open';
