import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CircleGeometry, ConeGeometry, CylinderGeometry, DoubleSide,
  DynamicDrawUsage, ExtrudeGeometry, Group, InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, QuadraticBezierCurve3, Quaternion, ShaderMaterial,
  Shape, SphereGeometry, Texture, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import type { Material } from 'three';
import type { TileId } from '@shared';
import { FELT_Y } from './board';
import type { BoardModel } from './board';
import { glassMaterial } from './materials';
import type { Uniforms } from './materials';
import { at, loft, merge, tagged } from './pieces';
import { clearance, reachOf } from './shape';
import { tileFace } from './textures';

const M = new Matrix4();
const P = new Vector3();
const Q = new Quaternion();
const S = new Vector3();
const AXIS = new Vector3();
const Y = new Vector3(0, 1, 0);

class Owned {
  private readonly items: { dispose(): void }[] = [];
  add<T extends { dispose(): void }>(x: T): T {
    this.items.push(x);
    return x;
  }
  dispose(): void {
    for (const x of this.items) x.dispose();
  }
}

// ---- tea ----

/** Inside of the slim-waisted glass: height, radius. */
const GLASS: readonly [number, number][] = [
  [0.05, 0.0], [0.055, 0.17], [0.1, 0.245], [0.2, 0.3], [0.32, 0.312], [0.46, 0.285], [0.62, 0.238], [0.74, 0.222], [0.86, 0.228],
  [1.0, 0.25], [1.16, 0.285], [1.32, 0.33],
];
const TEA_TOP = 1.1;
const TEA_LOW = 0.07;

function glassRadius(y: number): number {
  for (let i = 1; i < GLASS.length; i++) {
    const [y1, r1] = GLASS[i]!;
    if (y > y1) continue;
    const [y0, r0] = GLASS[i - 1]!;
    return r0 + ((r1 - r0) * (y - y0)) / Math.max(1e-4, y1 - y0);
  }
  return 0.3;
}

const MAX_SEATS = 6;
const SIDES = { square: 4, tri: 3, cross: 4, penta: 5 } as const;

/** One glass, saucer and spoon per seat. The tea level is the time left. */
export class TeaSet {
  readonly group = new Group();
  readonly x = new Float32Array(MAX_SEATS);
  readonly z = new Float32Array(MAX_SEATS);
  readonly level = new Float32Array(MAX_SEATS).fill(1);
  /** 1 = the spoon lies across the glass: this seat is done drinking. */
  readonly closed = new Float32Array(MAX_SEATS);
  readonly wobble = new Float32Array(MAX_SEATS);
  readonly glow = new Float32Array(MAX_SEATS);
  count = 0;

  private readonly own = new Owned();
  private readonly solid: InstancedMesh[];
  private readonly spoon: InstancedMesh;
  private readonly tea: InstancedMesh;
  private readonly surface: InstancedMesh;
  private readonly iTea: InstancedBufferAttribute;
  private readonly yaw = new Float32Array(MAX_SEATS);

