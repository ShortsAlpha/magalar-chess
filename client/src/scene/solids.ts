import {
  BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry,
  InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import type { Material } from 'three';
import type { Inside } from './materials';
import { at, merge } from './pieces';

/*
 * Small things on the table, each one mesh: colour, gloss and metal are in the vertices, so all of them share one
 * shader program.
 */

/** `rough`, `metal`; `grain` mottles the colour like hammered copper, bread crust or cloth. */
export function part(g: BufferGeometry, color: string, rough: number, metal = 0, grain = 0, m?: Matrix4): BufferGeometry {
  if (m) g.applyMatrix4(m);
  const n = g.getAttribute('position').count;
  if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i));
  const c = new Color(color);
  const colors = new Float32Array(n * 3);
  const gloss = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    c.toArray(colors, i * 3);
    gloss.set([rough, metal, grain], i * 3);
  }
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.setAttribute('aGloss', new BufferAttribute(gloss, 3));
  return g;
}

export const lathe = (p: Inside, sides: number) => new LatheGeometry(p.map(([y, r]) => new Vector2(r, y)), sides);
const ring = (y: number, r: number, thick: number, sides = 36) => new TorusGeometry(r, thick, 8, sides).rotateX(Math.PI / 2).translate(0, y, 0);

/** Several copies of one thing. Its shape is only built by `carve`, so that loading never stops the page for long. The tint colours white parts, for instance gloves in the colour of a seat. */
export class Copies {
  readonly mesh: InstancedMesh;
  private readonly tint: InstancedBufferAttribute;
  private n = 0;

  constructor(private make: (() => BufferGeometry) | null, m: Material, capacity: number, shadow = true) {
    this.tint = new InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3).setUsage(DynamicDrawUsage);
    this.mesh = new InstancedMesh(new BufferGeometry(), m, capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = shadow;
    this.mesh.visible = false;
  }

  /** Builds the shape. Returns whether there was still something to do. */
  carve(): boolean {
    if (!this.make) return false;
    this.mesh.geometry = this.make().setAttribute('iTint', this.tint);
    this.make = null;
    return true;
  }

  begin(): void {
    this.n = 0;
  }

  push(m: Matrix4, tint?: Color): void {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    this.mesh.setMatrixAt(this.n, m);
    if (tint) this.tint.setXYZ(this.n, tint.r, tint.g, tint.b);
    this.n++;
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.mesh.instanceMatrix.needsUpdate = this.tint.needsUpdate = true;
  }

