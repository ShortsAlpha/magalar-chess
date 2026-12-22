import { around, cellToWorld, neighbours } from '@shared';
import type { Board, CellId } from '@shared';
import { BRASS } from '../colors';
import { rng } from '../rng';
import type { Plan } from '../route';
import { frameOf, MAX_CORNERS, offset, pieceSizeOf, rimOf, Shapes, tableRadiusOf } from '../shape';
import type { Pt } from '../shape';

export type Ctx = CanvasRenderingContext2D;
/** Left, top, right, bottom in whole pixels of the canvas. */
export type Box = readonly [x0: number, y0: number, x1: number, y1: number];

export function sheet(w: number, h: number): Ctx {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c.getContext('2d')!;
}

/** Where the table lies on the canvas: turned so that one seat is at the bottom, seen from straight above. */
export class Look {
  readonly cos: number;
  readonly sin: number;
  readonly unit: number;
  readonly x: number;
  readonly y: number;

  constructor(seatAngle: number, unit: number, x: number, y: number) {
    const turn = Math.PI / 2 - seatAngle;
    this.cos = Math.cos(turn);
    this.sin = Math.sin(turn);
    this.unit = unit;
    this.x = x;
    this.y = y;
  }

  at(x: number, z: number): Pt {
    return [this.x + (x * this.cos - z * this.sin) * this.unit, this.y + (x * this.sin + z * this.cos) * this.unit];
  }

  back(px: number, py: number): Pt {
    const x = (px - this.x) / this.unit;
    const y = (py - this.y) / this.unit;
    return [x * this.cos + y * this.sin, y * this.cos - x * this.sin];
  }
}

/** Everything about a board that does not depend on how it is looked at. */
export class Ground implements Plan {
  readonly board: Board;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly shapes: Shapes;
  readonly outline: Pt[];
  readonly frame: Pt[];
  readonly radius: number;
  readonly pieceSize: number;
  /** Brass inlays where two equal shades meet: both cells and both ends. */
  readonly seams: { a: CellId; b: CellId; from: Pt; to: Pt }[] = [];

  constructor(board: Board) {
    this.board = board;
    const at = board.cells.map((c) => cellToWorld(board, c.id));
    this.x = Float32Array.from(at, (p) => p.x);
    this.z = Float32Array.from(at, (p) => p.z);
    this.shapes = new Shapes(board);
    this.outline = rimOf(board);
    this.frame = frameOf(board, this.outline);
    this.radius = tableRadiusOf(board, this.frame);
    this.pieceSize = pieceSizeOf(this.shapes);
    for (const c of board.cells) {
      for (const b of neighbours(board, c.id)) {
        if (b < c.id || board.cells[b]!.shade !== c.shade) continue;
        const loop = this.corners(c.id);
        loop.forEach((from, i) => {
          const to = loop[(i + 1) % loop.length]!;
          const mid = this.shapes.distance(b, (from[0] + to[0]) / 2 - this.x[b]!, (from[1] + to[1]) / 2 - this.z[b]!);
          if (Math.abs(mid) < 0.01) this.seams.push({ a: c.id, b, from, to });
        });
      }
    }
  }

  corners(cell: CellId): Pt[] {
    const { corners, sides } = this.shapes;
    return Array.from({ length: sides }, (_, i): Pt => {
      const k = (cell * MAX_CORNERS + i) * 2;
      return [this.x[cell]! + corners[k]!, this.z[cell]! + corners[k + 1]!];
    });
  }

  /** Everything within one step: what a bomb takes with it. */
  around(cell: CellId): readonly CellId[] {
    return around(this.board, cell);
  }

  /** Radius of the largest circle around the middle of the table that stays inside a group of cells there. */
  room(group: readonly CellId[]): number {
    const { edges, sides } = this.shapes;
    let room = Infinity;
    for (const c of group) {
      for (let i = 0; i < sides; i++) {
        const e = (c * MAX_CORNERS + i) * 8;
        const d = edges[e + 2]! + this.x[c]! * edges[e]! + this.z[c]! * edges[e + 1]!;
        if (d > 0.05) room = Math.min(room, d);
      }
    }
    return Number.isFinite(room) ? room : 0.5;
  }

