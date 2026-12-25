import { chanceFor } from '@shared/classic/maths';
import { at, Pos } from '@shared/classic/pos';
import { gameStatus } from '@shared/classic/rules';
import { FINISH, type FinishStep } from '@shared/classic/school/lesson';
import type { EngineLine, Uci } from '@shared/classic/types';

/** How a position played out against the engine is judged. No browser here, see school.test.ts. */

export type Ending = { ok: boolean; why: 'mate' | 'queen' | 'held' | 'drawn' | 'won' | 'stalemate' | 'draw' | 'mated' | 'late' };

type Task = Pick<FinishStep, 'fen' | 'side' | 'goal' | 'moves'>;
/** My own moves so far. */
export const myMoves = (step: Task, moves: readonly Uci[]): number => moves.filter((_, i) => (i % 2 === 0) === (Pos.from(step.fen).turn === step.side)).length;

/** What the board alone decides after the last of `moves`; null: play on. */
export function onBoard(step: Task, moves: readonly Uci[]): Ending | null {
  if (!moves.length) return null;
  const { result, reason } = gameStatus(step.fen, [...moves]);
  if (reason === 'mate') return (result === '1-0') === (step.side === 'w') ? { ok: true, why: 'mate' } : { ok: false, why: 'mated' };
  if (reason) return step.goal === 'draw' ? { ok: true, why: 'drawn' } : { ok: false, why: reason === 'stalemate' ? 'stalemate' : 'draw' };
  return step.goal === 'win' && queened(step, moves) ? { ok: true, why: 'queen' } : null;
}
/** I made a queen, the other side has answered, and she is still there. */
function queened(step: Task, moves: readonly Uci[]): boolean {
  let pos = Pos.from(step.fen);
  let queen: number | null = null;
  for (const uci of moves) {
    const move = pos.move(uci);
    if (!move) return false;
    if (move.piece.c === step.side) queen = move.promo === 'q' ? at(uci.slice(2, 4)) : null;
    pos = pos.play(move);
  }
  return queen !== null && pos.turn === step.side && pos.board[queen]?.t === 'q' && pos.board[queen]?.c === step.side;
}

/** After the last move allowed: `line` is what the engine thinks of the position then. */
export function atTheEnd(step: Task, line: EngineLine | undefined): Ending {
  const mine = line ? chanceFor(line.score, step.side) : 0;
  if (step.goal === 'win' && mine >= FINISH.win) return { ok: true, why: 'won' };
  if (step.goal === 'draw' && mine >= FINISH.draw) return { ok: true, why: 'held' };
  return { ok: false, why: 'late' };
}
