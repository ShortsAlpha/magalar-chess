import {
  AddEquation, BackSide, BoxGeometry, Color, CustomBlending, DoubleSide, FrontSide, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, PMREMGenerator, Scene,
  ShaderMaterial, Vector2,
} from 'three';
import type { BufferGeometry, Camera, IUniform, Side, Texture, WebGLRenderer, WebGLRenderTarget } from 'three';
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
export function patch<T extends MeshStandardMaterial>(m: T, uniforms: Uniforms, key: string, p: Patch): T {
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

/**
 * Thin tea glass: nearly invisible face-on, bright at the rims. Its far side is drawn first, then the near one. As one
 * double-sided material the renderer does the same, but prepares the shader anew for each of them in every picture.
 */
export const glassMaterials = (): [back: MeshStandardMaterial, front: MeshStandardMaterial] => [glassMaterial(BackSide), glassMaterial(FrontSide)];
/** A geometry that is drawn once with each of two materials. */
export function twice<T extends BufferGeometry>(g: T): T {
  g.clearGroups();
  g.addGroup(0, Infinity, 0);
  g.addGroup(0, Infinity, 1);
  return g;
}
function glassMaterial(side: Side): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    color: '#DFF1EC', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false, envMapIntensity: 2.2,
    side,
  });
  return patch(m, {}, 'glass', {
    vertexPars: '', vertex: '', pars: '',
    emissive: /* glsl */`
float rimLight = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.4);
diffuseColor.a = clamp(0.07 + rimLight * 0.75, 0.0, 0.9);
totalEmissiveRadiance += vec3(0.55, 0.60, 0.54) * rimLight * 0.35;`,
  });
}

/** Inside of a vessel: height and radius from the bottom up. */
export type Inside = readonly (readonly [y: number, r: number])[];

/**
 * The surface of a drink: a disc that stays level while its vessel tilts. Every point goes outwards along the slope
 * until it meets the wall, so the surface fits at any angle. `iFlow`: slope along x and z, height, gap to the wall.
 */
const liquid = (inside: Inside) => ({
  vertexPars: /* glsl */`attribute vec4 iFlow;
float wallAt(float y) {
  float r = ${inside.at(-1)![1].toFixed(4)};
  ${inside.slice(1).map(([y1, r1], i) => {
    const [y0, r0] = inside[i]!;
    return `${i ? 'else ' : ''}if (y < ${y1.toFixed(4)}) r = mix(${r0.toFixed(4)}, ${r1.toFixed(4)}, clamp((y - ${y0.toFixed(4)}) / ${(y1 - y0).toFixed(4)}, 0.0, 1.0));`;
  }).join('\n  ')}
  return max(0.0, r - iFlow.w);
}
vec3 liquidAt(vec2 way) {
  float slope = dot(iFlow.xy, way);
  float r = 0.0;
  if (length(way) > 0.5) for (int i = 0; i < 40; i++) {
    float y = iFlow.z + slope * r;
    if (r >= wallAt(y) || y >= ${inside.at(-1)![0].toFixed(4)}) break;
    r += 0.0125;
  }
  if (abs(slope) < 0.002) r = min(r, length(way) * wallAt(iFlow.z));
  return vec3(way.x * r, slope * r, way.y * r);
}`,
  normal: 'objectNormal = normalize(vec3(-iFlow.x, 1.0, -iFlow.y));',
  vertex: 'transformed = liquidAt(position.xz);',
});

