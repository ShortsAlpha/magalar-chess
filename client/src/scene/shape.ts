import { boardOutline, cellPolygon, cellToWorld } from '@shared';
import type { Board } from '@shared';

export type Pt = [x: number, z: number];

/** Most corners a cell can have. */
export const MAX_CORNERS = 6;

/** Outward normal of the edge from `u` to `v` for loops that run clockwise as seen from above (x right, z down). */
function normal(u: Pt, v: Pt): Pt {
  const dx = v[0] - u[0];
  const dz = v[1] - u[1];
  const l = Math.hypot(dx, dz) || 1;
  return [dz / l, -dx / l];
}

/** Moves every edge outwards by `d` with mitred corners. */
export function offset(loop: Pt[], d: number): Pt[] {
  const n = loop.length;
  return loop.map((p, i) => {
    const n1 = normal(loop[(i + n - 1) % n]!, p);
    const n2 = normal(p, loop[(i + 1) % n]!);
    const k = d / Math.max(0.3, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

/** `offset`, with the sharp corners cut off square at `tip` from the corner of the loop. */
export function blunt(loop: Pt[], d: number, tip: number): Pt[] {
  const far = offset(loop, d);
  return loop.flatMap((p, i): Pt[] => {
    const q = far[i]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n1 = normal(loop[(i + loop.length - 1) % loop.length]!, p);
    const n2 = normal(p, loop[(i + 1) % loop.length]!);
    const turn = n1[1] * n2[0] - n1[0] * n2[1];
    if (l <= tip || turn >= 0) return [q];
    // Back along both edges until the cut between them runs through the tip.
    const [mx, mz] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    const back = (l - tip) / Math.abs(mx * n1[1] - mz * n1[0]);
    return [[q[0] + n1[1] * back, q[1] - n1[0] * back], [q[0] - n2[1] * back, q[1] + n2[0] * back]];
  });
}

export const rimOf = (board: Board): Pt[] => boardOutline(board).map((p): Pt => [p.x, p.z]);

/** How far a ray from the table's centre runs inside a loop. */
export function reachOf(loop: Pt[], angle: number): number {
  const cx = Math.cos(angle);
  const cz = Math.sin(angle);
  let far = 0;
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length]!;
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const det = dx * cz - dz * cx;
    if (Math.abs(det) < 1e-9) return;
    const t = (dx * p[1] - dz * p[0]) / det;
    const u = (cx * p[1] - cz * p[0]) / det;
    if (t > 0 && u >= -1e-6 && u <= 1 + 1e-6) far = Math.max(far, t);
  });
  return far;
}

/** Distance from a point to the nearest edge of a loop. */
export function clearance(loop: Pt[], x: number, z: number): number {
  let near = Infinity;
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length]!;
    const dx = q[0] - p[0];
    const dz = q[1] - p[1];
    const t = Math.min(1, Math.max(0, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1)));
    near = Math.min(near, Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t));
  });
  return near;
}

/** The outlines of all cells: what bodies, marks and picking are made from, whatever the shape of the board. */
export class Shapes {
  readonly count: number;
  /** Corners per cell; the same for every cell of a board. */
  readonly sides: number;
  /** Corners relative to the cell's centre, `MAX_CORNERS` pairs per cell; edge i runs from corner i to i + 1. */
  readonly corners: Float32Array;
  /** Per edge: outward normal, distance from the centre, half length; then where along the edge its middle lies. */
  readonly edges: Float32Array;
  /** Radius of the circle around the centre that touches the nearest edge. */
  readonly inner: Float32Array;
  readonly outer: Float32Array;

  constructor(board: Board) {
    const n = this.count = board.cells.length;
    this.corners = new Float32Array(n * MAX_CORNERS * 2);
    this.edges = new Float32Array(n * MAX_CORNERS * 8);
    this.inner = new Float32Array(n).fill(Infinity);
    this.outer = new Float32Array(n);
    let sides = 4;
    for (const { id } of board.cells) {
      const c = cellToWorld(board, id);
      const loop = cellPolygon(board, id).map((p): Pt => [p.x - c.x, p.z - c.z]);
      sides = loop.length;
      for (let i = 0; i < MAX_CORNERS; i++) {
        const p = loop[i % sides]!;
        this.corners.set(p, (id * MAX_CORNERS + i) * 2);
        const e = (id * MAX_CORNERS + i) * 8;
        if (i >= sides) {
          this.edges[e + 2] = 1e3;
          continue;
        }
        const q = loop[(i + 1) % sides]!;
        const [nx, nz] = normal(p, q);
        const off = p[0] * nx + p[1] * nz;
        const mid = ((p[0] + q[0]) * -nz + (p[1] + q[1]) * nx) / 2;
        this.edges.set([nx, nz, off, Math.hypot(q[0] - p[0], q[1] - p[1]) / 2, mid, 0, 0, 0], e);
        this.inner[id] = Math.min(this.inner[id]!, off);
        this.outer[id] = Math.max(this.outer[id]!, Math.hypot(p[0], p[1]));
      }
    }
    this.sides = sides;
  }

