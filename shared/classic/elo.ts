/** Klasik's rating (docs/SCHOOL.md, section 1). Pure arithmetic: the server applies it, the client only shows what would happen. */

export type EloSource = 'friend' | 'bot' | 'exam' | 'placement';
export const LEAST_ELO = 100, SETTLED = 20;

const STEPS = { friend: [48, 24], bot: [32, 16] } as const;
/** The level test weighs as much as this many games. */
const TEST_WEIGHT = 10;
const MOST_COUNTED = 40;

const kept = (elo: number): number => Math.max(LEAST_ELO, elo);

/** The score to expect against this rival, 0-1. */
export function expected(mine: number, rival: number): number {
  return 1 / (1 + 10 ** ((rival - mine) / 400));
}

/** `results`: rated games before this one. */
export function stepOf(source: 'friend' | 'bot', results: number): number {
  return STEPS[source][results < SETTLED ? 0 : 1];
}

export function after(mine: number, rival: number, score: 0 | 0.5 | 1, source: 'friend' | 'bot', results: number): number {
  return kept(mine + stepOf(source, results) * (score - expected(mine, rival)));
}

/** Differences of the rounded numbers, as the result slip will show them. */
export function preview(mine: number, rival: number, source: 'friend' | 'bot', results: number): { win: number; draw: number; loss: number } {
  const by = (score: 0 | 0.5 | 1) => Math.round(after(mine, rival, score, source, results)) - Math.round(mine);
  return { win: by(1), draw: by(0.5), loss: by(0) };
}

export function afterExam(mine: number, grade: { from: number; to: number }, passed: boolean): number {
  const chance = expected(mine, (grade.from + grade.to) / 2);
  return kept(passed ? mine + Math.max(5, 40 * (1 - chance), (grade.to - mine) / 4) : mine - Math.max(3, 24 * chance));
}

/** `test`: what the level test says. For somebody without games it is simply the answer. */
export function afterPlacement(mine: number, test: number, results: number): number {
  const n = Math.min(MOST_COUNTED, results);
  return kept((mine * n + test * TEST_WEIGHT) / (n + TEST_WEIGHT));
}
