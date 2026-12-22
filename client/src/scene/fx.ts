import {
  BufferAttribute, BufferGeometry, Color, DataTexture, DynamicDrawUsage, FloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  Matrix4, Mesh, Quaternion, RGBAFormat, ShaderMaterial, Vector3,
} from 'three';
import type { Texture } from 'three';
import { FELT_Y } from './board';
import type { BoardModel } from './board';
import { overlayBlend } from './materials';
import type { Uniforms } from './materials';
import { chipGeometry } from './pieces';
import { unitQuad } from './props';
import { MAX_CORNERS } from './shape';
import type { Shapes } from './shape';

/** Quads whose instances are rewritten every frame: `begin`, any number of pushes, `end`. */
class QuadBatch {
  readonly mesh: Mesh;
  protected readonly a: Float32Array;
  protected readonly b: Float32Array;
  protected readonly c: Float32Array;
  protected n = 0;
  private readonly geo: InstancedBufferGeometry;
  private readonly attrs: InstancedBufferAttribute[];
  protected readonly max: number;

  constructor(max: number, mat: ShaderMaterial, shape: BufferGeometry = unitQuad()) {
    this.max = max;
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', shape.getAttribute('position'));
    g.setIndex(shape.index);
    this.attrs = ['iA', 'iB', 'iC'].map((name) => {
      const x = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
      g.setAttribute(name, x);
      return x;
    });
    [this.a, this.b, this.c] = this.attrs.map((x) => x.array as Float32Array) as [Float32Array, Float32Array, Float32Array];
    this.geo = g;
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }

  begin(): void {
    this.n = 0;
  }

  end(): void {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) for (const x of this.attrs) x.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    this.mesh.removeFromParent();
  }
}

// ---- marks lying on the board ----

export const Mark = {
  Select: 0, Move: 1, Capture: 2, Pick: 3, PlanFrom: 4, PlanTo: 5, Last: 6, Hover: 7, Check: 8, Cooldown: 9, Hill: 10, Shock: 11,
  Scorch: 12, Landing: 13, Pool: 14, Blast: 15, Contact: 16,
  /** `k` is the angle, `extra` half the length, `cell` minus how far along the way: arrowheads from attacker to king. */
  Trail: 17,
  /** Brackets around an attacking piece. */
  Threat: 18,
  /** A ring around the king that burns down with `k`. */
  Fuse: 19,
  /** A squashed tomato; `k` is its seed, `extra` its size. */
  Splat: 20,
} as const;

/** Marks take the shape of their cell from a texture with two texels per edge, one row per cell. */
export class Marks extends QuadBatch {
  private readonly table: DataTexture;

