import {
  BufferGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Raycaster,
  ShaderMaterial, Sphere, SphereGeometry, Vector3,
} from 'three';
import type { MeshStandardMaterial, Texture } from 'three';
import type { Owner, Piece, PieceType } from '@shared';
import { overlayBlend, pieceMaterial } from './materials';
import type { Uniforms } from './materials';
import { paintOf } from './palette';
import { BASE_RADIUS, hordeGeometry, PIECE_HEIGHT, pieceGeometry, symbolGeometry } from './pieces';
import { iceGeometry, iceMaterial, shieldMaterial, unitQuad } from './props';
import { GLYPH_ORDER } from './glyphs';

export const BOSS_SCALE = 1.32;

/** One piece on the table: what the animations move, and what the instances are written from. */
export class Actor {
  x = 0; y = 0; z = 0;
  /** Horizontal and vertical stretch. */
  sx = 1; sy = 1;
  spin = 0;
  /** Lean around a horizontal axis through `pivot` above the foot. */
  tilt = 0; axisX = 1; axisZ = 0; pivot = 0;
  cool = 0; frost = 0; stone = 0; flash = 0;
  shield = 0; shieldFlash = 0;
  hp = 1; maxHp = 1;
  visible = true;
  /** Running clips that move this piece; a busy piece is not touched by reconciling. */
  busy = 0;
  flight: Piece['flight'] = null;
  readyAt = 0;
  cell = -1;
  /** Where the current flight began. */
  origin = -1;
  owner: Owner = 0;
  type: PieceType;
  /** Fits the pieces to the cells of the board. */
  size = 1;
  /** Where the piece marches, as an angle around the table. */
  face = 0;
  readonly id: number;
  readonly body = new Float32Array(3);
  readonly accent = new Float32Array(4);
  readonly ink = new Float32Array(3);
  /** Set when a cooldown ends, for a small "ready" pop. */
  pop = 0;

  constructor(id: number, type: PieceType, owner: Owner) {
    this.id = id;
    this.type = type;
    this.paint(owner);
  }

  paint(owner: Owner): void {
    this.owner = owner;
    this.mix(owner, owner, 0);
  }

  /** Colour between two owners, for conversions. */
  mix(from: Owner, to: Owner, k: number): void {
    const a = paintOf(from);
    const b = paintOf(to);
    for (const [out, key] of [[this.body, 'body'], [this.accent, 'accent'], [this.ink, 'ink']] as const) {
      out[0] = a[key].r + (b[key].r - a[key].r) * k;
      out[1] = a[key].g + (b[key].g - a[key].g) * k;
      out[2] = a[key].b + (b[key].b - a[key].b) * k;
    }
    this.accent[3] = (from === -2 ? 1 - k : 0) + (to === -2 ? k : 0);
  }

  get scale(): number {
    return this.size * (this.maxHp > 1 ? BOSS_SCALE : 1);
  }

  get height(): number {
    return PIECE_HEIGHT[this.type] * this.scale;
  }

  upright(): void {
    this.y = 0;
    this.sx = this.sy = 1;
    this.spin = this.tilt = this.pivot = this.flash = this.shieldFlash = 0;
  }
}

const CAPACITY = 160;
const TYPES: readonly PieceType[] = ['P', 'N', 'B', 'R', 'Q', 'K'];
const SYMBOL_STONE = 6;
const SYMBOL_HORDE = 7;

class Instanced {
  readonly mesh: InstancedMesh;
  n = 0;
  private readonly attrs: InstancedBufferAttribute[] = [];