  /** Uploads it with the first picture, although nobody needs it yet. */
  rehearse(): void {
    this.mesh.count = Math.max(1, this.mesh.count);
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

// ---- simit ----

export function plate(): BufferGeometry {
  return merge([
    part(lathe([[0.02, 0], [0.0, 0.22], [0.012, 0.26], [0.045, 0.42], [0.072, 0.47], [0.076, 0.476], [0.066, 0.45], [0.035, 0.3], [0.032, 0]], 44), '#F6EFE2', 0.24),
    part(ring(0.073, 0.465, 0.008, 44), '#1F5FA8', 0.3),
    part(ring(0.05, 0.4, 0.004, 44), '#1F5FA8', 0.3),
  ]);
}

/** One bite of a simit, `share` of the circle around y; its ends show the soft inside. */
export function simitBite(share: number): BufferGeometry {
  const arc = share * Math.PI * 2;
  const R = 0.27;
  const parts = [part(new TorusGeometry(R, 0.088, 14, 12, arc).rotateX(Math.PI / 2).scale(1, 0.82, 1), '#A8561C', 0.55, 0, 1)];
  for (const [a, turn] of [[0, 0], [arc, Math.PI]] as const) {
    parts.push(part(new SphereGeometry(0.083, 12, 8, 0, Math.PI).scale(1, 0.82, 0.25), '#F3DDB0', 0.9, 0, 0.5, at(Math.cos(a) * R, 0, Math.sin(a) * R, 0, turn - a, 0)));
  }
  // Sesame, denser on top.
  for (let i = 0; i < 15; i++) {
    const a = ((i * 0.618) % 1) * arc;
    const b = 0.35 + ((i * 0.377) % 1) * 2.45;
    const r = R + Math.cos(b) * 0.086;
    parts.push(part(new SphereGeometry(0.0145, 6, 4).scale(1.7, 0.75, 1), i % 4 ? '#F5DFA6' : '#E2BE7A', 0.5, 0, 0,
      at(Math.cos(a) * r, Math.sin(b) * 0.074, Math.sin(a) * r, 0, i * 1.9, 0)));
  }
  return merge(parts).translate(0, 0.106, 0);
}

export function crumbs(): BufferGeometry {
  return merge(Array.from({ length: 11 }, (_, i) => part(new SphereGeometry(0.011 + (i % 3) * 0.005, 5, 4), i % 2 ? '#C77A34' : '#F5DFA6', 0.8, 0, 0,
    at(Math.cos(i * 2.4) * (0.06 + i * 0.02), 0.044, Math.sin(i * 2.4) * (0.06 + i * 0.02), 0, 0, 0, 1.3, 0.7, 1))));
}

/** Round copper tray with a rolled rim and three hanging arms folded down: just the tray. */
export function tray(): BufferGeometry {
  const parts = [
    part(lathe([[0, 0], [0, 0.6], [0.03, 0.655], [0.085, 0.69], [0.1, 0.7], [0.098, 0.68], [0.045, 0.64], [0.022, 0.58], [0.022, 0]], 56), '#C8743A', 0.34, 0.85, 0.7),
    part(ring(0.096, 0.692, 0.014, 56), '#E3A05E', 0.25, 0.9),
  ];
  for (const r of [0.52, 0.32]) parts.push(part(ring(0.022, r, 0.006, 48), '#8E4A20', 0.4, 0.8));
  for (let i = 0; i < 12; i++) {
    parts.push(part(new TorusGeometry(0.052, 0.005, 5, 12).rotateX(Math.PI / 2), '#8E4A20', 0.4, 0.8, 0, at(Math.cos((i / 12) * Math.PI * 2) * 0.42, 0.022, Math.sin((i / 12) * Math.PI * 2) * 0.42)));
  }
  return merge(parts);
}

// ---- what comes with the drinks ----

/** A flat round under a glass. */
export const mat = (r: number, color: string, edge: string, rough: number, metal = 0, grain = 0): BufferGeometry => merge([
  part(lathe([[0, 0], [0, r - 0.02], [0.01, r], [0.035, r], [0.045, r - 0.015], [0.045, 0]], 48), color, rough, metal, grain),
  part(ring(0.044, r - 0.045, 0.007, 48), edge, rough, metal),
  part(ring(0.044, r * 0.62, 0.005, 40), edge, rough, metal),
]);

/** Brass holder of the oralet glass: open tracery between two rings, a foot and a handle. */
export function zarf(): BufferGeometry {
  const brass = '#F0B94C';
  const parts = [
    part(lathe([[0, 0], [0, 0.2], [0.03, 0.215], [0.055, 0.17], [0.085, 0.16], [0.11, 0.235], [0.135, 0.265], [0.118, 0.255], [0.1, 0.2], [0.09, 0]], 40), brass, 0.28, 0.9, 0.3),
    part(ring(0.15, 0.272, 0.017), brass, 0.25, 0.9),
    part(ring(0.5, 0.303, 0.02), brass, 0.25, 0.9),
    part(ring(0.33, 0.302, 0.008), brass, 0.25, 0.9),
    part(new TorusGeometry(0.125, 0.021, 8, 20, Math.PI * 1.2).rotateZ(-Math.PI * 0.6), brass, 0.25, 0.9, 0, at(0.36, 0.33, 0)),
  ];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    for (const s of [1, -1]) {
      parts.push(part(new CylinderGeometry(0.009, 0.009, 0.375, 6), brass, 0.25, 0.9, 0, at(Math.cos(a) * 0.298, 0.325, Math.sin(a) * 0.298, s * 0.45, -a, 0.09)));
    }
    parts.push(part(new SphereGeometry(0.02, 8, 6), '#F4CF7A', 0.2, 0.9, 0, at(Math.cos(a) * 0.312, 0.325, Math.sin(a) * 0.312)));
  }
  return merge(parts);
}

/** Hammered copper mug, tinned inside. */
export function copperMug(inside: Inside): BufferGeometry {
  return merge([
    part(lathe([[0, 0], [0, 0.25], [0.02, 0.29], [0.1, 0.335], [0.3, 0.37], [0.52, 0.362], [0.74, 0.338], [0.9, 0.35], [0.945, 0.372]], 44), '#FFAA72', 0.3, 0.72, 0.4),
    part(lathe([...inside, [0.945, 0.372]].reverse() as unknown as Inside, 44), '#D8D2C6', 0.42, 0.45, 0.3),
    part(ring(0.945, 0.372, 0.017, 44), '#E8A566', 0.22, 0.9),
    part(ring(0.79, 0.341, 0.008, 44), '#8E4A20', 0.35, 0.85),
    part(ring(0.14, 0.349, 0.008, 44), '#8E4A20', 0.35, 0.85),
    part(new TorusGeometry(0.215, 0.03, 8, 24, Math.PI * 1.1).rotateZ(-Math.PI * 0.55).scale(0.86, 1.2, 1.35), '#D98A48', 0.28, 0.9, 0.2, at(0.36, 0.52, 0)),
  ]);
}

/** Wide porcelain mug with cobalt bands. */
export function salepCup(inside: Inside): BufferGeometry {
  const bands = [0.2, 0.62, 0.68].map((y, i) => part(ring(y, [0.362, 0.432, 0.438][i]!, i ? 0.008 : 0.006, 48), '#1C4790', 0.25));
  const dots = Array.from({ length: 14 }, (_, i) => part(new SphereGeometry(0.034, 10, 8).scale(1, 1, 0.3), i % 2 ? '#B4281F' : '#1C4790', 0.25, 0, 0,
    at(Math.sin((i / 14) * Math.PI * 2) * 0.412, 0.42, Math.cos((i / 14) * Math.PI * 2) * 0.412, 0, (i / 14) * Math.PI * 2)));
  return merge([
    part(lathe([[0.02, 0], [0.02, 0.2], [0, 0.215], [0, 0.25], [0.03, 0.262], [0.1, 0.312], [0.25, 0.38], [0.45, 0.412], [0.65, 0.434], [0.79, 0.452], [0.81, 0.446]], 48), '#FBF6EA', 0.2),
    part(lathe([...inside, [0.81, 0.446]].reverse() as unknown as Inside, 48), '#FBF6EA', 0.2),
    part(ring(0.805, 0.447, 0.011, 48), '#D9A441', 0.25, 0.8),
    part(new TorusGeometry(0.15, 0.034, 10, 22, Math.PI * 1.15).rotateZ(-Math.PI * 0.62).scale(1, 1.15, 0.85), '#FBF6EA', 0.2, 0, 0, at(0.43, 0.44, 0)),
    ...bands, ...dots,
  ]);
}

/** Saucer with a rim in one colour and, if wanted, something lying on it. */
export function saucer(r: number, rim: string, extra: BufferGeometry[] = []): BufferGeometry {
  const s = r / 0.615;
  return merge([
    part(lathe(([
      [0.02, 0], [0.02, 0.26], [0.0, 0.28], [0.01, 0.32], [0.075, 0.5], [0.12, 0.6], [0.13, 0.615], [0.14, 0.6], [0.095, 0.48], [0.055, 0.36], [0.05, 0.3], [0.05, 0],
    ] as const).map(([y, x]) => [y, x * s] as const), 48), '#F8F2E6', 0.22),
    part(ring(0.13, r - 0.012, 0.009, 48), rim, 0.28),
    ...extra,
  ]);
}

export const cinnamon = (): BufferGeometry[] => [0.028, -0.028].map((z, i) =>
  part(new CylinderGeometry(0.027, 0.027, 0.42, 10, 1).rotateZ(Math.PI / 2), i ? '#8A4B22' : '#9C5A2C', 0.8, 0, 1, at(0.06, 0.122, 0.5 + z, 0.0, 0.25, 0)));

/** A straw that leans on the rim; `stripes` in a second colour. */
export function straw(high: number, lean: number, color: string, stripe: string): BufferGeometry[] {
  const n = 13;
  return Array.from({ length: n }, (_, i) => part(new CylinderGeometry(0.026, 0.026, high / n, 10, 1, false), i % 2 ? stripe : color, 0.45, 0, 0,
    new Matrix4().makeRotationZ(-lean).multiply(new Matrix4().makeTranslation(0, (i + 0.5) * (high / n), 0)).premultiply(new Matrix4().makeTranslation(-0.12, 0.09, 0.02))));
}

/** A slice of kiwi that leans on the foot of its glass. */
export function kiwiSlice(where: number): BufferGeometry[] {
  const put = new Matrix4().makeRotationY(-where).multiply(at(0.475, 0.195, 0, 0, 0, -0.35));
  const disc = (r: number, t: number, color: string, grain = 0.2) => part(new CylinderGeometry(r, r, t, 32), color, grain > 0.5 ? 0.9 : 0.35, 0, grain, put);
  const out = [disc(0.178, 0.05, '#7B5426', 1), disc(0.166, 0.056, '#4FA51C'), disc(0.135, 0.06, '#8FDB3C'), disc(0.05, 0.066, '#FBF8D2', 0)];
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * Math.PI * 2;
    out.push(part(new SphereGeometry(0.012, 6, 4).scale(1.7, 0.6, 1), '#17130C', 0.4, 0, 0, put.clone().multiply(at(Math.cos(a) * 0.08, 0.031, Math.sin(a) * 0.08, 0, -a, 0))));
  }
  return out;
}

