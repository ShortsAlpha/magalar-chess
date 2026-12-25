import { signal } from '@preact/signals';
import { TIMES, type SaveRequest, type SaveResponse, type TimeId } from '@shared/classic/net';
import { chanceFor } from '@shared/classic/maths';
import { Pos } from '@shared/classic/pos';
import { gameStatus, legalTargets, tryMove, writePgn, type PlayedMove } from '@shared/classic/rules';
import { START_FEN, type BoardMove, type Color, type EndReason, type EngineLine, type GameResult, type Uci } from '@shared/classic/types';
import { Refused } from '../../net/api';
import { me, say } from '../../net/store';
import { Engine } from '../engine';
import { archive } from './archive';
import { botOf, type BotId } from './bots';
import { decide, pause, work } from './brain';
import * as ahead from '../review/ahead';
import { drink } from './cups';
import { won } from './ladder';
import { refresh, signed } from './rating';
import * as hear from '../sounds';

/**
 * A game against one of the regulars. It lives in this browser, survives a reload and goes to the archive when it ends. A browser
 * can change hands, so everybody has a match of their own in it.
 */

export interface BotMatch {
  v: 2;
  /** Tells matches apart. */
  key: string;
  bot: BotId; side: Color; time: TimeId; startedAt: number;
  moves: Uci[];
  /** Clock of the mover after each move. */
  lefts: (number | null)[];
  /** At the start of the current move, which began at `at` (this device's time). */
  left: { w: number; b: number } | null;
  at: number;
  result: { result: GameResult; reason: EndReason } | null;
  /** In the archive under this id. */
  saved: string | null;
  /** Whose game it is. */
  by?: string;
  /** My Elo before and after, told by the archive; null when the game did not count. */
  rating?: [number, number] | null;
}
/** `ONCE`: the one match of the whole browser, as it was kept before. Then what waits for the archive, and the keys of what has got there. */
const ONCE = 'klasik-bot', UNSENT = 'klasik-bot-bekleyen', SENT = 'klasik-bot-giden';
const slotOf = (player: string): string => `klasik-bot-oyun-${player}`;
const text = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const read = <T>(key: string): T | null => { try { return JSON.parse(text(key) ?? 'null') as T | null; } catch { return null; } };
/** False when the storage is full or closed. */
const write = (key: string, value: unknown): boolean => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

const matchIn = (key: string): BotMatch | null => {
  const m = read<BotMatch>(key);
  return m?.v === 2 && botOf(m.bot) && m.time in TIMES ? m : null;
};
/** Whose match this is: whoever is logged in here, or was until just now. */
let owner = '';
export const match = signal<BotMatch | null>(null);
/** thinking: the bot is at it. broken: the engine does not start here. */
export const mind = signal<'idle' | 'thinking' | 'broken'>('idle');
/**
 * What the bot makes of my last move, known once it has replied: how much winning chance I gave away (less than nothing: I
 * found more than it had expected), and whether its reply took the chance.
 */
export const opinion = signal<{ ply: number; lost: number; used: boolean } | null>(null);
/** My winning chance as the bot saw it after its own last move. */
let expected: { key: string; ply: number; mine: number } | null = null;
/** My answer, chosen while the bot still thinks. */
export const premove = signal<BoardMove | null>(null);
/** shut: the server knows somebody else here now, or nobody. The game waits for its player. */
export const saving = signal<'idle' | 'busy' | 'failed' | 'shut'>('idle');

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const turnOfMatch = (m: BotMatch): Color => (m.moves.length % 2 ? 'b' : 'w');

let engine: Promise<Engine> | null = null;
let thinking: AbortController | null = null;
let present = false;