  constructor(uniforms: Uniforms) {
    const { own } = this;
    const outer = GLASS.map(([y, r]) => new Vector2(r + 0.018, y));
    const glassGeo = own.add(new LatheGeometry(
      [new Vector2(0, 0.0), new Vector2(0.2, 0.0), new Vector2(0.215, 0.02), new Vector2(0.2, 0.045), ...outer.slice(2),
        new Vector2(0.342, 1.335), new Vector2(0.328, 1.335), ...GLASS.slice(2).reverse().map(([y, r]) => new Vector2(r, y))], 36));
    const porcelain = own.add(new MeshStandardMaterial({ color: '#F6EFE2', roughness: 0.22, envMapIntensity: 1 }));
    const steel = own.add(new MeshStandardMaterial({ color: '#E8DCC4', roughness: 0.2, metalness: 0.95, envMapIntensity: 1.7 }));
    const band = own.add(new MeshStandardMaterial({ color: '#C2412A', roughness: 0.3 }));
    const teaMat = own.add(new MeshStandardMaterial({ color: '#5E1204', roughness: 0.12, envMapIntensity: 0.9 }));
    const teaVertex = 'attribute vec2 iTea; varying vec2 vTea; varying float vY;';
    teaMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${teaVertex}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTea = iTea; vY = position.y;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vTea; varying float vY;')
        .replace('#include <color_fragment>', 'if (vY > vTea.x) discard;')
        .replace('#include <emissivemap_fragment>', /* glsl */`
float through = saturate(dot(normalize(vViewPosition), normal));
vec3 amber = mix(vec3(0.90, 0.13, 0.012), vec3(0.34, 0.018, 0.002), through * 0.85);
totalEmissiveRadiance += amber * (0.34 + 0.55 * vTea.y) * (0.75 + 0.35 * smoothstep(0.0, 0.35, abs(vY - 0.55)));`);
    };
    const inst = (g: BufferGeometry, m: Material, shadow = true) => {
      const mesh = new InstancedMesh(own.add(g), m, MAX_SEATS);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      this.group.add(mesh);
      return mesh;
    };
    const plate = (r: number, y: number) => new Vector2(r, y);
    const saucer = inst(new LatheGeometry([
      plate(0, 0.02), plate(0.26, 0.02), plate(0.28, 0.0), plate(0.32, 0.01), plate(0.5, 0.075), plate(0.6, 0.12), plate(0.615, 0.13),
      plate(0.6, 0.14), plate(0.48, 0.095), plate(0.34, 0.045), plate(0.3, 0.05), plate(0, 0.05),
    ], 40), porcelain);
    const stripe = inst(new LatheGeometry([plate(0.5, 0.106), plate(0.545, 0.124), plate(0.55, 0.128)], 40), band, false);
    this.tea = inst(new LatheGeometry(GLASS.map(([y, r]) => new Vector2(Math.max(0, r - 0.012), y)), 30), teaMat, false);
    this.iTea = new InstancedBufferAttribute(new Float32Array(MAX_SEATS * 2), 2).setUsage(DynamicDrawUsage);
    this.tea.geometry.setAttribute('iTea', this.iTea);
    const top = new CircleGeometry(1, 30).rotateX(-Math.PI / 2);
    this.surface = inst(top, own.add(new MeshStandardMaterial({
      color: '#4A0F04', emissive: '#A8300A', emissiveIntensity: 0.55, roughness: 0.05, envMapIntensity: 1.4,
    })), false);
    const glass = inst(glassGeo, own.add(glassMaterial()), false);
    glass.renderOrder = 6;
    this.spoon = inst(spoonGeometry(), steel);
    this.solid = [saucer, stripe, glass];
    this.setCount(0);
  }

  /** Beside each seat: in the notch between two arms, along the edge of the hexagon, else next to the side. */
  place(board: BoardModel, angles: readonly number[], upright: boolean): void {
    angles.forEach((a, i) => {
      const { kind, size } = board.board;
      if (kind !== 'hex' && !board.board.cut) {
        // Along the next side, near the own corner. A phone held upright only has room in front of the own side.
        const side = upright ? a : a - (2 * Math.PI) / SIDES[kind];
        const out = reachOf(board.frame, side) + 0.95;
        const near = size * Math.tan(Math.PI / SIDES[kind]) * (upright ? -0.6 : 0.35);
        this.x[i] = Math.cos(side) * out - Math.sin(side) * near;
        this.z[i] = Math.sin(side) * out + Math.cos(side) * near;
      } else if (kind !== 'hex') {
        const notch = a - Math.PI / SIDES[kind];
        let r = reachOf(board.frame, notch);
        while (r < board.tableRadius - 0.75 && clearance(board.frame, Math.cos(notch) * r, Math.sin(notch) * r) < 0.85) r += 0.05;
        this.x[i] = Math.cos(notch) * r;
        this.z[i] = Math.sin(notch) * r;
      } else {
        const r = board.board.size + 1.28;
        const b = a - Math.PI / 3;
        const n = a - Math.PI / 6;
        const t = 0.19;
        this.x[i] = (Math.cos(a) * (1 - t) + Math.cos(b) * t) * r + Math.cos(n) * 0.8;
        this.z[i] = (Math.sin(a) * (1 - t) + Math.sin(b) * t) * r + Math.sin(n) * 0.8;
      }
      this.yaw[i] = -a + 0.5;
    });
    this.setCount(angles.length);
  }

  /** Full glasses, nobody out. */
  fill(): void {
    this.level.fill(1);
    this.closed.fill(0);
    this.wobble.fill(0);
    this.glow.fill(0);
  }

  private setCount(n: number): void {
    this.count = n;
    for (const m of [...this.solid, this.spoon, this.tea, this.surface]) m.count = n;
  }

  surfaceY(i: number): number {
    return FELT_Y + 0.05 + TEA_LOW + (TEA_TOP - TEA_LOW) * this.level[i]!;
  }

  update(time: number): void {
    for (let i = 0; i < this.count; i++) {
      const w = this.wobble[i]!;
      AXIS.set(Math.sin(time * 0.021), 0, Math.cos(time * 0.017)).normalize();
      Q.setFromAxisAngle(AXIS, w * 0.09 * Math.sin(time * 0.035));
      P.set(this.x[i]!, FELT_Y + 0.004, this.z[i]!);
      M.compose(P, Q, S.set(1, 1, 1));
      this.solid[0]!.setMatrixAt(i, M);
      this.solid[1]!.setMatrixAt(i, M);
      P.y += 0.05;
      M.compose(P, Q, S);
      this.solid[2]!.setMatrixAt(i, M);
      this.tea.setMatrixAt(i, M);
      const y = TEA_LOW + (TEA_TOP - TEA_LOW) * this.level[i]!;
      this.iTea.setXY(i, y, this.glow[i]!);
      const r = Math.max(0.01, glassRadius(y) - 0.013);
      M.compose(P.set(this.x[i]!, FELT_Y + 0.054 + y, this.z[i]!), Q, S.set(r, 1, r));
      this.surface.setMatrixAt(i, M);

      // The spoon rests on the saucer; when the player is out it lies across the rim.
      const k = this.closed[i]!;
      const yaw = this.yaw[i]!;
      const out = 0.44 * (1 - k);
      const lift = Math.sin(k * Math.PI) * 0.6;
      P.set(this.x[i]! + Math.cos(yaw) * out, FELT_Y + 0.12 + k * 1.3 + lift, this.z[i]! - Math.sin(yaw) * out);
      Q.setFromAxisAngle(Y, yaw + Math.PI / 2 + k * 0.6);
      this.spoon.setMatrixAt(i, M.compose(P, Q, S.set(1, 1, 1)));
    }
    for (const m of this.solid) m.instanceMatrix.needsUpdate = true;
    this.spoon.instanceMatrix.needsUpdate = this.tea.instanceMatrix.needsUpdate = this.surface.instanceMatrix.needsUpdate = true;
    this.iTea.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [...this.solid, this.spoon, this.tea, this.surface]) m.dispose();
    this.own.dispose();
    this.group.removeFromParent();
  }
}