/** A small banana that lies around the foot of its glass. */
export function banana(where: number): BufferGeometry[] {
  const [R, arc] = [0.45, 1.5];
  const from = where - arc / 2;
  const g = new TorusGeometry(R, 0.082, 10, 26, arc);
  const p = g.getAttribute('position') as BufferAttribute;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.y, v.x);
    const k = Math.max(0.24, Math.sin(Math.min(1, Math.max(0, a / arc)) * Math.PI) ** 0.45);
    const [cx, cy] = [Math.cos(a) * R, Math.sin(a) * R];
    // Its ends point upwards a little.
    p.setXYZ(i, cx + (v.x - cx) * k, cy + (v.y - cy) * k, v.z * k - (1 - k) * 0.05);
  }
  const turn = new Matrix4().makeTranslation(0, 0.155, 0).multiply(new Matrix4().makeRotationY(-from));
  const tip = (a: number, r: number, long: number) => part(new CylinderGeometry(r, r * 1.15, long, 8).rotateX(Math.PI / 2), '#5A3A18', 0.8, 0, 0.6,
    turn.clone().multiply(at(Math.cos(a) * R, 0.038, Math.sin(a) * R, 0, -a, 0)));
  return [part(g.rotateX(Math.PI / 2), '#FFD52E', 0.5, 0, 0.35, turn), tip(-0.05, 0.022, 0.1), tip(arc + 0.015, 0.02, 0.04)];
}

