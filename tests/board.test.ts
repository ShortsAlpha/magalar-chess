import { describe, expect, it } from 'vitest';
import {
  attackersOf, bishopLines, boardFor, boardOf, boardOutline, cellAt, cellPolygon, cellToWorld, createBoard, dirAngle, dirCount,
  distance, kingCells, knightCells, legalMoves, MODES, neighbours, pastMiddle, pawnCells, rookLines, squareAt,
  type Board, type CellId, type ModeId,
} from '@shared';
import { sampleView } from '@shared/fixtures';

const boards: [string, Board, number][] = [
  ['square', createBoard('square', 4), 64],
  ['full triangle', createBoard('tri', 7, 3), 120],
  ['full cross', createBoard('cross', 7, 3), 160],
  ['full pentagon', createBoard('penta', 7, 3), 200],
  ['full hexagon', createBoard('hex', 9), 271],
  ['small triangle', createBoard('tri', 6, 3), 81],
  ['whole square', createBoard('square', 7), 196],
  ['whole triangle', createBoard('tri', 7), 147],
  ['whole pentagon', createBoard('penta', 7), 245],
];
const sorted = (list: readonly CellId[]) => [...list].sort((a, b) => a - b);
const flat = (lines: readonly (readonly CellId[])[]) => sorted([...new Set(lines.flat())]);
const area = (points: { x: number; z: number }[]) =>
  points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length]!;
    return sum + (p.x * q.z - q.x * p.z) / 2;
  }, 0);

describe.each(boards)('%s', (_name, board, count) => {
  const ids = board.cells.map((c) => c.id);
  const reaches: [string, (c: CellId) => readonly CellId[]][] = [
    ['rook', (c) => flat(rookLines(board, c))],
    ['bishop', (c) => flat(bishopLines(board, c))],
    ['knight', (c) => knightCells(board, c)],
    ['king', (c) => kingCells(board, c)],
    ['edge', (c) => neighbours(board, c)],
  ];

  it(`has ${count} cells whose id is their index`, () => {
    expect(ids).toHaveLength(count);
    expect(board.cells.every((c, i) => c.id === i)).toBe(true);
  });

  it('can be walked backwards by every piece', () => {
    for (const [name, reach] of reaches) {
      const all = ids.map((c) => new Set(reach(c)));
      for (const a of ids) {
        expect(all[a]!.has(a), `${name} ${a}`).toBe(false);
        for (const b of all[a]!) expect(all[b]!.has(a), `${name} ${a} ${b}`).toBe(true);
      }
    }
    for (const a of ids) for (const b of ids) expect(distance(board, a, b)).toBe(distance(board, b, a));
  });

  it('looks the same from every seat', () => {
    const n = dirCount(board.kind);
    const turn = (c: CellId): CellId => {
      const { a, b, sector } = board.cells[c]!;
      return board.kind === 'hex' ? cellAt(board, -b, a + b)! : cellAt(board, a, b, (sector + 1) % n)!;
    };
    const angle = (2 * Math.PI) / n;
    for (const c of ids) {
      const { x, z } = cellToWorld(board, c);
      const there = cellToWorld(board, turn(c));
      expect(there.x).toBeCloseTo(x * Math.cos(angle) - z * Math.sin(angle));
      expect(there.z).toBeCloseTo(x * Math.sin(angle) + z * Math.cos(angle));
      for (const [name, reach] of reaches) expect(sorted(reach(turn(c))), name).toEqual(sorted(reach(c).map(turn)));
      for (let side = 0; side < n; side++) {
        const [own, next] = [pawnCells(board, c, side + n / 2), pawnCells(board, turn(c), side + 1 + n / 2)];
        expect(next.ahead).toBe(own.ahead === null ? null : turn(own.ahead));
        expect(sorted(next.takes)).toEqual(sorted(own.takes.map(turn)));
      }
    }
  });

  it('is drawn without gaps or overlaps', () => {
    const total = ids.reduce((sum, c) => sum + area(cellPolygon(board, c)), 0);
    expect(ids.every((c) => area(cellPolygon(board, c)) > 0)).toBe(true);
    expect(area(boardOutline(board))).toBeCloseTo(total);
    for (const c of ids) {
      const corner = (p: { x: number; z: number }) => `${p.x.toFixed(3)} ${p.z.toFixed(3)}`.replaceAll('-0.000', '0.000');
      const mine = new Set(cellPolygon(board, c).map(corner));
      const shared = (o: CellId) => cellPolygon(board, o).filter((p) => mine.has(corner(p))).length;
      expect(neighbours(board, c).every((o) => shared(o) === 2)).toBe(true);
      expect(neighbours(board, c)).toHaveLength(ids.filter((o) => o !== c && shared(o) === 2).length);
      if (board.kind !== 'hex') {
        const across = kingCells(board, c).filter((o) => !neighbours(board, c).includes(o));
        expect(across.every((o) => shared(o) === 1)).toBe(true);
      }
    }
  });
});