/** Lies along x, bowl at +x. */
function spoonGeometry(): BufferGeometry {
  const bowl = new SphereGeometry(0.1, 14, 8).scale(1.45, 0.28, 0.9).translate(0.36, 0.02, 0);
  const stem = new CylinderGeometry(0.016, 0.022, 0.66, 8).rotateZ(Math.PI / 2).translate(-0.06, 0.02, 0);
  const end = new SphereGeometry(0.036, 10, 6).scale(1.5, 0.5, 1).translate(-0.4, 0.02, 0);
  return merge([tagged(bowl, 0), tagged(stem, 0), tagged(end, 0)]);
}

// ---- steam ----

const PUFFS = 4;

/** Wisps that rise from a few sources; all motion happens in the shader. */
export class Steam {
  readonly mesh: InstancedMesh;
  private readonly source: InstancedBufferAttribute;
  private readonly geo = new PlaneGeometry(1, 1);
  private readonly mat: ShaderMaterial;
  private readonly max: number;

  constructor(uniforms: Uniforms, max: number) {
    this.max = max;
    this.source = new InstancedBufferAttribute(new Float32Array(max * PUFFS * 4), 4).setUsage(DynamicDrawUsage);
    this.geo.setAttribute('iSource', this.source);
    this.geo.setAttribute('iPhase', new InstancedBufferAttribute(
      Float32Array.from({ length: max * PUFFS }, (_, i) => (i % PUFFS) / PUFFS + Math.floor(i / PUFFS) * 0.13), 1));
    this.mat = new ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */`
attribute vec4 iSource; attribute float iPhase; uniform float uTime;
varying vec2 vUv; varying float vA; varying float vP;
void main() {
  float t = fract(uTime * 0.15 + iPhase);
  float s = iSource.w;
  vUv = uv; vP = iPhase * 3.7;
  vA = s * smoothstep(0.0, 0.18, t) * (1.0 - t) * (1.0 - t);
  vec3 c = iSource.xyz + vec3(sin(uTime * 0.9 + iPhase * 19.0 + t * 4.0) * 0.16 * t, t * 1.5 * (0.6 + 0.4 * s), cos(uTime * 0.7 + iPhase * 23.0) * 0.10 * t);
  vec4 mv = viewMatrix * vec4(c, 1.0);
  mv.xy += position.xy * vec2(0.42 + t * 0.55, 0.75 + t * 0.7);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */`
uniform sampler2D uSurface; uniform float uTime; varying vec2 vUv; varying float vA; varying float vP;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float n = texture2D(uSurface, vec2(vUv.x * 0.32 + vP, vUv.y * 0.22 - uTime * 0.045)).b;
  float m = texture2D(uSurface, vec2(vUv.x * 0.5 - vP, vUv.y * 0.4 - uTime * 0.08)).b;
  float body = smoothstep(1.0, 0.0, length(p));
  float wisp = smoothstep(0.42, 0.75, n * 0.65 + m * 0.5) * body * body;
  gl_FragColor = vec4(vec3(0.95, 0.88, 0.76) * wisp * vA * 0.42, 1.0);
}`,
    });
    this.mesh = new InstancedMesh(this.geo, this.mat, max * PUFFS);
    const a = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < max * PUFFS; i++) M.identity().toArray(a, i * 16);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  set(i: number, x: number, y: number, z: number, strength: number): void {
    if (i >= this.max) return;
    for (let k = 0; k < PUFFS; k++) this.source.setXYZW(i * PUFFS + k, x, y, z, strength);
    this.source.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}

// ---- teapot ----

/** The brass pot in the middle of Çaydanlık. `damage` 0..1 soots, cracks and tilts it. */
export class Teapot {
  readonly group = new Group();
  private readonly lid = new Group();
  private readonly own = new Owned();
  private readonly brass: MeshStandardMaterial;
  private readonly uDamage = { value: 0 };
  private readonly uHurt = { value: 0 };
  shake = 0;
  hurt = 0;
  damage = 0;

  constructor(uniforms: Uniforms) {
    const { own } = this;
    const brass = this.brass = own.add(new MeshStandardMaterial({ color: '#F0B23E', metalness: 0.82, roughness: 0.22, envMapIntensity: 1.6 }));
    brass.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms, { uDamage: this.uDamage, uHurt: this.uHurt });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uSurface; uniform float uTime, uDamage, uHurt; varying vec3 vObj;')
        .replace('#include <metalnessmap_fragment>', /* glsl */`#include <metalnessmap_fragment>
vec2 puv = vec2(atan(vObj.x, vObj.z) * 0.24 + vObj.y * 0.1, vObj.y * 0.55);
vec4 surf = texture2D(uSurface, puv);
float soot = smoothstep(0.02, 0.2, uDamage) * smoothstep(0.75 - uDamage * 0.75, 1.0 - uDamage * 0.55, surf.b + 0.22 * (1.0 - vObj.y));
float gapw = uDamage * uDamage * 0.09;
float crackle = uDamage > 0.15 ? smoothstep(gapw + 0.012, gapw - 0.01, surf.g) * smoothstep(0.35, 0.55, surf.b + uDamage * 0.4) : 0.0;
diffuseColor.rgb = mix(diffuseColor.rgb * mix(0.85, 1.1, surf.r), vec3(0.035, 0.026, 0.02), soot * 0.88);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01), crackle);
roughnessFactor = mix(roughnessFactor + 0.12 * surf.b, 0.85, max(soot, crackle));
metalnessFactor *= 1.0 - 0.8 * max(soot, crackle);`)
        .replace('#include <emissivemap_fragment>', /* glsl */`
