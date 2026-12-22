import { CircleGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Vector2 } from 'three';
import type { BufferGeometry, Material } from 'three';
import { bodyMaterial, topMaterial, twice } from './materials';
import type { Inside, Look, Uniforms } from './materials';
import { banana, cinnamon, copperMug, Copies, crownCap, kiwiSlice, lemonSlice, mat, mint, salepCup, saucer, straw, zarf } from './solids';
import { merge } from './pieces';
import type { Drink } from './types';

/*
 * The drinks besides tea and coffee. Each has its own glass, but all are put together from the same few parts: something
 * under it that stays on the table, the vessel, its glass, what is in it, and the surface of that.
 */

/** What differs between drinks when they are poured, lifted and tilted. Heights count from the foot of the vessel. */
export interface Vessel {
  /** The furthest it leans while somebody drinks. */
  lean: number;
  low: number; full: number;
  rim: number; mouth: number;
  pivot: number;
  /** Where the foot stands above the felt. */
  rest: number;
  /** How strongly it steams. */
  steam: number;
  /** Warm light on the felt around it. */
  shine: number;
}

export type Mixed = Exclude<Drink, 'cay' | 'kahve'>;

interface Recipe {
  vessel: Vessel;
  inside: Inside;
  glass?: Inside;
  /** What is seen through the glass: dark and bright colour, how dense, how it shines by itself. */
  body?: { deep: string; bright: string; dense: number; shine: number };
  look: Look;
  under: () => BufferGeometry;
  solid?: () => BufferGeometry;
  /** A tea spoon lies on its saucer, and a fruit in the direction `FRUIT_AT`. */
  spoon?: true;
}

/** Inside of the slim-waisted glass: height, radius. */
export const GLASS: Inside = [
  [0.05, 0.0], [0.055, 0.17], [0.1, 0.245], [0.2, 0.3], [0.32, 0.312], [0.46, 0.285], [0.62, 0.238], [0.74, 0.222], [0.86, 0.228],
  [1.0, 0.25], [1.16, 0.285], [1.32, 0.33],
];
const tall: Inside = [[0.07, 0], [0.075, 0.2], [0.11, 0.222], [0.5, 0.238], [1.0, 0.262], [1.42, 0.285]];
const highball: Inside = [[0.08, 0], [0.085, 0.215], [0.12, 0.24], [0.6, 0.275], [1.2, 0.322]];
const low: Inside = [[0.07, 0], [0.075, 0.21], [0.11, 0.235], [0.5, 0.262], [0.92, 0.295]];
const tulip: Inside = [[0.12, 0], [0.13, 0.15], [0.19, 0.225], [0.36, 0.268], [0.56, 0.268], [0.76, 0.262], [0.96, 0.29], [1.12, 0.33]];
const mug: Inside = [[0.07, 0], [0.075, 0.24], [0.12, 0.3], [0.3, 0.342], [0.52, 0.334], [0.74, 0.312], [0.9, 0.325], [0.93, 0.345]];
const cup: Inside = [[0.08, 0], [0.085, 0.2], [0.14, 0.29], [0.28, 0.352], [0.48, 0.386], [0.66, 0.408], [0.79, 0.43]];

/** Where on the saucer the fruit lies, as an angle around the glass. */
export const FRUIT_AT = 2.75;

/** The outside of a glass from its inside: a wall, a thick foot, a rounded lip. */
const wall = (inside: Inside, thick: number): Inside => {
  const [top, r] = inside.at(-1)!;
  const foot = inside[1]![1] + thick;
  return [
    [0, 0], [0, foot - 0.02], [0.012, foot], ...inside.slice(2).map(([y, x]) => [y, x + thick] as const),
    [top + 0.013, r + thick * 0.75], [top + 0.013, r + thick * 0.25], ...[...inside].reverse(),
  ];
};

