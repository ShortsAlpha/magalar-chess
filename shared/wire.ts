import { createBoard } from './board';
import type { Board, GameView, WireView } from './types';

const boards = new Map<string, Board>();

/** Drops what the client can rebuild on its own. */
export function deflateView(view: GameView): WireView {
  const { kind, size, cut } = view.board;
  return { ...view, board: { kind, size, cut } };
}

/** Rebuilds the full view. The same shape always gives the same Board object. */
export function inflateView(wire: WireView): GameView {
  const { kind, size, cut } = wire.board;
  const name = `${kind} ${size} ${cut}`;
  let board = boards.get(name);
  if (!board) boards.set(name, (board = createBoard(kind, size, cut)));
  return { ...wire, board };
}