  /** The cell under a point, or -1. */
  cellAt(x: number, z: number): CellId {
    for (let c = 0; c < this.x.length; c++) {
      const dx = x - this.x[c]!;
      const dz = z - this.z[c]!;
      if (Math.abs(dx) < 1.4 && Math.abs(dz) < 1.4 && this.shapes.distance(c, dx, dz) <= 0) return c;
    }
    return -1;
  }

  /** The nearest cell within `slack` of a point. */
  near(x: number, z: number, slack: number, usable: (c: CellId) => boolean): CellId {
    let best = -1;
    let least = slack;
    for (let c = 0; c < this.x.length; c++) {
      const d = this.shapes.distance(c, x - this.x[c]!, z - this.z[c]!);
      if (d < least && usable(c)) {
        least = d;
        best = c;
      }
    }
    return best;
  }
}

export const path = (points: readonly Pt[]): Path2D => {
  const p = new Path2D();
  points.forEach(([x, y], i) => { if (i) p.lineTo(x, y); else p.moveTo(x, y); });
  p.closePath();
  return p;
};

export const boxOf = (points: readonly Pt[], margin = 0): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [Math.floor(x0 - margin), Math.floor(y0 - margin), Math.ceil(x1 + margin), Math.ceil(y1 + margin)];
};

export const meet = (a: Box, b: Box): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** Ivory, walnut and oak as they look under the lamp of the other table. */
export const WOODS = ['#F1DDB6', '#7D4A2D', '#BE8C54'] as const;

const GRAIN = 192;
/** Planed wood with the grain along x, one sheet per colour. */
const planks = new Map<string, HTMLCanvasElement>();
function plank(color: string, strength: number): HTMLCanvasElement {
  const known = planks.get(color);
  if (known) return known;
  const g = sheet(GRAIN * 2, GRAIN * 2);
  const rand = rng(color.charCodeAt(1) * 7 + color.charCodeAt(4));
  g.fillStyle = color;
  g.fillRect(0, 0, GRAIN * 2, GRAIN * 2);
  for (let i = 0; i < 190; i++) {
    const y = rand() * GRAIN * 2;
    const dark = rand() < 0.62;
    g.globalAlpha = (0.05 + rand() * 0.13) * strength;
    g.strokeStyle = dark ? '#2A1208' : '#FFE9C0';
    g.lineWidth = 0.6 + rand() * 3;
    g.beginPath();
    g.moveTo(-4, y);
    g.bezierCurveTo(GRAIN * 0.6, y + (rand() - 0.5) * 16, GRAIN * 1.3, y + (rand() - 0.5) * 16, GRAIN * 2 + 4, y + (rand() - 0.5) * 9);
    g.stroke();
  }
  planks.set(color, g.canvas);
  return g.canvas;
}

export type CellState = 0 | 1 | 2;
export const [WHOLE, CRACKED, HOLE]: readonly [0, 1, 2] = [0, 1, 2];

/**
 * The still picture under everything: room, felt, frame and cells. It is painted once per look; when a cell cracks or
 * falls, only its surroundings are painted again.
 */
export class Floor {
  readonly canvas: HTMLCanvasElement;
  /** Outline of every cell on the canvas, a little smaller than the cell. */
  readonly cells: Path2D[];
  readonly boxes: Box[];
  readonly centres: Pt[];
  private readonly g: Ctx;
  private readonly ground: Ground;
  private readonly look: Look;
  private readonly state: Uint8Array;
  private readonly bed: Path2D;
  private readonly full: Path2D[];

  constructor(ground: Ground, look: Look, width: number, height: number, state: Uint8Array) {
    this.ground = ground;
    this.look = look;
    this.state = state;
    this.g = sheet(width, height);
    this.canvas = this.g.canvas;
    const n = ground.x.length;
    this.centres = Array.from({ length: n }, (_, c) => look.at(ground.x[c]!, ground.z[c]!));
    const gap = Math.min(0.03, 1.1 / look.unit);
    const loops = Array.from({ length: n }, (_, c) => ground.corners(c));
    this.full = loops.map((loop) => path(loop.map(([x, z]) => look.at(x, z))));
    this.cells = loops.map((loop) => path(offset(loop, -gap).map(([x, z]) => look.at(x, z))));
    this.boxes = loops.map((loop) => boxOf(loop.map(([x, z]) => look.at(x, z)), 1));
    this.bed = path(ground.outline.map(([x, z]) => look.at(x, z)));
    this.room();
    this.table();
    this.paint([0, 0, width, height]);
  }