  constructor(uniforms: Uniforms, shapes: Shapes) {
    const table = new DataTexture(shapes.edges, MAX_CORNERS * 2, shapes.count, RGBAFormat, FloatType);
    super(520, overlayBlend(new ShaderMaterial({
      uniforms: { ...uniforms, uShapes: { value: table } }, side: 2, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: /* glsl */`
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;   // xyz size | rgba | kind, progress, extra
varying vec2 vP; varying vec4 vCol; varying vec4 vK;   // vK.w: cell, or -1
void main() { vP = position.xy * iA.w; vCol = iB; vK = iC;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(iA.x + vP.x, iA.y, iA.z + vP.y, 1.0); }`,
      fragmentShader: /* glsl */`
uniform sampler2D uSurface; uniform highp sampler2D uShapes; uniform float uTime;
varying vec2 vP; varying vec4 vCol; varying vec4 vK;
float fill(float d) { float w = fwidth(d) + 0.001; return smoothstep(w, -w, d); }
float band(float d, float at, float half_) { return fill(abs(d - at) - half_); }
const vec3 INK = vec3(0.020, 0.010, 0.006);
vec4 acc = vec4(0.0);
void lay(vec3 c, float a) { acc = vec4(c * a, a) + acc * (1.0 - a); }
void main() {
  vec2 p = vP; float r = length(p); float an = atan(p.y, p.x);
  // d: distance to the cell's edge. S: its size against a hexagon. nook: 1 in the corners. along: place on the nearest edge.
  float d = r - 0.489, S = 1.0, nook = 0.0, along = 0.0;
  if (vK.w >= 0.0) {
    int row = int(vK.w + 0.5); float d1 = -1e3, d2 = -1e3, inner = 1e3; int edge = 0; vec4 near_ = vec4(0.0);
    for (int i = 0; i < 6; i++) {
      vec4 e = texelFetch(uShapes, ivec2(i * 2, row), 0);
      float v = dot(p, e.xy) - e.z; inner = min(inner, e.z);
      if (v > d1) { d2 = d1; d1 = v; edge = i; near_ = e; } else d2 = max(d2, v);
    }
    along = dot(p, vec2(-near_.y, near_.x)) - texelFetch(uShapes, ivec2(edge * 2 + 1, row), 0).x;
    d = d1 + 0.011; S = clamp(inner / 0.5, 0.4, 1.15);
    nook = smoothstep(0.42, 0.62, abs(along) / near_.w) * smoothstep(0.42 * S, 0.2 * S, d1 - d2);
    r /= S;
  }
  float k = vK.y; vec3 col = vCol.rgb; float a = 0.0; float glow = 0.0;
  int kind = int(vK.x + 0.5);
  if (kind == 0) {
    lay(vCol.rgb, fill(d + 0.02) * (0.42 + 0.12 * sin(uTime * 4.0)));
    lay(INK, band(d, -0.055, 0.062) * 0.85);
    lay(vCol.rgb * 1.25, band(d, -0.055, 0.036));
  } else if (kind == 1) {
    float pulse = 0.014 * sin(uTime * 3.4);
    lay(vCol.rgb, fill(d + 0.02) * 0.16);
    lay(INK, fill(r - 0.232 - pulse) * 0.9);
    lay(vCol.rgb, fill(r - 0.168 - pulse));
  } else if (kind == 2) {
    float width = mix(0.030, 0.066, nook);
    float pulse = 0.5 + 0.5 * sin(uTime * 5.0);
    lay(vCol.rgb, fill(d + 0.02) * (0.46 + 0.2 * pulse));
    lay(INK, band(d, -0.075, width + 0.026) * 0.85);
    lay(vCol.rgb * (1.05 + 0.4 * pulse), band(d, -0.075, width));
  } else if (kind == 3) {
    float dash = smoothstep(0.35, 0.5, abs(fract(an * 12.0 / 6.2831853 + uTime * 0.35) - 0.5) * 2.0);
    vec2 q = abs(p) / S; float dia = q.x + q.y - 0.14;
    lay(vCol.rgb, fill(d + 0.02) * 0.32);
    lay(INK, max(band(d, -0.07, 0.058) * 0.75, fill(dia - 0.05) * 0.85));
    lay(vCol.rgb, max(band(d, -0.07, 0.036) * dash, fill(dia)));
  } else if (kind == 4) {
    lay(vCol.rgb, fill(d + 0.02) * 0.24);
    lay(vCol.rgb, band(d, -0.05, 0.03) * 0.95);
  } else if (kind == 5) {
    float arm = min(abs(p.x), abs(p.y)) / S;
    lay(vCol.rgb, fill(d + 0.02) * 0.28);
    lay(INK, max(band(r, 0.31, 0.062), fill(r - 0.12)) * 0.8);
    lay(vCol.rgb, max(fill(arm - 0.03) * fill(r - 0.40) * (1.0 - fill(r - 0.17)), max(band(r, 0.31, 0.036), fill(r - 0.085))));
  } else if (kind == 6) {
    a = max(fill(d + 0.015) * 0.24, band(d, -0.03, 0.016) * 0.75);
  } else if (kind == 7) {
    a = band(d, -0.04, 0.022) * 0.9;
  } else if (kind == 8) {
    // Teeth point inwards at the king, so it reads without the red as well.
    float beat = pow(0.5 + 0.5 * sin(uTime * 7.0), 2.0) * vK.z;
    float tooth = abs(along) - (d + 0.22 * S + 0.03 * beat) * 0.62;
    lay(col, fill(d) * (0.72 + 0.24 * beat));
    lay(INK, max(band(d, -0.05, 0.07), fill(tooth - 0.035) * fill(d)) * 0.9);
    lay(mix(col * 1.3, vec3(1.0, 0.80, 0.62), 0.2 + 0.25 * beat), max(band(d, -0.05, 0.04), fill(tooth) * fill(d + 0.09)));
  } else if (kind == 9) {
    float sweep = fract(an / 6.2831853 + 0.25);
    float track = band(r / vK.z, 0.445, 0.036);
    float on = step(sweep, k);
    col = mix(INK, col, on);
    a = track * mix(0.5, 1.0, on);
  } else if (kind == 10) {
    float wave_ = 0.5 + 0.5 * sin(uTime * 1.3 + vK.z);
    a = max(band(d, -0.04, 0.026) * 0.95, fill(d + 0.015) * (0.24 + 0.12 * wave_));
  } else if (kind == 11) {
    float R = vK.z * k; float w = 0.05 + 0.22 * (1.0 - k);
    float x = (r - R) / w;
    a = exp(-x * x * 2.2) * (1.0 - k) * step(r, vK.z * 1.15); glow = 0.8;
  } else if (kind == 12) {
    float n = texture2D(uSurface, p * 0.42 + vK.z).b;
    col = vec3(0.01, 0.007, 0.005);
    a = smoothstep(1.05, 0.25, r / vK.z + (n - 0.5) * 1.1) * 0.82 * k;
  } else if (kind == 13) {
    float R = mix(0.95, 0.36, k);
    float ring = band(r, R, 0.035);
    float ticks = band(r, R + 0.07, 0.05) * step(0.82, abs(cos(an * 2.0)));
    float m = max(ring, ticks);
    a = max(m, band(r, R, 0.06) * 0.6);
    col = mix(INK, col, m);
    a = max(a, fill(d + 0.02) * 0.22);
  } else if (kind == 14) {
    float x = r / vK.z; a = pow(max(0.0, 1.0 - x), 1.7) * k; glow = 0.75;
  } else if (kind == 15) {
    float stripes = smoothstep(0.42, 0.58, abs(fract((p.x + p.y) * 2.6 + uTime * 0.25) - 0.5) * 2.0);
    a = fill(d + 0.03) * (0.12 + 0.30 * stripes) + band(d, -0.04, 0.02) * 0.6;
  } else if (kind == 16) {
    a = smoothstep(1.0, 0.45, r / vK.z);
  } else if (kind == 20) {
    // Blobs and thrown drops, wet in the middle, with seeds.
    float lobes = 0.60 + 0.16 * sin(an * 5.0 + k * 40.0) + 0.10 * sin(an * 9.0 + k * 90.0) + 0.24 * texture2D(uSurface, vec2(an * 0.32 + k, k * 3.0)).b;
    float edge = r / vK.z / lobes;
    float drops = 0.0;
    for (int i = 0; i < 9; i++) {
      float a1 = float(i) * 2.4 + k * 30.0;
      float far = vK.z * (0.86 + 0.34 * fract(float(i) * 0.618 + k));
      drops = max(drops, fill(length(p - vec2(cos(a1), sin(a1)) * far) - vK.z * (0.035 + 0.05 * fract(float(i) * 0.377 + k * 2.0))));
    }
    float wet = smoothstep(1.0, 0.9, edge);
    a = max(wet, drops);
    vec2 sp = p / vK.z * 6.0;
    vec2 sc = floor(sp);
    vec2 so = vec2(fract(sin(dot(sc, vec2(12.9, 78.2)) + k * 9.0) * 43758.5), fract(sin(dot(sc, vec2(39.3, 11.1)) + k * 7.0) * 24634.6)) * 0.6 + 0.2;
    float seed = smoothstep(0.16, 0.09, length((fract(sp) - so) * vec2(1.0, 1.7))) * wet * smoothstep(0.95, 0.6, edge);
    col = mix(col * (0.55 + 0.75 * smoothstep(1.0, 0.2, edge)), vec3(0.95, 0.66, 0.20), seed * 0.85);
    col += vec3(0.35, 0.22, 0.16) * smoothstep(0.24, 0.0, length(p / vK.z - vec2(-0.22, -0.24))) * wet;
    lay(col, a);
  } else if (kind == 17) {
    float c = cos(k), s = sin(k);
    vec2 q = vec2(c * p.x + s * p.y, c * p.y - s * p.x);
    float ends = max(abs(q.x) - vK.z, abs(q.y) - 0.17);
    float u = fract((q.x - vK.w + abs(q.y) * 0.9) / 0.5 - uTime * 1.6);
    float head = fill(abs(u - 0.5) * 0.5 - 0.115) * fill(ends);
    float rail = band(abs(q.y), 0.17, 0.018) * fill(abs(q.x) - vK.z);
    lay(INK, fill(max(abs(q.x) - vK.z, abs(q.y) - 0.215)) * 0.62);
    lay(col, max(head, rail));
    lay(vec3(1.0, 0.86, 0.72), head * fill(abs(q.y) - 0.05) * 0.8);
  } else if (kind == 18) {
    float gap = nook;
    lay(col, fill(d) * 0.34);
    lay(INK, band(d, -0.065, 0.085) * gap * 0.85);
    lay(col * 1.25, band(d, -0.065, 0.052) * gap);
  } else if (kind == 19) {
    float sweep = fract(0.25 - an / 6.2831853);
    float on = step(sweep, k);
    float tip = exp(-abs(sweep - k) * 40.0) * step(0.001, k);
    lay(INK, band(r, vK.z, 0.085) * 0.88);
    lay(mix(vec3(0.16, 0.05, 0.03), col, on), band(r, vK.z, 0.05));
    lay(vec3(1.0, 0.93, 0.75), band(r, vK.z, 0.06) * min(1.0, tip));
  }
  if (kind <= 5 || kind == 8 || kind >= 17) { a = acc.a; col = acc.rgb / max(a, 0.001); }
  a *= vCol.a;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - glow));
}`,
    })));
    table.needsUpdate = true;
    this.table = table;
    this.mesh.renderOrder = 2;
  }

