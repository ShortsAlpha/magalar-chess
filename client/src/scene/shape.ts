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
export function besideDrink(frame: Pt[], tableRadius: number, spots: readonly Pt[], seat: number, viewer: number, faces: Faces): Beside {
  const [x, z] = spots[seat]!;
  const taken = faces.at.map((at, i) => ({ at, r: faces.r[i]! }));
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

/** The pictures of the players: their sizes, and where the middle of each lies on the felt as the viewer sees it. */
export interface Faces { r: number[]; at: Pt[]; /** Stands on the frame of the board, not on the felt. */ raised?: boolean[] }

export interface Eye {
  /** The viewer's angle around the table. */
  angle: number;
  /** How much further back something reaches on the felt that faces the viewer: 1 from straight above. */
  slant: number;
  /** What a drink covers: circles at a distance behind its place, in sizes as they are seen. */
  glass: readonly { behind: number; r: number }[];
  /** How far inside the free part of the picture a point of the felt lies. */
  inside: (x: number, z: number) => number;
}

const LARGEST = 0.8;
const SMALLEST = 0.4;
/** A seat that finds no more room than this within the view may use the frame of the board, down to the size below. */
const POOR = 0.5;
const TINY = 0.36;

interface Place { at: Pt; room: number; seen: number; cost: number }

/**
 * Finds places beside the drinks where a round picture that faces the viewer covers neither board nor glass and lies
 * within the view. All that can have the same size; it is worth some distance from the drink, but not any.
 */
export function faceSpots(frame: Pt[], outline: Pt[], tableRadius: number, spots: readonly Pt[], eye: Eye): Faces {
  const [vx, vz] = [Math.cos(eye.angle), Math.sin(eye.angle)];
  // As the viewer sees it: to the side, and towards them, shortened by the view. There a picture is a circle.
  const flat = ([x, z]: Pt): Pt => [x * vz - z * vx, (x * vx + z * vz) / eye.slant];
  const raise = ([u, w]: Pt): Pt => [u * vz + w * eye.slant * vx, -u * vx + w * eye.slant * vz];
  const rim = frame.map(flat);
  const cells = outline.map(flat);
  const holds = (loop: Pt[], [u, w]: Pt) => reachOf(loop, Math.atan2(w, u)) > Math.hypot(u, w);
  const glasses = spots.map(flat);
  /** Where one seat's picture could stand. `tight`: it may cover the wooden frame, though never a cell, and has a size of its own. */
  const search = ([u, w]: Pt, tight: boolean) => {
    const edge = tight ? cells : rim;
    const least = tight ? TINY : SMALLEST;
    const list: Place[] = [];
    for (let far = 0.85; far < 9; far *= 1.14) {
      const steps = far < 2 ? 32 : 48;
      for (let k = 0; k < steps; k++) {
        const to = (k / steps) * Math.PI * 2;
        const at: Pt = [u + Math.cos(to) * far, w + Math.sin(to) * far];
        const [x, z] = raise(at);
        let room = Math.min(LARGEST, (tableRadius + 0.1 - Math.hypot(x, z)) * 1.6);
        for (const g of glasses) for (const c of eye.glass) room = Math.min(room, Math.hypot(at[0] - g[0], at[1] - g[1] + c.behind) - c.r);
        if (room < least || holds(edge, at)) continue;
        room = Math.min(room, clearance(edge, ...at) - (tight ? 0.24 : 0.03));
        if (room < least) continue;
        const seen = Math.min(room, eye.inside(x, z) + (tight ? 0.15 : 0.05));
        if (tight && seen < least) continue;
        // Nearer to somebody else's glass it would seem to be theirs. Pieces on the last rows would stand in front of it.
        const stranger = glasses.some((g) => Math.hypot(at[0] - g[0], at[1] - g[1]) < far - 0.01);
        const hidden = eye.slant > 1 && holds(cells, [at[0], at[1] + 1]);
        list.push({ at, room, seen, cost: far + (hidden ? 0.8 : 0) + (stranger ? 4 : 0) - (tight ? seen * 9 : 0) });
      }
    }
    return list.sort((a, b) => a.cost - b.cost);
  };
  const seats = glasses.map((g) => {
    const list = search(g, false);
    if (Math.max(0, ...list.map((c) => c.seen)) >= POOR) return { list, tight: false };
    const inwards = search(g, true);
    if (inwards.length) return { list: inwards, tight: true };
    // As much of it as possible should be seen.
    for (const c of list) {
      c.cost += (c.room - c.seen) * 9;
      c.seen = c.room;
    }
    return { list: list.sort((a, b) => a.cost - b.cost), tight: false };
  });

  let best: Faces | null = null;
  let most = -Infinity;
  for (let r = LARGEST; r > SMALLEST - 0.01; r -= 0.04) {
    const placed: { at: Pt; r: number }[] = [];
    let cost = 0;
    // Whoever has little room takes what the others leave.
    for (const seat of [...seats.keys()].sort((a, b) => Number(seats[a]!.tight) - Number(seats[b]!.tight))) {
      const { list, tight } = seats[seat]!;
      const size = (c: Place) => (tight ? Math.min(r, c.seen) : r);
      const c = list.find((c) => c.seen >= size(c) && placed.every((p) => Math.hypot(p.at[0] - c.at[0], p.at[1] - c.at[1]) > size(c) + p.r + 0.1));
      if (!c) break;
      placed[seat] = { at: c.at, r: size(c) };
      if (!tight) cost = Math.max(cost, c.cost);
    }
    // Below two thirds of a cell every bit counts.
    const score = Math.min(r, 0.66) * 14 + r * 3 - cost * 0.7;
    if (placed.filter(Boolean).length < spots.length || score <= most) continue;
    most = score;
    best = { r: placed.map((p) => p.r), at: placed.map((p) => raise(p.at)), raised: seats.map((s) => s.tight) };
  }
  // Without any room they stand outside, behind the drinks.
  return best ?? { r: spots.map(() => SMALLEST), at: spots.map(([x, z]): Pt => {
    const l = Math.hypot(x, z) || 1;
    return [x + (x / l) * 1.1, z + (z / l) * 1.1];
  }) };
}