/** What stands in the storage although the match has gone on, because it takes no more. Then the match lives in this tab only. */
let stale: string | null = null;
function put(m: BotMatch | null): void {
  match.value = m;
  stale = write(slotOf(owner), m) ? null : text(slotOf(owner));
}
// Always, not only at the board: the lobby must not end a game that has gone on in another tab.
addEventListener('storage', (e: StorageEvent) => { if (e.key === slotOf(owner)) follow(latest()); });
function follow(m: BotMatch | null): void {
  stopThinking();
  match.value = m;
}
/** The game as all tabs of this player know it. */
function latest(): BotMatch | null {
  const there = text(slotOf(owner));
  return there === null || there === stale ? match.value : matchIn(slotOf(owner));
}
/** Another tab may have gone on without this one having heard of it. Then this one follows, and does nothing of its own. */
function behind(m: BotMatch): boolean {
  const now = latest();
  if (now && now.key === m.key && now.moves.join() === m.moves.join() && !now.result === !m.result) return false;
  follow(now);
  return true;
}
/** What this side has left now. The clock runs on while the page is closed, as in every other game. */
export function leftOf(m: BotMatch, side: Color): number | null {
  if (!m.left) return null;
  // Before the screen is up nobody has looked after the bot's clock yet, see `awake`.
  const running = !m.result && m.moves.length >= 2 && turnOfMatch(m) === side && (present || side === m.side);
  return Math.max(0, m.left[side] - (running ? Date.now() - m.at : 0));
}

/** The last moment this page was seen running. */
let alive = 0;
/** A sleeping phone or a closed page stops the bot from thinking, so that time is not charged to it. My own clock runs on. */
const GAP = 1500, AT_MOST = 3000;
function awake(): void {
  const now = Date.now(), gap = now - alive;
  alive = now;
  const m = match.value;
  if (gap > GAP && m?.left && !m.result && turnOfMatch(m) !== m.side && !behind(m)) put({ ...m, at: Math.min(now, m.at + gap - GAP) });
}

/** Whoever is still in a game walks away from it, see `forget`. */
export function begin(bot: BotId, side: Color, time: TimeId): void {
  walkAway();
  ahead.halt();
  ahead.forgetAll();
  const base = TIMES[time] ? TIMES[time].base * 1000 : null;
  put({
    v: 2, key: crypto.randomUUID(), bot, side, time, startedAt: Date.now(), moves: [], lefts: [],
    left: base === null ? null : { w: base, b: base }, at: Date.now(), result: null, saved: null,
    by: owner,
  });
  hear.start();
}

function advance(m: BotMatch, move: PlayedMove): void {
  if (behind(m)) return;
  const side = turnOfMatch(m);
  const spent = leftOf(m, side);
  const left = m.left && { ...m.left, [side]: spent! + TIMES[m.time]!.increment * 1000 };
  const moves = [...m.moves, move.uci];
  const { result, reason } = gameStatus(START_FEN, moves);
  hear.move(move.san);
  finish({ ...m, moves, lefts: [...m.lefts, left && left[side]], left, at: Date.now(), result: reason ? { result, reason } : null });
}
function finish(m: BotMatch): void {
  // First of all, so that nothing that goes wrong on the way can lose it.
  if (m.result) enqueue(m);
  put(m);
  ahead.pause();
  if (!m.result) {
    think();
    if (turnOfMatch(m) !== m.side) return;
    if (premove.value) setTimeout(() => runPremove(m), PREMOVE_MS);
    else if (present) ahead.ponder(m.moves);
    return;
  }
  premove.value = null;
  stopThinking();
  if (m.result.result === (m.side === 'w' ? '1-0' : '0-1')) won(owner, m.bot);
  // The review begins behind the result slip.
  if (m.moves.length > 1) ahead.review(START_FEN, m.moves, { quiet: true });
  hear.over(m.result.result, m.side);
  void deliver();
}

/** The bot's move is seen for a moment before mine follows. */
const PREMOVE_MS = 160;
/** The same rules as against a friend: played if it is legal now, otherwise forgotten. */
function runPremove(m: BotMatch): void {
  const p = premove.value;
  if (match.value !== m) return;
  premove.value = null;
  // A pawn on the last rank becomes a queen; there is no time to ask.
  if (p && legalTargets(fenOf(m)).get(p.from)?.includes(p.to)) playMine(tryMove(fenOf(m), p) ? p : { ...p, promotion: 'q' });
  else if (present) ahead.ponder(m.moves);
}