/** The amber body of the tea, seen through the glass; everything above its surface is left out. */
export function teaMaterial(uniforms: Uniforms): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({ color: '#5E1204', roughness: 0.12, envMapIntensity: 0.9 }), uniforms, 'tea', {
    vertexPars: 'attribute vec4 iTea; varying vec4 vTea; varying vec3 vIn;   // level, glow, slope along x and z',
    vertex: 'vTea = iTea; vIn = position;',
    pars: 'varying vec4 vTea; varying vec3 vIn;',
    color: 'if (vIn.y > vTea.x + dot(vTea.zw, vIn.xz)) discard;',
    emissive: /* glsl */`
float through = saturate(dot(normalize(vViewPosition), normal));
vec3 amber = mix(vec3(0.90, 0.13, 0.012), vec3(0.34, 0.018, 0.002), through * 0.85);
totalEmissiveRadiance += amber * (0.34 + 0.55 * vTea.y) * (0.75 + 0.35 * smoothstep(0.0, 0.35, abs(vIn.y - 0.55)));`,
  });
}

export function teaSurfaceMaterial(inside: Inside): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({
    color: '#4A0F04', emissive: '#A8300A', emissiveIntensity: 0.55, roughness: 0.05, envMapIntensity: 1.4,
  }), {}, 'tea-top', {
    ...liquid(inside), pars: '', coat: 'material.specularColor *= 0.45; material.specularColorBlended *= 0.45; material.specularF90 *= 0.6;',
  });
}

/** Turkish coffee from above: marbled foam while there is some, the grounds at the end. */
export function coffeeMaterial(uniforms: Uniforms, inside: Inside): MeshStandardMaterial {
  const shape = liquid(inside);
  return patch(new MeshStandardMaterial({ roughness: 0.3, envMapIntensity: 1 }), uniforms, 'coffee', {
    vertexPars: `${shape.vertexPars}\nattribute vec2 iBrew; varying vec2 vBrew; varying vec2 vDisc;   // how full, seed`,
    normal: shape.normal,
    vertex: `${shape.vertex}\nvBrew = iBrew; vDisc = position.xz;`,
    pars: 'uniform sampler2D uSurface; varying vec2 vBrew; varying vec2 vDisc;',
    color: /* glsl */`
float rim = length(vDisc);
vec2 marble = vDisc * 0.23 + vBrew.y;
float curl = texture2D(uSurface, marble).b;
float veins = texture2D(uSurface, marble * 1.7 + vec2(curl * 0.35, -curl * 0.28)).b;
float froth = texture2D(uSurface, vDisc * 0.55 + vBrew.y * 3.0).b;
float cells = texture2D(uSurface, vDisc * 1.9 + vBrew.y * 5.0).g;
float foam = smoothstep(0.16, 0.5, vBrew.x);
float cream = smoothstep(0.46, 0.60, veins + rim * rim * 0.13);
float ring = smoothstep(0.74, 0.95, rim);
vec3 brew = vec3(0.050, 0.019, 0.008);
vec3 crema = mix(vec3(0.15, 0.062, 0.024), vec3(0.33, 0.160, 0.064), smoothstep(0.35, 0.65, froth));
float bubble = (smoothstep(0.36, 0.46, cells) - 0.6 * smoothstep(0.52, 0.66, cells)) * smoothstep(0.78, 0.92, rim + froth * 0.1);
vec3 wet = mix(brew, crema, foam * clamp(cream * 0.72 + ring * 0.85, 0.0, 1.0));
wet = mix(wet, vec3(0.46, 0.27, 0.13), bubble * foam * 0.4);
float grain = smoothstep(0.35, 0.68, texture2D(uSurface, vDisc * mat2(0.62, 0.35, -0.35, 0.62) + vBrew.y).b);
grain = mix(grain, texture2D(uSurface, vDisc * 0.47).a, 0.45);
vec3 grounds = mix(vec3(0.007, 0.004, 0.003), vec3(0.046, 0.022, 0.011), grain * 0.7 + froth * 0.3);
float dry = 1.0 - smoothstep(0.05, 0.24, vBrew.x);
diffuseColor.rgb = mix(wet, grounds, dry);`,
    rough: 'roughnessFactor = mix(mix(0.3, 0.6, foam * max(cream * 0.7, ring)), 0.7, dry);',
    // The lamp hangs right above; without this it would wash out the dark brew.
    coat: 'material.specularColor *= 0.12; material.specularColorBlended *= 0.12; material.specularF90 *= 0.2;',
  });
}