totalEmissiveRadiance += crackle * vec3(1.0, 0.27, 0.04) * (0.9 + 0.4 * sin(uTime * 4.0 + vObj.y * 9.0)) * 1.5;
totalEmissiveRadiance += uHurt * vec3(1.0, 0.18, 0.06) * 0.7;`);
    };
    const dark = own.add(new MeshStandardMaterial({ color: '#2A1710', roughness: 0.4 }));
    const add = (g: BufferGeometry, m: Material, to: Group = this.group) => {
      const mesh = new Mesh(own.add(g), m);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
      return mesh;
    };
    const turned = (pts: [number, number][]) => new LatheGeometry(pts.map(([r, y]) => new Vector2(r, y)), 48);
    add(turned([
      [0, 0], [0.36, 0], [0.38, 0.03], [0.34, 0.08], [0.31, 0.11], [0.42, 0.18], [0.53, 0.31], [0.575, 0.47], [0.565, 0.62], [0.5, 0.78],
      [0.4, 0.89], [0.335, 0.95], [0.35, 0.985], [0.33, 1.01], [0.3, 1.0], [0.28, 0.9], [0, 0.88],
    ]), brass);
    add(new TorusGeometry(0.577, 0.016, 8, 48).rotateX(Math.PI / 2).translate(0, 0.5, 0), brass);
    add(loft([
      [0.42, 0.38, 0.2, 0.15, 0.12], [0.6, 0.45, 0.55, 0.115, 0.09], [0.74, 0.6, 1.05, 0.085, 0.07], [0.82, 0.78, 1.15, 0.065, 0.055],
      [0.9, 0.95, 0.95, 0.055, 0.048], [0.96, 1.02, 0.6, 0.05, 0.045],
    ], 0, 16), brass);
    const handle = new TorusGeometry(0.33, 0.046, 10, 26, Math.PI * 1.12).rotateZ(Math.PI * 0.44).scale(0.86, 1.05, 1).translate(-0.53, 0.62, 0);
    add(handle, dark);
    add(turned([[0.335, 0], [0.34, 0.025], [0.29, 0.07], [0.19, 0.14], [0.08, 0.175], [0.05, 0.19], [0.05, 0.215], [0.0, 0.215]]), brass, this.lid);
    add(new SphereGeometry(0.075, 16, 12).translate(0, 0.27, 0), dark, this.lid);
    this.lid.position.y = 1.0;
    this.group.add(this.lid);
    this.group.rotation.y = -0.5;
    this.group.visible = false;
  }

  /** Brass lives off its reflections, so it gets more of the room than everything else does. */
  setRoom(reflections: Texture): void {
    this.brass.envMap = reflections;
  }

  /** `time` in ms. Returns true while it needs frames of its own. */
  update(time: number, dt: number, calm: boolean): boolean {
    this.shake = Math.max(0, this.shake - dt / 520);
    this.hurt = Math.max(0, this.hurt - dt / 420);
    this.uHurt.value = this.hurt;
    this.uDamage.value = this.damage;
    const s = calm ? 0 : this.shake * this.shake;
    const boil = calm ? 0 : Math.max(0, this.damage - 0.35) * 0.35 * Math.max(0, Math.sin(time * 0.0021)) ** 6;
    const lean = this.damage * 0.1;
    this.group.rotation.x = Math.sin(time * 0.041) * s * 0.17;
    this.group.rotation.z = Math.cos(time * 0.036) * s * 0.17 - lean;
    const rattle = Math.max(s, boil);
    this.lid.position.y = 1.0 + Math.abs(Math.sin(time * 0.05)) * rattle * 0.14;
    this.lid.rotation.z = Math.sin(time * 0.063) * rattle * 0.24 + this.damage * 0.07;
    this.lid.rotation.x = Math.cos(time * 0.057) * rattle * 0.2;
    return this.shake > 0 || this.hurt > 0;
  }

  dispose(): void {
    this.own.dispose();
    this.group.removeFromParent();
  }
}

// ---- bombs ----

const MAX_BOMBS = 12;

export class Bombs {
  readonly group = new Group();
  private readonly own = new Owned();
  private readonly shell: InstancedMesh;
  private readonly fuse: InstancedMesh;
  private readonly iBurn = new InstancedBufferAttribute(new Float32Array(MAX_BOMBS), 1).setUsage(DynamicDrawUsage);
  private readonly path = new QuadraticBezierCurve3(new Vector3(0, 0.55, 0), new Vector3(0.04, 0.86, 0.02), new Vector3(0.3, 0.8, 0.1));
  private n = 0;

  constructor() {
    const { own } = this;
    const ball = new SphereGeometry(0.29, 26, 18).translate(0, 0.29, 0);
    const cap = new CylinderGeometry(0.1, 0.115, 0.09, 16).translate(0, 0.585, 0);
    this.shell = new InstancedMesh(own.add(merge([tagged(ball, 0), tagged(cap, 1)])),
      own.add(new MeshStandardMaterial({ color: '#17181C', roughness: 0.22, metalness: 0.35, envMapIntensity: 1.5 })), MAX_BOMBS);
    const cord = own.add(new MeshStandardMaterial({ color: '#E8D3A0', roughness: 0.9 }));
    cord.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float iBurn; varying float vKeep;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKeep = iBurn - uv.x;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vKeep;')
        .replace('#include <color_fragment>', 'if (vKeep < 0.0) discard;\ndiffuseColor.rgb = mix(vec3(0.02), diffuseColor.rgb, smoothstep(0.0, 0.14, vKeep));');
    };
    const tube = own.add(new TubeGeometry(this.path, 26, 0.028, 7));
    tube.setAttribute('iBurn', this.iBurn);
    this.fuse = new InstancedMesh(tube, cord, MAX_BOMBS);
    for (const m of [this.shell, this.fuse]) {
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = true;
      this.group.add(m);
    }
  }

  begin(): void {
    this.n = 0;
  }

  /** `left` is the unburnt share of the fuse. Writes the spark's position to `spark`. */
  push(x: number, y: number, z: number, scale: number, left: number, spark: Vector3): void {
    if (this.n >= MAX_BOMBS) return;
    M.compose(P.set(x, y, z), Q.identity(), S.setScalar(scale));
    this.shell.setMatrixAt(this.n, M);
    this.fuse.setMatrixAt(this.n, M);
    this.iBurn.setX(this.n, left);
    this.path.getPoint(Math.max(0, Math.min(1, left)), spark).multiplyScalar(scale).add(P);
    this.n++;
  }

  end(): void {
    this.shell.count = this.fuse.count = this.n;
    this.group.visible = this.n > 0;
    this.shell.instanceMatrix.needsUpdate = this.fuse.instanceMatrix.needsUpdate = this.iBurn.needsUpdate = true;
  }

  dispose(): void {
    this.shell.dispose();
    this.fuse.dispose();
    this.own.dispose();
    this.group.removeFromParent();
  }
}

// ---- small attachments to pieces ----

/** Ice around a frozen piece's foot. */
export function iceGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const h = 0.2 + ((i * 37) % 11) * 0.028;
    const g = new OctahedronGeometry(0.1, 0);
    parts.push(tagged(g, 0, at(Math.sin(a) * 0.37, h * 0.42, Math.cos(a) * 0.37, 0, a, 0, 0.8, h * 10 * 0.62, 0.8)
      .multiply(new Matrix4().makeRotationX(0.16))));
  }
  return merge(parts);
}

export function iceMaterial(): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: '#BFE6F7', emissive: '#2A7FA8', emissiveIntensity: 0.35, roughness: 0.08, transparent: true, opacity: 0.72, flatShading: true,
    envMapIntensity: 2,
  });
}

/** A brass-tinted bubble; `iA.x` opacity, `iA.y` flash. */
export function shieldMaterial(uniforms: Uniforms): ShaderMaterial {
  return new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: /* glsl */`
