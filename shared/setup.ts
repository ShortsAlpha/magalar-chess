import { cellAt, createBoard } from './board';
import { MODES } from './modes';
import { COOP } from './tuning';
import type { ArmyId, Board, BoardKind, BoardShape, CellId, ModeId, PieceType } from './types';

export interface Placement { type: PieceType; cell: CellId; forward: number }

/** Rows from the rim inwards. */
const ARM_ARMY = {
  full: ['RNBQKBNR', 'PPPPPPPP'],
  compact: ['RBQKNR', 'PPPPPP'],
};
/** Rows from the corner inwards; row d has 2d + 1 cells. */
const HEX_ARMY = {
  // Bishops and queens leap over a row diagonally, so they only start two rows behind the front. The king
  // needs a place that they do not reach on their first moves: a king amid the third row was mated in round 1.
  full: ['K', 'BQB', 'RNPNR', 'PPPPPPP'],
  compact: ['Q', 'NNR', 'KPPPP'],
};
/** Çaydanlık, from the pot outwards: the two middle files of the own arm, pawns outermost. */
const ARM_GUARD = ['QR', 'BN', 'PP'];
/** The same on hex: [ring, steps along the ring, piece], for every sector. */
const HEX_GUARD: [number, number, PieceType][] = [
  [2, 0, 'Q'], [2, 1, 'R'], [3, -1, 'B'], [3, 1, 'N'], [4, 0, 'P'], [4, 1, 'P'],
];

const KINDS: BoardKind[] = ['square', 'square', 'square', 'tri', 'cross', 'penta', 'hex'];
export const BOARD_NAMES: Record<BoardKind, string> = {
  square: 'Kare', tri: 'Üçgen', cross: 'Artı', penta: 'Beşgen', hex: 'Altıgen',
};

/** The board follows from how many play; there is nothing to choose. */
export function boardFor(mode: ModeId, seatCount: number): BoardShape {
  const kind = KINDS[seatCount]!;
  const { army } = MODES[mode];
  if (kind === 'hex') return { kind, size: army === 'full' ? 9 : 7, cut: 0 };
  if (army === 'special') return { kind, size: COOP.size, cut: 0 };
  if (kind === 'square') return { kind, size: 4, cut: 0 };
  return { kind, size: army === 'full' ? 7 : 6, cut: 3 };
}

export function boardOf({ kind, size, cut }: BoardShape): Board {
  return createBoard(kind, size, cut);
}

/** Side (hex: corner) of each seat. `dirAngle(kind, side)` is where it sits around the table. */
export function seatSides(kind: BoardKind, seatCount: number): number[] {
  return kind === 'square' ? [0, 2].slice(0, seatCount) : Array.from({ length: seatCount }, (_, seat) => seat);
}

export function armyPlacements(board: Board, army: ArmyId, side: number): Placement[] {
  if (board.kind === 'hex') return army === 'special' ? hexGuard(board, side) : hexArmy(board, HEX_ARMY[army], side);
  return army === 'special' ? armArmy(board, ARM_GUARD, side, true) : armArmy(board, ARM_ARMY[army], side, false);
}

const SIDES = { square: 4, tri: 3, cross: 4, penta: 5 };

/** `guard`: the rows start at the pot and look outwards. */
function armArmy(board: Board, rows: string[], side: number, guard: boolean): Placement[] {
  const { size, kind } = board;
  const sides = SIDES[kind as keyof typeof SIDES];
  return rows.flatMap((row, i) => {
    const depth = guard ? size - 3 - i : i;
    // On the square the kings face each other, as in ordinary chess.
    const pieces = kind === 'square' && side === 2 ? [...row].reverse() : [...row];
    return pieces.map((type, j): Placement => {
      const file = size - row.length / 2 + j;
      return {
        type: type as PieceType,
        cell: file < size ? cellAt(board, depth, file, side)! : cellAt(board, 2 * size - 1 - file, depth, (side + sides - 1) % sides)!,
        forward: guard ? side : (side + sides / 2) % sides,
      };
    });
  });
}

const HEX_EDGE = [[0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], [1, 0]] as const;

/** The cell reached from the centre by walking `[direction, steps]` legs. */
function walk(board: Board, legs: [dir: number, steps: number][]): CellId {
  let a = 0;
  let b = 0;
  for (const [dir, steps] of legs) {
    const [da, db] = HEX_EDGE[dir % 6]!;
    a += da * steps;
    b += db * steps;
  }
  return cellAt(board, a, b)!;
}

function hexArmy(board: Board, rows: string[], corner: number): Placement[] {
  // Row d is the arc at distance d from the corner: two straight runs that meet on the axis.
  return rows.flatMap((row, d) =>
    [...row].map((type, j) => ({
      type: type as PieceType,
      cell: walk(board, [
        [corner, board.size], [corner + 2, d], [corner + 4, Math.min(j, d)], [corner + 5, Math.max(0, j - d)],
      ]),
      forward: (corner + 3) % 6,
    })),
  );
}

function hexGuard(board: Board, corner: number): Placement[] {
  return HEX_GUARD.map(([ring, along, type]) => ({
    type,
    cell: walk(board, [[corner, ring], [along < 0 ? corner + 4 : corner + 2, Math.abs(along)]]),
    forward: corner,
  }));
}
