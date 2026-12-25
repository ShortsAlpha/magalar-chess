import { collectMoves, type CollectStep } from '@shared/classic/school/lesson';
import type { Square } from '@shared/classic/types';

/** One piece on its round over the marked squares. */
export interface Round { fen: string; at: Square; /** Still to be picked up. */ left: Square[]; count: number; last: { from: Square; to: Square } | null }
export const newRound = (step: Pick<CollectStep, 'fen' | 'from' | 'targets'>): Round => ({ fen: step.fen, at: step.from, left: step.targets.filter((s) => s !== step.from), count: 0, last: null });
export const ways = (r: Round): Map<Square, Square[]> => { const to = r.left.length ? collectMoves(r.fen, r.at).map((m) => m.to) : []; return new Map(to.length ? [[r.at, to]] : []); };
/** null when the piece cannot go there. `burnt`: it has stepped into fire, which matters only where the lesson says so. */
export function goOn(r: Round, to: Square): { round: Round; burnt: boolean } | null {
  const m = r.left.length ? collectMoves(r.fen, r.at).find((x) => x.to === to) : undefined;
  return m ? { round: { fen: m.fen, at: to, left: r.left.filter((s) => s !== to), count: r.count + 1, last: { from: r.at, to } }, burnt: m.caught } : null;
}