export function playMine(move: BoardMove): void {
  const m = match.value;
  if (!m || m.result || turnOfMatch(m) !== m.side) return;
  const played = tryMove(fenOf(m), move);
  if (played) advance(m, played);
}
let cached: { key: string; fen: string } = { key: '', fen: START_FEN };
export function fenOf(m: BotMatch): string {
  const key = m.moves.join(' ');
  if (cached.key !== key) cached = { key, fen: m.moves.reduce((fen, u) => tryMove(fen, u)!.after, START_FEN) };
  return cached.fen;
}

/** Back to my last decision. Only without a clock. */
export function takeBack(): void {
  const m = match.value;
  if (!m || !canTakeBack(m) || behind(m)) return;
  const to = m.moves.length - (turnOfMatch(m) === m.side ? 2 : 1);
  stopThinking();
  premove.value = null;
  put({ ...m, moves: m.moves.slice(0, to), lefts: m.lefts.slice(0, to) });
}
export function canTakeBack(m: BotMatch): boolean {
  return !m.result && !m.left && m.moves.length - (turnOfMatch(m) === m.side ? 2 : 1) >= (m.side === 'w' ? 0 : 1);
}
/** It runs against the clock and both have moved: whoever gets up now has lost, and it counts. */
export const atStake = (m: BotMatch | null): m is BotMatch => !!m?.left && !m.result && m.moves.length >= 2;
const resigned = (m: BotMatch): BotMatch => ({
  ...m, left: m.left && { ...m.left, [turnOfMatch(m)]: leftOf(m, turnOfMatch(m))! }, result: { result: m.side === 'w' ? '0-1' : '1-0', reason: 'resign' },
});
export function giveUp(): void {
  const m = match.value;
  if (!m || m.result || behind(m)) return;
  // Nothing to remember before both have moved.
  if (m.moves.length < 2) { stopThinking(); put(null); return; }
  finish(resigned(m));
}
/** An unlimited game is simply dropped; with the clock running it is resigned, or already lost on time, and goes to the archive. */
function walkAway(): void {
  const m = latest();
  stopThinking();
  premove.value = null;
  if (!atStake(m)) return;
  enqueue(fallen(m) ?? resigned(m));
  void deliver();
}
/** Clears the board. */
export function forget(): void { walkAway(); put(null); }

/** The same rule as in friend games: a lone king, king and one light piece, or two knights against a bare king cannot win on time. */
function canMate(fen: string, side: Color): boolean {
  const men = (c: Color) => [...fen.split(' ')[0]!].filter((x) => (c === 'w' ? /[QRBNP]/ : /[qrbnp]/).test(x)).join('').toLowerCase();
  const own = men(side);
  return !(own === '' || own === 'b' || own === 'n' || (own === 'nn' && men(other(side)) === ''));
}
/** The game as it ends when the side to move has no time left; null while it has some. */
function fallen(m: BotMatch): BotMatch | null {
  const side = turnOfMatch(m), winner = other(side);
  if (!m.left || leftOf(m, side)! > 0) return null;
  return {
    ...m, left: { ...m.left, [side]: 0 },
    result: canMate(fenOf(m), winner) ? { result: winner === 'w' ? '1-0' : '0-1', reason: 'time' } : { result: '1/2-1/2', reason: 'timeMaterial' },
  };
}
/** Looks at the flags; called by the screen as the clocks tick. */
export function watchClocks(): void {
  if (!present) return;
  awake();
  const m = match.value;
  if (!m?.left || m.result) return;
  const over = fallen(m);
  if (over && !behind(m)) finish(over);
}

// ---- the bot's move ----

