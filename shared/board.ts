import type { Board, BoardKind, Cell, CellId } from './types';

/**
 * Square, triangle, cross and pentagon are one construction, the arm board: a regular N-gon with one
 * player per side, cut into N kites (centre, middle of side s, corner, middle of side s + 1). Kite,
 * or sector, s is divided into size × size cells; `a` counts from side s, `b` from side s + 1, and
 * `cut` × `cut` cells are missing at the corner. The hexagon is made of hex cells in axial coordinates.
 *
 * Sides (corners on hex) are numbered clockwise as seen from above; side 0 is at +z.
 */
export type Point = { x: number; z: number };

/** Local directions in a sector: 0 towards side s, 1 towards side s + 1, 2 and 3 away from them. */
type Step = { cell: number; turn: number };
const HEX_EDGE: readonly (readonly [number, number])[] = [[0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], [1, 0]];
const HALF_SQRT3 = Math.sqrt(3) / 2;
const SIDES: Record<BoardKind, number> = { square: 4, tri: 3, cross: 4, penta: 5, hex: 6 };

/** Everything derived from a board's shape, as plain lists of cells. Lines are filled in when first asked for. */
interface Geometry {
  edge: CellId[][];
  /** King steps: edge neighbours and the cells across a corner. */
  king: CellId[][];
  knight: CellId[][];
  rook: CellId[][][];
  bishop: CellId[][][];
  rookLines: (cell: CellId) => CellId[][];
  bishopLines: (cell: CellId) => CellId[][];
  /** Steps from a cell to every other one. */
  far: Uint8Array[];
  farFrom: (cell: CellId) => Uint8Array;
  pawn: Map<number, { ahead: CellId | null; takes: CellId[] }>;
  pawnFrom: (cell: CellId, forward: number) => { ahead: CellId | null; takes: CellId[] };
  index: Map<number, CellId>;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;
const key = (a: number, b: number, sector: number) => (sector * 64 + a + 32) * 64 + b + 32;
const unique = (list: CellId[], but: CellId) => [...new Set(list)].filter((c) => c !== but);

/** How many sides (hex: corners) the board has, i.e. how many players fit around it. */
export function dirCount(kind: BoardKind): number {
  return SIDES[kind];
}

/**
 * Angle around the table of a side or of a piece's `forward`: x = cos, z = sin, growing clockwise from
 * above. A piece facing away from side s has `forward` s + N / 2, which is a half number when N is odd.
 */
export function dirAngle(kind: BoardKind, dir: number): number {
  return Math.PI / 2 + (dir * 2 * Math.PI) / SIDES[kind];
}

/** Deterministic: the same kind, size and cut always give the same cells and ids. */
export function createBoard(kind: BoardKind, size: number, cut = 0): Board {
  const cells: Cell[] = [];
  if (kind === 'hex') {
    for (let r = -size; r <= size; r++) {
      for (let q = Math.max(-size, -size - r); q <= Math.min(size, size - r); q++) {
        const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
        cells.push({ id: cells.length, sector: 0, a: q, b: r, shade: mod(q - r, 3) as 0 | 1 | 2, ring });
      }
    }
  } else {
    const sides = SIDES[kind];
    for (let sector = 0; sector < sides; sector++) {
      for (let a = 0; a < size; a++) {
        for (let b = 0; b < size; b++) {
          if (a < cut && b < cut) continue;
          // Shades alternate everywhere when N is even. When it is odd they cannot, so they mirror at every seam.
          const shade = ((a + b + (sides % 2 ? 0 : sector)) % 2) as 0 | 1;
          cells.push({ id: cells.length, sector, a, b, shade, ring: size - 1 - Math.min(a, b) });
        }
      }
    }
  }
  return { kind, size, cut, cells };
}

/** The outermost ring; ring 0 is the centre. */
export function outerRing(board: Board): number {
  return board.kind === 'hex' ? board.size : board.size - 1;
}

const cache = new Map<string, Geometry>();
/** The board asked about last, which is nearly always the one asked about next. */
let recent: { board: Board; geo: Geometry } | null = null;

function geometry(board: Board): Geometry {
  if (recent?.board === board) return recent.geo;
  const name = `${board.kind} ${board.size} ${board.cut}`;
  let geo = cache.get(name);
  if (!geo) cache.set(name, (geo = board.kind === 'hex' ? hexGeometry(board) : armGeometry(board)));
  recent = { board, geo };
  return geo;
}

function armGeometry(board: Board): Geometry {
  const n = SIDES[board.kind];
  const k = board.size;
  // The lattice has every cell, also the ones cut away; `ids` leads from it to the board.
  const at = (sector: number, a: number, b: number) => (mod(sector, n) * k + a) * k + b;
  const total = n * k * k;
  const ids = new Array<number>(total).fill(-1);
  const places: number[] = [];
  const index = new Map<number, CellId>();
  for (const c of board.cells) {
    ids[at(c.sector, c.a, c.b)] = c.id;
    places.push(at(c.sector, c.a, c.b));
    index.set(key(c.a, c.b, c.sector), c.id);
  }
  const real = (list: number[]) => list.map((c) => ids[c]!).filter((c) => c >= 0);

  /** One step through an edge. Going on straight means heading `dir + turn`, because the next sector counts from other sides. */
  const step = (cell: number, dir: number): Step | null => {
    const b = cell % k;
    const a = Math.floor(cell / k) % k;
    const sector = Math.floor(cell / (k * k));
    switch (mod(dir, 4)) {
      case 0: return a > 0 ? { cell: cell - k, turn: 0 } : null;
      case 1: return b > 0 ? { cell: cell - 1, turn: 0 } : null;
      case 2: return a < k - 1 ? { cell: cell + k, turn: 0 } : { cell: at(sector + 1, b, k - 1), turn: -1 };
      default: return b < k - 1 ? { cell: cell + 1, turn: 0 } : { cell: at(sector - 1, k - 1, a), turn: 1 };
    }
  };
  const isCentre = (cell: number) => cell % (k * k) === k * k - 1;
  /** One step across the corner between edges `q` and `q + 1`. Around the centre point there may be none or two. */
  const cross = (cell: number, q: number): Step[] => {
    q = mod(q, 4);
    if (isCentre(cell) && q === 2) {
      const sector = Math.floor(cell / (k * k));
      const over = n === 3 ? [] : n === 4 ? [2] : [2, 3];
      return over.map((d) => ({ cell: at(sector + d, k - 1, k - 1), turn: -2 }));
    }
    for (const [first, then] of [[q, q + 1], [q + 1, q]] as const) {
      const one = step(cell, first);
      const two = one && step(one.cell, then + one.turn);
      if (two) return [{ cell: two.cell, turn: one.turn + two.turn }];
    }
    return [];
  };

  const rookLine = (cell: number, dir: number): CellId[] => {
    const line: CellId[] = [];
    for (let s = step(cell, dir); s && ids[s.cell]! >= 0; s = step(s.cell, dir)) {
      line.push(ids[s.cell]!);
      dir += s.turn;
    }
    return line;
  };
  /** Where the line splits, both ways are returned as lines of their own, with the common part in each. */
  const bishopLine = (cell: number, q: number): CellId[][] => {
    const line: CellId[] = [];
    for (;;) {
      const next = cross(cell, q).filter((s) => ids[s.cell]! >= 0);
      if (next.length === 2) return next.flatMap((s) => {
        const rest = bishopLine(s.cell, q + s.turn);
        return (rest.length ? rest : [[]]).map((tail) => [...line, ids[s.cell]!, ...tail]);
      });
      if (!next.length) return line.length ? [line] : [];
      line.push(ids[next[0]!.cell]!);
      q += next[0]!.turn;
      cell = next[0]!.cell;
    }
  };

  const dirs = [0, 1, 2, 3];
  const kingSteps = (cell: number) => dirs.flatMap((d) => [step(cell, d), ...cross(cell, d)].flatMap((s) => (s ? [s.cell] : [])));
  const leaps = (cell: number) => dirs.flatMap((d) => {
    const one = step(cell, d);
    if (!one) return [];
    const out: number[] = [];
    const two = step(one.cell, d + one.turn);
    for (const side of [-1, 1]) {
      const long = two && step(two.cell, d + one.turn + two.turn + side);
      if (long) out.push(long.cell);
      const bent = step(one.cell, d + one.turn + side);
      const wide = bent && step(bent.cell, d + one.turn + side + bent.turn);
      if (wide) out.push(wide.cell);
    }
    return out;
  });

  /** The local direction in which a pawn with this `forward` walks on. */
  const heading = (sector: number, forward: number): number => {
    if (n % 2 && Number.isInteger(forward)) return mod(sector - forward, n) === 0 ? 0 : 1; // outwards, to side `forward`
    const from = mod(sector - (forward - n / 2), n);
    return from === 0 ? 2 : from === n - 1 ? 3 : from === 1 ? 1 : 0;
  };

  const geo: Geometry = {
    edge: places.map((c, id) => unique(real(dirs.flatMap((d) => step(c, d)?.cell ?? [])), id)),
    king: places.map((c, id) => unique(real(kingSteps(c)), id)),
    knight: places.map((c, id) => unique(real(leaps(c)), id)),
    rook: [], bishop: [], far: [], pawn: new Map(), index,
    rookLines: (id) => dirs.map((d) => rookLine(places[id]!, d)).filter((x) => x.length),
    bishopLines: (id) => dirs.flatMap((q) => bishopLine(places[id]!, q)),
    // King steps, counted as if the corners were there.
    farFrom: (id) => {
      const steps = new Uint8Array(total).fill(255);
      let edge = [places[id]!];
      steps[edge[0]!] = 0;
      for (let d = 1; edge.length; d++) {
        const next: number[] = [];
        for (const c of edge) for (const to of kingSteps(c)) if (steps[to] === 255) { steps[to] = d; next.push(to); }
        edge = next;
      }
      return Uint8Array.from(places, (c) => steps[c]!);
    },
    pawnFrom: (id, forward) => {
      const c = places[id]!;
      const dir = heading(Math.floor(c / (k * k)), forward);
      const ahead = step(c, dir);
      return {
        ahead: ahead && ids[ahead.cell]! >= 0 ? ids[ahead.cell]! : null,
        takes: unique(real([...cross(c, dir - 1), ...cross(c, dir)].map((s) => s.cell)), id),
      };
    },
  };
  return geo;
}

function hexGeometry(board: Board): Geometry {
  const index = new Map(board.cells.map((c) => [key(c.a, c.b, 0), c.id]));
  const at = (a: number, b: number) => index.get(key(a, b, 0)) ?? -1;
  const vec = (d: number) => HEX_EDGE[mod(d, 6)]!;
  const diag = (d: number) => [vec(d)[0] + vec(d + 1)[0], vec(d)[1] + vec(d + 1)[1]] as const;
  const dirs = [0, 1, 2, 3, 4, 5];
  const around = (c: Cell, steps: (readonly [number, number])[]) => steps.map(([a, b]) => at(c.a + a, c.b + b)).filter((id) => id >= 0);
  const line = (c: Cell, [da, db]: readonly [number, number]) => {
    const out: CellId[] = [];
    for (let a = c.a + da, b = c.b + db; at(a, b) >= 0; a += da, b += db) out.push(at(a, b));
    return out;
  };
  const { cells } = board;
  return {
    edge: cells.map((c) => around(c, dirs.map(vec))),
    king: cells.map((c) => around(c, dirs.flatMap((d) => [vec(d), diag(d)]))),
    knight: cells.map((c) => around(c, dirs.flatMap((d) => [1, -1].map((side) =>
      [2 * vec(d)[0] + vec(d + side)[0], 2 * vec(d)[1] + vec(d + side)[1]] as const)))),
    rook: [], bishop: [], far: [], pawn: new Map(), index,
    rookLines: (id) => dirs.map((d) => line(cells[id]!, vec(d))).filter((x) => x.length),
    bishopLines: (id) => dirs.map((d) => line(cells[id]!, diag(d))).filter((x) => x.length),
    // Edge steps.
    farFrom: (id) => Uint8Array.from(cells, (c) => {
      const da = c.a - cells[id]!.a;
      const db = c.b - cells[id]!.b;
      return Math.max(Math.abs(da), Math.abs(db), Math.abs(da + db));
    }),
    pawnFrom: (id, forward) => ({
      ahead: around(cells[id]!, [vec(forward)])[0] ?? null,
      takes: around(cells[id]!, [vec(forward - 1), vec(forward + 1)]),
    }),
  };
}

/** By coordinates: axial q, r on hex; elsewhere the distances from the two sides of a sector. Null when there is no such cell. */
export function cellAt(board: Board, a: number, b: number, sector = 0): CellId | null {
  return geometry(board).index.get(key(a, b, sector)) ?? null;
}

/** Square and cross only: file from the left and rank from the near end, both from 0, as seat 0 sees the board. */
export function squareAt(board: Board, file: number, rank: number): CellId | null {
  const last = 2 * board.size - 1;
  const [left, near] = [file < board.size, rank < board.size];
  if (near) return left ? cellAt(board, rank, file, 0) : cellAt(board, last - file, rank, 3);
  return left ? cellAt(board, file, last - rank, 1) : cellAt(board, last - rank, last - file, 2);
}

/** Cells that share an edge with this one. */
export function neighbours(board: Board, cell: CellId): readonly CellId[] {
  return geometry(board).edge[cell]!;
}

/** Where a king could step on an empty board: across every edge and every corner. */
export function kingCells(board: Board, cell: CellId): readonly CellId[] {
  return geometry(board).king[cell]!;
}

/** Cells at `distance` 1. */
export function around(board: Board, cell: CellId): readonly CellId[] {
  return board.kind === 'hex' ? neighbours(board, cell) : kingCells(board, cell);
}

export function knightCells(board: Board, cell: CellId): readonly CellId[] {
  return geometry(board).knight[cell]!;
}

/** The lines a rook runs along from a cell, each up to the rim. */
export function rookLines(board: Board, cell: CellId): readonly (readonly CellId[])[] {
  const geo = geometry(board);
  return (geo.rook[cell] ??= geo.rookLines(cell));
}

/** The same for a bishop. Two lines may share cells: where one splits at the centre, or where they cross. */
export function bishopLines(board: Board, cell: CellId): readonly (readonly CellId[])[] {
  const geo = geometry(board);
  return (geo.bishop[cell] ??= geo.bishopLines(cell));
}

/** Where a pawn walks and what it can take. `ahead` is null at the rim. */
export function pawnCells(board: Board, cell: CellId, forward: number): { readonly ahead: CellId | null; readonly takes: readonly CellId[] } {
  const geo = geometry(board);
  const id = cell * 16 + mod(2 * forward, 2 * SIDES[board.kind]);
  let found = geo.pawn.get(id);
  if (!found) geo.pawn.set(id, (found = geo.pawnFrom(cell, forward)));
  return found;
}

/** Whether a pawn that walks towards the centre becomes a queen here. */
export function pastMiddle(board: Board, cell: CellId, forward: number): boolean {
  if (board.kind === 'square') return pawnCells(board, cell, forward).ahead === null;
  if (board.kind === 'hex') {
    const { x, z } = cellToWorld(board, cell);
    const angle = dirAngle(board.kind, forward);
    return Math.round(2 * (x * Math.cos(angle) + z * Math.sin(angle))) >= 2;
  }
  // The two sectors along its own side are its own half.
  const n = SIDES[board.kind];
  const from = mod(board.cells[cell]!.sector - (forward - n / 2), n);
  return from !== 0 && from !== n - 1;
}

/** Steps between two cells: edge steps on the hex, king steps elsewhere. */
export function distance(board: Board, from: CellId, to: CellId): number {
  const geo = geometry(board);
  return (geo.far[from] ??= geo.farFrom(from))[to]!;
}

/** A point of an arm board, given by its distances from sides `sector` and `sector + 1` in cells. */
function armPoint(board: Board, sector: number, a: number, b: number): Point {
  const n = SIDES[board.kind];
  const k = board.size;
  const [u, v] = [1 - a / k, 1 - b / k];
  const side = (s: number, reach: number) => {
    const angle = dirAngle(board.kind, s);
    return { x: reach * Math.cos(angle), z: reach * Math.sin(angle) };
  };
  // The middle of a side is `size` away from the centre, so cells along the arms are one unit deep.
  const [m, c, w] = [side(sector, k), side(sector + 0.5, k / Math.cos(Math.PI / n)), side(sector + 1, k)];
  return {
    x: u * (1 - v) * m.x + u * v * c.x + (1 - u) * v * w.x,
    z: u * (1 - v) * m.z + u * v * c.z + (1 - u) * v * w.z,
  };
}

/** Centre of a cell. 1 unit = one cell pitch, the centre of the board is 0,0. */
export function cellToWorld(board: Board, cell: CellId): Point {
  const c = board.cells[cell]!;
  if (board.kind === 'hex') return { x: c.a * HALF_SQRT3, z: c.b + c.a / 2 };
  return armPoint(board, c.sector, c.a + 0.5, c.b + 0.5);
}

/** Corners of a cell in order, clockwise as seen from above. */
export function cellPolygon(board: Board, cell: CellId): Point[] {
  const c = board.cells[cell]!;
  if (board.kind === 'hex') {
    const { x, z } = cellToWorld(board, cell);
    return [0, 1, 2, 3, 4, 5].map((i) => ({
      x: x + Math.cos((i * Math.PI) / 3) / Math.sqrt(3), z: z + Math.sin((i * Math.PI) / 3) / Math.sqrt(3),
    }));
  }
  return [[0, 1], [0, 0], [1, 0], [1, 1]].map(([a, b]) => armPoint(board, c.sector, c.a + a!, c.b + b!));
}

/** The rim of the whole board, clockwise as seen from above, without points in the middle of a straight run. */
export function boardOutline(board: Board): Point[] {
  const name = (p: Point) => `${Math.round(p.x * 1000)} ${Math.round(p.z * 1000)}`;
  // An edge of one cell only is on the rim; an inner edge turns up twice, once in each direction.
  const edges = new Map<string, Point>();
  for (const { id } of board.cells) {
    const corners = cellPolygon(board, id);
    corners.forEach((p, i) => {
      const [from, to] = [name(p), name(corners[(i + 1) % corners.length]!)];
      if (!edges.delete(`${to}|${from}`)) edges.set(`${from}|${to}`, p);
    });
  }
  const next = new Map([...edges].map(([edge, point]) => {
    const [from, to] = edge.split('|') as [string, string];
    return [from, { to, point }];
  }));
  const out: Point[] = [];
  const [start] = next.keys();
  for (let at = start; at !== undefined; at = next.get(at)!.to) {
    if (out.length && at === start) break;
    out.push(next.get(at)!.point);
  }
  return out.filter((p, i) => {
    const [o, q] = [out[(i + out.length - 1) % out.length]!, out[(i + 1) % out.length]!];
    return Math.abs((p.x - o.x) * (q.z - p.z) - (p.z - o.z) * (q.x - p.x)) > 1e-6;
  });
}
