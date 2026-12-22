import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, Matrix4, SphereGeometry, TorusGeometry, TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PieceType } from '@shared';

/** What a vertex is made of: the seat's lacquer or its accent colour. */
const BODY = 0;
const ACCENT = 1;

export const PIECE_HEIGHT: Record<PieceType, number> = { P: 0.82, N: 1.16, B: 1.24, R: 0.98, Q: 1.46, K: 1.7 };
export const BASE_RADIUS: Record<PieceType, number> = { P: 0.33, N: 0.375, B: 0.355, R: 0.375, Q: 0.39, K: 0.4 };

interface Segment { r0: number; y0: number; r1: number; y1: number; part: number }

/** A turning profile, drawn from the bottom up and spun around the y axis. */
class Profile {
  readonly segments: Segment[] = [];
  private r: number;
  private y: number;
  private part = BODY;

  constructor(r: number, y: number) {
    this.r = r;
    this.y = y;
  }

  use(part: number): this {
    this.part = part;
    return this;
  }

  line(r: number, y: number): this {
    this.segments.push({ r0: this.r, y0: this.y, r1: r, y1: y, part: this.part });
    this.r = r;
    this.y = y;
    return this;
  }

  /** Quadratic curve through a control point. */
  curve(cr: number, cy: number, r: number, y: number, steps = 5): this {
    const { r: r0, y: y0 } = this;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const s = 1 - t;
      this.line(s * s * r0 + 2 * s * t * cr + t * t * r, s * s * y0 + 2 * s * t * cy + t * t * y);
    }
    return this;
  }

  /** A rounded ring bulging `out` from the current radius. */
  bead(out: number, h: number, steps = 6): this {
    const { r: r0, y: y0 } = this;
    for (let i = 1; i <= steps; i++) {
      const a = (i / steps) * Math.PI;
      this.line(r0 + Math.sin(a) * out, y0 + (h * (1 - Math.cos(a))) / 2);
    }
    return this;
  }

  /** A ball of radius `b` on top, closed at the axis. */
  ball(b: number, steps = 10): this {
    const a0 = Math.asin(Math.min(1, this.r / b));
    const cy = this.y + Math.cos(a0) * b;
    for (let i = 1; i <= steps; i++) {
      const a = Math.PI - a0 - (i / steps) * (Math.PI - a0);
      this.line(Math.sin(a) * b, cy + Math.cos(a) * b);
    }
    return this;
  }

  radiusAt(y: number): number {
    let r = 0;
    for (const s of this.segments) {
      const lo = Math.min(s.y0, s.y1);
      const hi = Math.max(s.y0, s.y1);
      if (y >= lo && y <= hi && hi > lo) r = s.r0 + ((s.r1 - s.r0) * (y - s.y0)) / (s.y1 - s.y0);
    }
    return r;
  }

  spin(sides: number): BufferGeometry {
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const part: number[] = [];
    const index: number[] = [];
    const normal = (s: Segment): [number, number] => {
      const dr = s.r1 - s.r0;
      const dy = s.y1 - s.y0;
      const l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l];
    };
    const smooth = (a: Segment, b: Segment | undefined): [number, number] => {
      const n = normal(a);
      if (!b) return n;
      const m = normal(b);
      if (n[0] * m[0] + n[1] * m[1] < 0.72) return n;
      const l = Math.hypot(n[0] + m[0], n[1] + m[1]) || 1;
      return [(n[0] + m[0]) / l, (n[1] + m[1]) / l];
    };
    const ring = (r: number, y: number, n: [number, number], p: number) => {
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        pos.push(Math.sin(a) * r, y, Math.cos(a) * r);
        nor.push(Math.sin(a) * n[0], n[1], Math.cos(a) * n[0]);
        uv.push(i / sides, y);
        part.push(p);
      }
    };
    this.segments.forEach((s, k) => {
      if (Math.hypot(s.r1 - s.r0, s.y1 - s.y0) < 1e-6) return;
      const first = pos.length / 3;
      ring(s.r0, s.y0, smooth(s, this.segments[k - 1]), s.part);
      ring(s.r1, s.y1, smooth(s, this.segments[k + 1]), s.part);
      for (let i = 0; i < sides; i++) {
        const a = first + i;
        const b = a + sides + 1;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    });
    return build(pos, nor, uv, part, index);
  }
}