function stopThinking(): void {
  thinking?.abort();
  thinking = null;
  if (mind.value === 'thinking') mind.value = 'idle';
}
export function think(): void {
  const m = match.value;
  if (!present || !m || m.result || turnOfMatch(m) === m.side || thinking) return;
  const stop = new AbortController();
  thinking = stop;
  mind.value = 'thinking';
  void (async () => {
    const bot = botOf(m.bot)!;
    const began = performance.now();
    // Timers of a sleeping page stand still; this one tells afterwards how long that was.
    const beat = setInterval(awake, 500);
    try {
      engine ??= Engine.start('one', { threads: 1 });
      const pos = Pos.from(fenOf(m));
      const left = leftOf(m, turnOfMatch(m));
      const e = await engine;
      const { lines } = await e.search({
        startFen: START_FEN, moves: m.moves, ...work(bot, pos), ms: Math.max(80, Math.min(bot.sight ? 2500 : 1500, left === null ? Infinity : left / 25)),
      }, stop.signal);
      const choice = decide(bot, pos, lines, m.moves.at(-1) ?? null, m.moves.at(-2) ?? null);
      if (!choice) throw new Error('no move from the engine');
      const wait = pause(choice.effort, left === null ? null : { left, ply: m.moves.length, pace: bot.pace }) - (performance.now() - began);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      watchClocks();
      if (stop.signal.aborted || match.value?.key !== m.key || match.value.moves.length !== m.moves.length || match.value.result) return;
      thinking = null;
      mind.value = 'idle';
      const mine = (l: EngineLine | undefined) => (l ? chanceFor(l.score, m.side) : null);
      const best = mine(lines[0]), real = mine(lines.find((l) => l.pv[0] === choice.move)), ply = m.moves.length - 1;
      opinion.value = expected && expected.key === m.key && expected.ply === ply && best !== null ? { ply, lost: expected.mine - best, used: real !== null && real - best <= 5 } : null;
      expected = real === null ? null : { key: m.key, ply: ply + 2, mine: real };
      advance(match.value, tryMove(fenOf(m), choice.move)!);
      // A sip now and then, after moving, like everybody else.
      if (Math.random() < 0.14) setTimeout(() => { if (present && match.value?.key === m.key) drink(other(m.side), false, bot.drink); }, 900);
    } catch (error) {
      if (stop.signal.aborted) return;
      console.error(error);
      engine = null;
      thinking = null;
      mind.value = 'broken';
    } finally { clearInterval(beat); }
  })();
}

/** The screen is open: only then the bot thinks. */
export function arrive(): () => void {
  if (match.value) behind(match.value);
  const m = match.value;
  // Nobody wins by closing the page on the bot.
  if (m?.left && !m.result && turnOfMatch(m) !== m.side) put({ ...m, at: Math.max(m.at, Date.now() - AT_MOST) });
  alive = Date.now();
  present = true;
  watchClocks();
  think();
  if (m && !m.result && turnOfMatch(m) === m.side) ahead.ponder(m.moves);
  void deliver();
  return () => {
    present = false;
    premove.value = null;
    stopThinking();
    ahead.rest();
    mind.value = 'idle';
    const running = engine;
    engine = null;
    void running?.then((e) => e.close(), () => undefined);
  };
}

// ---- to the archive ----