export const RECIPES: Record<Mixed, Recipe> = {
  oralet: {
    vessel: { lean: 0.55, low: 0.15, full: 0.98, rim: 1.12, mouth: 0.33, pivot: 0.6, rest: 0.054, steam: 0.9, shine: 0.5 },
    inside: tulip, glass: wall(tulip, 0.016), look: 'oralet',
    body: { deep: '#B02B00', bright: '#FF7E12', dense: 0.97, shine: 1 },
    under: () => saucer(0.56, '#D9A441'), solid: zarf,
  },
  // Relatives of the oralet in the tea glass; the fruit on the saucer tells them apart without their colour.
  kivi: {
    vessel: { lean: 0.5, low: 0.07, full: 1.1, rim: 1.32, mouth: 0.33, pivot: 0.72, rest: 0.054, steam: 0.9, shine: 0.12 },
    inside: GLASS, glass: wall(GLASS, 0.018), look: 'kivi',
    body: { deep: '#3E9E06', bright: '#9BEF35', dense: 0.93, shine: 0.95 },
    under: () => saucer(0.615, '#4E8F22', kiwiSlice(FRUIT_AT)), spoon: true,
  },
  muz: {
    vessel: { lean: 0.5, low: 0.07, full: 1.1, rim: 1.32, mouth: 0.33, pivot: 0.72, rest: 0.054, steam: 0.9, shine: 0.2 },
    inside: GLASS, glass: wall(GLASS, 0.018), look: 'muz',
    body: { deep: '#FFBE0E', bright: '#FFDC4C', dense: 1, shine: 0.85 },
    under: () => saucer(0.615, '#8A5A24', banana(FRUIT_AT)), spoon: true,
  },
  ayran: {
    vessel: { lean: 0.8, low: 0.12, full: 0.86, rim: 0.93, mouth: 0.345, pivot: 0.5, rest: 0.045, steam: 0, shine: 0 },
    inside: mug, look: 'ayran',
    under: () => mat(0.54, '#6B3F22', '#C99A5A', 0.6, 0, 1), solid: () => copperMug(mug),
  },
  gazoz: {
    vessel: { lean: 0.5, low: 0.12, full: 1.24, rim: 1.42, mouth: 0.285, pivot: 0.76, rest: 0.045, steam: 0, shine: 0 },
    inside: tall, glass: wall(tall, 0.018), look: 'gazoz',
    body: { deep: '#B4E07A', bright: '#F0FFC4', dense: 0.78, shine: 1.25 },
    under: () => merge([mat(0.5, '#F4EFE2', '#C22C22', 0.9, 0, 0.5), ...crownCap(0.37, 0.36)]),
    solid: () => merge(straw(1.68, 0.17, '#F7F3E8', '#C8281E')),
  },
  salep: {
    vessel: { lean: 0.8, low: 0.14, full: 0.7, rim: 0.79, mouth: 0.43, pivot: 0.42, rest: 0.054, steam: 0.8, shine: 0.14 },
    inside: cup, look: 'salep',
    under: () => saucer(0.66, '#1C4790', cinnamon()), solid: () => salepCup(cup),
  },
  limonata: {
    vessel: { lean: 0.5, low: 0.13, full: 1.04, rim: 1.2, mouth: 0.322, pivot: 0.64, rest: 0.045, steam: 0, shine: 0 },
    inside: highball, glass: wall(highball, 0.018), look: 'limonata',
    body: { deep: '#FFC814', bright: '#FFF07A', dense: 0.92, shine: 1.25 },
    under: () => mat(0.52, '#2F7D5B', '#EBD9A0', 0.9, 0, 0.8),
    solid: () => merge([...lemonSlice(0.3, 1.2, 0.13, 0.5), ...straw(1.5, 0.2, '#F6D23B', '#F7F3E8'), ...mint(-0.02, 1.075, 0.16)]),
  },
  su: {
    vessel: { lean: 0.6, low: 0.11, full: 0.8, rim: 0.92, mouth: 0.295, pivot: 0.5, rest: 0.054, steam: 0, shine: 0 },
    inside: low, glass: wall(low, 0.02), look: 'su',
    body: { deep: '#6FB6CC', bright: '#D6F2F8', dense: 0.36, shine: 0.2 },
    under: () => saucer(0.54, '#7FA9BD'),
  },
};

