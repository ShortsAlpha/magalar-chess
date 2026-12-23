import { signal } from '@preact/signals';
import { TIMES, type SaveRequest, type TimeId } from '@shared/classic/net';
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
import * as hear from '../sounds';

/** A game against one of the regulars. It lives in this browser, survives a reload and goes to the archive when it ends. */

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
}
const KEY = 'klasik-bot', UNSENT = 'klasik-bot-bekleyen';
const read = <T>(key: string): T | null => { try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: the game simply does not survive a reload */ } };

const old = read<BotMatch>(KEY);
export const match = signal<BotMatch | null>(old?.v === 2 && botOf(old.bot) && old.time in TIMES ? old : null);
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
export const saving = signal<'idle' | 'busy' | 'failed'>('idle');

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const turnOfMatch = (m: BotMatch): Color => (m.moves.length % 2 ? 'b' : 'w');

let engine: Promise<Engine> | null = null;
let thinking: AbortController | null = null;
let present = false;

function put(m: BotMatch | null): void {
  match.value = m;
  write(KEY, m);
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
  if (gap > GAP && m?.left && !m.result && turnOfMatch(m) !== m.side) put({ ...m, at: Math.min(now, m.at + gap - GAP) });
}

export function begin(bot: BotId, side: Color, time: TimeId): void {
  stopThinking();
  premove.value = null;
  ahead.halt();
  ahead.forgetAll();
  const base = TIMES[time] ? TIMES[time].base * 1000 : null;
  put({
    v: 2, key: crypto.randomUUID(), bot, side, time, startedAt: Date.now(), moves: [], lefts: [],
    left: base === null ? null : { w: base, b: base }, at: Date.now(), result: null, saved: null,
  });
  hear.start();
}

function advance(m: BotMatch, move: PlayedMove): void {
  const side = turnOfMatch(m);
  const spent = leftOf(m, side);
  const left = m.left && { ...m.left, [side]: spent! + TIMES[m.time]!.increment * 1000 };
  const moves = [...m.moves, move.uci];
  const { result, reason } = gameStatus(START_FEN, moves);
  hear.move(move.san);
  finish({ ...m, moves, lefts: [...m.lefts, left && left[side]], left, at: Date.now(), result: reason ? { result, reason } : null });
}
function finish(m: BotMatch): void {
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
  if (me.peek() && m.result.result === (m.side === 'w' ? '1-0' : '0-1')) won(me.peek()!.id, m.bot);
  // The review begins behind the result slip.
  if (m.moves.length > 1) ahead.review(START_FEN, m.moves, { quiet: true });
  hear.over(m.result.result, m.side);
  keep(m);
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
  if (!m || !canTakeBack(m)) return;
  const to = m.moves.length - (turnOfMatch(m) === m.side ? 2 : 1);
  stopThinking();
  premove.value = null;
  put({ ...m, moves: m.moves.slice(0, to), lefts: m.lefts.slice(0, to) });
}
export function canTakeBack(m: BotMatch): boolean {
  return !m.result && !m.left && m.moves.length - (turnOfMatch(m) === m.side ? 2 : 1) >= (m.side === 'w' ? 0 : 1);
}
export function giveUp(): void {
  const m = match.value;
  if (!m || m.result) return;
  // Nothing to remember before both have moved.
  if (m.moves.length < 2) { stopThinking(); put(null); return; }
  finish({ ...m, left: m.left && { ...m.left, [turnOfMatch(m)]: leftOf(m, turnOfMatch(m))! }, result: { result: m.side === 'w' ? '0-1' : '1-0', reason: 'resign' } });
}
export function forget(): void { stopThinking(); premove.value = null; put(null); }

/** The same rule as in friend games: a lone king, king and one light piece, or two knights against a bare king cannot win on time. */
function canMate(fen: string, side: Color): boolean {
  const men = (c: Color) => [...fen.split(' ')[0]!].filter((x) => (c === 'w' ? /[QRBNP]/ : /[qrbnp]/).test(x)).join('').toLowerCase();
  const own = men(side);
  return !(own === '' || own === 'b' || own === 'n' || (own === 'nn' && men(other(side)) === ''));
}
/** Looks at the flags; called by the screen as the clocks tick. */
export function watchClocks(): void {
  if (!present) return;
  awake();
  const m = match.value;
  if (!m?.left || m.result) return;
  const side = turnOfMatch(m);
  if (leftOf(m, side)! > 0) return;
  const winner = other(side);
  finish({
    ...m, left: { ...m.left, [side]: 0 },
    result: canMate(fenOf(m), winner) ? { result: winner === 'w' ? '1-0' : '0-1', reason: 'time' } : { result: '1/2-1/2', reason: 'timeMaterial' },
  });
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
  const m = match.value;
  // Nobody wins by closing the page on the bot.
  if (m?.left && !m.result && turnOfMatch(m) !== m.side) put({ ...m, at: Math.max(m.at, Date.now() - AT_MOST) });
  alive = Date.now();
  present = true;
  watchClocks();
  const elsewhere = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    // The game went on in another tab.
    stopThinking();
    match.value = read<BotMatch>(KEY);
  };
  addEventListener('storage', elsewhere);
  think();
  if (m && !m.result && turnOfMatch(m) === m.side) ahead.ponder(m.moves);
  void deliver();
  return () => {
    present = false;
    premove.value = null;
    stopThinking();
    ahead.rest();
    mind.value = 'idle';
    removeEventListener('storage', elsewhere);
    const running = engine;
    engine = null;
    void running?.then((e) => e.close(), () => undefined);
  };
}

// ---- to the archive ----

type Unsent = { key: string; game: SaveRequest };
function keep(m: BotMatch): void {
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
  write(UNSENT, [...(read<Unsent[]>(UNSENT) ?? []).filter((x) => x.key !== m.key), { key: m.key, game }]);
  void deliver();
}
let delivering = false;
/** Sends what is waiting. The archive stores the same game only once, so trying again is safe. */
export async function deliver(): Promise<void> {
  if (delivering) return;
  delivering = true;
  try {
    for (let next = read<Unsent[]>(UNSENT)?.[0]; next; next = read<Unsent[]>(UNSENT)?.[0]) {
      const { key, game } = next;
      saving.value = 'busy';
      let id: string | null = null;
      try { ({ id } = await archive.add(game)); } catch (e) {
        if (!(e instanceof Refused) || e.status === 401 || e.status >= 500) throw e;
        // The archive will never take this one.
        say(e.message);
      }
      write(UNSENT, (read<Unsent[]>(UNSENT) ?? []).filter((x) => x.key !== key));
      if (id && match.value?.key === key) {
        const m = match.value;
        put({ ...m, saved: id });
        if (present) ahead.review(START_FEN, m.moves, { quiet: true, id });
      }
    }
    saving.value = 'idle';
  } catch { saving.value = 'failed'; } finally { delivering = false; }
}
addEventListener('online', () => void deliver());