/** Half a slit slice of lemon on the rim; it leans back, so that its face catches the lamp. */
export function lemonSlice(x: number, y: number, z: number, turn: number): BufferGeometry[] {
  const put = new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeRotationY(turn)).multiply(new Matrix4().makeRotationX(-0.75));
  const disc = (r: number, t: number) => new CylinderGeometry(r, r, t, 30).rotateX(Math.PI / 2);
  const out = [part(disc(0.215, 0.034), '#FFD21E', 0.5, 0, 0.3, put), part(disc(0.194, 0.038), '#FFF8DC', 0.6, 0, 0, put)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const wedge = new Shape();
    wedge.moveTo(0.03, 0).lineTo(0.155, -0.046).quadraticCurveTo(0.178, 0, 0.155, 0.046).lineTo(0.03, 0);
    out.push(part(new ExtrudeGeometry(wedge, { depth: 0.043, bevelEnabled: false, curveSegments: 3 }).translate(0, 0, -0.0215).rotateZ(a), '#FFE24E', 0.35, 0, 0.2, put));
  }
  return out;
}

export function mint(x: number, y: number, z: number): BufferGeometry[] {
  return [0, 1.1, -1.0].map((a, i) => part(new SphereGeometry(0.1, 10, 6).scale(1, 0.16, 0.55).translate(0.085, 0, 0), i ? '#3E9A46' : '#57B65A', 0.6, 0, 0.8,
    at(x, y + i * 0.012, z, 0, a, 0.35)));
}

/** Crown cap of a bottle, lying on its back. */
export function crownCap(x: number, z: number): BufferGeometry[] {
  const points: Vector2[] = [];
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2;
    const r = 0.115 + (i % 2 ? 0.012 : -0.004);
    points.push(new Vector2(Math.cos(a) * r, Math.sin(a) * r));
  }
  const g = new ExtrudeGeometry(new Shape(points), { depth: 0.045, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2 });
  return [
    part(g.rotateX(-Math.PI / 2), '#C22C22', 0.3, 0.55, 0, at(x, 0.018, z, 0.1, 0, 0)),
    part(new CylinderGeometry(0.075, 0.075, 0.01, 24), '#F6EFE2', 0.4, 0, 0, at(x, 0.082, z, 0.1, 0, 0)),
  ];
}

