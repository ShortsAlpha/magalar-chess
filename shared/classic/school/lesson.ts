import { at, Pos, sq, uciOf } from '../pos';
import type { BoardArrow, BoardMark, Color, Square, Uci } from '../types';
import type { Theme } from './puzzle';

/**
 * The lessons of Öğretmen Perihan (docs/SCHOOL.md sections 2.2 and 5). Texts are what she says, at most 240 characters,
 * and may hold a move as [[Nxe5]] like the review coach. tests/classic-lessons.test.ts proves every step.
 */

export interface Lesson {
  id: string;
  title: string;
  /** "Bu dersten sonra …" in one sentence. */
  goal: string;
  steps: Step[];
  /** What to look for in one's own games. */
  take: string;
}

/**
 * What a `move` step asks for when that is not simply the best move. `good` then holds exactly the moves that do it,
 * and a move that is just as strong but does something else is wrong here.
 * check: gives check. safeCheck: gives check and the piece cannot be taken. castle. escape: any way out of check.
 * centre: a pawn goes to one of the four middle squares. develop: a knight or bishop leaves its first square, not to the edge
 * and not where it is lost. capture: takes something. promote. mate: mates at once. { mate: n }: mates in n moves at most, whatever the answer.
 */
export type Rule = 'check' | 'safeCheck' | 'castle' | 'centre' | 'develop' | 'escape' | 'capture' | 'promote' | 'mate' | { mate: number };

type Shown = {
  fen: string;
  text: string;
  /** Seen from; the side to move when absent. */
  side?: Color;
  arrows?: BoardArrow[];
  marks?: BoardMark[];
};
export type TellStep = Shown & {
  t: 'tell';
  /** Played on the board while she talks. */
  line?: Uci[];
};
export type MoveStep = Shown & {
  t: 'move';
  /** Every accepted move with her answer. Promotions name the piece; a rook that mates as well as the queen needs its own entry. */
  good: Record<Uci, string>;
  /** Wrong moves she has foreseen. */
  bad?: Record<Uci, string>;
  /** The answer to every other wrong move. */
  otherwise: string;
  hint: string;
  /** What follows by itself after the first move of `good`. */
  then?: Uci[];
  /** By wrong move out of `bad`: what the other side plays now. Shown on the board before the move is taken back. */
  punish?: Record<Uci, Uci[]>;
  rule?: Rule;
};
/** One piece picks up all marked squares, the other side does not move. Its possible moves come from `collectMoves`. */
export type CollectStep = Shown & {
  t: 'collect';
  from: Square;
  targets: Square[];
  /** Fewest moves. */
  best: number;
  /** Squares the other side attacks are forbidden; what she says when the piece goes there and has to come back. */
  caught?: string;
};
export type ChooseStep = Shown & {
  t: 'choose';
  options: {
    text: string;
    right?: true;
    why: string;
    /** The move this option talks about, to be drawn as an arrow once answered. The test asks the engine about it. */
    move?: Uci;
  }[];
};
export type PuzzleStep = {
  t: 'puzzles';
  text: string;
  themes: Theme[];
  /** Elo, not Lichess rating. */
  from: number;
  to: number;
  count: number;
};
/**
 * Play it out against the engine. `mate`: I mate. `win`: I mate, or a pawn of mine becomes a queen that is not taken at once,
 * or after the last move my winning chance is at least FINISH.win. `draw`: the game is drawn, or after the last move my
 * winning chance is still at least FINISH.draw.
 */
export type FinishStep = Shown & {
  t: 'finish';
  side: Color;
  goal: 'mate' | 'win' | 'draw';
  /** At most so many moves of mine. */
  moves: number;
  hint: string;
};
export type Step = TellStep | MoveStep | CollectStep | ChooseStep | PuzzleStep | FinishStep;
export const FINISH = { win: 90, draw: 35 } as const;

/** What she says to a move. Her sentence about a new queen is never used for another piece on the same square. */
export function answerTo(step: MoveStep, move: Uci): { ok: boolean; text: string } {
  const good = step.good[move], bad = step.bad?.[move], queen = move.length === 5 ? `${move.slice(0, 4)}q` : '';
  if (good !== undefined) return { ok: true, text: good };
  if (bad !== undefined) return { ok: false, text: bad };
  if (step.good[queen] !== undefined) return { ok: false, text: 'Doğru kare, ama başka taş seçtin. Burada vezir ol.' };
  if (step.bad?.[queen] !== undefined) return { ok: false, text: 'Taşı değiştirmek yetmiyor, sorun o karede. Oraya kim bakıyor?' };
  return { ok: false, text: step.otherwise };
}

/**
 * Where the collecting piece can go now, with the board after each move (the same side is to move again).
 * `caught`: the other side attacks that square; only matters where the step has a text for it.
 */
export function collectMoves(fen: string, from: Square): { to: Square; uci: Uci; fen: string; caught: boolean }[] {
  const pos = Pos.from(fen);
  return pos.movesFrom(at(from)).flatMap((m) => {
    if (m.captured?.t === 'k' || (m.promo && m.promo !== 'q')) return [];
    const next = pos.play(m), caught = next.attackers(m.to, next.turn).length > 0;
    return [{ to: sq(m.to), uci: uciOf(m), fen: next.pass().fen(), caught }];
  });
}

/** One file per class, loaded when needed. */
export async function lessonsOf(grade: number): Promise<Lesson[]> {
  const file = await import(`./lessons/s${grade}.ts`) as { lessons: Lesson[] };
  return file.lessons;
}
