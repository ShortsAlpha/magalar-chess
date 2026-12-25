import { PLACEMENT } from './data/placement';
import type { Start } from './net';
import { eloOf, readPuzzles, type Puzzle } from './puzzle';

/** The level test: twelve puzzles, each chosen by the answers so far. Client and server both reckon with this file. */
export const QUESTIONS = 12;

const ALL = readPuzzles(PLACEMENT);
const BY_ID = new Map(ALL.map((p) => [p.id, p]));

/** What we think before the first question. `none` skips the test. */
const CENTRE: Record<Start, number> = { none: 300, new: 500, casual: 900, club: 1500 };
/** Wide: the answer to one question about oneself says little. */
const WIDE = 420;
const LOW = 100, HIGH = 2400, STEP = 10;
/** Anybody can slip on an easy one, and now and then guess a hard one. */
const LUCK = 0.03;

interface Answer { id: string; ok: boolean }
/** Unknown and repeated puzzles do not count. */
const counted = (answers: readonly Answer[]) => [...new Map(answers.filter((a) => BY_ID.has(a.id)).map((a) => [a.id, a])).values()];

/** Mean and spread of what is likely after the answers. */
export function estimate(start: Start, answers: { id: string; ok: boolean }[]): { elo: number; spread: number } {
  const known = counted(answers).map((a) => ({ level: eloOf(BY_ID.get(a.id)!.rating), ok: a.ok }));
  let sum = 0, first = 0, second = 0;
  for (let elo = LOW; elo <= HIGH; elo += STEP) {
    // Heavier at the ends than a bell curve, so that a modest answer to the first question can be outplayed.
    let weight = 1 / Math.cosh((elo - CENTRE[start]) / WIDE);
    for (const { level, ok } of known) {
      const right = LUCK + (1 - 2 * LUCK) / (1 + 10 ** ((level - elo) / 400));
      weight *= ok ? right : 1 - right;
    }
    sum += weight; first += weight * elo; second += weight * elo * elo;
  }
  const elo = first / sum;
  return { elo, spread: Math.sqrt(Math.max(0, second / sum - elo * elo)) };
}

/** One of the few nearest to the present estimate; never the same twice, no theme three times in a row. */
export function nextQuestion(start: Start, answers: { id: string; ok: boolean }[], random: () => number): Puzzle {
  const { elo } = estimate(start, answers);
  const asked = new Set(answers.map((a) => a.id));
  const [a, b] = answers.slice(-2).map((x) => BY_ID.get(x.id)?.themes ?? []);
  const tired = new Set(a && b ? a.filter((t) => b.includes(t)) : []);
  const near = ALL.filter((p) => !asked.has(p.id)).sort((p, q) => Math.abs(eloOf(p.rating) - elo) - Math.abs(eloOf(q.rating) - elo));
  const other = near.filter((p) => !p.themes.some((t) => tired.has(t)));
  const few = (other.length ? other : near).slice(0, 8);
  return few[Math.min(few.length - 1, Math.floor(random() * few.length))]!;
}