  /** Paints the cells inside a box again, after `state` has changed. */
  paint(box: Box): void {
    const { g, ground, look, state } = this;
    g.save();
    g.beginPath();
    g.rect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
    g.clip();
    // Where cells are missing one looks into the dark; what is left of the light falls on the far wall.
    g.save();
    g.clip(this.bed);
    g.fillStyle = '#0B0503';
    g.fillRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
    for (let c = 0; c < state.length; c++) {
      if (state[c] !== HOLE || !meet(this.boxes[c]!, box)) continue;
      const [x, y] = this.centres[c]!;
      const r = look.unit * 0.62;
      const deep = g.createRadialGradient(x, y + r * 0.25, r * 0.1, x, y, r);
      deep.addColorStop(0, '#020101');
      deep.addColorStop(1, '#1C0D07');
      g.fillStyle = deep;
      g.fill(this.full[c]!);
    }
    g.restore();
    for (let c = 0; c < state.length; c++) if (state[c] !== HOLE && meet(this.boxes[c]!, box)) this.cell(c, state[c] === CRACKED);
    g.lineCap = 'butt';
    g.strokeStyle = BRASS;
    g.lineWidth = Math.max(1, look.unit * 0.055);
    for (const s of ground.seams) {
      if (state[s.a] || state[s.b] || !(meet(this.boxes[s.a]!, box) || meet(this.boxes[s.b]!, box))) continue;
      g.beginPath();
      g.moveTo(...look.at(...s.from));
      g.lineTo(...look.at(...s.to));
      g.stroke();
    }
    g.restore();
  }

  private cell(c: CellId, cracked: boolean): void {
    const { g, ground, look } = this;
    const { shade } = ground.board.cells[c]!;
    const seed = (c * 0.6180339 + 0.37) % 1;
    const [x, y] = this.centres[c]!;
    const reach = ground.shapes.outer[c]! * look.unit * 1.05;
    g.save();
    g.clip(this.cells[c]!);
    g.save();
    g.translate(x, y);
    const k = c * MAX_CORNERS * 8;
    const edge = Math.atan2(ground.shapes.edges[k + 1]!, ground.shapes.edges[k]!) + Math.atan2(look.sin, look.cos);
    g.rotate(edge + Math.floor(seed * ground.shapes.sides) * ((Math.PI * 2) / ground.shapes.sides) + (seed - 0.5) * 0.1);
    g.drawImage(plank(WOODS[shade]!, shade ? 0.62 : 0.34), ((seed * 7) % 1) * GRAIN, ((seed * 13) % 1) * GRAIN, GRAIN, GRAIN,
      -reach, -reach, reach * 2, reach * 2);
    g.restore();
    g.fillStyle = seed < 0.5 ? `rgba(40,16,4,${0.12 * (0.5 - seed)})` : `rgba(255,236,200,${0.12 * (seed - 0.5)})`;
    g.fillRect(x - reach, y - reach, reach * 2, reach * 2);
    // The planed edge: light from above, shade below.
    const w = Math.max(1, look.unit * 0.035);
    g.lineWidth = w * 2;
    g.strokeStyle = 'rgba(30,10,2,0.34)';
    g.stroke(this.cells[c]!);
    g.translate(0, w);
    g.strokeStyle = 'rgba(255,240,212,0.2)';
    g.stroke(this.cells[c]!);
    g.translate(0, -w);
    if (cracked) this.cracks(c, x, y, reach, seed);
    g.restore();
  }