describe('square and cross', () => {
  /** Ordinary chess by file and rank, written without the tables. */
  it.each([['square', 8, 0], ['cross', 14, 3], ['cross', 12, 3]] as const)('%s %i moves like ordinary chess', (kind, n, cut) => {
    const board = createBoard(kind, n / 2, cut);
    const on = (f: number, r: number) =>
      f >= 0 && r >= 0 && f < n && r < n && !((f < cut || f >= n - cut) && (r < cut || r >= n - cut));
    const straight = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const oblique = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    const slide = (f: number, r: number, steps: number[][]) =>
      steps.flatMap(([df, dr]) => {
        const out: CellId[] = [];
        for (let i = 1; on(f + i * df!, r + i * dr!); i++) out.push(squareAt(board, f + i * df!, r + i * dr!)!);
        return out;
      });
    const jump = (f: number, r: number, steps: number[][]) =>
      steps.filter(([df, dr]) => on(f + df!, r + dr!)).map(([df, dr]) => squareAt(board, f + df!, r + dr!)!);
    const leaps = [1, -1].flatMap((x) => [1, -1].flatMap((y) => [[x, 2 * y], [2 * x, y]]));
    let cells = 0;
    for (let f = 0; f < n; f++) {
      for (let r = 0; r < n; r++) {
        const c = squareAt(board, f, r);
        expect(c !== null).toBe(on(f, r));
        if (c === null) continue;
        cells++;
        const { x, z } = cellToWorld(board, c);
        expect([x, z]).toEqual([expect.closeTo(f - (n - 1) / 2), expect.closeTo((n - 1) / 2 - r)]);
        expect(flat(rookLines(board, c))).toEqual(sorted(slide(f, r, straight)));
        expect(flat(bishopLines(board, c))).toEqual(sorted(slide(f, r, oblique)));
        expect(sorted(knightCells(board, c))).toEqual(sorted(jump(f, r, leaps)));
        expect(sorted(kingCells(board, c))).toEqual(sorted(jump(f, r, [...straight, ...oblique])));
        expect(pawnCells(board, c, 2).ahead).toBe(on(f, r + 1) ? squareAt(board, f, r + 1) : null);
        expect(sorted(pawnCells(board, c, 2).takes)).toEqual(sorted(jump(f, r, [[-1, 1], [1, 1]])));
        expect(pawnCells(board, c, 3).ahead).toBe(on(f + 1, r) ? squareAt(board, f + 1, r) : null);
        expect(pastMiddle(board, c, 2)).toBe(kind === 'square' ? r === 7 : r >= n / 2);
        expect(board.cells[c]!.shade).toBe((f + r) % 2);
        expect(board.cells[c]!.ring).toBe(Math.floor(Math.max(Math.abs(f - (n - 1) / 2), Math.abs(r - (n - 1) / 2))));
      }
    }
    expect(cells).toBe(board.cells.length);
  });
});

describe('lines on odd boards', () => {
  const tri = createBoard('tri', 7, 3);
  const penta = createBoard('penta', 7, 3);
  /** [sector, distance from side `sector`, distance from side `sector + 1`] */
  const cells = (board: Board, list: number[][]) => list.map(([s, a, b]) => cellAt(board, a!, b!, s)!);
  const starts = (lines: readonly (readonly CellId[])[], line: CellId[]) =>
    lines.some((x) => JSON.stringify(x) === JSON.stringify(line));

  it('run straight across a seam', () => {
    for (const [board, n] of [[tri, 3], [penta, 5]] as const) {
      const from = cellAt(board, 4, 5, 0)!;
      // Up the file: out of arm 0 into sector 1, then on towards side 2.
      expect(starts(rookLines(board, from), cells(board, [[0, 5, 5], [0, 6, 5], [1, 5, 6], [1, 5, 5], [1, 5, 4], [1, 5, 3], [1, 5, 2], [1, 5, 1], [1, 5, 0]]))).toBe(true);
      // Along the rank: into the last sector, then on to its far side.
      expect(starts(rookLines(board, from), cells(board, [[0, 4, 6], [n - 1, 6, 4], [n - 1, 5, 4], [n - 1, 4, 4], [n - 1, 3, 4], [n - 1, 2, 4], [n - 1, 1, 4], [n - 1, 0, 4]]))).toBe(true);
    }
  });

  it('carry a diagonal beside the centre over two seams', () => {
    // From (4, 5) in sector 0: over the seam to the centre cell next door, over the next seam, and out along that sector.
    for (const [board, n] of [[tri, 3], [penta, 5]] as const) {
      const [s, t] = [n - 1, n - 2];
      expect(starts(bishopLines(board, cellAt(board, 4, 5, 0)!), cells(board, [[0, 5, 6], [s, 6, 6], [t, 6, 5], [t, 5, 4], [t, 4, 3], [t, 3, 2]]))).toBe(true);
    }
  });

  it('end at the centre of the triangle and split at that of the pentagon', () => {
    const inTri = cellAt(tri, 5, 5, 0)!;
    expect(starts(bishopLines(tri, inTri), cells(tri, [[0, 6, 6]]))).toBe(true);
    const inPenta = cellAt(penta, 5, 5, 0)!;
    for (const s of [2, 3]) {
      expect(starts(bishopLines(penta, inPenta), cells(penta, [[0, 6, 6], [s, 6, 6], [s, 5, 5], [s, 4, 4], [s, 3, 3]]))).toBe(true);
    }
    expect(bishopLines(penta, inPenta)).toHaveLength(5);
    // The centre cells touch: along an edge next door, across the point otherwise.
    expect(sorted(kingCells(penta, cellAt(penta, 6, 6, 0)!))).toEqual(expect.arrayContaining(cells(penta, [[1, 6, 6], [2, 6, 6], [3, 6, 6], [4, 6, 6]])));
    expect(kingCells(tri, cellAt(tri, 6, 6, 0)!)).toHaveLength(7);
    expect(kingCells(penta, cellAt(penta, 6, 6, 0)!)).toHaveLength(9);
  });
});

