import { chance, mateFor } from '@shared/classic/maths';
import { outcome } from '@shared/classic/motifs';
import { fileOf, other, Pos, rankOf, uciOf, VALUE, walk, type Move } from '@shared/classic/pos';
import type { Color, EngineLine, Uci } from '@shared/classic/types';
import type { Bot, Manner, Sight } from './bots';
import { liking, nap } from './character';

/**
 * A human kind of weakness. The engine looks at every sensible move; then each consequence that needs looking ahead
 * (a piece lost in two moves, a mate, a piece to win) is noticed or not, by its distance and the player's sight.
 * What goes unnoticed looks like a normal move, and a capture with a hidden point looks like a present.
 */

const MATE = 1100;
const cp = (l: EngineLine, side: Color): number => {
  const m = mateFor(l.score, side);
  const v = m === null ? (side === 'w' ? l.score.cp! : -l.score.cp!) : m > 0 ? MATE - 12 * m : -MATE - 12 * m;
  return Math.max(-MATE, Math.min(MATE, v));
};
/** Index into a Sight triple for something that happens after so many half-moves. */
const far = (plies: number) => Math.min(2, Math.max(0, Math.ceil(plies / 2) - 1));

export interface Thought { uci: Uci; /** What the move is worth to this player's eyes. */ feel: number; real: number }

/** Every line as this player sees it, best first. */
export function look(pos: Pos, lines: readonly EngineLine[], sight: Sight, last: Uci | null, mine: Uci | null, random: () => number, manner?: Manner): Thought[] {
  const side = pos.turn;
  const bell = () => (random() + random() + random() - 1.5) * 1.15;
  const seen = lines.filter((l) => !/[rbn]$/.test(l.pv[0] ?? '') || lines.length < 3).map((l) => {
    const steps = walk(pos, l.pv);
    const mate = mateFor(l.score, side);
    const net = mate === null ? outcome(steps, side) : null;
    return { steps, mate, net, real: cp(l, side) };
  }).filter((x) => x.steps.length);
  if (!seen.length) return [];
  const calm = seen.filter((x) => x.mate === null && Math.abs(x.net?.net.value ?? 0) < 1).map((x) => x.real);
  const top = Math.max(...seen.map((x) => x.real));
  // What the position feels like when nothing happens.
  const level = calm.length ? Math.max(...calm) : Math.min(top, 0);

  return seen.map(({ steps, mate, net, real }) => {
    const move = steps[0]!.move;
    const value = net?.net.value ?? 0;
    const bait = move.captured ? VALUE[move.captured.t] * 75 : 0;
    let feel = real;
    if (mate !== null && mate > 0) {
      // A mate at hand is found more easily than one far off; without it the position still looks won.
      if (random() > sight.chance[far(mate * 2 - 1)]!) feel = Math.min(real, Math.max(level, 600 - 12 * mate));
    } else if (mate !== null) {
      if (random() > sight.danger[far(-mate * 2)]!) feel = Math.max(real, level + bait - 20);
    } else if (value <= -1) {
      // Walking a piece into a pawn is the one thing nobody does by accident.
      const plain = !move.captured && move.piece.t !== 'p' && pos.play(move).attackers(move.to, other(side)).some((q) => pos.board[q]?.t === 'p');
      const notices = Math.max(sight.danger[far(net!.plies - 1)]!, plain ? 0.96 : 0);
      if (random() > notices) feel = Math.max(real, level + bait - 15);
    } else if (value >= 1 && !(move.captured && last && uciOf(move).slice(2, 4) === last.slice(2, 4))) {
      if (random() > sight.chance[far(net!.plies)]!) feel = Math.min(real, level - 10);
    }
    // In a won or lost game differences look smaller, to people and to the bots.
    const dull = 1 + Math.abs(real) / 400;
    return { uci: uciOf(move), feel: feel + bell() * sight.blur * dull + habit(pos, move, last, mine) * sight.habit + liking(manner, pos, move), real };
  }).sort((a, b) => b.feel - a.feel);
}