/** Painted porcelain. What the coffee leaves behind on the inside of a cup follows its level. */
export function porcelainMaterial(uniforms: Uniforms, painting: Texture): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({ color: '#FAF4E8', map: painting, roughness: 0.2, envMapIntensity: 1 }), uniforms, 'porcelain', {
    vertexPars: 'attribute float aInner; attribute vec2 iBrew; varying vec3 vStain; varying vec3 vIn;',
    vertex: 'vStain = vec3(aInner, iBrew); vIn = position;',
    pars: 'uniform sampler2D uSurface; varying vec3 vStain; varying vec3 vIn;',
    color: /* glsl */`
if (vStain.x > 0.5) {
  float turnAt = atan(vIn.z, vIn.x) * 0.1591549;
  float run = texture2D(uSurface, vec2(turnAt * 2.0 + vStain.z, vIn.y * 0.25)).b;
  float top = 0.53 + (run - 0.5) * 0.05;
  float stain = smoothstep(top + 0.008, top - 0.004, vIn.y) * (1.0 - vStain.y);
  float streak = smoothstep(0.42, 0.62, texture2D(uSurface, vec2(turnAt * 5.0 + vStain.z, vIn.y * 0.5)).b);
  float edge = smoothstep(0.02, 0.0, abs(vIn.y - top));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.075, 0.032), stain * (0.22 + 0.5 * streak + 0.35 * edge));
}`,
  });
}

/** Small solid things whose colour, gloss and metal are in their vertices. `iTint` colours what is white. */
export function propMaterial(uniforms: Uniforms): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, envMapIntensity: 1 }), uniforms, 'prop', {
    vertexPars: 'attribute vec3 aGloss; attribute vec3 iTint; varying vec3 vGloss; varying vec3 vTint; varying vec3 vIn;   // rough, metal, grain',
    vertex: 'vGloss = aGloss; vTint = iTint; vIn = position;',
    pars: 'uniform sampler2D uSurface; varying vec3 vGloss; varying vec3 vTint; varying vec3 vIn;',
    color: /* glsl */`
vec2 around = vec2(atan(vIn.z, vIn.x) * 0.7, vIn.y * 1.6) + vIn.xz * 0.35;
float mottle = texture2D(uSurface, around * 0.9).b;
float dent = texture2D(uSurface, around * 1.25).g;
diffuseColor.rgb *= vTint * mix(1.0, 0.62 + 0.76 * mottle, vGloss.z);
diffuseColor.rgb *= mix(1.0, 0.78 + 0.4 * smoothstep(0.02, 0.5, dent), vGloss.z * vGloss.y);`,
    emissive: 'totalEmissiveRadiance += diffuseColor.rgb * 0.13 * (1.0 - vGloss.y * 0.6);',
    rough: 'roughnessFactor = clamp(vGloss.x + (mottle - 0.5) * 0.25 * vGloss.z, 0.05, 1.0); metalnessFactor = vGloss.y;',
  });
}