// ---- faces ----

/** A round brass frame around the origin, radius 1, open towards +z, with the loop of a medal on top. */
export function portraitFrame(): BufferGeometry {
  const brass = '#E8B048';
  const turn = (g: BufferGeometry) => g.rotateX(Math.PI / 2);
  return merge([
    part(turn(lathe([[-0.07, 0], [-0.07, 0.9], [-0.05, 0.96], [0.0, 1.0], [0.05, 0.985], [0.075, 0.95], [0.06, 0.915], [0.02, 0.89], [0.0, 0.87]], 56)), brass, 0.3, 0.75, 0.15),
    part(new TorusGeometry(0.885, 0.014, 6, 56).translate(0, 0, 0.035), '#6B3F16', 0.5, 0.4),
    part(new TorusGeometry(0.075, 0.022, 8, 18).translate(0, 1.06, 0), brass, 0.28, 0.8),
  ]);
}

// ---- things that fly ----

/** A felt house slipper, toe at +x. */
export function slipper(): BufferGeometry {
  const sole = new Shape();
  sole.moveTo(-0.44, 0).bezierCurveTo(-0.46, 0.2, -0.16, 0.13, 0.0, 0.15).bezierCurveTo(0.2, 0.2, 0.47, 0.22, 0.46, 0)
    .bezierCurveTo(0.46, -0.2, 0.18, -0.21, 0.0, -0.15).bezierCurveTo(-0.16, -0.12, -0.46, -0.19, -0.44, 0);
  const flat = (depth: number, k: number) => new ExtrudeGeometry(sole, { depth, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 10 })
    .rotateX(-Math.PI / 2).scale(k, 1, k);
  // The upper is half a stretched ball over the toes, open towards the heel.
  const upper = new SphereGeometry(0.2, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.28, 0.95, 1.0);
  const trim = new TorusGeometry(0.175, 0.021, 8, 22, Math.PI).scale(1.02, 0.92, 1);
  return merge([
    part(flat(0.05, 1), '#3A2114', 0.8, 0, 0.6),
    part(flat(0.035, 0.94), '#D8B98A', 0.95, 0, 0.8, at(0, 0.06, 0)),
    part(upper, '#A82A34', 0.92, 0, 0.9, at(0.215, 0.07, 0)),
    part(trim, '#F1E3C4', 0.95, 0, 0.8, at(0.06, 0.075, 0, 0, Math.PI / 2, 0.0)),
    part(new SphereGeometry(0.052, 12, 10), '#F1E3C4', 0.98, 0, 0.9, at(0.2, 0.265, 0)),
  ]).translate(0, 0.012, 0);
}

/** A rose lying down, blossom at +x. */
export function rose(): BufferGeometry {
  const parts: BufferGeometry[] = [part(new CylinderGeometry(0.017, 0.021, 0.78, 8).rotateZ(Math.PI / 2), '#2F7A3A', 0.7, 0, 0.5, at(-0.2, 0.06, 0, 0, 0, 0.05))];
  for (const [x, a, s] of [[-0.18, 0.7, 1], [-0.32, -0.8, 1], [0.0, -0.6, 0.8]] as const) {
    parts.push(part(new SphereGeometry(0.12, 10, 6).scale(1.15, 0.12, 0.5).translate(0.12, 0, 0), '#3C9148', 0.65, 0, 0.8, at(x, 0.075, 0, 0.2, a, 0.2, s, s, s)));
  }
  for (const [x, z] of [[-0.42, 0.02], [-0.24, -0.02], [-0.07, 0.02]] as const) parts.push(part(new ConeGeometry(0.012, 0.045, 5), '#2F7A3A', 0.6, 0, 0, at(x, 0.09, z)));
  // Petals in three turns, each a shell that opens a little more.
  const heart = new Matrix4().makeTranslation(0.29, 0.15, 0).multiply(new Matrix4().makeRotationZ(-1.05));
  parts.push(part(new SphereGeometry(0.075, 12, 10).scale(1, 1.15, 1), '#8E0F22', 0.55, 0, 0.4, heart));
  for (const [n, r, open, color] of [[3, 0.05, 0.12, '#A8142A'], [5, 0.085, 0.42, '#C41D35'], [6, 0.115, 0.8, '#DB3349']] as const) {
    for (let i = 0; i < n; i++) {
      const petal = new SphereGeometry(0.115, 10, 8, 0, Math.PI, 0.25, Math.PI * 0.55).scale(0.95, 1.05, 0.5).translate(0, -0.02, 0);
      parts.push(part(petal, color, 0.6, 0, 0.4,
        heart.clone().multiply(new Matrix4().makeRotationY((i / n) * Math.PI * 2 + r * 9)).multiply(at(0, 0.01, r * 0.75, open, 0, 0))));
    }
  }
  return merge(parts);
}