  override dispose(): void {
    super.dispose();
    this.table.dispose();
  }

  push(kind: number, x: number, y: number, z: number, size: number, c: Color, alpha: number, k = 0, extra = 0, cell = -1): void {
    if (this.n >= this.max) return;
    const i = this.n++ * 4;
    this.a[i] = x; this.a[i + 1] = y; this.a[i + 2] = z; this.a[i + 3] = size;
    this.b[i] = c.r; this.b[i + 1] = c.g; this.b[i + 2] = c.b; this.b[i + 3] = alpha;
    this.c[i] = kind; this.c[i + 1] = k; this.c[i + 2] = extra; this.c[i + 3] = cell;
  }
}

// ---- sprites that face the camera ----

export const Sprite = { Glow: 0, Smoke: 1, Spark: 2, Pip: 3, PipLost: 4, Digit: 5, Flame: 6, Bokeh: 7 } as const;

export class Sprites extends QuadBatch {
  constructor(uniforms: Uniforms, digits: Texture, max: number) {
    super(max, overlayBlend(new ShaderMaterial({
      uniforms: { ...uniforms, uDigits: { value: digits } },
      vertexShader: /* glsl */`
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;   // xyz size | rgba | kind, rotation, extra, glow
varying vec2 vP; varying vec4 vCol; varying vec4 vK;
void main() { vP = position.xy; vCol = iB; vK = iC;
  vec4 mv = modelViewMatrix * vec4(iA.xyz, 1.0);
  float c = cos(iC.y), s = sin(iC.y);
  int kind = int(iC.x + 0.5);
  // Pulled towards the camera, and shrunk to match, so soft sprites are not cut off by the board.
  float pull = (kind >= 3 && kind <= 5) ? 0.9 : kind <= 1 ? iA.w * 0.95 : 0.12;
  float keep = kind <= 1 ? (-mv.z - pull) / -mv.z : 1.0;
  mv.xyz *= keep;
  mv.z += kind <= 1 ? 0.0 : pull;
  mv.xy += mat2(c, s, -s, c) * position.xy * iA.w * keep;
  gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`
uniform sampler2D uSurface; uniform sampler2D uDigits; uniform float uTime;
varying vec2 vP; varying vec4 vCol; varying vec4 vK;
float fill(float d) { float w = fwidth(d) + 0.001; return smoothstep(w, -w, d); }
void main() {
  float r = length(vP); float a = 0.0; vec3 col = vCol.rgb; int kind = int(vK.x + 0.5);
  if (kind == 0) { float x = max(0.0, 1.0 - r); a = x * x; }
  else if (kind == 1) {
    float n = texture2D(uSurface, vP * 0.22 + vK.z).b; float m = texture2D(uSurface, vP * 0.5 - vK.z).b;
    float dens = smoothstep(1.0, 0.1, r + (n - 0.5) * 1.3);
    a = dens * dens; col *= 0.62 + 0.75 * m;
  }
  else if (kind == 2) { float x = abs(vP.x), y = abs(vP.y); a = max(0.0, 1.0 - r) * (0.10 / (0.10 + x * y * 26.0 + r * 0.35)); }
  else if (kind == 3) { float in_ = fill(r - 0.62); a = fill(r - 0.92); col = mix(vec3(0.02, 0.01, 0.008), col * (1.15 - 0.5 * r), in_); }
  else if (kind == 4) { float in_ = fill(abs(r - 0.6) - 0.13); a = fill(r - 0.92) * 0.8; col = mix(vec3(0.02, 0.01, 0.008), col * 0.3, in_); }
  else if (kind == 5) {
    float disc = fill(r - 0.92); float rim = fill(abs(r - 0.84) - 0.07);
    vec2 g = vP * 0.62 + 0.5; float n = floor(vK.z + 0.5); vec2 cell = vec2(mod(n, 5.0), 1.0 - floor((n + 0.5) / 5.0));
    float t = (g.x > 0.0 && g.x < 1.0 && g.y > 0.0 && g.y < 1.0) ? smoothstep(0.35, 0.65, texture2D(uDigits, (cell + g) / vec2(5.0, 2.0)).r) : 0.0;
    col = mix(vec3(0.03, 0.012, 0.008), col, max(rim, t)); a = disc;
  }
  else if (kind == 6) {
    vec2 q = vP; q.y += 0.25; float n = texture2D(uSurface, vec2(vP.x * 0.3 + vK.z, vP.y * 0.25 - uTime * 0.6)).b - 0.5;
    float w = 0.55 * (1.0 - smoothstep(-0.6, 1.1, q.y)); a = smoothstep(w, w * 0.2, abs(q.x + n * 0.5 * (q.y + 0.6))) * smoothstep(-0.95, -0.4, q.y);
  }
  else { a = smoothstep(1.0, 0.8, r) * (0.7 + 0.3 * smoothstep(0.4, 0.85, r)); }
  a *= vCol.a;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vK.w));
}`,
    })));
    this.mesh.renderOrder = 10;
  }

  setDigits(t: Texture): void {
    (this.mesh.material as ShaderMaterial).uniforms.uDigits!.value = t;
  }

  push(kind: number, x: number, y: number, z: number, size: number, r: number, g: number, b: number, alpha: number,
    glow: number, turn = 0, extra = 0): void {
    if (this.n >= this.max) return;
    const i = this.n++ * 4;
    this.a[i] = x; this.a[i + 1] = y; this.a[i + 2] = z; this.a[i + 3] = size;
    this.b[i] = r; this.b[i + 1] = g; this.b[i + 2] = b; this.b[i + 3] = alpha;
    this.c[i] = kind; this.c[i + 1] = turn; this.c[i + 2] = extra; this.c[i + 3] = glow;
  }
}

// ---- particles ----

export interface Puff {
  kind: number; count: number; color: Color; to?: Color;
  life: number; size: number; grow: number; speed: number; up: number;
  gravity?: number; drag?: number; glow?: number; alpha?: number; spread?: number;
}

const STRIDE = 20;
const enum F { X, Y, Z, VX, VY, VZ, Age, Life, Size, Grow, R, G, B, R2, G2, B2, Alpha, Grav, Drag, Glow }

export class Particles {
  private readonly d: Float32Array;
  private readonly kind: Uint8Array;
  private readonly turn: Float32Array;
  private readonly max: number;
  private n = 0;
  enabled = true;
  /** Share of particles that is really spawned; lowered on slow devices. */
  density = 1;

  constructor(max: number) {
    this.max = max;
    this.d = new Float32Array(max * STRIDE);
    this.kind = new Uint8Array(max);
    this.turn = new Float32Array(max);
  }

  get active(): boolean {
    return this.n > 0;
  }

  clear(): void {
    this.n = 0;
  }

  burst(x: number, y: number, z: number, p: Puff): void {
    if (!this.enabled) return;
    const count = Math.max(1, Math.round(p.count * this.density));
    const to = p.to ?? p.color;
    const spread = p.spread ?? 0.1;
    for (let k = 0; k < count && this.n < this.max; k++) {
      const n = this.n++;
      const i = n * STRIDE;
      const a = Math.random() * Math.PI * 2;
      const s = p.speed * (0.35 + 0.65 * Math.random());
      const d = this.d;
      d[i + F.X] = x + Math.cos(a) * spread * Math.random();
      d[i + F.Y] = y + spread * 0.5 * Math.random();
      d[i + F.Z] = z + Math.sin(a) * spread * Math.random();
      d[i + F.VX] = Math.cos(a) * s;
      d[i + F.VY] = p.up * (0.4 + 0.8 * Math.random());
      d[i + F.VZ] = Math.sin(a) * s;
      d[i + F.Age] = 0;
      d[i + F.Life] = p.life * (0.65 + 0.6 * Math.random());
      d[i + F.Size] = p.size * (0.65 + 0.7 * Math.random());
      d[i + F.Grow] = p.grow;
      d[i + F.R] = p.color.r; d[i + F.G] = p.color.g; d[i + F.B] = p.color.b;
      d[i + F.R2] = to.r; d[i + F.G2] = to.g; d[i + F.B2] = to.b;
      d[i + F.Alpha] = p.alpha ?? 1;
      d[i + F.Grav] = p.gravity ?? 0;
      d[i + F.Drag] = p.drag ?? 1.5;
      d[i + F.Glow] = p.glow ?? 0;
      this.kind[n] = p.kind;
      this.turn[n] = p.kind === Sprite.Flame ? (Math.random() - 0.5) * 0.4 : a;
    }
  }

  /** Steps by `dt` seconds and draws. */
  update(dt: number, out: Sprites): void {
    const d = this.d;
    for (let n = 0; n < this.n; n++) {
      const i = n * STRIDE;
      const age = d[i + F.Age] = d[i + F.Age]! + dt;
      const life = d[i + F.Life]!;
      if (age >= life) {
        const last = --this.n;
        if (last !== n) {
          d.copyWithin(i, last * STRIDE, last * STRIDE + STRIDE);
          this.kind[n] = this.kind[last]!;
          this.turn[n] = this.turn[last]!;
          n--;
        }
        continue;
      }
      const drag = Math.exp(-d[i + F.Drag]! * dt);
      d[i + F.VX]! *= drag;
      d[i + F.VZ]! *= drag;
      d[i + F.VY] = d[i + F.VY]! * drag - d[i + F.Grav]! * dt;
      d[i + F.X]! += d[i + F.VX]! * dt;
      d[i + F.Y]! += d[i + F.VY]! * dt;
      d[i + F.Z]! += d[i + F.VZ]! * dt;
      const t = age / life;
      const s = 1 - t;
      out.push(this.kind[n]!, d[i + F.X]!, d[i + F.Y]!, d[i + F.Z]!, d[i + F.Size]! * (1 + d[i + F.Grow]! * t),
        d[i + F.R]! * s + d[i + F.R2]! * t, d[i + F.G]! * s + d[i + F.G2]! * t, d[i + F.B]! * s + d[i + F.B2]! * t,
        d[i + F.Alpha]! * s * Math.min(1, t * 12), d[i + F.Glow]!, this.turn[n]! + (this.kind[n] === Sprite.Smoke ? t : 0), n * 0.137);
    }
  }
}

// ---- lacquer chips ----

const CHIP = 14;
const enum C { X, Y, Z, VX, VY, VZ, Age, Life, Size, AX, AY, AZ, Angle, Spin }

export class Chips {
  readonly mesh: Mesh;
  private readonly geo = new InstancedBufferGeometry();
  private readonly matrix: InstancedBufferAttribute[];
  private readonly color: InstancedBufferAttribute;
  private readonly d: Float32Array;
  private readonly max: number;
  private n = 0;
  enabled = true;
  density = 1;

  constructor(max: number, uniforms: Uniforms) {
    this.max = max;
    this.d = new Float32Array(max * CHIP);
    const shape = chipGeometry();
    this.geo.setAttribute('position', shape.getAttribute('position'));
    this.geo.setAttribute('normal', shape.getAttribute('normal'));
    this.matrix = [0, 1, 2].map((i) => {
      const a = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
      this.geo.setAttribute(`iM${i}`, a);
      return a;
    });
    this.color = new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage);
    this.geo.setAttribute('iB', this.color);
    // Hand-lit: a few hundred tiny chips do not need the full material.
    this.mesh = new Mesh(this.geo, new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */`
attribute vec4 iM0; attribute vec4 iM1; attribute vec4 iM2; attribute vec4 iB;
varying vec3 vN; varying vec3 vC; varying vec3 vV; varying float vG;
void main() {
  vec4 p = vec4(position, 1.0);
  vec3 w = vec3(dot(iM0, p), dot(iM1, p), dot(iM2, p));
  vN = vec3(dot(iM0.xyz, normal), dot(iM1.xyz, normal), dot(iM2.xyz, normal));
  vC = iB.rgb; vG = iB.a; vV = cameraPosition - w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`,
      fragmentShader: /* glsl */`
varying vec3 vN; varying vec3 vC; varying vec3 vV; varying float vG;
void main() {
  vec3 n = normalize(vN); vec3 l = normalize(vec3(-0.25, 1.0, -0.2));
  float d = 0.22 + 0.95 * max(0.0, dot(n, l));
  float s = pow(max(0.0, dot(n, normalize(l + normalize(vV)))), 40.0);
  gl_FragColor = vec4(vC * d * vec3(1.0, 0.93, 0.80) + vec3(1.0, 0.86, 0.62) * s * 0.8 + vG * vec3(1.0, 0.32, 0.05), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }));
    this.mesh.frustumCulled = false;
    this.geo.instanceCount = 0;
  }

  get active(): boolean {
    return this.n > 0;
  }

  clear(): void {
    this.n = 0;
  }

  /** `dx, dz` pushes the splinters away from the blow. */
  burst(x: number, y: number, z: number, height: number, count: number, color: ArrayLike<number>, ember: number,
    speed: number, dx = 0, dz = 0, size = 0.085): void {
    if (!this.enabled) return;
    const total = Math.round(count * this.density);
    for (let k = 0; k < total; k++) {
      // When the pool is full the oldest chips make room.
      const n = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
      const i = n * CHIP;
      const d = this.d;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.25 + 0.95 * Math.random());
      const r = 0.2 * Math.random();
      d[i + C.X] = x + Math.cos(a) * r;
      d[i + C.Y] = y + Math.random() * height;
      d[i + C.Z] = z + Math.sin(a) * r;
      d[i + C.VX] = Math.cos(a) * s + dx * (0.5 + Math.random());
      d[i + C.VY] = speed * (0.55 + 1.15 * Math.random());
      d[i + C.VZ] = Math.sin(a) * s + dz * (0.5 + Math.random());
      d[i + C.Age] = 0;
      d[i + C.Life] = 0.9 + Math.random() * 0.8;
      d[i + C.Size] = size * (0.45 + 1.0 * Math.random() ** 1.6);
      const ax = Math.random() - 0.5;
      const ay = Math.random() - 0.5;
      const az = Math.random() - 0.5;
      const l = Math.hypot(ax, ay, az) || 1;
      d[i + C.AX] = ax / l; d[i + C.AY] = ay / l; d[i + C.AZ] = az / l;
      d[i + C.Angle] = Math.random() * 6;
      d[i + C.Spin] = (Math.random() - 0.5) * 34;
      const shade = 0.72 + Math.random() * 0.55;
      this.color.setXYZW(n, color[0]! * shade, color[1]! * shade, color[2]! * shade, ember * (0.4 + Math.random() * 0.8));
    }
  }

  update(dt: number, board: BoardModel | null): void {
    const d = this.d;
    for (let n = 0; n < this.n; n++) {
      const i = n * CHIP;
      const age = d[i + C.Age] = d[i + C.Age]! + dt;
      const life = d[i + C.Life]!;
      if (age >= life || d[i + C.Y]! < -4) {
        const last = --this.n;
        if (last !== n) {
          d.copyWithin(i, last * CHIP, last * CHIP + CHIP);
          this.color.setXYZW(n, this.color.getX(last), this.color.getY(last), this.color.getZ(last), this.color.getW(last));
          n--;
        }
        continue;
      }
      d[i + C.VY]! -= 13 * dt;
      d[i + C.X]! += d[i + C.VX]! * dt;
      d[i + C.Y]! += d[i + C.VY]! * dt;
      d[i + C.Z]! += d[i + C.VZ]! * dt;
      const floor = floorAt(board, d[i + C.X]!, d[i + C.Z]!) + d[i + C.Size]! * 0.3;
      if (d[i + C.Y]! < floor && d[i + C.Y]! > floor - 0.4 && d[i + C.VY]! < 0) {
        d[i + C.Y] = floor;
        d[i + C.VY]! *= -0.34;
        d[i + C.VX]! *= 0.55;
        d[i + C.VZ]! *= 0.55;
        d[i + C.Spin]! *= 0.4;
      }
      d[i + C.Angle]! += d[i + C.Spin]! * dt;
      const s = d[i + C.Size]! * Math.min(1, (life - age) * 3.2);
      M.compose(P.set(d[i + C.X]!, d[i + C.Y]!, d[i + C.Z]!),
        Q.setFromAxisAngle(V.set(d[i + C.AX]!, d[i + C.AY]!, d[i + C.AZ]!), d[i + C.Angle]!), S.setScalar(s));
      const e = M.elements;
      for (let r = 0; r < 3; r++) this.matrix[r]!.setXYZW(n, e[r]!, e[r + 4]!, e[r + 8]!, e[r + 12]!);
    }
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) {
      for (const m of this.matrix) m.needsUpdate = true;
      this.color.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    this.mesh.removeFromParent();
  }
}

function floorAt(board: BoardModel | null, x: number, z: number): number {
  if (!board) return FELT_Y;
  const c = nearestCell(board, x, z);
  if (c < 0) return FELT_Y;
  return board.present[c] && board.drop[c]! < 0.2 ? 0 : -20;
}

/** Which cell lies under each point of a fine grid. */
interface Lookup { cells: Int16Array; half: number }
const STEP = 0.1;
const lookups = new WeakMap<BoardModel, Lookup>();

function lookupOf(board: BoardModel): Lookup {
  const known = lookups.get(board);
  if (known) return known;
  const { shapes } = board;
  const half = Math.ceil((board.tableRadius + 0.5) / STEP);
  const width = half * 2 + 1;
  const cells = new Int16Array(width * width).fill(-1);
  for (let c = 0; c < board.x.length; c++) {
    const reach = Math.ceil(shapes.outer[c]! / STEP) + 1;
    const i0 = Math.round(board.x[c]! / STEP);
    const j0 = Math.round(board.z[c]! / STEP);
    for (let j = j0 - reach; j <= j0 + reach; j++) {
      for (let i = i0 - reach; i <= i0 + reach; i++) {
        if (shapes.distance(c, i * STEP - board.x[c]!, j * STEP - board.z[c]!) <= 0) cells[(j + half) * width + i + half] = c;
      }
    }
  }
  const made = { cells, half };
  lookups.set(board, made);
  return made;
}

/** The cell under a point, or -1. Looks at the grid points around it and asks their cells exactly. */
export function nearestCell(board: BoardModel, x: number, z: number): number {
  const { cells, half } = lookupOf(board);
  const width = half * 2 + 1;
  const i0 = Math.round(x / STEP) + half;
  const j0 = Math.round(z / STEP) + half;
  if (!(i0 >= 1 && j0 >= 1 && i0 < width - 1 && j0 < width - 1)) return -1;
  const { shapes } = board;
  let best = -1;
  let least = 0.004;
  for (let j = j0 - 1; j <= j0 + 1; j++) {
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      const c = cells[j * width + i]!;
      if (c < 0 || c === best) continue;
      const d = shapes.distance(c, x - board.x[c]!, z - board.z[c]!);
      if (d < least) {
        least = d;
        best = c;
      }
    }
  }
  return best;
}