/** The pictures of the players behind glass. `iFace`: place on the sheet, out of the game, turn, tomato. */
export function faceMaterial(uniforms: Uniforms, sheet: Texture): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({ roughness: 0.42, envMapIntensity: 0.5 }), { ...uniforms, uFaces: { value: sheet } }, 'face', {
    vertexPars: 'attribute vec4 iFace; varying vec4 vFace; varying vec2 vDisc;',
    vertex: 'vFace = iFace; vDisc = position.xy;',
    pars: 'uniform sampler2D uFaces; uniform sampler2D uSurface; varying vec4 vFace; varying vec2 vDisc;',
    color: /* glsl */`
vec2 cell = vec2(mod(vFace.x + 0.5, 3.0) - 0.5, 1.0 - floor((vFace.x + 0.5) / 3.0));
vec3 face = texture2D(uFaces, (floor(cell + 0.5) + 0.5 + vDisc / 0.9 * 0.49) / vec2(3.0, 2.0)).rgb;
// Whoever is out turns into an old photograph without colour.
face = mix(face, vec3(dot(face, vec3(0.2126, 0.7152, 0.0722))) * 0.42, vFace.y);
if (vFace.w > 0.0) {
  float an = atan(vDisc.y, vDisc.x);
  float edge = length(vDisc - vec2(0.05, 0.02)) / (0.44 + 0.10 * sin(an * 5.0 + vFace.x) + 0.07 * sin(an * 9.0 + 2.0) + 0.16 * texture2D(uSurface, vec2(an * 0.32, 0.3)).b);
  float juice = smoothstep(1.0, 0.92, edge) * vFace.w;
  face = mix(face, vec3(0.56, 0.018, 0.008) * (0.6 + 0.7 * smoothstep(1.0, 0.2, edge)), juice);
}
diffuseColor.rgb = face * 0.34;`,
    // Bright by itself, so that a face is as easy to read in the shade as under the lamp.
    emissive: 'totalEmissiveRadiance += face * (0.62 + 0.14 * vFace.z);',
  });
}

export type Look = 'oralet' | 'ayran' | 'gazoz' | 'salep' | 'limonata' | 'su' | 'kivi' | 'muz';
const LOOKS: readonly Look[] = ['oralet', 'ayran', 'gazoz', 'salep', 'limonata', 'su', 'kivi', 'muz'];
const WALLS = 12;

/** What a glass holds, seen from the side. One program for all drinks; `deep` and `bright` are its colours. */
export function bodyMaterial(uniforms: Uniforms, deep: Color, bright: Color, dense: number, shine: number, look: Look): MeshStandardMaterial {
  const own: Uniforms = {
    ...uniforms, uDeep: { value: deep }, uBright: { value: bright }, uDense: { value: new Vector2(dense, shine) }, uLook: { value: LOOKS.indexOf(look) },
  };
  return patch(new MeshStandardMaterial({ roughness: 0.1, envMapIntensity: 1, transparent: true, depthWrite: false }), own, 'body', {
    vertexPars: 'attribute vec4 iTea; varying vec4 vTea; varying vec3 vIn;   // level, seed, slope along x and z',
    vertex: 'vTea = iTea; vIn = position;',
    pars: 'uniform vec3 uDeep; uniform vec3 uBright; uniform vec2 uDense; uniform int uLook; uniform sampler2D uSurface; uniform float uTime; varying vec4 vTea; varying vec3 vIn;',
    color: 'if (vIn.y > vTea.x + dot(vTea.zw, vIn.xz)) discard;',
    // Needs the normal, which is known from here on.
    emissive: /* glsl */`
float through = saturate(dot(normalize(vViewPosition), normal));
vec3 liquid = mix(uBright, uDeep, through * 0.8);
float cloud = texture2D(uSurface, vec2(atan(vIn.z, vIn.x) * 0.3 + vTea.y, vIn.y * 0.35)).b;
if (uLook == 4 || uLook == 7) liquid *= 0.86 + 0.3 * cloud;
float dense = uDense.x;
if (uLook == 2) {
  // Bubbles rise in strings, small at the bottom and larger on their way.
  float turnAt = atan(vIn.z, vIn.x) * 2.2282;   // 14 strings
  float lane = floor(turnAt);
  float lucky = fract(sin(lane * 12.9898 + vTea.y * 40.0) * 43758.5453);
  float speed = 0.34 + 0.3 * lucky;
  float up = vIn.y * 5.5 - uTime * speed * 5.5 + lucky * 9.0;
  float which = floor(up);
  float size = (0.10 + 0.16 * vIn.y) * (0.6 + 0.6 * fract(which * 0.37 + lucky));
  vec2 at = vec2(fract(turnAt) - 0.5 + 0.22 * sin(which * 2.1 + uTime * 2.0), fract(up) - 0.5);
  float d = length(at * vec2(0.62, 1.0));
  float bubble = smoothstep(size, size * 0.62, d) - 0.72 * smoothstep(size * 0.7, size * 0.3, d - 0.02);
  bubble *= step(0.24, lucky);
  liquid = mix(liquid, vec3(1.0), bubble * 0.9);
  dense = mix(dense, 0.95, bubble);
}
dense = mix(dense, 1.0, pow(1.0 - through, 3.0) * 0.5);
diffuseColor = vec4(liquid * 0.5, dense);
totalEmissiveRadiance += liquid * uDense.y * (0.55 + 0.4 * smoothstep(0.0, 0.5, vIn.y));`,
  });
}

