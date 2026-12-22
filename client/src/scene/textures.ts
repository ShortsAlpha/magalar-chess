import {
  CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace,
  UnsignedByteType,
} from 'three';
import type { Texture } from 'three';
import type { PieceType, TileId } from '@shared';
import { TILES } from '@shared';

/** Small seeded generator: the table should look the same on every visit. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value noise that repeats after `px` × `py` lattice cells. */
function tileNoise(px: number, py: number, seed: number): (u: number, v: number) => number {
  const rand = rng(seed);
  const grid = Float32Array.from({ length: px * py }, rand);
  return (u, v) => {
    const x = u * px;
    const y = v * py;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let fx = x - x0;
    let fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const at = (i: number, j: number) => grid[(((j % py) + py) % py) * px + (((i % px) + px) % px)]!;
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const low = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
    return top + (low - top) * fy;
  };
}

/**
 * One tiling texture for every surface: R wood grain (along v), G crack distance, B clouds, A felt fibre.
 * It takes a while to fill: every `next()` does a few rows, and it counts once the last one is done.
 */
export function surfaceTexture(size = 256): { texture: Texture; work: Iterator<void> } {
  const data = new Uint8Array(size * size * 4);
  const warp = tileNoise(3, 2, 11);
  const bands = tileNoise(14, 2, 12);
  const fibres = tileNoise(64, 5, 13);
  const pores = tileNoise(110, 12, 14);
  const clouds = [tileNoise(4, 4, 21), tileNoise(9, 9, 22), tileNoise(21, 21, 23), tileNoise(47, 47, 24)];
  const wool = [tileNoise(90, 90, 31), tileNoise(37, 120, 32), tileNoise(120, 37, 33)];
  const n = 6;
  const rand = rng(41);
  const points = Array.from({ length: n * n }, () => [rand(), rand()] as const);

  const rows = function* (): Generator<void> {
    for (let j = 0; j < size; j++) {
      if (j && j % 16 === 0) yield;
      for (let i = 0; i < size; i++) {
        const u = i / size;
        const v = j / size;
        const w = u + (warp(u, v) - 0.5) * 0.12;
        const pore = pores(u, v);
        let grain = bands(w, v) * 0.55 + fibres(w, v) * 0.45;
        if (pore > 0.86) grain -= (pore - 0.86) * 2.6;

        let near = 9;
        let next = 9;
        const ci = Math.floor(u * n);
        const cj = Math.floor(v * n);
        for (let b = cj - 1; b <= cj + 1; b++) {
          for (let a = ci - 1; a <= ci + 1; a++) {
            const p = points[(((b % n) + n) % n) * n + (((a % n) + n) % n)]!;
            const d = Math.hypot(u * n - a - p[0], v * n - b - p[1]);
            if (d < near) { next = near; near = d; } else if (d < next) next = d;
          }
        }
        const cloud = clouds[0]!(u, v) * 0.5 + clouds[1]!(u, v) * 0.27 + clouds[2]!(u, v) * 0.15 + clouds[3]!(u, v) * 0.08;
        const felt = wool[0]!(u, v) * 0.3 + wool[1]!(u, v) * 0.35 + wool[2]!(u, v) * 0.35;

        const k = (j * size + i) * 4;
        data[k] = Math.max(0, Math.min(1, grain)) * 255;
        data[k + 1] = Math.min(1, next - near) * 255;
        data[k + 2] = cloud * 255;
        data[k + 3] = felt * 255;
      }
    }
    t.needsUpdate = true;
  };
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  return { texture: t, work: rows() };
}

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d')!;
}

function finish(ctx: CanvasRenderingContext2D, srgb: boolean): CanvasTexture {
  const t = new CanvasTexture(ctx.canvas);
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = SRGBColorSpace;
  return t;
}

/** Seat symbols ▲ ● ■ ◆ ★ ✚, stone and horde marks: white on black, 4 × 2. */
export function symbolAtlas(): Texture {
  const s = 128;
  const ctx = canvas(s * 4, s * 2);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, s * 4, s * 2);
  ctx.fillStyle = '#fff';
  const poly = (i: number, pts: [number, number][]) => {
    const cx = (i % 4) * s + s / 2;
    const cy = Math.floor(i / 4) * s + s / 2;
    ctx.beginPath();
    for (const [x, y] of pts) ctx.lineTo(cx + x * s, cy + y * s);
    ctx.closePath();
    ctx.fill();
  };
  poly(0, [[0, -0.36], [0.38, 0.3], [-0.38, 0.3]]);
  ctx.beginPath();
  ctx.arc(s * 1.5, s / 2, s * 0.33, 0, 7);
  ctx.fill();
  poly(2, [[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]]);
  poly(3, [[0, -0.42], [0.34, 0], [0, 0.42], [-0.34, 0]]);
  poly(4, Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? 0.18 : 0.42;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return [Math.cos(a) * r, Math.sin(a) * r + 0.02] as [number, number];
  }));
  poly(5, [
    [-0.13, -0.37], [0.13, -0.37], [0.13, -0.13], [0.37, -0.13], [0.37, 0.13], [0.13, 0.13],
    [0.13, 0.37], [-0.13, 0.37], [-0.13, 0.13], [-0.37, 0.13], [-0.37, -0.13], [-0.13, -0.13],
  ]);
  // Horde: a flame.
  const cx = s * 3.5;
  const cy = s * 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 0.42);
  ctx.bezierCurveTo(cx + s * 0.05, cy - s * 0.12, cx + s * 0.34, cy - s * 0.08, cx + s * 0.3, cy + s * 0.18);
  ctx.bezierCurveTo(cx + s * 0.26, cy + s * 0.42, cx - s * 0.26, cy + s * 0.42, cx - s * 0.3, cy + s * 0.16);
  ctx.bezierCurveTo(cx - s * 0.32, cy, cx - s * 0.2, cy - s * 0.08, cx - s * 0.16, cy - s * 0.2);
  ctx.bezierCurveTo(cx - s * 0.08, cy - s * 0.12, cx - s * 0.02, cy - s * 0.2, cx, cy - s * 0.42);
  ctx.fill();
  return finish(ctx, false);
}