type Unsent = { key: string; /** Whose; missing in old ones. */ by?: string | undefined; game: SaveRequest };
/** What the storage did not take, and what has arrived: remembered here as well, so that a full storage neither loses nor repeats a game. */
let unkept: Unsent[] = [];
const arrived = new Set<string>();
function queue(): Unsent[] {
  const kept = read<Unsent[]>(UNSENT) ?? [], sent = read<string[]>(SENT) ?? [];
  return [...kept, ...unkept.filter((x) => !kept.some((k) => k.key === x.key) && !sent.includes(x.key))].filter((x) => !arrived.has(x.key));
}
const keepQueue = (all: Unsent[]): void => { unkept = write(UNSENT, all) ? [] : all; };
/** A match ends once: whatever a second tab still makes of it, the first ending stands. */
function enqueue(m: BotMatch): void {
  const waiting = queue();
  if (waiting.some((x) => x.key === m.key) || arrived.has(m.key) || read<string[]>(SENT)?.includes(m.key)) return;
  const bot = botOf(m.bot)!;
  let fen = START_FEN;
  const sans = m.moves.map((u) => { const p = tryMove(fen, u)!; fen = p.after; return p.san; });
  const day = new Date(m.startedAt);
  const date = [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('.');
  const { result, reason } = m.result!;
  const game: SaveRequest = {
    source: 'bot', side: m.side, bot: { name: bot.name, rating: bot.rating }, result, reason, timeControl: TIMES[m.time],
    ...(m.left ? { clocks: m.lefts.map((x) => (x === null ? null : Math.round(x))) } : {}),
    pgn: writePgn({ headers: { Date: date }, sans, result }),
  };
  keepQueue([...waiting, { key: m.key, by: m.by ?? owner, game }]);
}
/** One tab at a time where the browser can arrange that. Otherwise the archive still stores and counts the same game only once. */
const alone = async (work: () => Promise<void>): Promise<void> => {
  if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request(UNSENT, work); else await work();
};
let delivering: Promise<void> | null = null;
/** Sends what is waiting. The archive stores the same game only once, so trying again is safe. */
export function deliver(): Promise<void> {
  return (delivering ??= empty().finally(() => { delivering = null; }));
}
async function empty(): Promise<void> {
  /** The server does not take them for this player at the moment; the others need not wait for that. */
  const later = new Set<string>();
  const next = (): Unsent | undefined => queue().find((x) => (!x.by || x.by === me.peek()?.id) && !later.has(x.key));
  try {
    // One more may come in while the last one is being put away.
    while (next()) {
      saving.value = 'busy';
      await alone(async () => { for (let x = next(); x; x = next()) if (!(await send(x))) later.add(x.key); });
    }
    saving.value = later.size ? 'shut' : 'idle';
  } catch { saving.value = 'failed'; }
}
/** False: only when its player is logged in again. */
async function send({ key, by = me.peek()!.id, game }: Unsent): Promise<boolean> {
  let answer: SaveResponse | null = null;
  try { answer = await archive.add({ ...game, by }); } catch (e) {
    // In another tab somebody else has logged in, or the session is over. The player in this one stays where they are.
    if (e instanceof Refused && e.status === 401) return false;
    if (!(e instanceof Refused) || e.status === 429 || e.status >= 500) throw e;
    // The archive will never take this one.
    say(e.message);
  }
  arrived.add(key);
  keepQueue(queue());
  write(SENT, [...(read<string[]>(SENT) ?? []), key].slice(-50));
  if (!answer) return true;
  const { id, rating } = answer, news = { saved: id, ...(rating === undefined ? {} : { rating }) };
  if (by !== owner) {
    // Somebody else has sat down meanwhile; the one who played finds it on the slip later.
    const theirs = matchIn(slotOf(by));
    if (theirs?.key === key) write(slotOf(by), { ...theirs, ...news });
    return true;
  }
  if (rating) void refresh();
  const m = match.value;
  if (m?.key === key && !behind(m)) {
    put({ ...m, ...news });
    if (present) ahead.review(START_FEN, m.moves, { quiet: true, id });
  } else if (rating) say(`${game.source === 'bot' ? game.bot.name : 'Son'} maçı deftere geçti. Puanın ${rating[1]} (${signed(rating[1] - rating[0])}).`);
  return true;
}
addEventListener('online', () => void deliver());

// ---- who sits here ----

function sitDown(player: string): void {
  stopThinking();
  premove.value = null;
  opinion.value = expected = null;
  saving.value = 'idle';
  owner = player;
  stale = null;
  const mine = matchIn(slotOf(player)), old = matchIn(ONCE);
  match.value = mine;
  // From the time of one match per browser: it goes to its player, or to the first one who comes.
  if (!old || (old.by ?? player) !== player || (mine && !mine.result)) return;
  put({ ...old, by: player });
  if (matchIn(slotOf(player))?.key === old.key) try { localStorage.removeItem(ONCE); } catch { /* it is taken once more */ }
}
me.subscribe((who) => {
  if (!who) return;
  if (who.id !== owner) sitDown(who.id);
  void deliver();
});