attribute vec2 iA; varying vec3 vN; varying vec3 vV; varying vec3 vO; varying vec2 vA;
void main() {
  vA = iA; vO = position;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */`
uniform float uTime; varying vec3 vN; varying vec3 vV; varying vec3 vO; varying vec2 vA;
void main() {
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  float a = atan(vO.x, vO.z);
  float lat = smoothstep(0.90, 1.0, abs(sin(a * 4.0 + vO.y * 5.0))) + smoothstep(0.90, 1.0, abs(sin(a * 4.0 - vO.y * 5.0)));
  float sweep = smoothstep(0.25, 0.0, abs(vO.y - (fract(uTime * 0.35) * 2.6 - 1.3)));
  float k = f * 0.42 + lat * (0.05 + 0.16 * sweep) + vA.y * (0.12 + 0.6 * f);
  gl_FragColor = vec4(vec3(1.0, 0.62, 0.18) * k * vA.x, 1.0);
  #include <colorspace_fragment>
}`,
  });
}

// ---- okey tile that shows which power was played ----

export class OkeyTile {
  readonly group = new Group();
  private readonly own = new Owned();
  private readonly face: MeshStandardMaterial;
  private readonly faces = new Map<TileId, Texture>();

  constructor() {
    const { own } = this;
    const w = 0.5;
    const h = 0.7;
    const r = 0.09;
    const s = new Shape();
    s.moveTo(-w + r, -h).lineTo(w - r, -h).quadraticCurveTo(w, -h, w, -h + r).lineTo(w, h - r).quadraticCurveTo(w, h, w - r, h)
      .lineTo(-w + r, h).quadraticCurveTo(-w, h, -w, h - r).lineTo(-w, -h + r).quadraticCurveTo(-w, -h, -w + r, -h);
    const body = own.add(new ExtrudeGeometry(s, {
      depth: 0.14, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 3, curveSegments: 6,
    }).translate(0, 0, -0.07));
    const slab = new Mesh(body, own.add(new MeshStandardMaterial({ color: '#F3E9D2', roughness: 0.28, envMapIntensity: 1 })));
    // Blank until the first tile is shown, but with a picture: without one it would need another shader program.
    this.face = own.add(new MeshStandardMaterial({ roughness: 0.3, envMapIntensity: 0.8, map: own.add(new Texture()) }));
    const front = new Mesh(own.add(new PlaneGeometry(0.94, 1.3).translate(0, 0, 0.107)), this.face);
    slab.castShadow = true;
    this.group.add(slab, front);
    this.group.visible = false;
  }