function build(pos: number[], nor: number[] | null, uv: number[], part: number[], index: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  if (nor) g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('aPart', new BufferAttribute(new Float32Array(part), 1));
  g.setIndex(index);
  if (!nor) g.computeVertexNormals();
  return g;
}

export function tagged(g: BufferGeometry, part: number, m?: Matrix4): BufferGeometry {
  if (m) g.applyMatrix4(m);
  g.setAttribute('aPart', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(part), 1));
  if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
  return g;
}

export const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
  const m = new Matrix4().makeRotationZ(rz);
  m.premultiply(new Matrix4().makeRotationX(rx)).premultiply(new Matrix4().makeRotationY(ry));
  m.scale(new Vector3(sx, sy, sz));
  return m.setPosition(x, y, z);
};

/** The same foot under every piece; its slope carries the seat symbol. Ends on the accent ring. */
export const FOOT = { lipY: 0.05, topY: 0.18, topRatio: 0.63 };
function foot(b: number): Profile {
  return new Profile(0, 0)
    .line(b - 0.015, 0)
    .line(b, 0.015)
    .line(b, FOOT.lipY - 0.01)
    .line(b - 0.012, FOOT.lipY)
    .line(b * FOOT.topRatio, FOOT.topY)
    .use(ACCENT)
    .bead(0.032, 0.06)
    .use(BODY);
}

function pawn(sides: number): BufferGeometry {
  return foot(BASE_RADIUS.P)
    .curve(0.13, 0.3, 0.115, 0.46, 6)
    .use(ACCENT).line(0.2, 0.47).line(0.21, 0.485).line(0.2, 0.505).line(0.09, 0.52)
    .use(BODY).ball(0.168, 11)
    .spin(sides);
}

function rook(sides: number): BufferGeometry {
  const body = foot(BASE_RADIUS.R)
    .curve(0.185, 0.32, 0.2, 0.62, 6)
    .use(ACCENT).bead(0.03, 0.05)
    .use(BODY)
    .curve(0.21, 0.7, 0.3, 0.74, 3)
    .line(0.31, 0.75).line(0.31, 0.84).line(0.2, 0.84).use(ACCENT).line(0.19, 0.78).line(0, 0.8)
    .spin(sides);
  const teeth: BufferGeometry[] = [];
  const n = 6;
  for (let i = 0; i < n; i++) {
    teeth.push(tagged(sector(0.2, 0.31, 0.83, 0.98, (i / n) * Math.PI * 2, (Math.PI * 2 * 0.6) / n), BODY));
  }
  return merge([body, ...teeth]);
}

/** A block of a ring wall, for battlements. */
function sector(r0: number, r1: number, y0: number, y1: number, from: number, arc: number): BufferGeometry {
  const pos: number[] = [];
  const steps = 4;
  const p = (r: number, a: number, y: number) => [Math.sin(a) * r, y, Math.cos(a) * r] as const;
  const quad = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]) =>
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const top = 0.012;
  for (let i = 0; i < steps; i++) {
    const a = from + (arc * i) / steps;
    const b = from + (arc * (i + 1)) / steps;
    quad(p(r1, a, y0), p(r1, b, y0), p(r1, b, y1 - top), p(r1, a, y1 - top));
    quad(p(r1, a, y1 - top), p(r1, b, y1 - top), p(r1 - top, b, y1), p(r1 - top, a, y1));
    quad(p(r1 - top, a, y1), p(r1 - top, b, y1), p(r0, b, y1 + 0.02), p(r0, a, y1 + 0.02));
    quad(p(r0, b, y0), p(r0, a, y0), p(r0, a, y1 + 0.02), p(r0, b, y1 + 0.02));
  }
  const e = from + arc;
  quad(p(r0, from, y0), p(r1, from, y0), p(r1, from, y1 - top), p(r0, from, y1 + 0.02));
  quad(p(r1, e, y0), p(r0, e, y0), p(r0, e, y1 + 0.02), p(r1, e, y1 - top));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