// ---- arrows ----

/** Arched ribbons from cell to cell, for plans. */
export class Arrows extends QuadBatch {
  constructor(uniforms: Uniforms) {
    const steps = 22;
    const pos: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) pos.push(i / steps, -1, 0, i / steps, 1, 0);
    for (let i = 0; i < steps; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(index);
    super(24, overlayBlend(new ShaderMaterial({
      uniforms, side: 2, depthTest: false,
      vertexShader: /* glsl */`
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;   // from xz, to xz | rgba | drawn share, height
varying vec2 vP; varying vec4 vCol; varying float vLen; varying float vDrawn;
void main() {
  vec2 d = iA.zw - iA.xy; float len = length(d); vec2 n = vec2(-d.y, d.x) / max(len, 0.001);
  float t = position.x; float reach = 1.0 - 0.16 / max(len, 0.5); float u = 0.10 / max(len, 0.5) + t * (reach - 0.10 / max(len, 0.5));
  float head = smoothstep(0.0, 0.001, t - (1.0 - 0.42 / max(len, 0.6)));
  float width = head > 0.5 ? 0.21 * (1.0 - t) * len / 0.42 + 0.0 : 0.062;
  vP = vec2(t, position.y); vCol = iB; vLen = len; vDrawn = iC.x;
  vec2 g = iA.xy + d * u + n * position.y * width;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(g.x, 0.12 + iC.y * 4.0 * u * (1.0 - u), g.y, 1.0);
}`,
      fragmentShader: /* glsl */`
uniform float uTime; varying vec2 vP; varying vec4 vCol; varying float vLen; varying float vDrawn;
void main() {
  if (vP.x > vDrawn) discard;
  float headAt = 1.0 - 0.42 / max(vLen, 0.6);
  float dash = vP.x > headAt ? 1.0 : smoothstep(0.30, 0.38, abs(fract(vP.x * vLen * 1.6 - uTime * 0.9) - 0.5) + 0.12);
  float edge = vP.x > headAt ? 0.0 : smoothstep(0.55, 0.75, abs(vP.y));
  float a = vCol.a * mix(0.35, 1.0, dash);
  gl_FragColor = vec4(mix(vCol.rgb, vec3(0.02, 0.01, 0.006), edge * 0.8), 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a);
}`,
    })), g);
    this.mesh.renderOrder = 11;
  }

  push(x0: number, z0: number, x1: number, z1: number, c: Color, alpha: number, drawn: number, height: number): void {
    if (this.n >= this.max) return;
    const i = this.n++ * 4;
    this.a[i] = x0; this.a[i + 1] = z0; this.a[i + 2] = x1; this.a[i + 3] = z1;
    this.b[i] = c.r; this.b[i + 1] = c.g; this.b[i + 2] = c.b; this.b[i + 3] = alpha;
    this.c[i] = drawn; this.c[i + 1] = height;
  }
}

const M = new Matrix4();
const P = new Vector3();
const V = new Vector3();
const Q = new Quaternion();
const S = new Vector3();