  show(tile: TileId): void {
    let t = this.faces.get(tile);
    if (!t) this.faces.set(tile, t = this.own.add(tileFace(tile)));
    this.face.map = t;
    this.group.visible = true;
  }

  dispose(): void {
    this.own.dispose();
    this.group.removeFromParent();
  }
}

// ---- lamp, only seen in the attract scene ----

export function lamp(): { group: Group; dispose(): void } {
  const own = new Owned();
  const group = new Group();
  const enamel = own.add(new MeshStandardMaterial({ color: '#0F4A3A', roughness: 0.25, metalness: 0.2, envMapIntensity: 1.3 }));
  const inside = own.add(new MeshBasicMaterial({ color: '#FFDFA6', side: DoubleSide }));
  const brass = own.add(new MeshStandardMaterial({ color: '#D9A441', metalness: 0.9, roughness: 0.3, envMapIntensity: 1.5 }));
  const shade = [[0.34, 1.32], [0.5, 1.26], [0.95, 0.92], [1.7, 0.34], [2.25, 0.06], [2.3, 0.0]].map(([r, y]) => new Vector2(r, y));
  const mesh = (g: BufferGeometry, m: Material) => {
    const x = new Mesh(own.add(g), m);
    group.add(x);
    return x;
  };
  mesh(new LatheGeometry([...shade].reverse(), 56), enamel);
  mesh(new LatheGeometry(shade.map((p) => new Vector2(p.x - 0.03, p.y - 0.02)), 56), inside);
  mesh(new TorusGeometry(2.3, 0.045, 10, 72).rotateX(Math.PI / 2), brass);
  mesh(new CylinderGeometry(0.2, 0.34, 0.34, 24).translate(0, 1.46, 0), brass);
  mesh(new CylinderGeometry(0.03, 0.03, 14, 8).translate(0, 8.6, 0), own.add(new MeshStandardMaterial({ color: '#15100C', roughness: 0.8 })));
  mesh(new SphereGeometry(0.42, 20, 14).translate(0, 0.42, 0), own.add(new MeshBasicMaterial({ color: '#FFF6E0' })));
  const beam = mesh(new ConeGeometry(7.4, 7.5, 64, 1, true).translate(0, -3.7, 0), own.add(new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main() { float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(vec3(1.0, 0.70, 0.36) * f * pow(vUv.y, 1.6) * 0.17, 1.0); }`,
  })));
  beam.renderOrder = 9;
  return { group, dispose: () => { own.dispose(); group.removeFromParent(); } };
}

/** Plain attribute helper for quads that are placed entirely by instance data. */
export function unitQuad(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
