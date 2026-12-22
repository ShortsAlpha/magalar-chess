import { Pos } from './pos';
import type { Color, Phase, PlyReview, Score, SideReview } from './types';

/** Winning chance and accuracy use the formulas Lichess publishes. */

export const MATE_CP = 10_000;
/** White's side. */
export function chance(score: Score): number {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score.cp)) - 1);
}
export const chanceFor = (score: Score, c: Color): number => (c === 'w' ? chance(score) : 100 - chance(score));
/** Mate in how many for this side: positive = this side mates, negative = it gets mated, null = no mate in sight. */
export const mateFor = (score: Score | undefined, c: Color): number | null => (score?.mate === undefined ? null : c === 'w' ? score.mate : -score.mate);
export const cpFor = (score: Score, c: Color): number => {
  const cp = score.mate === undefined ? score.cp : score.mate > 0 ? MATE_CP : -MATE_CP;
  return c === 'w' ? cp : -cp;
};
/** "+1.4", "-0.3", "M3", from White's side. */
export function scoreText(score: Score): string {
  if (score.mate !== undefined) return `${score.mate < 0 ? '-' : ''}M${Math.abs(score.mate)}`;
  const v = (Math.abs(score.cp) / 100).toFixed(1);
  return v === '0.0' ? '0.0' : `${score.cp > 0 ? '+' : '-'}${v}`;
}

export const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
/** From the winning chance given away. */
export const moveAccuracy = (loss: number): number => (loss <= 0 ? 100 : clamp(103.1668 * Math.exp(-0.04354 * loss) - 3.1669, 0, 100));

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Accuracy of a whole game or phase: halfway between the plain mean and the harmonic mean, so that a few bad moves weigh
 * more than many easy ones. Lichess publishes a sharper version (volatility weights, and a harmonic mean without a floor);
 * there one blunder in a 20-move game takes 40 points, which nobody recognises as his own game. See the reference game in
 * tests/classic-review.test.ts.
 */
export function gameAccuracy(accuracies: readonly number[]): number {
  if (!accuracies.length) return 0;
  const harmonic = accuracies.length / accuracies.reduce((sum, a) => sum + 1 / Math.max(a, 10), 0);
  return (mean(accuracies) + harmonic) / 2;
}

/** Where middlegame and endgame begin: few pieces left, or the back ranks have emptied. */
export function phaseStarts(positions: readonly Pos[]): { middlegame: number | null; endgame: number | null } {
  let middlegame: number | null = null, endgame: number | null = null;
  positions.forEach((pos, i) => {
    let big = 0, homeW = 0, homeB = 0;
    pos.board.forEach((p, s) => {
      if (!p) return;
      if (p.t !== 'p' && p.t !== 'k') big++;
      if (s < 8 && p.c === 'w') homeW++;
      if (s > 55 && p.c === 'b') homeB++;
    });
    if (middlegame === null && (big <= 10 || homeW < 4 || homeB < 4)) middlegame = i;
    if (endgame === null && big <= 6) endgame = i;
  });
  if (endgame !== null && middlegame !== null && endgame <= middlegame) middlegame = null;
  return { middlegame, endgame };
}
export const phaseAt = (ply: number, middlegame: number | null, endgame: number | null): Phase =>
  endgame !== null && ply >= endgame ? 'endgame' : middlegame !== null && ply >= middlegame ? 'middlegame' : 'opening';

/** Accuracy -> strength, a rule of thumb read off rapid games; hence a wide range and the word "tahmin" next to it. */
const CURVE: [number, number][] = [[30, 200], [45, 400], [55, 650], [65, 950], [72, 1200], [78, 1450], [84, 1750], [89, 2050], [93, 2350], [96, 2600], [99, 2900]];
function onCurve(x: number): number {
  if (x <= CURVE[0]![0]) return CURVE[0]![1];
  for (let i = 1; i < CURVE.length; i++) {
    const [x0, y0] = CURVE[i - 1]!, [x1, y1] = CURVE[i]!;
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return CURVE.at(-1)![1];
}
export function strength(accuracy: number, losses: readonly number[], opponent?: number): SideReview['strength'] {
  if (losses.length < 8) return null;
  const own = onCurve(accuracy);
  const byLoss = clamp(2700 - 310 * mean(losses), 200, 2800);
  let guess = 0.7 * own + 0.3 * byLoss;
  // Whom you play says something about you too, just not much.
  if (opponent) guess = 0.8 * guess + 0.2 * opponent;
  const half = losses.length < 15 ? 200 : losses.length < 30 ? 150 : 100;
  const round = (x: number) => Math.round(clamp(x, 100, 3000) / 50) * 50;
  return { low: round(guess - half), high: round(guess + half) };
}

export function sideReview(plies: readonly PlyReview[], c: Color, first: Color, marks: { middlegame: number | null; endgame: number | null }, opponent?: number): SideReview {
  const own = plies.map((ply, i) => ({ ply, i })).filter(({ i }) => (i % 2 === 0) === (c === first));
  const accuracyOf = (picks: typeof own) => gameAccuracy(picks.map(({ ply }) => ply.accuracy));
  const counts: SideReview['counts'] = {};
  for (const { ply } of own) counts[ply.cls] = (counts[ply.cls] ?? 0) + 1;
  const phases: SideReview['phases'] = {};
  for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
    const picks = own.filter(({ i }) => phaseAt(i, marks.middlegame, marks.endgame) === phase);
    if (picks.length >= 2) phases[phase] = accuracyOf(picks);
  }
  const accuracy = accuracyOf(own);
  return { accuracy, strength: strength(accuracy, own.map(({ ply }) => ply.loss), opponent), counts, phases };
}