function bishop(sides: number): BufferGeometry {
  const profile = foot(BASE_RADIUS.B)
    .curve(0.115, 0.34, 0.1, 0.62, 6)
    .use(ACCENT).line(0.2, 0.635).line(0.21, 0.65).line(0.2, 0.67).line(0.1, 0.685)
    .use(BODY)
    .curve(0.24, 0.72, 0.205, 0.88, 5)
    .curve(0.16, 1.02, 0.04, 1.12, 6)
    .use(ACCENT).ball(0.066, 7);
  // The mitre's cut: an inlaid accent band that runs slantwise around it.
  const loop: Vector3[] = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const y = 0.915 - 0.125 * Math.cos(a - 0.75);
    const r = profile.radiusAt(y) - 0.004;
    loop.push(new Vector3(Math.sin(a) * r, y, Math.cos(a) * r));
  }
  const cut = new TubeGeometry(new CatmullRomCurve3(loop, true), 40, 0.021, 5, true);
  return merge([profile.spin(sides), tagged(cut, ACCENT)]);
}

function queen(sides: number): BufferGeometry {
  const parts = [
    foot(BASE_RADIUS.Q)
      .curve(0.125, 0.4, 0.115, 0.82, 7)
      .use(ACCENT).line(0.21, 0.83).line(0.222, 0.85).line(0.21, 0.87).line(0.13, 0.885)
      .use(BODY)
      .curve(0.17, 1.02, 0.285, 1.2, 6)
      .line(0.262, 1.215).curve(0.16, 1.12, 0, 1.13, 4)
      .spin(sides),
  ];
  const points = 8;
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const x = Math.sin(a);
    const z = Math.cos(a);
    parts.push(tagged(new ConeGeometry(0.058, 0.16, 6, 1, true), BODY, at(x * 0.272, 1.255, z * 0.272)));
    parts.push(tagged(new SphereGeometry(0.052, 9, 7), ACCENT, at(x * 0.285, 1.335, z * 0.285)));
  }
  parts.push(tagged(new SphereGeometry(0.115, 14, 10), ACCENT, at(0, 1.22, 0)));
  return merge(parts);
}

function king(sides: number): BufferGeometry {
  const body = foot(BASE_RADIUS.K)
    .curve(0.16, 0.42, 0.15, 0.84, 7)
    .use(ACCENT).line(0.235, 0.85).line(0.25, 0.875).line(0.235, 0.9).line(0.16, 0.915)
    .use(BODY)
    .curve(0.2, 1.05, 0.275, 1.17, 5)
    .use(ACCENT).bead(0.02, 0.05)
    .use(BODY)
    .curve(0.24, 1.36, 0.07, 1.385, 7)
    .use(ACCENT).bead(0.03, 0.05).line(0, 1.436)
    .spin(sides);
  const arm = (w: number, h: number) => {
    // Flared arms (a cross pattée) stay readable from far above.
    const g = new CylinderGeometry(w, w * 0.45, h, 4, 1);
    return g.rotateY(Math.PI / 4);
  };
  const y = 1.565;
  const thick = 0.75;
  return merge([
    body,
    tagged(arm(0.115, 0.15), ACCENT, at(0, y + 0.07, 0, 0, 0, 0, 1, 1, thick)),
    tagged(arm(0.115, 0.15), ACCENT, at(0, y - 0.07, 0, 0, 0, Math.PI, 1, 1, thick)),
    tagged(arm(0.115, 0.15), ACCENT, at(0.085, y, 0, 0, 0, -Math.PI / 2, 1, 1, thick)),
    tagged(arm(0.115, 0.15), ACCENT, at(-0.085, y, 0, 0, 0, Math.PI / 2, 1, 1, thick)),
  ]);
}

