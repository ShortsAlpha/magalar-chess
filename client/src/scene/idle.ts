import { cellAt, createBoard } from '@shared';
import type { GameView, Owner, Piece, PieceType } from '@shared';

/** A game that never ends: the table behind login and lobby. Row format: owner, type, q, r. */
const PIECES: readonly [Owner, PieceType, number, number][] = [
  [0, 'K', 1, 5], [0, 'Q', -2, 3], [0, 'N', 1, 2], [0, 'P', 0, 4], [0, 'P', 2, 3], [0, 'R', -1, 6],
  [1, 'K', -5, 3], [1, 'B', -4, 0], [1, 'P', -3, 2], [1, 'P', -5, 1], [1, 'N', -2, 0],
  [2, 'K', -4, -2], [2, 'Q', -1, -2], [2, 'P', -3, -1], [2, 'R', -5, -1],
  [3, 'K', 1, -6], [3, 'N', 0, -3], [3, 'P', 2, -4], [3, 'B', -1, -5],
  [4, 'K', 5, -3], [4, 'Q', 3, -1], [4, 'P', 4, -4], [4, 'R', 6, -4],
  [5, 'K', 5, 1], [5, 'B', 3, 1], [5, 'P', 4, 0], [5, 'N', 4, 2],
  [-1, 'P', 1, -1], [-1, 'R', -1, 1],
];

export function idleView(): GameView {
  const board = createBoard('hex', 7);
  const pieces = PIECES.flatMap(([owner, type, a, b], i): Piece[] => {
    const cell = cellAt(board, a, b);
    if (cell === null) return [];
    return [{
      id: i + 1, type, owner, cell, home: cell, moved: true, forward: owner < 0 ? 0 : (owner + 3) % 6, hp: 1, shield: false, frozen: 0,
      readyAt: 0, flight: null, respawnAt: null,
    }];
  });
  return {
    config: { mode: 'meydan', board: 'hex', teams: 'ffa', turnMs: 20_000, seats: [] },
    board, holes: [], cracked: [], crackFallsAt: null, hill: [], potCells: [],
    seats: Array.from({ length: 6 }, (_, seat) => ({
      seat, name: '', playerId: null, bot: true, auto: false, team: seat, alive: true, eliminatedAt: null, score: 0, tileCount: 0, ready: false,
      angle: Math.PI / 2 + (seat * Math.PI) / 3, deadline: null,
    })),
    pieces, bombs: [], checks: [], phase: 'play', round: 1, turn: null, deadline: null, movesLeft: 0, tileUsed: false, movedThisTurn: [], hand: [], plans: [],
    wave: 0, waves: 0, potHp: 0, potMaxHp: 0, startedAt: 0, endsAt: null, result: null, recent: [],
  };
}
