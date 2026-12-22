import { TIMES, type LiveClock, type LiveMove, type LiveResult, type TimeId } from '@shared/classic/net';
import { gameStatus, tryMove, turnOf, writePgn } from '@shared/classic/rules';
import { START_FEN, type ClassicGame, type Color, type GameResult, type Uci } from '@shared/classic/types';

/** One live game as plain data: rules, clocks and offers. Time only comes in as `now`. */

export const FIRST_MOVE_MS = 60_000;

export interface LiveGame {
  id: string;
  w: string;
  b: string;
  time: TimeId;
  /** What each clock starts with, in ms; null without a clock. */
  base: number | null;
  startedAt: number;
  fen: string;
  moves: LiveMove[];
  /** What each side had at `at`, when the side to move began to think. */
  left: { w: number; b: number } | null;
  at: number;
  draw: Color | null;
  takeback: { by: Color; to: number } | null;
  /** The ply of each side's last offers: one of each kind per position. */
  asked: { draw: Record<Color, number>; takeback: Record<Color, number> };
  result: LiveResult | null;
}

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const wins = (c: Color): GameResult => (c === 'w' ? '1-0' : '0-1');
const nothingAsked = (): LiveGame['asked'] => ({ draw: { w: -1, b: -1 }, takeback: { w: -1, b: -1 } });

/** `scale` is for tests. */
export function newGame(id: string, w: string, b: string, time: TimeId, now: number, scale = 1): LiveGame {
  const base = TIMES[time] && TIMES[time].base * 1_000 * scale;
  return {
    id, w, b, time, base, startedAt: now, fen: START_FEN, moves: [], left: base === null ? null : { w: base, b: base }, at: now,
    draw: null, takeback: null, asked: nothingAsked(), result: null,
  };
}

export const sideOf = (g: LiveGame, player: string): Color | null => (g.w === player ? 'w' : g.b === player ? 'b' : null);

/** Clocks run once both sides have made their first move. */
const running = (g: LiveGame): boolean => g.left !== null && !g.result && g.moves.length >= 2;

export const clockOf = (g: LiveGame): LiveClock | null =>
  g.left && { ...g.left, running: running(g) ? turnOf(g.fen) : null, at: g.at };

export const firstMoveBy = (g: LiveGame, wait = FIRST_MOVE_MS): number | null =>
  g.left && !g.result && g.moves.length < 2 ? g.at + wait : null;

/** When the game ends by itself if nobody does anything. */
export const dueAt = (g: LiveGame, wait = FIRST_MOVE_MS): number | null =>
  running(g) ? g.at + g.left![turnOf(g.fen)] : firstMoveBy(g, wait);

/** Whether this side's men could still mate at all; as on chess.com, two knights alone against a bare king cannot. */
export function canMate(fen: string, side: Color): boolean {
  const men = fen.split(' ')[0]!.replace(/[^a-z]/gi, '');
  const of = (c: Color) => [...men].filter((x) => (c === 'w' ? x < 'a' : x >= 'a')).join('').toLowerCase().replace('k', '');
  const own = of(side);
  return !(own === '' || own === 'b' || own === 'n' || (own === 'nn' && of(other(side)) === ''));
}

function end(g: LiveGame, result: LiveResult, now: number): void {
  if (running(g)) {
    const side = turnOf(g.fen);
    g.left![side] = Math.max(0, g.left![side] - (now - g.at));
  }
  g.at = now;
  g.result = result;
  g.draw = g.takeback = null;
}

/** Lets the flag fall, or calls the game off when a first move does not come. True if the game ended. */
export function advance(g: LiveGame, now: number, wait = FIRST_MOVE_MS): boolean {
  const due = dueAt(g, wait);
  if (due === null || now < due) return false;
  const side = turnOf(g.fen);
  if (!running(g)) end(g, { result: '*', reason: 'aborted' }, now);
  else if (canMate(g.fen, other(side))) end(g, { result: wins(other(side)), reason: 'time' }, now);
  else end(g, { result: '1/2-1/2', reason: 'timeMaterial' }, now);
  return true;
}

/** Everything below answers null when done, a text when refused, and SAME when there is nothing (left) to do. */
export const SAME = Symbol('same');
type Outcome = null | string | typeof SAME;

export function move(g: LiveGame, side: Color, ply: number, uci: Uci, now: number): Outcome {
  if (g.result) return SAME;
  const there = g.moves[ply];
  // Sent twice, or again after a reconnect.
  if (there && there.uci === uci && (ply % 2 ? 'b' : 'w') === side) return SAME;
  if (ply !== g.moves.length) return 'Tahta bu arada değişti, bir daha bak.';
  if (turnOf(g.fen) !== side) return 'Sıra sende değil.';
  const played = tryMove(g.fen, uci);
  if (!played) return 'Bu hamle kurallara uymuyor.';
  if (g.left) {
    if (running(g)) g.left[side] -= now - g.at;
    g.left[side] += TIMES[g.time]!.increment * 1_000;
  }
  g.at = now;
  g.fen = played.after;
  g.moves.push({ uci: played.uci, san: played.san, left: g.left && g.left[side] });
  if (g.draw === other(side)) g.draw = null;
  g.takeback = null;
  const { result, reason } = gameStatus(START_FEN, g.moves.map((m) => m.uci));
  if (reason) {
    // The clock has already changed hands, but nobody is thinking any more.
    g.result = { result, reason };
    g.draw = null;
  }
  return null;
}