  constructor(geo: BufferGeometry, mat: ConstructorParameters<typeof InstancedMesh>[1], capacity = CAPACITY) {
    this.mesh = new InstancedMesh(geo, mat, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.attrs.push(this.mesh.instanceMatrix);
  }

  attr(name: string, size: number): Float32Array {
    const a = new InstancedBufferAttribute(new Float32Array(this.mesh.instanceMatrix.count * size), size).setUsage(DynamicDrawUsage);
    this.mesh.geometry.setAttribute(name, a);
    this.attrs.push(a);
    return a.array as Float32Array;
  }

  /** Takes over the vertices of a geometry that was built later. */
  shape(from: BufferGeometry): void {
    for (const [name, a] of Object.entries(from.attributes)) this.mesh.geometry.setAttribute(name, a);
    this.mesh.geometry.setIndex(from.index);
    // A ray that misses this box is spared all the triangles; the hover asks at every movement of the mouse.
    this.mesh.geometry.computeBoundingBox();
  }

  flush(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) for (const a of this.attrs) a.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

interface Batch { inst: Instanced; who: Actor[]; body: Float32Array; accent: Float32Array; state: Float32Array }

export class PieceLayer {
  readonly group = new Group();
  private readonly solid = new Map<string, Batch>();
  private readonly symbols: Instanced;
  private readonly symCol: Float32Array;
  private readonly tokens: Instanced;
  private readonly tokBody: Float32Array;
  private readonly tokInk: Float32Array;
  private readonly tokKind: Float32Array;
  private readonly tokState: Float32Array;
  private readonly ice: Instanced;
  private readonly shields: Instanced;
  private readonly shA: Float32Array;
  private readonly fancy: MeshStandardMaterial;
  private readonly plain: MeshStandardMaterial;
  private readonly extra: { dispose(): void }[] = [];
  /** The shapes of the pieces still to be made. */
  private readonly carving: (() => void)[] = [];
  /** Direction from the table's centre to the viewer, as an angle. */
  viewAngle = Math.PI / 2;
  /** 0 = turned pieces, 1 = flat tokens. */
  flat = 0;

  constructor(uniforms: Uniforms, symbols: Texture, glyphs: Texture) {
    this.fancy = pieceMaterial(uniforms, true);
    this.plain = pieceMaterial(uniforms, false);
    this.extra.push(this.fancy, this.plain);
    for (const horde of [false, true]) {
      for (const t of TYPES) {
        const inst = new Instanced(new BufferGeometry(), this.fancy, horde ? 64 : CAPACITY);
        this.carving.push(() => inst.shape(horde ? hordeGeometry(t, 20) : pieceGeometry(t, t === 'P' ? 22 : 26)));
        inst.mesh.castShadow = inst.mesh.receiveShadow = true;
        const height = inst.attr('iHeight', 1);
        height.fill(PIECE_HEIGHT[t]);
        // Pieces move all the time, so the picking ray checks every one of them.
        inst.mesh.boundingSphere = new Sphere(undefined, 1000);
        this.solid.set(t + (horde ? '!' : ''), {
          inst, who: [], body: inst.attr('iBody', 3), accent: inst.attr('iAccent', 4), state: inst.attr('iState', 4),
        });
        this.group.add(inst.mesh);
      }
    }

    const symMat = new ShaderMaterial({
      uniforms: { uAtlas: { value: symbols } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */`
attribute vec4 iSym; varying vec2 vUv; varying vec4 vSym;
void main() { vUv = uv; vSym = iSym; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
uniform sampler2D uAtlas; varying vec2 vUv; varying vec4 vSym;
void main() {
  float id = floor(vSym.w + 0.5);
  vec2 cell = vec2(mod(id, 4.0), 1.0 - floor(id / 4.0));
  float a = texture2D(uAtlas, (cell + clamp(vUv, 0.02, 0.98)) / vec2(4.0, 2.0)).r;
  gl_FragColor = vec4(vSym.rgb, smoothstep(0.3, 0.6, a));
  #include <colorspace_fragment>
}`,
    });
    this.extra.push(symMat);
    this.symbols = new Instanced(symbolGeometry(), symMat);
    this.symCol = this.symbols.attr('iSym', 4);

    const tokMat = overlayBlend(new ShaderMaterial({
      uniforms: { ...uniforms, uAtlas: { value: glyphs }, uSymbols: { value: symbols } },
      vertexShader: /* glsl */`
attribute vec4 iBodyA; attribute vec4 iInk; attribute vec4 iKind; attribute vec4 iTok;
varying vec2 vP; varying vec4 vBody; varying vec4 vInk; varying vec4 vKind; varying vec4 vTok;
void main() { vP = position.xy; vBody = iBodyA; vInk = iInk; vKind = iKind; vTok = iTok;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position.x, 0.0, -position.y, 1.0); }`,
      fragmentShader: /* glsl */`
uniform sampler2D uAtlas; uniform sampler2D uSymbols; uniform float uTime;
varying vec2 vP; varying vec4 vBody; varying vec4 vInk; varying vec4 vKind; varying vec4 vTok;
float aa(float d) { float w = fwidth(d); return smoothstep(w, -w, d); }
void main() {
  vec2 p = vP * 1.1;
  float r = length(p);
  float horde = vInk.w;
  float an = atan(p.x, p.y);
  float edge = 0.96 + horde * 0.07 * (abs(fract(an * 12.0 / 6.2831853) - 0.5) * 4.0 - 1.0) - horde * 0.05;
  float shadow = smoothstep(1.1, 0.8, length(p - vec2(0.03, -0.07))) * 0.5;
  vec3 col = vBody.rgb;
  float cool = vTok.x, frost = vTok.y, stone = vTok.z, flash = vTok.w;
  col *= 0.90 + 0.22 * smoothstep(-0.9, 0.9, p.y);
  float sweep = cool > 0.0 ? step(1.0 - cool, fract(0.5 - an / 6.2831853 + 0.5)) : 0.0;
  vec3 ink = vInk.rgb;
  float ring = aa(abs(r - 0.86) - 0.035);
  col = mix(col, ink, ring * 0.9);
  vec2 g = (p / 0.78) * 0.5 + 0.5; g.y -= 0.015;
  float type = floor(vKind.x + 0.5);
  vec2 cell = vec2(mod(type, 3.0), 1.0 - floor(type / 3.0));
  vec4 t = vec4(0.0);
  if (g.x > 0.01 && g.x < 0.99 && g.y > 0.01 && g.y < 0.99) t = texture2D(uAtlas, (cell + g) / vec2(3.0, 2.0));
  float glyph = smoothstep(0.35, 0.62, t.r) * (1.0 - smoothstep(0.35, 0.65, t.g));
  col = mix(col, ink, glyph);
  // Seat symbol on a small badge at the lower right.
  vec2 b = (p - vec2(0.63, -0.63)) / 0.33;
  float badge = aa(length(b) - 1.0);
  col = mix(col, mix(col * 0.35, vec3(0.03, 0.02, 0.015), sweep), sweep * 0.72);
  col = mix(col, vec3(0.66, 0.87, 0.97), frost * (0.45 + 0.4 * smoothstep(0.72, 0.95, r)));
  float body = aa(r - edge);
  if (vKind.y >= 0.0 && stone < 0.5) {
    float id = floor(vKind.y + 0.5);
    vec2 sc = vec2(mod(id, 4.0), 1.0 - floor(id / 4.0));
    vec2 sg = clamp(b * 0.58 + 0.5, 0.0, 1.0);
    float s = smoothstep(0.35, 0.6, texture2D(uSymbols, (sc + sg) / vec2(4.0, 2.0)).r);
    col = mix(col, mix(ink, vBody.rgb, s), badge);
    body = max(body, badge);
  }
  col += flash * 0.6 + horde * vec3(0.9, 0.22, 0.02) * smoothstep(0.7, 0.98, r) * (0.5 + 0.3 * sin(uTime * 3.0));
  float a = max(body, shadow * (1.0 - body)) * vBody.a;
  gl_FragColor = vec4(mix(vec3(0.0), col, body), a);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= a;
}`,
    }));
    this.extra.push(tokMat);
    this.tokens = new Instanced(unitQuad(), tokMat);
    this.tokBody = this.tokens.attr('iBodyA', 4);
    this.tokInk = this.tokens.attr('iInk', 4);
    this.tokKind = this.tokens.attr('iKind', 4);
    this.tokState = this.tokens.attr('iTok', 4);
    this.tokens.mesh.renderOrder = 4;

    const iceMat = iceMaterial();
    this.ice = new Instanced(iceGeometry(), iceMat);
    this.ice.mesh.renderOrder = 5;
    const shMat = shieldMaterial(uniforms);
    this.shields = new Instanced(new SphereGeometry(1, 28, 20), shMat, 48);
    this.shA = this.shields.attr('iA', 2);
    this.shields.mesh.renderOrder = 7;
    this.extra.push(iceMat, shMat);
    this.group.add(this.symbols.mesh, this.tokens.mesh, this.ice.mesh, this.shields.mesh);
  }

  /** Makes the next shape. False when all are there. */
  carve(): boolean {
    this.carving.shift()?.();
    return this.carving.length > 0;
  }

  setFancy(on: boolean): void {
    for (const b of this.solid.values()) b.inst.mesh.material = on ? this.fancy : this.plain;
  }

  /** Which way a piece looks. Knights show their profile, turned a little towards where they march. */
  private yaw(a: Actor, angle: number): number {
    if (a.type !== 'N') return Math.PI / 2 - this.viewAngle + a.spin;
    const v = this.viewAngle;
    const rx = Math.sin(v);
    const rz = -Math.cos(v);
    const fx = Math.cos(angle);
    const fz = Math.sin(angle);
    const right = fx * rx + fz * rz;
    const away = -(fx * Math.cos(v) + fz * Math.sin(v));
    const side = right > 0.3 ? 1 : right < -0.3 ? -1 : away > 0 ? -1 : 1;
    const turn = away > 0.3 ? 0.18 : away < -0.3 ? -0.42 : -0.2;
    const dx = rx * side * Math.cos(turn) - Math.cos(v) * Math.sin(turn);
    const dz = rz * side * Math.cos(turn) - Math.sin(v) * Math.sin(turn);
    return Math.atan2(-dz, dx) + a.spin;
  }

  begin(): void {
    for (const b of this.solid.values()) b.inst.n = 0;
    this.symbols.n = this.tokens.n = this.ice.n = this.shields.n = 0;
  }

  /** The piece a ray meets first, exactly as it was last drawn. */
  hit(origin: Vector3, dir: Vector3, usable: (a: Actor) => boolean): Actor | null {
    RAY.set(origin, dir);
    let best: Actor | null = null;
    let near = Infinity;
    for (const b of this.solid.values()) {
      if (!b.inst.mesh.count) continue;
      for (const x of RAY.intersectObject(b.inst.mesh, false)) {
        const a = b.who[x.instanceId!];
        if (x.distance >= near || !a || !usable(a)) continue;
        near = x.distance;
        best = a;
      }
    }
    return best;
  }

  push(a: Actor): void {
    if (!a.visible || a.sx <= 0.001) return;
    const face = Math.PI / 2 - this.viewAngle;
    const solid = 1 - this.flat;
    const grow = a.scale * (1 + a.pop * 0.12);
    const stone = a.owner === -1 && a.stone >= 1;
    if (solid > 0.01) {
      const b = this.solid.get(a.owner === -2 ? HORDE_KEY[a.type] : a.type)!;
      const i = b.inst.n;
      if (i < b.inst.mesh.instanceMatrix.count) {
        b.inst.n++;
        b.who[i] = a;
        const s = grow * solid;
        compose(a, this.yaw(a, a.face), s).toArray(b.inst.mesh.instanceMatrix.array, i * 16);
        b.body.set(a.body, i * 3);
        b.accent.set(a.accent, i * 4);
        b.state[i * 4] = a.cool;
        b.state[i * 4 + 1] = a.frost;
        b.state[i * 4 + 2] = a.stone;
        b.state[i * 4 + 3] = a.flash;
        if (!stone && this.symbols.n < CAPACITY) {
          const k = this.symbols.n++;
          const r = BASE_RADIUS[a.type];
          compose(a, face + a.spin, s).scale(V.set(r, 1, r)).toArray(this.symbols.mesh.instanceMatrix.array, k * 16);
          const dim = (1 - a.stone) * (a.cool > 0 ? 0.55 : 1);
          this.symCol[k * 4] = a.accent[0]! * dim;
          this.symCol[k * 4 + 1] = a.accent[1]! * dim;
          this.symCol[k * 4 + 2] = a.accent[2]! * dim;
          this.symCol[k * 4 + 3] = a.owner === -2 ? SYMBOL_HORDE : a.owner;
        }
      }
    }
    if (this.flat > 0.01 && this.tokens.n < CAPACITY) {
      const i = this.tokens.n++;
      const s = (0.44 + Math.min(0.12, a.y * 0.07)) * (1 + a.pop * 0.12) * a.size * (a.maxHp > 1 ? 1.12 : 1) * this.flat * a.sx;
      M.compose(P.set(a.x, 0.05 + Math.max(0, a.y) * 0.4 + a.pop * 0.01, a.z), Q.setFromAxisAngle(UP, face), V.set(s, 1, s));
      M.toArray(this.tokens.mesh.instanceMatrix.array, i * 16);
      const fade = a.y < 0 ? Math.max(0, 1 + a.y) : 1;
      this.tokBody.set(a.body, i * 4);
      this.tokBody[i * 4 + 3] = fade * (1 - Math.min(1, a.tilt * 0.4));
      this.tokInk.set(a.ink, i * 4);
      this.tokInk[i * 4 + 3] = a.accent[3]!;
      this.tokKind[i * 4] = GLYPH_ORDER.indexOf(a.type);
      this.tokKind[i * 4 + 1] = a.owner === -1 ? SYMBOL_STONE : a.owner === -2 ? SYMBOL_HORDE : a.owner;
      this.tokState[i * 4] = a.cool;
      this.tokState[i * 4 + 1] = a.frost;
      this.tokState[i * 4 + 2] = a.stone;
      this.tokState[i * 4 + 3] = a.flash;
    }
    if (a.frost > 0.02 && this.ice.n < CAPACITY && solid > 0.01) {
      const s = a.frost * solid * a.size;
      M.compose(P.set(a.x, a.y, a.z), Q.setFromAxisAngle(UP, a.id), V.set(s, s, s)).toArray(this.ice.mesh.instanceMatrix.array, this.ice.n++ * 16);
    }
    if (a.shield > 0.02 && this.shields.n < 48) {
      const i = this.shields.n++;
      const h = a.height * 0.5;
      const s = 0.8 + 0.2 * a.shield + a.shieldFlash * 0.25;
      M.compose(P.set(a.x, a.y + h * solid, a.z), Q.identity(), V.set(0.5 * a.size * s, Math.max(0.5 * a.size, h * 1.16 * solid) * s, 0.5 * a.size * s));
      M.toArray(this.shields.mesh.instanceMatrix.array, i * 16);
      this.shA[i * 2] = Math.min(1, a.shield);
      this.shA[i * 2 + 1] = a.shieldFlash;
    }
  }

  end(): void {
    for (const b of this.solid.values()) b.inst.flush();
    this.symbols.flush();
    this.tokens.flush();
    this.ice.flush();
    this.shields.flush();
  }

  dispose(): void {
    for (const b of this.solid.values()) b.inst.dispose();
    for (const i of [this.symbols, this.tokens, this.ice, this.shields]) i.dispose();
    for (const x of this.extra) x.dispose();
    this.group.removeFromParent();
  }
}

const HORDE_KEY: Record<PieceType, string> = { P: 'P!', N: 'N!', B: 'B!', R: 'R!', Q: 'Q!', K: 'K!' };
export const symbolOf = (owner: Owner): number => (owner === -1 ? SYMBOL_STONE : owner === -2 ? SYMBOL_HORDE : owner);

const M = new Matrix4();
const P = new Vector3();
const V = new Vector3();
const RAY = new Raycaster();
const Q = new Quaternion();
const Q2 = new Quaternion();
const UP = new Vector3(0, 1, 0);
const AXIS = new Vector3();

function compose(a: Actor, yaw: number, s: number): Matrix4 {
  Q.setFromAxisAngle(UP, yaw);
  P.set(a.x, a.y, a.z);
  if (a.tilt) {
    Q2.setFromAxisAngle(AXIS.set(a.axisX, 0, a.axisZ), a.tilt);
    Q.premultiply(Q2);
    V.set(0, -a.pivot, 0).applyQuaternion(Q2);
    P.add(V);
    P.y += a.pivot;
  }
  return M.compose(P, Q, V.set(a.sx * s, a.sy * s, a.sx * s));
}
