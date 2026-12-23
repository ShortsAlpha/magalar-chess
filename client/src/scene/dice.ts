import { BoxGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from 'three';
import type { BufferAttribute, BufferGeometry, Texture } from 'three';
import type { PieceType, Seat } from '@shared';
import { FELT_Y } from './board';
import { GLYPH_ORDER } from './glyphs';
import { patch } from './materials';
import type { Uniforms } from './materials';
import { poseOfDie, SIDES, throwOf } from './roll';
import type { DicePlaces, Throw } from './roll';
import type { Pt } from './shape';

type Pair = readonly [PieceType, PieceType];

/** What the throws have to know about the table. */
export interface DiceTable { places: DicePlaces; angles: readonly number[]; frame: Pt[]; radius: number; viewer: number }

/** The two dice of Zar: ivory with brass edges, a piece on every side. */
export class Dice {
  readonly group = new Group();
  private readonly mesh: InstancedMesh;
  private readonly material: MeshStandardMaterial;
  private table: DiceTable | null = null;
  private shown: Throw | null = null;
  /** How far the throw is, and how large the dice are while they are taken away. */
  private k = 1;
  private size = 1;
  private dirty = true;

  constructor(uniforms: Uniforms, glyphs: Texture) {
    this.material = dieMaterial(uniforms, glyphs);
    this.mesh = new InstancedMesh(dieGeometry(), this.material, 2);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.group.add(this.mesh);
  }

  /** The table has another shape or is seen from elsewhere: what lies there moves along. */
  place(table: DiceTable): void {
    this.table = table;
    if (this.shown) this.lay(this.shown.seat, this.shown.faces, this.shown.seed);
  }

  private lay(seat: Seat, faces: Pair, seed: number): void {
    const t = this.table;
    this.shown = t && t.places.at[seat] ? throwOf(seat, faces, t.angles[seat]!, t.places, t.frame, t.radius, t.viewer, seed) : null;
    this.dirty = true;
  }

  /** Gets a throw ready; `at` moves it on from 0 to 1. */
  start(seat: Seat, faces: Pair, seed: number): void {
    this.lay(seat, faces, seed);
    this.k = 0;
    this.size = 1;
  }

  at(k: number): void {
    this.k = k;
    this.dirty = true;
  }

  /** Taken off the felt: 1 = still there, 0 = gone. */
  fade(size: number): void {
    this.size = size;
    if (size <= 0) this.shown = null;
    this.dirty = true;
  }

  /** What lies there when nothing moves. */
  settle(faces: Pair | null, seat: Seat | null, seed: number): void {
    const same = this.shown && faces && seat === this.shown.seat && faces[0] === this.shown.faces[0] && faces[1] === this.shown.faces[1];
    if (!same) {
      if (faces && seat !== null) this.lay(seat, faces, seed);
      else this.shown = null;
    }
    this.k = this.size = 1;
    this.dirty = true;
  }

  /** What is on the felt, for tests and for sparkles. */
  get faces(): Pair | null {
    return this.shown?.faces ?? null;
  }

  spot(die: 0 | 1): Vector3 {
    const p = this.shown ? poseOfDie(this.shown, die, this.k) : { x: 0, y: 0, z: 0 };
    return new Vector3(p.x, FELT_Y + p.y, p.z);
  }

  rehearse(): void {
    this.mesh.visible = true;
    this.dirty = true;
  }

  update(hidden: boolean): void {
    if (!this.dirty) return;
    this.dirty = false;
    const t = hidden ? null : this.shown;
    this.mesh.visible = t !== null;
    if (!t) return;
    for (const die of [0, 1] as const) {
      const p = poseOfDie(t, die, this.k);
      const s = Math.max(0.001, t.size * this.size);
      const m = p.m;
      M.set(
        m[0]! * s, m[3]! * s, m[6]! * s, p.x,
        m[1]! * s, m[4]! * s, m[7]! * s, FELT_Y + 0.004 + p.y,
        m[2]! * s, m[5]! * s, m[8]! * s, p.z,
        0, 0, 0, 1,
      );
      this.mesh.setMatrixAt(die, M);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}

const M = new Matrix4();
/** Radius of the rounded edges of a die with edges of length 1. */
const ROUND = 0.13;

function dieGeometry(): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1, 10, 10, 10);
  const p = g.getAttribute('position') as BufferAttribute;
  const n = g.getAttribute('normal') as BufferAttribute;
  const v = new Vector3();
  const core = new Vector3();
  const inner = 0.5 - ROUND;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    core.copy(v).clampScalar(-inner, inner);
    v.sub(core);
    // On the flat part the way out is the side's own direction.
    if (v.lengthSq() < 1e-9) v.fromBufferAttribute(n, i);
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    p.setXYZ(i, core.x + v.x * ROUND, core.y + v.y * ROUND, core.z + v.z * ROUND);
  }
  g.deleteAttribute('uv');
  return g;
}

function dieMaterial(uniforms: Uniforms, glyphs: Texture): MeshStandardMaterial {
  const vec = (a: readonly number[]) => `vec3(${a.map((x) => x.toFixed(1)).join()})`;
  const sides = SIDES.map(({ type, n, u, v }) => {
    const i = GLYPH_ORDER.indexOf(type);
    return `if (dot(p, ${vec(n)}) > best) { best = dot(p, ${vec(n)}); on = vec2(dot(p, ${vec(u)}), dot(p, ${vec(v)})); cell = vec2(${(i % 3).toFixed(1)}, ${Math.floor(i / 3).toFixed(1)}); }`;
  }).join('\n');
  return patch(new MeshStandardMaterial({ roughness: 0.3, envMapIntensity: 0.9 }), { ...uniforms, uGlyphs: { value: glyphs } }, 'die', {
    vertexPars: 'varying vec3 vIn; varying float vUp;',
    vertex: 'vIn = position; vUp = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;',
    pars: 'uniform sampler2D uGlyphs; uniform sampler2D uSurface; varying vec3 vIn; varying float vUp;',
    color: /* glsl */`
vec3 p = vIn * 2.0;
float best = 0.0; vec2 on = vec2(0.0); vec2 cell = vec2(0.0);
${sides}
vec2 q = on / 0.80 * 0.5 + 0.5;
vec2 ink = (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0)
  ? texture2D(uGlyphs, vec2((cell.x + q.x) / 3.0, 1.0 - (cell.y + 1.0 - q.y) / 2.0)).rg : vec2(0.0);
float glyph = smoothstep(0.35, 0.65, ink.r) * (1.0 - smoothstep(0.35, 0.65, ink.g));
float outer = max(abs(on.x), abs(on.y));
float brass = smoothstep(0.80, 0.84, outer);
float cloud = texture2D(uSurface, on * 0.4 + cell).b;
vec3 ivory = vec3(0.86, 0.78, 0.60) * (0.90 + 0.18 * cloud);
// Only the side on top counts: the others step back.
float top = smoothstep(0.35, 0.92, vUp);
ivory *= mix(0.42, 1.08, top); glyph *= mix(0.45, 1.0, top);
diffuseColor.rgb = mix(mix(ivory, vec3(0.10, 0.02, 0.01), glyph), vec3(0.80, 0.50, 0.13) * mix(0.6, 1.0, top), brass);`,
    rough: 'roughnessFactor = mix(mix(0.32, 0.6, glyph), 0.26, brass); metalnessFactor = 0.75 * brass;',
    emissive: 'totalEmissiveRadiance += diffuseColor.rgb * 0.16;',
  });
}