/** Ring of a loft: centre in the xy plane, direction of travel, half sizes across and along z, squareness. */
type Ring = [x: number, y: number, dir: number, across: number, z: number];

export function loft(rings: Ring[], part: number, sides = 18, power = 1): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const [cx, cy, dir, a, b] of rings) {
    const nx = Math.sin(dir);
    const ny = -Math.cos(dir);
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      const u = Math.sign(c) * Math.abs(c) ** power * a;
      const w = Math.sign(s) * Math.abs(s) ** power * b;
      pos.push(cx + nx * u, cy + ny * u, w);
      uv.push(i / sides, cy);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const a = r * sides + i;
      const b = r * sides + j;
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const cap = (r: number, flip: boolean) => {
    const [x, y] = rings[r]!;
    const c = pos.length / 3;
    pos.push(x, y, 0);
    uv.push(0, y);
    for (let i = 0; i < sides; i++) {
      const a = r * sides + i;
      const b = r * sides + ((i + 1) % sides);
      if (flip) index.push(c, a, b);
      else index.push(c, b, a);
    }
  };
  cap(0, true);
  cap(rings.length - 1, false);
  return build(pos, null, uv, new Array<number>(pos.length / 3).fill(part), index);
}

/** The horse looks along +x. */
function knight(sides: number): BufferGeometry {
  const up = Math.PI / 2;
  const base = foot(BASE_RADIUS.N).line(0.25, 0.25).line(0, 0.27).spin(sides);
  const neck = loft([
    [0.0, 0.2, up, 0.235, 0.2],
    [0.03, 0.32, up + 0.05, 0.235, 0.175],
    [0.025, 0.45, up + 0.2, 0.21, 0.145],
    [-0.015, 0.6, up + 0.22, 0.19, 0.128],
    [-0.045, 0.75, up + 0.05, 0.175, 0.118],
    [-0.035, 0.88, up - 0.35, 0.15, 0.108],
    [0.0, 0.96, up - 0.7, 0.1, 0.085],
    [0.03, 0.99, up - 0.9, 0.03, 0.03],
  ], BODY, 18, 0.9);
  const tilt = -0.66;
  const head = loft([
    [-0.08, 0.93, tilt, 0.05, 0.05],
    [-0.04, 0.905, tilt, 0.13, 0.1],
    [0.045, 0.85, tilt, 0.165, 0.122],
    [0.14, 0.785, tilt, 0.145, 0.11],
    [0.23, 0.715, tilt, 0.105, 0.085],
    [0.305, 0.655, tilt - 0.05, 0.09, 0.076],
    [0.365, 0.605, tilt - 0.1, 0.094, 0.08],
    [0.405, 0.572, tilt - 0.15, 0.075, 0.066],
    [0.425, 0.555, tilt - 0.15, 0.03, 0.03],
  ], BODY, 18, 0.85);
  const parts = [base, neck, head];
  for (const z of [1, -1]) {
    parts.push(tagged(new ConeGeometry(0.052, 0.19, 8), BODY, at(-0.045, 1.065, z * 0.066, z * 0.16, 0, 0.12, 1, 1, 0.62)));
    parts.push(tagged(new SphereGeometry(0.03, 9, 7), ACCENT, at(0.095, 0.868, z * 0.103, 0, 0, tilt, 1.35, 0.95, 0.7)));
    parts.push(tagged(new SphereGeometry(0.019, 7, 5), ACCENT, at(0.385, 0.615, z * 0.066)));
  }
  // Mane: overlapping locks down the back of the neck.
  const locks: [number, number, number][] = [
    [0.015, 1.03, 0.6], [-0.09, 0.995, 1.05], [-0.165, 0.905, 1.4], [-0.21, 0.79, 1.6], [-0.228, 0.665, 1.75], [-0.222, 0.54, 1.85],
    [-0.2, 0.42, 1.8],
  ];
  for (const [x, y, a] of locks) {
    parts.push(tagged(new SphereGeometry(0.095, 9, 7), ACCENT, at(x, y, 0, 0, 0, a, 1.05, 0.5, 0.5)));
  }
  // Bridle: a thin accent band around the muzzle.
  parts.push(tagged(new TorusGeometry(0.1, 0.013, 5, 18), ACCENT, bridle(0.262, 0.69, tilt)));
  return merge(parts);
}