const starts = (Object.keys(MODES) as ModeId[]).flatMap((mode) =>
  [1, 2, 3, 4, 5, 6].filter((n) => n >= MODES[mode].minSeats).map((n) => ({ mode, n })),
);

it('gives every number of players a shape of its own', () => {
  expect([1, 2, 3, 4, 5, 6].map((n) => boardFor('taht', n).kind)).toEqual(['square', 'square', 'tri', 'cross', 'penta', 'hex']);
  expect([3, 4, 5].map((n) => boardOf(boardFor('meydan', n)).cells.length)).toEqual([120, 160, 200]);
  expect(MODES.meydan.minSeats).toBe(3);
});

describe.each(starts)('start of $mode with $n', ({ mode, n }) => {
  const v = sampleView(mode, n);
  const army = (seat: number) => v.pieces.filter((p) => p.owner === seat);

  it('puts every piece on its own cell, in front of its seat', () => {
    const cells = v.pieces.map((p) => p.cell);
    expect(cells.every((c) => typeof c === 'number' && !v.potCells.includes(c))).toBe(true);
    expect(new Set(cells).size).toBe(cells.length);
    for (const { seat, angle } of v.seats) {
      const own = army(seat).map((p) => cellToWorld(v.board, p.cell!));
      const middle = Math.atan2(own.reduce((s, p) => s + p.z, 0), own.reduce((s, p) => s + p.x, 0));
      expect(Math.cos(middle - angle)).toBeGreaterThan(0.97);
      for (const p of army(seat)) {
        const facing = Math.cos(dirAngle(v.board.kind, p.forward) - angle);
        expect(facing).toBeCloseTo(mode === 'caydanlik' ? 1 : -1);
      }
    }
  });

  it('walks every pawn to its promotion', () => {
    for (const p of v.pieces.filter((x) => x.type === 'P' && x.owner >= 0)) {
      const { ring } = v.board.cells[p.cell!]!;
      let cell = p.cell!;
      let steps = 0;
      const done = () => (mode === 'caydanlik' ? pawnCells(v.board, cell, p.forward).ahead === null : pastMiddle(v.board, cell, p.forward));
      while (!done()) {
        cell = pawnCells(v.board, cell, p.forward).ahead!;
        steps++;
      }
      if (mode === 'caydanlik') expect(v.board.cells[cell]!.ring).toBeGreaterThan(ring);
      else if (v.board.kind !== 'hex') expect(steps).toBe(v.board.kind === 'square' ? 6 : v.board.size - 1);
    }
  });

  it('gives everyone the army of ordinary chess', () => {
    const counts = { K: mode === 'caydanlik' ? 0 : 1, Q: 1, R: 2, B: 2, N: 2, P: 8 };
    for (const { seat } of v.seats) {
      const own = army(seat);
      expect(own).toHaveLength(mode === 'caydanlik' ? 15 : 16);
      for (const [type, count] of Object.entries(counts)) expect(own.filter((p) => p.type === type), type).toHaveLength(count);
    }
  });

  it('lets everyone move but nobody capture', () => {
    if (mode === 'caydanlik') return; // the first wave is already on the rim, in reach of the players
    const occupied = new Set(v.pieces.map((p) => p.cell));
    for (const { seat } of v.seats) {
      const moves = army(seat).flatMap((p) => legalMoves(v, p.id, 0));
      expect(moves.length).toBeGreaterThan(5);
      expect(moves.filter((c) => occupied.has(c))).toEqual([]);
    }
    for (const p of v.pieces) expect(attackersOf(v, p.cell!, p.owner)).toEqual([]);
  });
});