  private cracks(c: CellId, x: number, y: number, r: number, seed: number): void {
    const { g, look } = this;
    g.fillStyle = 'rgba(60,18,4,0.3)';
    g.fill(this.cells[c]!);
    const rand = rng(Math.floor(seed * 1e6));
    const lines = new Path2D();
    const from: Pt = [x + (rand() - 0.5) * r * 0.5, y + (rand() - 0.5) * r * 0.5];
    const arms = 6;
    const start = rand() * 6;
    const ring: Pt[] = [];
    for (let i = 0; i < arms; i++) {
      const a = start + ((i + rand() * 0.55) / arms) * Math.PI * 2;
      const mid: Pt = [from[0] + Math.cos(a) * r * 0.42, from[1] + Math.sin(a) * r * 0.42];
      ring.push(mid);
      lines.moveTo(...from);
      lines.lineTo(...mid);
      lines.lineTo(from[0] + Math.cos(a + (rand() - 0.5) * 0.7) * r * 1.6, from[1] + Math.sin(a + (rand() - 0.5) * 0.7) * r * 1.6);
    }
    ring.forEach((p, i) => { if (i % 2) lines.moveTo(...p); else lines.lineTo(...p); });
    g.strokeStyle = '#080302';
    g.lineWidth = Math.max(1.5, look.unit * 0.055);
    g.lineJoin = 'round';
    g.stroke(lines);
  }

  private room(): void {
    const { g, look, ground } = this;
    const { width, height } = this.canvas;
    g.fillStyle = '#04130F';
    g.fillRect(0, 0, width, height);
    const [x, y] = [look.x, look.y];
    const R = ground.radius * look.unit;
    // The rim of the round table.
    const disc = (r: number) => {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
    };
    const wood = g.createRadialGradient(x, y, R, x, y, R + look.unit * 0.85);
    wood.addColorStop(0, '#2A1408');
    wood.addColorStop(0.18, '#6E3D1F');
    wood.addColorStop(0.55, '#8A5230');
    wood.addColorStop(0.85, '#5B3018');
    wood.addColorStop(1, '#1D0D05');
    disc(R + look.unit * 0.85);
    g.fillStyle = wood;
    g.fill();
    disc(R);
    const felt = g.createRadialGradient(x, y - R * 0.12, R * 0.1, x, y, R);
    felt.addColorStop(0, '#1C6E54');
    felt.addColorStop(0.62, '#11543F');
    felt.addColorStop(1, '#07301F');
    g.fillStyle = felt;
    g.fill();
    g.lineWidth = Math.max(1, look.unit * 0.05);
    g.strokeStyle = BRASS;
    g.stroke();
    // A stitched line, as on a card table.
    disc(R - look.unit * 0.42);
    g.setLineDash([look.unit * 0.5, look.unit * 0.24]);
    g.strokeStyle = 'rgba(217,164,65,0.4)';
    g.stroke();
    g.setLineDash([]);
  }

  private table(): void {
    const { g, look, ground } = this;
    const loop = (d: number, from = ground.frame) => path(offset(from, d).map(([x, z]) => look.at(x, z)));
    const u = look.unit;
    g.save();
    // Instead of a blurred shadow, which is dear without a graphics card: a few thin ones.
    for (let i = 5; i >= 1; i--) {
      g.fillStyle = 'rgba(0,10,6,0.13)';
      g.save();
      g.translate(0, u * 0.1 * (i / 5) + u * 0.06);
      g.fill(loop(0.05 + i * 0.045));
      g.restore();
    }
    const outside = loop(0);
    g.fillStyle = '#4A2614';
    g.fill(outside);
    g.save();
    g.clip(outside);
    const size = GRAIN * 2;
    const [x0, y0, x1, y1] = boxOf(ground.frame.map(([x, z]) => look.at(x, z)));
    g.globalAlpha = 0.85;
    for (let y = y0; y < y1; y += size) for (let x = x0; x < x1; x += size) g.drawImage(plank('#5A311A', 0.8), x, y);
    g.restore();
    const line = (d: number, w: number, color: string, from?: Pt[]) => {
      g.lineWidth = Math.max(1, u * w);
      g.strokeStyle = color;
      g.stroke(loop(d, from));
    };
    line(0, 0.05, '#C08A33');
    line(-0.15, 0.045, BRASS);
    line(0.05, 0.075, BRASS, ground.outline);
    line(0.1, 0.03, 'rgba(20,6,0,0.55)', ground.outline);
    g.restore();
  }
}