export function resign(g: LiveGame, side: Color, now: number): Outcome {
  if (g.result) return SAME;
  end(g, g.moves.length < 2 ? { result: '*', reason: 'aborted' } : { result: wins(other(side)), reason: 'resign' }, now);
  return null;
}

type Answer = 'offer' | 'accept' | 'decline';

export function draw(g: LiveGame, side: Color, ply: number, what: Answer, now: number): Outcome {
  if (g.result) return SAME;
  const theirs = g.draw === other(side);
  // An offer meets an offer: that is an agreement, whatever was moved in between.
  if (theirs && what !== 'decline') {
    end(g, { result: '1/2-1/2', reason: 'agreement' }, now);
    return null;
  }
  if (what === 'accept') return 'Bu teklif artık geçerli değil.';
  if (what === 'decline') {
    // Also takes the own offer back.
    if (!g.draw) return SAME;
    g.draw = null;
    return null;
  }
  if (g.draw === side) return SAME;
  if (ply !== g.moves.length) return 'Tahta bu arada değişti, bir daha bak.';
  if (g.moves.length < 2) return 'Beraberlik için daha çok erken.';
  if (g.asked.draw[side] === ply) return 'Az önce sordun. Önce bir hamle yapılsın.';
  g.asked.draw[side] = ply;
  g.draw = side;
  return null;
}

export function takeback(g: LiveGame, side: Color, ply: number, what: Answer, now: number): Outcome {
  if (g.result) return SAME;
  const open = g.takeback;
  if (what !== 'offer') {
    if (what === 'decline') {
      if (!open) return SAME;
      g.takeback = null;
      return null;
    }
    // Any move ends the request, and accepting it twice finds the board already set back.
    if (ply !== g.moves.length) return SAME;
    if (open?.by !== other(side)) return 'Bu istek artık geçerli değil.';
    goBack(g, open.to, now);
    return null;
  }
  if (open) return open.by === side ? SAME : 'Önce rakibinin isteğine cevap ver.';
  if (ply !== g.moves.length) return 'Tahta bu arada değişti, bir daha bak.';
  // The last move is mine when it is the other side's turn.
  const to = g.moves.length - (turnOf(g.fen) === side ? 2 : 1);
  if (to < 0) return 'Geri alacak hamlen yok.';
  if (g.asked.takeback[side] === ply) return 'Az önce sordun. Önce bir hamle yapılsın.';
  g.asked.takeback[side] = ply;
  g.takeback = { by: side, to };
  return null;
}

/** Both clocks go back to what they showed then, and the side to move starts thinking afresh. */
function goBack(g: LiveGame, to: number, now: number): void {
  g.moves.length = to;
  g.fen = g.moves.reduce((fen, m) => tryMove(fen, m.uci)!.after, START_FEN);
  if (g.left) {
    const last = (parity: number) => g.moves.findLast((_, i) => i % 2 === parity)?.left ?? g.base!;
    g.left = { w: last(0), b: last(1) };
  }
  g.at = now;
  g.draw = g.takeback = null;
  g.asked = nothingAsked();
}

/** Nobody has touched an unlimited game for ages. */
export const abandon = (g: LiveGame, now: number): void =>
  end(g, { result: '*', reason: g.moves.length < 2 ? 'aborted' : 'abandoned' }, now);

const clk = (ms: number): string => {
  const s = Math.floor(ms / 100) / 10;
  const two = (n: number) => String(n).padStart(2, '0');
  const rest = (s % 60).toFixed(1).replace(/\.0$/, '');
  return `{[%clk ${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${rest.padStart(rest.includes('.') ? 4 : 2, '0')}]}`;
};

/** A finished game as the archive keeps it. */
export function record(g: LiveGame, nameOf: (id: string) => string): ClassicGame {
  const { result, reason } = g.result!;
  const time = TIMES[g.time];
  const date = new Date(g.startedAt).toISOString();
  const [white, black] = [nameOf(g.w), nameOf(g.b)];
  return {
    id: g.id, source: 'friend', white: { name: white, id: g.w }, black: { name: black, id: g.b },
    result, reason: reason as Exclude<typeof reason, 'aborted'>, date, timeControl: time,
    ...(g.left ? { clocks: g.moves.map((m) => m.left) } : {}),
    pgn: writePgn({
      headers: {
        Event: 'Klasik', Site: '?', Date: date.slice(0, 10).replace(/-/g, '.'), Round: '-', White: white, Black: black,
        TimeControl: time ? `${time.base}+${time.increment}` : '-',
      },
      sans: g.moves.map((m) => m.san), result, after: g.moves.map((m) => (m.left === null ? undefined : clk(m.left))),
    }),
  };
}