/** What one does without thinking. In centipawns. */
function habit(pos: Pos, move: Move, last: Uci | null, mine: Uci | null): number {
  const { t, c } = move.piece;
  const home = c === 'w' ? 0 : 7;
  const early = Number(pos.fen().split(' ')[5]) <= 10;
  const file = fileOf(move.to);
  let x = 0;
  if (t === 'k' && Math.abs(move.to - move.from) === 2) return 55;
  if (early) {
    if ((t === 'n' || t === 'b') && rankOf(move.from) === home) x += file === 0 || file === 7 ? 5 : 30;
    if (t === 'p') x += file === 3 || file === 4 ? 26 : file === 0 || file === 7 ? -14 : 0;
    if (t === 'q') x -= 8;
    if (t === 'k') x -= 45;
    if (t === 'r') x -= 20;
  }
  const back = last && move.captured && uciOf(move).slice(2, 4) === last.slice(2, 4);
  if (back) x += 45;
  else if (move.captured) x += 14;
  if (pos.play(move).checked()) x += 16;
  // Straight back where it came from.
  if (mine && uciOf(move) === mine.slice(2, 4) + mine.slice(0, 2)) x -= 45;
  return x;
}

/** With so few men left every club player knows the way; the others muddle through. */
const knowsEnding = (bot: Bot, pos: Pos): boolean => !!bot.sight && bot.rating >= 1200 && pos.board.filter(Boolean).length <= 5;
/** What to ask the engine for this bot's move. */
export function work(bot: Bot, pos: Pos): { lines: number; nodes?: number } {
  if (!bot.sight) return { lines: 2 };
  return knowsEnding(bot, pos) ? { lines: 1, nodes: 300_000 } : { lines: Math.min(bot.sight.width, pos.moves().length), nodes: bot.sight.nodes };
}

export interface Choice { move: Uci; /** How long a person would sit over it, 0-1. */ effort: number }

/** Picks the move. `lines` come from a search with `sight.width` lines. */
export function decide(bot: Bot, pos: Pos, lines: readonly EngineLine[], last: Uci | null, mine: Uci | null, random: () => number = Math.random): Choice | null {
  if (!lines[0]?.pv[0]) return null;
  const best = chance(lines[0].score), second = lines[1] ? chance(lines[1].score) : best;
  const takes = !!last && lines[0].pv[0].slice(2, 4) === last.slice(2, 4);
  const only = lines.length === 1;
  // Close decisions and checks take longer than taking back.
  const effort = only ? 0.05 : takes ? 0.15 : Math.min(1, 0.35 + 0.65 * Math.exp(-Math.abs(best - second) / 8));
  if (!bot.sight || knowsEnding(bot, pos)) return { move: lines[0].pv[0], effort };
  if (bot.manner === 'cat') {
    // Now and then it dozes off on the board, and once in a while the paw lands exactly right.
    const mood = random();
    if (mood < 0.03) return { move: lines[0].pv[0], effort: 0.1 };
    const dream = mood < 0.2 ? nap(pos, pos.moves(), random) : null;
    if (dream) return { move: uciOf(dream), effort: 1 };
  }
  const thoughts = look(pos, lines, bot.sight, last, mine, random, bot.manner);
  return thoughts[0] ? { move: thoughts[0].uci, effort } : { move: lines[0].pv[0], effort };
}

/**
 * Milliseconds before the move appears. Without a clock 0.5 to 3 s. With one the bot spends its time like a person:
 * hardly any in the opening and on taking back, much where it matters, and ever less as it runs out. It can lose on time.
 */
export function pause(effort: number, clock: { left: number; ply: number; pace: number } | null, random: () => number = Math.random): number {
  if (!clock) return 500 + 2500 * Math.min(1, effort * (0.45 + 0.75 * random()));
  const { left, ply, pace } = clock;
  const opening = ply < 12 ? 0.3 : ply < 20 ? 0.7 : 1;
  // Some moves get a real think; most do not.
  const mood = 0.35 + 1.1 * random() ** 2 + (random() < 0.12 ? 1.6 : 0);
  const share = (left / 40) * pace * opening * mood * (0.25 + 1.5 * effort);
  // In time trouble the hand still needs a moment, whatever the clock says.
  const least = 350 + 450 * random();
  return Math.max(least, Math.min(share, left * 0.12, 25_000));
}
