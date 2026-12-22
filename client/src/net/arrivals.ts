import { signal } from '@preact/signals';
import type { LobbyServerMsg, ModeId, PlayerRef } from '@shared';
import type { TimeId } from '@shared/classic/net';
import { KLASIK } from './doors';

type LobbyState = Extract<LobbyServerMsg, { t: 'lobby' }>;

/** Friends who came in, or a table one of them opened. */
export type News = { kind: 'came'; names: string[] } | { kind: 'table'; host: string; mode: ModeId; code: string }
  | { kind: 'classic'; host: string; time: TimeId; code: string };
/** `mode` for a table of the arcade, `time` for a game of Klasik. */
export interface Call { from: PlayerRef; path: string; mode?: ModeId; time?: TimeId }

/** Someone who reloads the page or changes screens has not left. */
const AWAY_MS = 60_000;
const CAME_MS = 5000;
const TABLE_MS = 9000;
const CALL_MS = 30_000;

/** One card at a time: a newer one takes the place of the older. */
export const news = signal<News | null>(null);
export const call = signal<Call | null>(null);

let before: LobbyState | null = null;
const seen = new Map<string, number>();
let newsTimer: ReturnType<typeof setTimeout> | undefined;
let callTimer: ReturnType<typeof setTimeout> | undefined;

/** The next state is a first look at the lobby, not something that just happened. */
export function lookAgain(): void {
  before = null;
}

/** Returns whether there is something to show that was not there before. */
export function compare(next: LobbyState, now = Date.now()): boolean {
  const was = before;
  before = next;
  const came = next.players.filter((p) => p.online && p.id !== next.me.id
    && !was?.players.some((x) => x.id === p.id && x.online) && now - (seen.get(p.id) ?? -Infinity) > AWAY_MS);
  // Those who just left count as seen until now.
  for (const p of next.players) if (p.online || was?.players.some((x) => x.id === p.id && x.online)) seen.set(p.id, now);

  const games = KLASIK ? next.classic ?? [] : [];
  const open = (code: string) => [...next.rooms, ...games].some((r) => r.code === code && r.status === 'waiting');
  const shown = news.value;
  if ((shown?.kind === 'table' || shown?.kind === 'classic') && !open(shown.code)) news.value = null;
  const there = [...next.rooms.map((r) => `/masa/${r.code}`), ...games.map((g) => `/klasik/oyun/${g.code}`)];
  if (call.value && !there.includes(call.value.path)) call.value = null;
  if (!was) return false;

  const table = next.rooms.find((r) => r.status === 'waiting' && r.hostName !== next.me.name && !was.rooms.some((x) => x.code === r.code));
  if (table) {
    show({ kind: 'table', host: table.hostName, mode: table.mode, code: table.code }, TABLE_MS);
    return true;
  }
  const game = games.find((g) => g.status === 'waiting' && g.host.id !== next.me.id && !was.classic?.some((x) => x.code === g.code));
  if (game) {
    show({ kind: 'classic', host: game.host.name, time: game.time, code: game.code }, TABLE_MS);
    return true;
  }
  // An open table is worth more than someone at the door.
  if (!came.length || (news.value && news.value.kind !== 'came')) return false;
  const names = came.map((p) => p.name);
  show({ kind: 'came', names: news.value ? [...new Set([...news.value.names, ...names])] : names }, CAME_MS);
  return false;
}

function show(what: News, ms: number): void {
  clearTimeout(newsTimer);
  news.value = what;
  newsTimer = setTimeout(() => { news.value = null; }, ms);
}

/** Returns whether the call is for this site at all. */
export function called(by: Call): boolean {
  if (!KLASIK && !by.mode) return false;
  clearTimeout(callTimer);
  call.value = by;
  callTimer = setTimeout(() => { call.value = null; }, CALL_MS);
  return true;
}

export function clearNews(): void {
  clearTimeout(newsTimer);
  clearTimeout(callTimer);
  news.value = null;
  call.value = null;
}