/** All glasses of one drink on the table. */
export class Glasses {
  readonly meshes: InstancedMesh[] = [];
  private readonly under: Copies;
  private readonly solid: Copies | null;
  private readonly glass: InstancedMesh | null = null;
  private readonly body: InstancedMesh | null = null;
  private readonly top: InstancedMesh;
  private readonly iBody: InstancedBufferAttribute | null = null;
  private readonly iFlow: InstancedBufferAttribute;
  private readonly iBrew: InstancedBufferAttribute;
  private readonly own: { dispose(): void }[] = [];
  private n = 0;

  constructor(kind: Mixed, uniforms: Uniforms, props: Material, clear: Material[], capacity: number) {
    const { inside, glass, body, look, under, solid } = RECIPES[kind];
    const add = (g: BufferGeometry, m: Material | Material[], order: number) => {
      const mesh = new InstancedMesh(g, m, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      this.own.push(g, mesh);
      this.meshes.push(mesh);
      return mesh;
    };
    const attr = (g: BufferGeometry, name: string, size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    const lathe = (p: Inside, sides: number) => new LatheGeometry(p.map(([y, r]) => new Vector2(r, y)), sides);
    this.under = new Copies(under, props, capacity);
    this.solid = solid ? new Copies(solid, props, capacity) : null;
    this.meshes.push(this.under.mesh);
    if (this.solid) this.meshes.push(this.solid.mesh);
    if (body) {
      const g = lathe(inside.map(([y, r]) => [y, Math.max(0, r - 0.01)] as const), 32);
      this.iBody = attr(g, 'iTea', 4);
      const m = bodyMaterial(uniforms, new Color(body.deep), new Color(body.bright), body.dense, body.shine, look);
      this.own.push(m);
      this.body = add(g, m, 4);
    }
    const disc = new CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    this.iFlow = attr(disc, 'iFlow', 4);
    this.iBrew = attr(disc, 'iBrew', 2);
    const surface = topMaterial(uniforms, inside, look);
    this.own.push(surface);
    this.top = add(disc, surface, 5);
    this.top.receiveShadow = true;
    if (glass) this.glass = add(twice(lathe(glass, 36)), clear, 6);
  }

  carve(): boolean {
    return this.under.carve() || (this.solid?.carve() ?? false);
  }

  begin(): void {
    this.n = 0;
    this.under.begin();
    this.solid?.begin();
  }

  /** `vessel`: where it is and how it leans; `stand`: what stays below; `slopeX`, `slopeZ`: how its content lies in it. */
  push(vessel: Matrix4, stand: Matrix4, level: number, y: number, slopeX: number, slopeZ: number, seed: number): void {
    const { n } = this;
    this.under.push(stand);
    this.solid?.push(vessel);
    this.glass?.setMatrixAt(n, vessel);
    this.body?.setMatrixAt(n, vessel);
    this.iBody?.setXYZW(n, y, seed, slopeX, slopeZ);
    this.iFlow.setXYZW(n, slopeX, slopeZ, y, 0.008);
    this.iBrew.setXY(n, level, seed);
    this.top.setMatrixAt(n, M.copy(vessel).multiply(UP.makeTranslation(0, y, 0)));
    this.n++;
  }

  end(): void {
    this.under.end();
    this.solid?.end();
    for (const m of [this.glass, this.body, this.top]) {
      if (!m) continue;
      m.count = this.n;
      m.visible = this.n > 0;
      if (this.n) m.instanceMatrix.needsUpdate = true;
    }
    if (!this.n) return;
    this.iFlow.needsUpdate = this.iBrew.needsUpdate = true;
    if (this.iBody) this.iBody.needsUpdate = true;
  }

  rehearse(): void {
    for (const m of this.meshes) {
      m.count = Math.max(1, m.count);
      m.visible = true;
    }
  }

  dispose(): void {
    this.under.dispose();
    this.solid?.dispose();
    for (const x of this.own) x.dispose();
  }
}

const M = new Matrix4();
const UP = new Matrix4();