function bridle(x: number, y: number, dir: number): Matrix4 {
  return at(x, y, 0, 0, Math.PI / 2, 0, 0.88, 1.04, 1).premultiply(
    new Matrix4().makeTranslation(x, y, 0).multiply(new Matrix4().makeRotationZ(dir)).multiply(new Matrix4().makeTranslation(-x, -y, 0)),
  );
}

export function merge(parts: BufferGeometry[]): BufferGeometry {
  const out = mergeGeometries(parts, false);
  if (!out) throw new Error('piece geometry parts do not match');
  for (const p of parts) p.dispose();
  return out;
}

const MAKERS: Record<PieceType, (sides: number) => BufferGeometry> = { P: pawn, N: knight, B: bishop, R: rook, Q: queen, K: king };

export function pieceGeometry(type: PieceType, sides: number): BufferGeometry {
  return MAKERS[type](sides);
}

/** Horde pieces keep their silhouette but break out in thorns. */
export function hordeGeometry(type: PieceType, sides: number): BufferGeometry {
  const parts = [MAKERS[type](sides)];
  const h = PIECE_HEIGHT[type];
  const collar = type === 'N' ? 0.3 : h * 0.55;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.2;
    parts.push(tagged(new ConeGeometry(0.05, 0.26, 5), i % 2 ? ACCENT : BODY,
      at(Math.sin(a) * (BASE_RADIUS[type] - 0.02), 0.16, Math.cos(a) * (BASE_RADIUS[type] - 0.02), 0, a, 0)
        .multiply(new Matrix4().makeRotationX(0.75))));
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.push(tagged(new ConeGeometry(0.036, 0.2, 5), ACCENT,
      at(Math.sin(a) * 0.19, collar, Math.cos(a) * 0.19, 0, a, 0).multiply(new Matrix4().makeRotationX(1.05))));
  }
  return merge(parts);
}

/** Curved label that lies on the foot's slope, facing +z, for a piece of base radius 1 (scale x and z). */
export function symbolGeometry(): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const cols = 6;
  const arc = 0.36;
  const lift = 0.006;
  for (let j = 0; j <= 1; j++) {
    const t = j ? 0.97 : 0.03;
    const r = 1 + (FOOT.topRatio - 1) * t + lift * 2;
    const y = FOOT.lipY + (FOOT.topY - FOOT.lipY) * t + lift;
    for (let i = 0; i <= cols; i++) {
      const a = (i / cols - 0.5) * 2 * arc;
      pos.push(Math.sin(a) * r, y, Math.cos(a) * r);
      nor.push(Math.sin(a) * 0.7, 0.7, Math.cos(a) * 0.7);
      uv.push(i / cols, j);
    }
  }
  for (let i = 0; i < cols; i++) index.push(i, i + 1, i + cols + 1, i + 1, i + cols + 2, i + cols + 1);
  return build(pos, nor, uv, new Array<number>(pos.length / 3).fill(1), index);
}

/** Splinter of lacquered wood. */
export function chipGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  const v = [[-1, -0.2, -0.55], [0.9, -0.25, -0.5], [0.2, -0.2, 0.75], [-0.75, 0.22, -0.3], [0.65, 0.2, -0.35], [0.1, 0.25, 0.5]];
  const f = [0, 1, 2, 3, 5, 4, 0, 4, 1, 0, 3, 4, 1, 5, 2, 1, 4, 5, 2, 3, 0, 2, 5, 3];
  g.setAttribute('position', new BufferAttribute(new Float32Array(f.flatMap((i) => v[i]!)), 3));
  g.computeVertexNormals();
  return g;
}