export function tomato(): BufferGeometry {
  const body = new SphereGeometry(0.25, 28, 18);
  const p = body.getAttribute('position') as BufferAttribute;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x);
    const k = 1 + 0.045 * Math.cos(a * 6) * (1 - Math.abs(v.y) * 2.4);
    const dent = Math.max(0, v.y - 0.17) * 1.1;
    p.setXYZ(i, v.x * k * 1.08, (v.y - dent) * 0.86, v.z * k * 1.08);
  }
  body.computeVertexNormals();
  const parts = [part(body, '#D3271B', 0.18, 0, 0.25)];
  for (let i = 0; i < 5; i++) {
    parts.push(part(new SphereGeometry(0.075, 8, 5).scale(1.35, 0.16, 0.4).translate(0.085, 0, 0), '#3F8A3C', 0.6, 0, 0.6, at(0, 0.172, 0, 0, (i / 5) * Math.PI * 2, -0.22)));
  }
  parts.push(part(new CylinderGeometry(0.013, 0.02, 0.09, 7), '#4E7A34', 0.7, 0, 0, at(0, 0.21, 0, 0.15)));
  return merge(parts).translate(0, 0.2, 0);
}

export function sugarCube(): BufferGeometry {
  const h = 0.085;
  const s = new Shape().moveTo(-h, -h).lineTo(h, -h).lineTo(h, h).lineTo(-h, h).lineTo(-h, -h);
  return part(new ExtrudeGeometry(s, { depth: 0.13, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 2 }).translate(0, 0, -0.065), '#FFFDF6', 0.75, 0, 0.35);
}

/** The evil eye bead, facing +z, hanging from its string. The origin is where the string begins. */
export function bead(): BufferGeometry {
  const disc = (r: number, t: number, z: number, y = -0.66) => new SphereGeometry(r, 30, 12).scale(1, 1, t / r).translate(0, y, z);
  return merge([
    part(new CylinderGeometry(0.011, 0.011, 0.32, 6), '#E9DDC0', 0.9, 0, 0, at(0, -0.14, 0)),
    part(new TorusGeometry(0.05, 0.014, 8, 16), '#D9A441', 0.25, 0.9, 0, at(0, -0.36, 0)),
    part(disc(0.285, 0.085, 0), '#123F9E', 0.08),
    ...[1, -1].flatMap((s) => [
      part(disc(0.185, 0.03, 0.066 * s), '#F7F4EA', 0.12), part(disc(0.125, 0.028, 0.08 * s), '#5AB4E6', 0.1), part(disc(0.062, 0.024, 0.098 * s), '#0B0D18', 0.08),
    ]),
    part(new SphereGeometry(0.04, 10, 8), '#D9A441', 0.25, 0.9, 0, at(0, -0.29, 0)),
  ]);
}