export const GLYPH_ORDER: readonly PieceType[] = ['P', 'N', 'B', 'R', 'Q', 'K'];

/** Flat piece icons for the top view: R fill, G cut lines, 3 × 2. Paths are on a 100 × 100 grid. */
export function glyphAtlas(): Texture {
  const s = 256;
  const ctx = canvas(s * 3, s * 2);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, s * 3, s * 2);
  const base = 'M22 88 Q22 79 31 77 L69 77 Q78 79 78 88 Z';
  const art: Record<PieceType, [string, string]> = {
    P: [`${base} M34 73 Q43 62 42 52 L58 52 Q57 62 66 73 Z M50 18 A17 17 0 1 0 50.1 18 Z M36 47 H64 V52 H36 Z`, ''],
    R: [`${base} M31 73 L35 44 L65 44 L69 73 Z M26 14 H38 V23 H45 V14 H55 V23 H62 V14 H74 V34 L67 41 H33 L26 34 Z`, 'M34 44 H66'],
    N: [
      `${base} M32 73 C31 58 44 53 47 45 C40 49 34 50 30 55 C26 59 18 55 17 49 C17 43 25 38 29 29 C32 22 37 18 41 16 L42 7 L50 14 C68 15 78 32 77 50 C76 60 73 66 73 73 Z`,
      'M36 31 L41 28 M60 24 C68 34 69 46 66 58',
    ],
    B: [`${base} M33 73 Q41 68 41 61 L59 61 Q59 68 67 73 Z M50 17 C66 29 72 42 64 57 H36 C28 42 34 29 50 17 Z M50 6 A6 6 0 1 0 50.1 6 Z`, 'M50 30 V48 M41 38 H59'],
    Q: [
      `${base} M29 73 L20 34 L35 49 L37 24 L50 46 L63 24 L65 49 L80 34 L71 73 Z M20 23 A6.5 6.5 0 1 0 20.1 23 Z M37 12 A6.5 6.5 0 1 0 37.1 12 Z M63 12 A6.5 6.5 0 1 0 63.1 12 Z M80 23 A6.5 6.5 0 1 0 80.1 23 Z`,
      'M30 65 H70',
    ],
    K: [`${base} M29 73 C10 58 18 36 34 36 C44 36 49 43 50 50 C51 43 56 36 66 36 C82 36 90 58 71 73 Z M45 4 H55 V12 H63 V21 H55 V38 H45 V21 H37 V12 H45 Z`, 'M33 65 Q50 59 67 65'],
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  GLYPH_ORDER.forEach((t, i) => {
    ctx.save();
    ctx.translate((i % 3) * s, Math.floor(i / 3) * s);
    ctx.scale(s / 100, s / 100);
    const [fill, cut] = art[t];
    ctx.fillStyle = ctx.strokeStyle = '#f00';
    ctx.lineWidth = 1.5;
    ctx.fill(new Path2D(fill));
    ctx.stroke(new Path2D(fill));
    if (cut) {
      ctx.strokeStyle = '#ff0';
      ctx.lineWidth = 4;
      ctx.stroke(new Path2D(cut));
    }
    ctx.restore();
  });
  return finish(ctx, false);
}

/** Digits 0-9 for bomb countdowns, 5 × 2. */
export function digitAtlas(): Texture {
  const s = 96;
  const ctx = canvas(s * 5, s * 2);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, s * 5, s * 2);
  ctx.fillStyle = '#fff';
  ctx.font = `400 ${s * 0.86}px "Alfa Slab One", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 10; i++) ctx.fillText(String(i), ((i % 5) + 0.5) * s, (Math.floor(i / 5) + 0.54) * s);
  return finish(ctx, false);
}

const TILE_INK: Record<TileId, string> = {
  buz: '#1D5FC4', bomba: '#23262D', isinlan: '#0C7F73', kalkan: '#A66A00', cift: '#B51F2E',
  takas: '#0C7F73', ajan: '#23262D', terfi: '#A66A00', cukur: '#5B3420', asir: '#B51F2E',
};

/** Face of an okey tile: the tile's name with the okey dot under it. */
export function tileFace(tile: TileId): Texture {
  const ctx = canvas(256, 352);
  const paper = ctx.createLinearGradient(0, 0, 0, 352);
  paper.addColorStop(0, '#FBF3DF');
  paper.addColorStop(1, '#EADDBF');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 256, 352);
  const name = TILES[tile].name.toLocaleUpperCase('tr');
  const words = name.split(' ');
  ctx.fillStyle = TILE_INK[tile];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let px = 92;
  const face = () => { ctx.font = `400 ${px}px "Alfa Slab One", Georgia, serif`; };
  face();
  while (px > 24 && Math.max(...words.map((w) => ctx.measureText(w).width)) > 214) { px -= 2; face(); }
  words.forEach((w, i) => ctx.fillText(w, 128, 138 + (i - (words.length - 1) / 2) * px * 1.05));
  ctx.beginPath();
  ctx.arc(128, 268, 25, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#F3E9D2';
  ctx.beginPath();
  ctx.arc(128, 268, 13, 0, 7);
  ctx.fill();
  return finish(ctx, true);
}
