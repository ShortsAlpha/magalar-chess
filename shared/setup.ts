import { cellAt, createBoard, distance } from './board';
import { MODES } from './modes';
import { COOP } from './tuning';
import type { ArmyId, Board, BoardKind, BoardShape, CellId, ModeId, PieceType } from './types';

export interface Placement { type: PieceType; cell: CellId; forward: number }

/** Every army is that of ordinary chess. Rows from the rim inwards. */
const ARM_ARMY = ['RNBQKBNR', 'PPPPPPPP'];
/**
 * Rows from the corner inwards; row d has 2d + 1 cells. Bishops and queens leap over a row diagonally, so they
 * only start two rows behind the front. The king needs a place that they do not reach on their first moves: a
 * king amid the third row was mated in round 1.
 */
const HEX_ARMY = ['K', 'BQB', 'RNPNR', 'PPPPPPP'];
/** Çaydanlık: the same without the king, from the pot outwards beginning at ring 2; dots stay empty. */
const ARM_GUARD = ['RQ.R', 'NB..BN', 'PPPPPPPP'];
/** The same on hex: [ring, steps along the ring, piece], for every sector. */
const HEX_GUARD: [number, number, PieceType][] = [
  [2, 0, 'Q'], [2, 1, 'R'], [3, -1, 'B'], [3, 0, 'R'], [3, 1, 'B'], [4, -1, 'N'], [4, 1, 'N'],
  [5, -2, 'P'], [5, -1, 'P'], [5, 0, 'P'], [5, 1, 'P'], [5, 2, 'P'], [6, -2, 'P'], [6, 0, 'P'], [6, 2, 'P'],
];

const KINDS: BoardKind[] = ['square', 'square', 'square', 'tri', 'cross', 'penta', 'hex'];
export const BOARD_NAMES: Record<BoardKind, string> = {
  square: 'Kare', tri: 'Üçgen', cross: 'Artı', penta: 'Beşgen', hex: 'Altıgen',
};

/** The board follows from how many play; there is nothing to choose. */
export function boardFor(mode: ModeId, seatCount: number): BoardShape {
  const kind = KINDS[seatCount]!;
  if (kind === 'hex') return { kind, size: 9, cut: 0 };
  if (MODES[mode].army === 'guard') return { kind, size: COOP.size, cut: 0 };
  return kind === 'square' ? { kind, size: 4, cut: 0 } : { kind, size: 7, cut: 3 };
}

export function boardOf({ kind, size, cut }: BoardShape): Board {
  return createBoard(kind, size, cut);
}

/** Side (hex: corner) of each seat. `dirAngle(kind, side)` is where it sits around the table. */
export function seatSides(kind: BoardKind, seatCount: number): number[] {
  return kind === 'square' ? [0, 2].slice(0, seatCount) : Array.from({ length: seatCount }, (_, seat) => seat);
}

export function armyPlacements(board: Board, army: ArmyId, side: number): Placement[] {
  const guard = army === 'guard';
  if (board.kind === 'hex') return guard ? hexGuard(board, side) : hexArmy(board, HEX_ARMY, side);
  return armArmy(board, guard ? ARM_GUARD : ARM_ARMY, side, guard);
}

/** How far a cell is from a side of the board that somebody may sit at, on the hexagon from a corner; Infinity for sides it does not touch. */
function fromSide(board: Board, cell: CellId, side: number): number {
  const { a, b, sector } = board.cells[cell]!;
  if (board.kind === 'hex') return distance(board, cell, walk(board, [[side, board.size]]));
  const sides = SIDES[board.kind];
  if (side === sector) return a;
  if (side === (sector + 1) % sides) return b;
  // Opposite sides exist only where there are four.
  if (sides !== 4) return Infinity;
  return 2 * board.size - 1 - (side === (sector + 2) % 4 ? a : b);
}

const halves = new WeakMap<Board, Map<string, CellId[]>>();
/** The cells that are nearer to this seat's side than to that of anybody else; ties belong to nobody. */
export function ownHalf(board: Board, seatCount: number, seat: number): readonly CellId[] {
  let known = halves.get(board);
  if (!known) halves.set(board, (known = new Map()));
  const name = `${seatCount} ${seat}`;
  let cells = known.get(name);
  if (!cells) {
    const sides = seatSides(board.kind, seatCount);
    cells = board.cells.map((x) => x.id).filter((c) => {
      const mine = fromSide(board, c, sides[seat]!);
      return sides.every((side, x) => x === seat || fromSide(board, c, side) > mine);
    });
    known.set(name, cells);
  }
  return cells;
}
/** The row everything starts from; no pawn may stand there. */
export const onBackRow = (board: Board, seatCount: number, seat: number, cell: CellId): boolean =>
  fromSide(board, cell, seatSides(board.kind, seatCount)[seat]!) === 0;

const SIDES = { square: 4, tri: 3, cross: 4, penta: 5 };

/** `guard`: the rows start at the pot and look outwards. */
function armArmy(board: Board, rows: string[], side: number, guard: boolean): Placement[] {
  const { size, kind } = board;
  const sides = SIDES[kind as keyof typeof SIDES];
  return rows.flatMap((row, i) => {
    const depth = guard ? size - 3 - i : i;
    // On the square the kings face each other, as in ordinary chess.
    const pieces = kind === 'square' && side === 2 ? [...row].reverse() : [...row];
    return pieces.flatMap((type, j): Placement[] => {
      if (type === '.') return [];
      const file = size - row.length / 2 + j;
      return [{
        type: type as PieceType,
        cell: file < size ? cellAt(board, depth, file, side)! : cellAt(board, 2 * size - 1 - file, depth, (side + sides - 1) % sides)!,
        forward: guard ? side : (side + sides / 2) % sides,
      }];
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
