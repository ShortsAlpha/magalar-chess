import {
  AddEquation, BackSide, BoxGeometry, Color, CustomBlending, DoubleSide, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, PMREMGenerator, Scene, ShaderMaterial,
} from 'three';
import type { Camera, IUniform, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
import { DARK } from './palette';

export type Uniforms = Record<string, IUniform>;
type Patch = {
  vertexPars: string;
  /** Runs before three.js works out the normal; may set `objectNormal`. */
  normal?: string;
  vertex: string;
  pars: string;
  color?: string;
  rough?: string;
  emissive?: string;
  coat?: string;
};

/** Adds our instanced looks to a standard three.js material, so lights, shadows and reflections keep working. */
function patch<T extends MeshStandardMaterial>(m: T, uniforms: Uniforms, key: string, p: Patch): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${p.vertexPars}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${p.normal ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${p.vertex}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${p.pars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${p.color ?? ''}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${p.rough ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${p.emissive ?? ''}`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${p.coat ?? ''}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

const PIECE_VERTEX_PARS = /* glsl */`
attribute float aPart;
attribute vec3 iBody;
attribute vec4 iAccent;   // rgb, ember
attribute vec4 iState;    // cooldown left, frost, stone, flash
attribute float iHeight;
varying float vPart;
varying vec3 vBody;
varying vec4 vAccent;
varying vec4 vState;
varying vec3 vObj;
varying float vRise;
`;
const PIECE_VERTEX = /* glsl */`
vPart = aPart; vBody = iBody; vAccent = iAccent; vState = iState;
vObj = position; vRise = position.y / iHeight;
float rough = max(iState.z, iAccent.w * 0.6);
if (rough > 0.0) {
  vec3 q = position * 23.0;
  transformed += objectNormal * rough * 0.012 * (sin(q.x + 2.0 * sin(q.y * 1.3)) * sin(q.y * 1.7 + q.z) + sin(q.z * 2.3 + q.x * 1.9));
}
`;
const PIECE_PARS = /* glsl */`
uniform sampler2D uSurface;
uniform float uTime;
varying float vPart;
varying vec3 vBody;
varying vec4 vAccent;
varying vec4 vState;
varying vec3 vObj;
varying float vRise;
`;
const PIECE_COLOR = /* glsl */`
vec2 guv = vec2(atan(vObj.x, vObj.z) * 0.32 + vObj.z * 0.25, vObj.y * 0.45 + vBody.r);
vec4 surf = texture2D(uSurface, guv);
vec4 chunk = texture2D(uSurface, vObj.xy * 0.55 + vObj.zz * vec2(0.4, 0.3));
float isAccent = step(0.5, vPart);
vec3 wood = vBody * mix(0.80, 1.16, surf.r);
vec3 paint = mix(wood, vAccent.rgb, isAccent);
float ember = vAccent.w;
// Horde: charcoal, the accent glows.
paint = mix(paint, mix(vec3(0.030, 0.022, 0.020) * (0.6 + surf.b), vec3(0.20, 0.03, 0.0), isAccent), ember);
// Stone: grey, blotched, no accent left.
float stoneEdge = smoothstep(0.0, 0.25, vState.z * 1.25 - vRise + (chunk.b - 0.5) * 0.35);
float stoned = vState.z >= 1.0 ? 1.0 : (vState.z <= 0.0 ? 0.0 : stoneEdge);
vec3 rock = mix(vec3(0.20, 0.21, 0.22), vec3(0.41, 0.42, 0.43), chunk.b) * mix(0.72, 1.12, chunk.a) * (0.45 + 0.55 * smoothstep(0.03, 0.12, chunk.g));
paint = mix(paint, rock, stoned);
// Cooling down: drained of colour above a line that climbs until the piece is ready again.
float cooling = step(0.001, vState.x);
float line = 1.0 - vState.x;
float dull = cooling * smoothstep(line - 0.01, line + 0.03, vRise);
paint = mix(paint, mix(vec3(dot(paint, vec3(0.3, 0.55, 0.15))), paint, 0.42) * 0.42 + vec3(0.012, 0.016, 0.018), dull);
// Frost.
float rime = vState.y * smoothstep(0.75, 0.2, surf.b * 0.6 + chunk.g * 0.8 - 0.25);
paint = mix(paint, vec3(0.62, 0.84, 0.96), clamp(vState.y * 0.42 + rime * 0.5, 0.0, 0.92));
diffuseColor.rgb = paint;
`;
const PIECE_ROUGH = /* glsl */`
roughnessFactor = mix(roughnessFactor, 0.26, isAccent);
roughnessFactor = mix(roughnessFactor, 0.93, max(stoned, max(ember * 0.75, dull * 0.55)));
metalnessFactor = mix(0.0, 0.35, isAccent * (1.0 - stoned) * (1.0 - ember));
`;
const PIECE_EMISSIVE = /* glsl */`
float facing = saturate(dot(normalize(vViewPosition), normal));
float edge = pow(1.0 - facing, 3.0);
float pulse = 0.72 + 0.28 * sin(uTime * 3.1 + vObj.y * 5.0 + vBody.g * 40.0);
float vein = smoothstep(0.075, 0.01, chunk.g) * smoothstep(0.30, 0.55, surf.b + 0.25 * (1.0 - vRise));
// Live coal: bright where it faces us, dark red towards the rim, crusted here and there.
float coal = (0.25 + 0.75 * facing * facing) * (0.35 + 0.9 * smoothstep(0.25, 0.7, chunk.b));
vec3 heat = mix(vec3(0.55, 0.030, 0.002), vec3(1.0, 0.27, 0.035), coal);
totalEmissiveRadiance += ember * (1.0 - stoned) * pulse * (heat * (0.25 + coal) * isAccent * 1.25 + vec3(1.0, 0.17, 0.015) * vein * 1.3 * (1.0 - isAccent) + vec3(0.6, 0.05, 0.0) * edge * 0.6);
totalEmissiveRadiance += (1.0 - ember) * edge * (vBody * 0.35 + vec3(0.10, 0.085, 0.06)) * (1.0 - stoned) * (1.0 - dull);
totalEmissiveRadiance += cooling * vec3(1.0, 0.62, 0.22) * smoothstep(0.035, 0.0, abs(vRise - line)) * 1.1;
totalEmissiveRadiance += vState.y * vec3(0.10, 0.26, 0.38) * (edge * 1.6 + 0.14);
totalEmissiveRadiance += vState.w * vec3(1.0, 0.86, 0.62);
`;
const PIECE_COAT = /* glsl */`
#ifdef USE_CLEARCOAT
material.clearcoat *= (1.0 - stoned) * (1.0 - ember * 0.85) * (1.0 - dull * 0.7);
#endif
`;

export function pieceMaterial(uniforms: Uniforms, fancy: boolean): MeshStandardMaterial {
  const base = { roughness: fancy ? 0.42 : 0.3, metalness: 0, envMapIntensity: 1 };
  const m = fancy ? new MeshPhysicalMaterial({ ...base, clearcoat: 0.85, clearcoatRoughness: 0.13 }) : new MeshStandardMaterial(base);
  return patch(m, uniforms, `piece-${fancy}`, {
    vertexPars: PIECE_VERTEX_PARS, vertex: PIECE_VERTEX, pars: PIECE_PARS, color: PIECE_COLOR, rough: PIECE_ROUGH,
    emissive: PIECE_EMISSIVE, coat: PIECE_COAT,
  });
}

export function cellMaterial(uniforms: Uniforms, sides: number): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({ roughness: 0.5, metalness: 0, envMapIntensity: 0.75 }), uniforms, `cell-${sides}`, {
    vertexPars: /* glsl */`
attribute vec3 aSpot;                          // corner (-1: middle), how far set in, edge
attribute vec4 iP0; attribute vec4 iP1; attribute vec4 iP2;
vec2 cornerAt(float i) {
  float k = mod(i + ${sides}.0, ${sides}.0);
  vec4 pair = k < 1.5 ? iP0 : k < 3.5 ? iP1 : iP2;
  return mod(k, 2.0) < 0.5 ? pair.xy : pair.zw;
}
vec2 edgeOut(float i) { vec2 d = cornerAt(i + 1.0) - cornerAt(i); return normalize(vec2(d.y, -d.x)); }
attribute vec3 iTint;
attribute vec4 iCell;     // crack, seed, darkness of the wood, heat
varying vec3 vTint; varying vec4 vCell; varying vec3 vObj; varying float vTop; varying float vGrain;`,
    normal: /* glsl */`vec2 cellOut = edgeOut(aSpot.z);
objectNormal = normalize(vec3(cellOut.x * normal.z, normal.y, cellOut.y * normal.z));`,
    vertex: /* glsl */`if (aSpot.x >= 0.0) {
  vec2 n1 = edgeOut(aSpot.x - 1.0), n2 = edgeOut(aSpot.x);
  transformed.xz = cornerAt(aSpot.x) - (n1 + n2) * aSpot.y / (1.0 + dot(n1, n2));
}
vec2 grain = edgeOut(0.0); vGrain = atan(grain.x, grain.y);
vTint = iTint; vCell = iCell; vObj = transformed; vTop = step(0.9, normal.y);`,
    pars: /* glsl */`
uniform sampler2D uSurface; uniform float uTime;
varying vec3 vTint; varying vec4 vCell; varying vec3 vObj; varying float vTop; varying float vGrain;`,
    color: /* glsl */`
// The grain runs along one of the cell's edges.
float ang = vGrain + floor(vCell.y * ${sides}.0) * ${(Math.PI * 2 / sides).toFixed(6)} + (vCell.y - 0.5) * 0.12;
mat2 turn = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
vec2 uvc = turn * vObj.xz * vec2(0.62) + vec2(vCell.y * 7.3, vCell.y * 3.1);
vec4 surf = texture2D(uSurface, vTop > 0.5 ? uvc : vec2(vObj.x + vObj.z, vObj.y) * 0.6 + vCell.y);
float deep = vCell.z;
vec3 wood = vTint * mix(mix(0.90, 1.05, surf.r), mix(0.62, 1.26, surf.r), deep);
wood *= 0.93 + 0.14 * fract(vCell.y * 91.7);
wood *= mix(0.55, 1.0, vTop);
float shard = texture2D(uSurface, turn * vObj.xz * 0.34 + vCell.y * 5.0).g;
float gap = vCell.x * 0.085;
float cut = vCell.x > 0.0 ? smoothstep(gap + 0.012, gap - 0.012, shard) : 0.0;
float lipLine = vCell.x > 0.0 ? smoothstep(gap + 0.07, gap + 0.012, shard) * (1.0 - cut) : 0.0;
wood = mix(wood, wood * 0.62 + vec3(0.05, 0.012, 0.0), vCell.x * 0.75);
wood = mix(wood, vec3(0.006, 0.004, 0.003), cut);
wood += lipLine * vTint * 0.28;
diffuseColor.rgb = wood;`,
    rough: /* glsl */`roughnessFactor = mix(0.44 + 0.09 * surf.r, 0.95, max(cut, 1.0 - vTop));`,
    emissive: /* glsl */`totalEmissiveRadiance += vCell.w * vec3(1.0, 0.36, 0.08) * (0.25 + cut * 1.6);`,
  });
}

/** Wood that takes its grain from world space: frame, rim. `along` picks the grain direction. */
export function woodMaterial(uniforms: Uniforms, color: string, polar: boolean): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({ color, roughness: 0.42, envMapIntensity: 0.9 }), uniforms, `wood-${polar}`, {
    vertexPars: 'varying vec3 vObj;',
    vertex: 'vObj = position;',
    pars: 'uniform sampler2D uSurface; varying vec3 vObj;',
    color: polar
      ? /* glsl */`
float an = atan(vObj.x, vObj.z);
vec4 surf = texture2D(uSurface, vec2(length(vObj.xz) * 0.55 + vObj.y * 0.4, an * 2.2281692));
diffuseColor.rgb *= mix(0.55, 1.35, surf.r) * mix(0.85, 1.1, surf.b);`
      : /* glsl */`
float an = atan(vObj.x, vObj.z);
vec4 surf = texture2D(uSurface, vec2((vObj.x - vObj.y) * 0.5, vObj.z * 0.18));
diffuseColor.rgb *= mix(0.55, 1.35, surf.r) * mix(0.85, 1.1, surf.b);`,
    rough: 'roughnessFactor = 0.30 + 0.3 * surf.r;',
  });
}

export function feltMaterial(uniforms: Uniforms, radius: IUniform): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({ color: '#0B4639', roughness: 1, envMapIntensity: 0.35 }), { ...uniforms, uRadius: radius }, 'felt', {
    vertexPars: 'varying vec3 vObj;',
    vertex: 'vObj = position;',
    pars: 'uniform sampler2D uSurface; uniform float uRadius; varying vec3 vObj;',
    color: /* glsl */`
float fibre = texture2D(uSurface, vObj.xz * 0.9).a * 0.6 + texture2D(uSurface, vObj.zx * 0.37).a * 0.4;
float worn = texture2D(uSurface, vObj.xz * 0.045).b;
float d = length(vObj.xz);
diffuseColor.rgb *= mix(0.66, 1.34, fibre) * mix(0.78, 1.2, worn);
// A stitched line and its thin companion run around the edge.
float an = atan(vObj.x, vObj.z) * d;
float stitch = smoothstep(0.035, 0.02, abs(d - uRadius + 0.55)) * smoothstep(0.32, 0.38, abs(fract(an * 2.2) - 0.5) + 0.25);
stitch = max(stitch, 0.55 * smoothstep(0.018, 0.008, abs(d - uRadius + 0.68)));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.36, 0.13), stitch * 0.5);`,
    emissive: /* glsl */`
float nap = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 2.0);
totalEmissiveRadiance += diffuseColor.rgb * nap * 0.12;`,
  });
}

/** Thin tea glass: nearly invisible face-on, bright at the rims. */
export function glassMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    color: '#DFF1EC', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false, envMapIntensity: 2.2,
    side: DoubleSide,
  });
  return patch(m, {}, 'glass', {
    vertexPars: '', vertex: '', pars: '',
    emissive: /* glsl */`
float rimLight = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.4);
diffuseColor.a = clamp(0.07 + rimLight * 0.75, 0.0, 0.9);
totalEmissiveRadiance += vec3(0.55, 0.60, 0.54) * rimLight * 0.35;`,
  });
}

/** Premultiplied blending lets one draw call mix glowing and covering sprites. */
export function overlayBlend(m: ShaderMaterial): ShaderMaterial {
  m.transparent = true;
  m.depthWrite = false;
  m.blending = CustomBlending;
  m.blendEquation = AddEquation;
  m.blendSrc = OneFactor;
  m.blendDst = OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = OneFactor;
  m.blendDstAlpha = OneMinusSrcAlphaFactor;
  return m;
}

/** What the lacquer reflects: a dark room, the lamp overhead, a few small lights further off. */
export class RoomReflections {
  private readonly room = new Scene();
  private readonly junk: { dispose(): void }[] = [];
  private readonly generator: PMREMGenerator;
  /** While rehearsing, the generator only requests its shader programs and draws nothing. */
  private rehearsing = true;

  constructor(renderer: WebGLRenderer) {
    this.furnish();
    const compile = (scene: Scene, camera: Camera) => { renderer.compile(scene, camera); };
    this.generator = new PMREMGenerator(new Proxy(renderer, {
      get: (r, key) => (key === 'render' && this.rehearsing ? compile : Reflect.get(r, key) as unknown),
    }));
  }

  /** An empty texture of the right kind, good for requesting the programs of everything that reflects. */
  draft(): WebGLRenderTarget {
    this.rehearsing = true;
    return this.generator.fromScene(this.room, 0.025);
  }

  draw(): WebGLRenderTarget {
    this.rehearsing = false;
    return this.generator.fromScene(this.room, 0.025);
  }

  dispose(): void {
    this.generator.dispose();
    for (const j of this.junk) j.dispose();
  }

  private furnish(): void {
    const add = (geo: BoxGeometry, color: Color, x: number, y: number, z: number, back = false) => {
      const mat = new MeshBasicMaterial({ color, side: back ? BackSide : DoubleSide });
      const mesh = new Mesh(geo, mat);
      mesh.position.set(x, y, z);
      this.room.add(mesh);
      this.junk.push(geo, mat);
    };
    const glow = (hex: string, k: number) => new Color(hex).multiplyScalar(k);
    add(new BoxGeometry(40, 24, 40), glow('#2A211A', 1.1), 0, 4, 0, true);
    add(new BoxGeometry(40, 0.1, 40), glow(DARK, 1.2), 0, -7, 0);
    add(new BoxGeometry(6, 0.2, 6), glow('#FFE0B4', 22), 0, 13, -3);
    add(new BoxGeometry(16, 0.2, 16), glow('#8A5A30', 1.6), 0, 15, -2);
    for (const [x, z, k] of [[-15, -14, 9], [16, -10, 7], [-17, 9, 6], [14, 15, 7], [0, -18, 5]] as const) {
      add(new BoxGeometry(1.6, 3.4, 1.6), glow('#FFB566', k), x, 5, z);
    }
    // A cool sliver of window behind the players gives dark lacquer an outline.
    add(new BoxGeometry(12, 5, 0.2), glow('#9DB8D8', 2.4), 6, 6, 19);
  }
}

export const surfaceUniforms = (surface: Texture): Uniforms => ({ uSurface: { value: surface }, uTime: { value: 0 } });