/** A folded paper plane, nose at +x. */
export function paperPlane(): BufferGeometry {
  const pos: number[] = [];
  const tri = (...p: number[]) => {
    pos.push(...p);
    // Seen from below as well.
    pos.push(...p.slice(0, 3), ...p.slice(6, 9), ...p.slice(3, 6));
  };
  const nose = [0.52, 0.12, 0];
  for (const s of [1, -1]) {
    tri(...nose, -0.42, 0.155, 0.36 * s, -0.42, 0.13, 0.035 * s);
    tri(...nose, -0.42, 0.13, 0.035 * s, -0.42, -0.03, 0);
    // The fold that lies double on the wing.
    tri(0.5, 0.127, 0.004 * s, -0.2, 0.158, 0.2 * s, -0.2, 0.146, 0.05 * s);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  const line = part(new CylinderGeometry(0.006, 0.006, 0.9, 4).rotateZ(Math.PI / 2), '#8FA4C4', 0.8, 0, 0, at(0.05, 0.142, 0, 0, 0, -0.03));
  return merge([part(g, '#FAF7EE', 0.85, 0, 0.1), line]).translate(0, 0.035, 0);
}

/** An okey tile that shows a red star, lying on its back. */
export function okey(): BufferGeometry {
  const w = 0.27;
  const h = 0.38;
  const r = 0.05;
  const s = new Shape();
  s.moveTo(-w + r, -h).lineTo(w - r, -h).quadraticCurveTo(w, -h, w, -h + r).lineTo(w, h - r).quadraticCurveTo(w, h, w - r, h)
    .lineTo(-w + r, h).quadraticCurveTo(-w, h, -w, h - r).lineTo(-w, -h + r).quadraticCurveTo(-w, -h, -w + r, -h);
  const star = new Shape(Array.from({ length: 10 }, (_, i) => {
    const k = i % 2 ? 0.062 : 0.15;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    return new Vector2(Math.cos(a) * k, Math.sin(a) * k + 0.075);
  }));
  const flat = (shape: Shape, depth: number, bevel: number) => new ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6,
  }).rotateX(-Math.PI / 2);
  return merge([
    part(flat(s, 0.1, 0.02), '#F3E9D2', 0.28, 0, 0, at(0, 0.02, 0)),
    part(flat(star, 0.012, 0), '#C22C22', 0.35, 0, 0, at(0, 0.138, 0)),
    part(new CylinderGeometry(0.052, 0.052, 0.012, 20), '#C22C22', 0.35, 0, 0, at(0, 0.144, 0.19)),
    part(new CylinderGeometry(0.026, 0.026, 0.014, 16), '#F3E9D2', 0.35, 0, 0, at(0, 0.145, 0.19)),
  ]);
}

/** A gloved left hand, palm towards +z, fingers up. White, so that it takes the colour of its seat. */
export function hand(): BufferGeometry {
  const finger = (x: number, y: number, long: number, lean: number) =>
    part(new CapsuleGeometry(0.052, long, 4, 10), '#FFFFFF', 0.85, 0, 0.3, at(x, y, 0, 0, 0, lean));
  return merge([
    part(new SphereGeometry(0.2, 18, 14).scale(0.98, 1.1, 0.42), '#FFFFFF', 0.85, 0, 0.3, at(0, 0.24, 0)),
    finger(-0.14, 0.5, 0.17, 0.16), finger(-0.045, 0.55, 0.22, 0.05), finger(0.05, 0.54, 0.21, -0.05), finger(0.14, 0.47, 0.15, -0.16),
    finger(-0.23, 0.29, 0.13, 0.85),
    part(lathe([[-0.12, 0.13], [-0.13, 0.17], [-0.06, 0.18], [0.05, 0.155], [0.08, 0.12]], 24).scale(1, 1, 0.62), '#F3E9D2', 0.7, 0, 0.4),
  ]);
}

/** An eight-panelled cloth cap, peak at +x. */
export function cap(): BufferGeometry {
  const crown = new SphereGeometry(0.38, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = crown.getAttribute('position') as BufferAttribute;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x);
    const wide = 1 + 0.16 * Math.sin(Math.min(1, v.y / 0.26) * Math.PI) - 0.018 * Math.abs(Math.cos(a * 4)) ** 14;
    p.setXYZ(i, v.x * wide + v.y * 0.1, v.y * 0.62, v.z * wide);
  }
  crown.computeVertexNormals();
  const peak = new Shape();
  peak.moveTo(0, -0.31).quadraticCurveTo(0.36, -0.28, 0.36, 0).quadraticCurveTo(0.36, 0.28, 0, 0.31).quadraticCurveTo(0.12, 0, 0, -0.31);
  return merge([
    part(crown, '#6B5B4A', 0.96, 0, 1, at(0, 0.075, 0)),
    part(lathe([[0, 0.372], [0.09, 0.378], [0.09, 0.35], [0, 0.35]], 36), '#574939', 0.96, 0, 1),
    part(new ExtrudeGeometry(peak, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2, curveSegments: 14 }).rotateX(-Math.PI / 2),
      '#574939', 0.95, 0, 1, at(0.235, 0.02, 0, 0, 0, -0.14)),
    part(new SphereGeometry(0.034, 10, 8).scale(1, 0.55, 1), '#574939', 0.9, 0, 0.6, at(0.024, 0.315, 0)),
    part(new BoxGeometry(0.02, 0.055, 0.11), '#D9A441', 0.35, 0.8, 0, at(-0.372, 0.045, 0)),
  ]);
}