/** The surface of a drink from above, for any vessel. */
export function topMaterial(uniforms: Uniforms, inside: Inside, look: Look): MeshStandardMaterial {
  const walls = Array.from({ length: WALLS }, (_, i) => {
    const [y, r] = inside[Math.min(i, inside.length - 1)]!;
    return new Vector2(y, r);
  });
  const own: Uniforms = { ...uniforms, uWall: { value: walls }, uLook: { value: LOOKS.indexOf(look) } };
  return patch(new MeshStandardMaterial({ roughness: 0.2, envMapIntensity: 1, transparent: true, depthWrite: false }), own, 'top', {
    vertexPars: /* glsl */`attribute vec4 iFlow; attribute vec2 iBrew; uniform vec2 uWall[${WALLS}]; uniform int uLook;
varying vec2 vBrew; varying vec2 vDisc;   // how full, seed
float wallAt(float y) {
  float r = uWall[${WALLS - 1}].y;
  for (int i = ${WALLS - 1}; i > 0; i--) if (y < uWall[i].x) r = mix(uWall[i - 1].y, uWall[i].y, clamp((y - uWall[i - 1].x) / max(0.0001, uWall[i].x - uWall[i - 1].x), 0.0, 1.0));
  return max(0.0, r - iFlow.w);
}
vec3 liquidAt(vec2 way) {
  float slope = dot(iFlow.xy, way);
  float r = 0.0;
  float rim = uWall[${WALLS - 1}].x;
  if (length(way) > 0.5) for (int i = 0; i < 44; i++) {
    float y = iFlow.z + slope * r;
    if (r >= wallAt(y) || y >= rim) break;
    r += 0.0125;
  }
  if (abs(slope) < 0.002) r = min(r, length(way) * wallAt(iFlow.z));
  return vec3(way.x * r, slope * r, way.y * r);
}`,
    normal: 'objectNormal = normalize(vec3(-iFlow.x, 1.0, -iFlow.y));',
    vertex: `transformed = liquidAt(position.xz);
vBrew = iBrew; vDisc = position.xz;`,
    pars: 'uniform sampler2D uSurface; uniform float uTime; uniform int uLook; varying vec2 vBrew; varying vec2 vDisc;',
    color: /* glsl */`
float rim = length(vDisc);
float seed = vBrew.y;
float cloud = texture2D(uSurface, vDisc * 0.31 + seed).b;
float froth = texture2D(uSurface, vDisc * 0.55 + seed * 3.0).b;
float cells = texture2D(uSurface, vDisc * 1.5 + seed * 5.0).g;
float small = texture2D(uSurface, vDisc * 3.1 + seed * 2.0).g;
float ring = smoothstep(0.82, 0.97, rim);
vec3 top = vec3(0.0);
float see = 1.0;
float dull = 0.2;
if (uLook == 0) {
  top = mix(vec3(0.86, 0.19, 0.010), vec3(1.0, 0.42, 0.05), ring * 0.8 + cloud * 0.15);
} else if (uLook == 1) {
  // Foam: large bubbles between many small ones, thicker in the middle.
  float lump = smoothstep(0.40, 0.62, froth);
  float big = mix(0.62, 1.0, smoothstep(0.02, 0.10, cells)) - 0.10 * smoothstep(0.38, 0.6, cells);
  float fine = mix(0.74, 1.0, smoothstep(0.02, 0.16, small));
  top = vec3(0.74, 0.725, 0.67) * mix(fine, big, lump) * (0.86 + 0.24 * froth);
  top = mix(top, vec3(0.86, 0.85, 0.79), ring * 0.35);
  dull = 0.72;
} else if (uLook == 2) {
  float pop = smoothstep(0.30, 0.42, small) - smoothstep(0.48, 0.62, small);
  float edge = max(ring, smoothstep(0.55, 0.7, froth) * 0.6);
  top = mix(vec3(0.62, 0.74, 0.50), vec3(0.98), clamp(pop * edge + ring * 0.3, 0.0, 1.0));
  see = 0.62 + 0.36 * edge * pop + 0.2 * ring;
  dull = 0.12;
} else if (uLook == 3) {
  // Cinnamon from a pinch of the fingers: dense in the middle, single grains further out.
  float grains = smoothstep(0.56, 0.70, texture2D(uSurface, vDisc * 1.7 + seed * 7.0).a + (0.42 - rim) * 0.34);
  float heap = smoothstep(0.62, 0.05, rim + (froth - 0.5) * 0.9) * 0.55;
  top = mix(vec3(0.90, 0.83, 0.68) * (0.94 + 0.1 * cloud), vec3(0.31, 0.115, 0.032), clamp(max(grains * smoothstep(0.95, 0.5, rim), heap), 0.0, 1.0));
  dull = 0.55;
} else if (uLook == 4) {
  float pulp = smoothstep(0.62, 0.72, froth);
  top = mix(vec3(0.95, 0.72, 0.13), vec3(1.0, 0.90, 0.50), ring * 0.7 + pulp * 0.6);
  see = 0.93;
} else if (uLook == 6) {
  top = mix(vec3(0.13, 0.50, 0.02), vec3(0.42, 0.86, 0.10), ring * 0.8 + cloud * 0.2);
} else if (uLook == 7) {
  // Milky, with a little froth at the edge.
  float froths = smoothstep(0.05, 0.2, small) * smoothstep(0.62, 0.95, rim + (froth - 0.5) * 0.5);
  top = mix(vec3(0.93, 0.60, 0.075) * (0.9 + 0.2 * cloud), vec3(0.96, 0.82, 0.42), froths);
  dull = 0.5;
} else {
  top = vec3(0.50, 0.72, 0.78);
  see = 0.26 + 0.35 * ring;
  dull = 0.04;
}
diffuseColor = vec4(top, see);`,
    rough: 'roughnessFactor = dull;',
    coat: 'float gloss = uLook == 5 ? 0.9 : uLook == 0 || uLook == 6 ? 0.14 : 0.35; material.specularColor *= gloss; material.specularColorBlended *= gloss; material.specularF90 *= gloss;',
    emissive: 'totalEmissiveRadiance += top * (uLook == 0 || uLook == 6 ? 0.42 : uLook == 4 || uLook == 2 ? 0.25 : uLook == 7 ? 0.1 : 0.0);',
  });
}

/** A cube of lokum under powdered sugar. */
export function lokumMaterial(uniforms: Uniforms): MeshStandardMaterial {
  return patch(new MeshStandardMaterial({ roughness: 0.72, envMapIntensity: 0.6 }), uniforms, 'lokum', {
    vertexPars: 'attribute vec3 iTint; varying vec3 vTint; varying vec3 vIn; varying float vUp;',
    vertex: 'vTint = iTint; vIn = position; vUp = normal.y;',
    pars: 'uniform sampler2D uSurface; varying vec3 vTint; varying vec3 vIn; varying float vUp;',
    color: /* glsl */`
float dust = texture2D(uSurface, (vIn.xz + vIn.yx * 0.7) * 2.2 + vTint.xy).b;
float sugar = smoothstep(0.34, 0.66, dust + max(vUp, 0.0) * 0.2);
diffuseColor.rgb = mix(vTint, vec3(0.94, 0.90, 0.86), sugar * 0.82);`,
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