  /** Below 0 inside the cell. `x` and `z` are relative to its centre. */
  distance(cell: number, x: number, z: number): number {
    let d = -Infinity;
    for (let i = 0; i < this.sides; i++) {
      const e = (cell * MAX_CORNERS + i) * 8;
      d = Math.max(d, x * this.edges[e]! + z * this.edges[e + 1]! - this.edges[e + 2]!);
    }
    return d;
  }
}

/** The outside of the wooden frame. */
export const frameOf = (board: Board, outline: Pt[]): Pt[] => (board.kind === 'hex'
  ? Array.from({ length: 6 }, (_, i): Pt => {
    const a = Math.PI / 2 + (i * Math.PI) / 3;
    const r = board.size + 1.28;
    return [Math.cos(a) * r, Math.sin(a) * r];
  })
  : blunt(outline, 0.5, 0.6));

export const tableRadiusOf = (board: Board, frame: Pt[]): number =>
  Math.max(...frame.map((p) => Math.hypot(p[0], p[1]))) + (board.kind === 'hex' ? 1.9 : 1.5);

/** Size of the pieces on a board, 1 on the hexagon. Goes by the narrow cells, and is the same for all pieces. */
export function pieceSizeOf(shapes: Shapes): number {
  const widths = [...shapes.inner].sort((a, b) => a - b);
  return Math.min(1, (widths[0]! - 0.02) / 0.4, (widths[Math.floor(shapes.count * 0.12)]! - 0.01) / 0.44);
}

const ARMS = { square: 4, tri: 3, cross: 4, penta: 5 } as const;

/** Where each seat's drink stands: in the notch between two arms, along the edge of the hexagon, else next to the side. */
export function drinkSpots(board: Board, frame: Pt[], tableRadius: number, angles: readonly number[], upright: boolean): Pt[] {
  const { kind, size } = board;
  return angles.map((a): Pt => {
    if (kind === 'hex') {
      const r = size + 1.28;
      const b = a - Math.PI / 3;
      const n = a - Math.PI / 6;
      const t = 0.19;
      return [
        (Math.cos(a) * (1 - t) + Math.cos(b) * t) * r + Math.cos(n) * 0.8,
        (Math.sin(a) * (1 - t) + Math.sin(b) * t) * r + Math.sin(n) * 0.8,
      ];
    }
    if (board.cut) {
      const notch = a - Math.PI / ARMS[kind];
      let r = reachOf(frame, notch);
      while (r < tableRadius - 0.75 && clearance(frame, Math.cos(notch) * r, Math.sin(notch) * r) < 0.85) r += 0.05;
      return [Math.cos(notch) * r, Math.sin(notch) * r];
    }
    // Along the next side, near the own corner. A phone held upright only has room in front of the own side.
    const side = upright ? a : a - (2 * Math.PI) / ARMS[kind];
    const out = reachOf(frame, side) + 0.95;
    const near = size * Math.tan(Math.PI / ARMS[kind]) * (upright ? -0.6 : 0.35);
    return [Math.cos(side) * out - Math.sin(side) * near, Math.sin(side) * out + Math.cos(side) * near];
  });
}

/** How far from the middle of its saucer the water stands that comes with a coffee. */
export const WATER_AT = 0.86;

export interface Beside { water: Pt; simit: Pt; tray: Pt; land: Pt }

/** What else has a place beside a drink: water, a simit, a tray, and whatever is thrown. It goes where there is most room. */
export function besideDrink(frame: Pt[], tableRadius: number, spots: readonly Pt[], seat: number, viewer: number): Beside {
  const [x, z] = spots[seat]!;
  const taken: { at: Pt; r: number }[] = [];
  const find = (far: number, r: number, low = 0): Pt => {
    let best: Pt = [x, z];
    let most = -Infinity;
    for (let k = 0; k < 32; k++) {
      const to = (k / 32) * Math.PI * 2;
      const at: Pt = [x + Math.cos(to) * far, z + Math.sin(to) * far];
      const free = Math.min(
        clearance(frame, at[0], at[1]) - r, tableRadius - 0.03 - r - Math.hypot(at[0], at[1]), 0.16,
        ...taken.map((o) => Math.hypot(at[0] - o.at[0], at[1] - o.at[1]) - o.r - r),
        ...spots.map((o, s) => (s === seat ? 1 : Math.hypot(at[0] - o[0], at[1] - o[1]) - 0.6 - r)),
      );
      const inside = reachOf(frame, Math.atan2(at[1], at[0])) > Math.hypot(at[0], at[1]);
      // Rather to the side than in front or behind; what stands lower on the screen covers nothing but felt.
      const score = free * 4 - Math.abs(Math.cos(to - viewer)) * 0.3 + Math.cos(to - viewer) * low - (inside ? 9 : 0);
      if (score <= most) continue;
      most = score;
      best = at;
    }
    taken.push({ at: best, r });
    return best;
  };
  return { water: find(WATER_AT, 0.17), simit: find(1.1, 0.47), tray: find(1.3, 0.58), land: find(1.2, 0.3, 0.6) };
}
