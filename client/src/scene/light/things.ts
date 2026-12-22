import type { ActPose } from '../antics';
import { SIMIT_BITES } from '../types';
import type { Drink, GestureKind } from '../types';
import type { Ctx } from './ground';

const TAU = Math.PI * 2;

/*
 * Drinks and small things as flat pictures. A drink is seen from the side, 40 units wide and 56 high, standing on
 * 20, 49.5; everything thrown is seen from above around 0, 0 and about 1 wide.
 */

const TEA = new Path2D('M9 4C10 13 14.5 17 14 23 13.6 29 9.5 31 10 38 10.4 44 13 47 15 48H25C27 47 29.6 44 30 38 30.5 31 26.4 29 26 23 25.5 17 30 13 31 4Z');
const CUP = new Path2D('M4.5 19.5C4.5 32 8 41 13.5 47H26.5C32 41 35.5 32 35.5 19.5Z');
const EAR = new Path2D('M34.6 23.5c5.6-.6 5.4 11-3.4 11.2');
const BAND = new Path2D('M7.4 29.5 10 25.6 12.6 29.5 15.2 25.6 17.8 29.5 20.4 25.6 23 29.5 25.6 25.6 28.2 29.5 30.8 25.6 33 29.5');
const TULIP = new Path2D('M9.5 9C10.4 17 11.6 21 11.4 27 11.2 34 12.6 42 15.5 47H24.5C27.4 42 28.8 34 28.6 27 28.4 21 29.6 17 30.5 9Z');
const MUG = new Path2D('M8 14.5C9.2 22 7.6 26 7.4 32 7.2 40 9 45 12 47.5H28C31 45 32.8 40 32.6 32 32.4 26 30.8 22 32 14.5Z');
const TALL = new Path2D('M10.5 -3 12.8 47.5H27.2L29.5 -3Z');
const WIDE = new Path2D('M8.5 5 11.6 47.5H28.4L31.5 5Z');
const LOW = new Path2D('M9 17 11.4 47.5H28.6L31 17Z');
const BOWL = new Path2D('M4 21C4.4 33 8 42 14 47H26C32 42 35.6 33 36 21Z');

export interface DrinkLook { kind: Drink; level: number; out: boolean; turned: number; lift: number; tilt: number }

/** `only`: what stays on the table and what is lifted, when the two are apart. */
export function drawDrink(g: Ctx, d: DrinkLook, only?: 'under' | 'vessel'): void {
  const oval = (x: number, y: number, rx: number, ry: number, fill: string | null, line?: string, w = 1.2) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, TAU);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (line) {
      g.lineWidth = w;
      g.strokeStyle = line;
      g.stroke();
    }
  };
  const line = (w: number, color: string, ...points: number[]) => {
    g.lineWidth = w;
    g.strokeStyle = color;
    g.beginPath();
    for (let i = 0; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!);
    g.stroke();
  };
  /** Fills a glass up to its level; returns the height of the surface. */
  const pour = (glass: Path2D, top: number, bottom: number, deep: string, bright: string, edge: string): number => {
    const y = bottom - (bottom - top) * Math.max(0.03, d.out ? 0.03 : d.level);
    g.save();
    g.clip(glass);
    g.fillStyle = bright;
    g.fillRect(0, y, 40, 60);
    g.fillStyle = deep;
    g.fillRect(0, y + (bottom - y) * 0.62, 40, 60);
    g.fillStyle = edge;
    g.fillRect(0, y, 40, 1.7);
    g.restore();
    return y;
  };
  const glass = (p: Path2D) => {
    g.fillStyle = 'rgba(238,250,246,0.2)';
    g.fill(p);
  };
  const rim = (p: Path2D) => {
    g.lineWidth = 1.3;
    g.strokeStyle = 'rgba(248,255,252,0.9)';
    g.stroke(p);
  };
  /** Looks a little into a cup: the inside and how far the drink has sunk. */
  const into = (y: number, rx: number, inside: string, edge: string, drink: string, foam: string | null) => {
    oval(20, y, rx, rx * 0.27, inside, edge);
    const s = 1 - (d.out ? 0 : d.level);
    oval(20, y + 0.9 + s * 1.6, rx - 1.5 - s * 4.5, (rx - 1.5) * 0.23 - s * 1.2, drink);
    if (foam && !d.out && d.level > 0.25) oval(20, y + 0.7 + s * 1.6, rx - 1.7 - s * 4.5, (rx - 1.7) * 0.22 - s * 1.2, null, foam, 1);
  };
  const { kind } = d;
  const under: Record<Drink, readonly [string, string]> = {
    cay: ['#F7F1E4', '#B3202C'], kahve: ['#F7F1E4', '#1F5FA8'], oralet: ['#F7F1E4', '#D9A441'], kivi: ['#F7F1E4', '#4E8F22'], muz: ['#F7F1E4', '#8A5A24'], ayran: ['#7A4A2A', '#C99A5A'], gazoz: ['#F4EFE2', '#C22C22'],
    salep: ['#F7F1E4', '#1C4790'], limonata: ['#2F7D5B', '#EBD9A0'], su: ['#F7F1E4', '#7FA9BD'],
  };
  g.lineCap = g.lineJoin = 'round';
  if (only !== 'vessel') {
    oval(20.5, 51.5, 19, 5.4, 'rgba(0,14,8,0.4)');
    oval(20, 49.5, 18, 5, ...under[kind]);
    oval(20, 49, 11, 2.7, kind === 'limonata' ? '#27694C' : kind === 'ayran' ? '#663C20' : '#DDD2BD');
    if (kind === 'salep') line(2, '#9C5A2C', 28, 50.6, 35, 48.8);
    if (kind === 'kivi') {
    // The slice of kiwi, larger than life, so that it is seen from afar.
    oval(33.4, 45.4, 5.7, 5.2, '#7B5426');
    oval(33.4, 45.2, 4.9, 4.4, '#5DB020');
    oval(33.4, 45.2, 1.8, 1.6, '#FBF8D2');
    for (let i = 0; i < 9; i++) oval(33.4 + Math.cos((i / 9) * TAU) * 3, 45.2 + Math.sin((i / 9) * TAU) * 2.7, 0.62, 0.62, '#17130C');
  }
  if (kind === 'muz') {
    const skin = new Path2D('M26.5 48.6C31.5 49.6 35.6 46.6 36.6 40.2L39 39.6C40.6 47.6 35.4 54 27 52.4 25.6 51.6 25.4 49.4 26.5 48.6Z');
    g.fillStyle = '#FFD52E';
    g.fill(skin);
    g.lineWidth = 0.9;
    g.strokeStyle = '#6B4312';
    g.stroke(skin);
    line(2.1, '#6B4312', 37.8, 40, 37.9, 37.8);
  }
  if (kind === 'gazoz') oval(34, 51.4, 3.6, 1.9, '#C22C22', '#7A120C', 0.8);
  }
  if (only === 'under') return;

  g.save();
  g.translate(20, 33);
  g.translate(0, -d.lift);
  g.rotate(d.tilt);
  if (d.turned) g.scale(1, Math.cos(d.turned * Math.PI));
  g.translate(-20, -33);
  let brim = 4;
  switch (kind) {
    case 'cay':
      glass(TEA);
      pour(TEA, 9, 47, '#94260A', '#B4350F', '#E3672B');
      rim(TEA);
      break;
    case 'kahve':
      g.lineWidth = 2.6;
      g.strokeStyle = '#F1E8D4';
      g.stroke(EAR);
      g.fillStyle = '#FBF6EA';
      g.fill(CUP);
      g.lineWidth = 1.2;
      g.strokeStyle = '#2F63AE';
      g.stroke(BAND);
      g.strokeStyle = '#CDBF9F';
      g.lineWidth = 0.8;
      g.stroke(CUP);
      into(19.5, 15.5, '#E9DEC6', '#C9973A', !d.out && d.level > 0.12 ? '#5A2C12' : '#1E0D06', '#B9783B');
      brim = 19;
      break;
    case 'oralet':
      glass(TULIP);
      pour(TULIP, 13, 46, '#E0590A', '#FF8A1E', '#FFC062');
      rim(TULIP);
      // The brass holder.
      g.lineWidth = 2.4;
      g.strokeStyle = '#D9A441';
      g.beginPath();
      g.arc(32.6, 35, 5.4, -1.9, 1.9);
      g.stroke();
      for (let i = 0; i < 5; i++) {
        line(1.1, '#E9BE62', 11.6 + i * 4.2, 29.5, 13.8 + i * 3.2, 45);
        line(1.1, '#E9BE62', 11.6 + i * 4.2, 45 - (i % 2) * 1, 13.6 + i * 3.4, 29.5);
      }
      line(2.1, '#F0C566', 10.6, 29, 29.4, 29);
      line(2.6, '#C98F34', 13, 46, 27, 46);
      brim = 9;
      break;
    case 'kivi':
      glass(TEA);
      pour(TEA, 9, 47, '#4E9A12', '#86D22A', '#DDFA9A');
      rim(TEA);
      break;
    case 'muz':
      glass(TEA);
      pour(TEA, 9, 47, '#F1D163', '#FAE79A', '#FFFFFF');
      rim(TEA);
      break;
    case 'ayran': {
      g.lineWidth = 3;
      g.strokeStyle = '#D98A48';
      g.beginPath();
      g.arc(32.4, 30, 6.4, -1.75, 1.75);
      g.stroke();
      const copper = g.createLinearGradient(7, 0, 33, 0);
      copper.addColorStop(0, '#8E4A20');
      copper.addColorStop(0.3, '#F0A468');
      copper.addColorStop(0.62, '#C26A34');
      copper.addColorStop(1, '#7A3C18');
      g.fillStyle = copper;
      g.fill(MUG);
      g.fillStyle = 'rgba(90,40,14,0.28)';
      for (let i = 0; i < 15; i++) {
        g.beginPath();
        g.ellipse(11 + ((i * 7.3) % 18), 21 + ((i * 5.1) % 23), 1.7, 1.3, 0, 0, TAU);
        g.fill();
      }
      line(1, '#7A3C18', 8.4, 20.5, 31.6, 20.5);
      into(14.5, 12, '#CFC9BE', '#F0B47C', d.out ? '#8E877A' : '#FBF8EE', null);
      if (!d.out && d.level > 0.08) {
        // Foam stands above the rim while the mug is full.
        const y = 15.2 + (1 - d.level) * 1.6;
        g.fillStyle = '#FFFFFF';
        for (const [x, r] of [[13, 2.3], [16.6, 3], [20.5, 3.2], [24.4, 2.8], [27.2, 2.1]] as const) {
          g.beginPath();
          g.arc(20 + (x - 20) * (0.55 + 0.45 * d.level), y - 0.6 * d.level, r * (0.55 + 0.45 * d.level), 0, TAU);
          g.fill();
        }
        g.strokeStyle = 'rgba(170,164,148,0.7)';
        g.lineWidth = 0.6;
        for (const [x, r] of [[15, 1], [19, 1.4], [23, 1.1], [26, 0.8]] as const) {
          g.beginPath();
          g.arc(20 + (x - 20) * (0.55 + 0.45 * d.level), y - 0.4, r, 0, TAU);
          g.stroke();
        }
      }
      brim = 14;
      break;
    }
    case 'gazoz': {
      for (let i = 0; i < 9; i++) line(2.6, i % 2 ? '#F7F3E8' : '#C8281E', 17 + i * 1.05, 44 - i * 6, 18.05 + i * 1.05, 38 - i * 6);
      glass(TALL);
      const y = pour(TALL, 2, 46.5, 'rgba(206,232,130,0.72)', 'rgba(236,250,190,0.62)', '#FBFFE6');
      if (!d.out) {
        g.save();
        g.clip(TALL);
        g.strokeStyle = 'rgba(255,255,255,0.95)';
        g.lineWidth = 0.8;
        for (let i = 0; i < 17; i++) {
          const by = 45 - ((i * 8.7) % 44);
          if (by < y + 2) continue;
          g.beginPath();
          g.arc(13.6 + ((i * 5.9) % 13), by, 0.6 + (46 - by) * 0.028, 0, TAU);
          g.stroke();
        }
        g.restore();
      }
      rim(TALL);
      brim = -3;
      break;
    }
    case 'salep':
      g.lineWidth = 3;
      g.strokeStyle = '#F4ECDA';
      g.beginPath();
      g.arc(35, 31, 5, -1.9, 1.7);
      g.stroke();
      g.fillStyle = '#FBF6EA';
      g.fill(BOWL);
      line(1, '#1C4790', 5, 27.5, 35, 27.5);
      line(1, '#1C4790', 9, 39, 31, 39);
      for (let i = 0; i < 6; i++) oval(8.6 + i * 4.6, 33.2, 1.35, 1.35, i % 2 ? '#B4281F' : '#1C4790');
      into(21, 16, '#EDE3CD', '#D9A441', d.out ? '#CDBB98' : '#F6EBD0', null);
      if (!d.out && d.level > 0.1) {
        g.fillStyle = '#8A4B22';
        for (let i = 0; i < 16; i++) {
          const a = i * 2.4;
          const r = Math.sqrt(i / 16) * (8.5 * (0.5 + 0.5 * d.level));
          g.beginPath();
          g.arc(20 + Math.cos(a) * r, 21.9 + (1 - d.level) * 1.6 + Math.sin(a) * r * 0.24, i < 5 ? 0.85 : 0.5, 0, TAU);
          g.fill();
        }
      }
      brim = 21;
      break;
    case 'limonata': {
      line(2.4, '#F6D23B', 17, 43, 25.5, -6);
      glass(WIDE);
      const y = pour(WIDE, 11, 46.5, 'rgba(244,186,24,0.94)', 'rgba(255,226,84,0.92)', '#FFF6B8');
      rim(WIDE);
      if (!d.out) {
        g.fillStyle = '#4FAE55';
        for (const [x, a] of [[14, -0.5], [18.5, 0.25], [15.5, 0.9]] as const) {
          g.beginPath();
          g.ellipse(x, Math.min(y, 20) - 0.6, 3.2, 1.3, a, 0, TAU);
          g.fill();
        }
      }
      // The slice on the rim.
      oval(30, 6, 6.6, 6.6, '#FFD21E');
      oval(30, 6, 5.5, 5.5, '#FFF8DC');
      g.fillStyle = '#FFE24E';
      for (let i = 0; i < 8; i++) {
        g.beginPath();
        g.moveTo(30, 6);
        g.arc(30, 6, 4.8, (i / 8) * TAU + 0.1, ((i + 1) / 8) * TAU - 0.1);
        g.closePath();
        g.fill();
      }
      brim = 5;
      break;
    }
    case 'su':
      glass(LOW);
      pour(LOW, 21.5, 46.5, 'rgba(120,190,214,0.6)', 'rgba(176,224,238,0.55)', '#EAFBFF');
      rim(LOW);
      line(1.1, 'rgba(255,255,255,0.75)', 13.6, 23, 14.8, 40);
      brim = 17;
      break;
  }
  if (d.out && !d.turned) {
    line(1.8, '#D8CDB4', 3, brim + 2.5, 37, brim - 1.5);
    oval(4, brim + 2.3, 3, 1.5, '#E9DFC8');
  }
  g.restore();
}

/** A round picture in a brass frame, radius 1. `picture` paints it as large as it is told to. */
export function drawFrame(g: Ctx, picture: (r: number) => void, look: { out: boolean; glow: string | null; juice: number }): void {
  const disc = (r: number, fill: string | CanvasGradient, x = 0, y = 0) => {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fillStyle = fill;
    g.fill();
  };
  if (look.glow) {
    const halo = g.createRadialGradient(0, 0, 0.9, 0, 0, 1.7);
    halo.addColorStop(0, look.glow);
    halo.addColorStop(0.3, `${look.glow}90`);
    halo.addColorStop(1, `${look.glow}00`);
    disc(1.7, halo);
  }
  disc(1.03, 'rgba(0,14,8,0.45)', 0.03, 0.09);
  const brass = g.createLinearGradient(-0.7, -0.8, 0.7, 0.8);
  for (const [at, bright, dull] of [[0, '#FFE7A8', '#8E8878'], [0.4, '#D9A441', '#6B675C'], [0.7, '#9A6A22', '#4E4B43'], [1, '#F0C566', '#7A7568']] as const) {
    brass.addColorStop(at, look.out ? dull : bright);
  }
  g.beginPath();
  g.arc(0, -1.06, 0.085, 0, TAU);
  g.lineWidth = 0.05;
  g.strokeStyle = look.out ? '#7A7568' : '#E0AE4C';
  g.stroke();
  disc(1, brass);
  disc(0.9, look.out ? '#2E2C28' : '#5A3412');
  g.save();
  picture(0.86);
  g.restore();
  g.beginPath();
  g.arc(0, 0, 0.86, 0, TAU);
  g.clip();
  if (look.out) {
    g.globalCompositeOperation = 'saturation';
    g.fillStyle = '#808080';
    g.fillRect(-1, -1, 2, 2);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(12,16,15,0.45)';
    g.fillRect(-1, -1, 2, 2);
  }
  if (look.juice <= 0) return;
  g.globalAlpha = look.juice;
  g.beginPath();
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * TAU;
    const r = 0.56 * (1 + 0.2 * Math.sin(a * 5) + 0.13 * Math.sin(a * 9 + 2));
    g.lineTo(0.05 + Math.cos(a) * r, 0.02 + Math.sin(a) * r);
  }
  g.fillStyle = '#C4200F';
  g.fill();
  for (let i = 0; i < 9; i++) disc(0.035, '#F5C04A', Math.cos(i * 2.4) * 0.14 * Math.sqrt(i + 1), Math.sin(i * 2.4) * 0.14 * Math.sqrt(i + 1));
}

/** A simit on its plate from above, about 1 unit wide. */
export function drawSimit(g: Ctx, left: number): void {
  const ring = (r: number, w: number, color: string) => {
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.lineWidth = w;
    g.strokeStyle = color;
    g.stroke();
  };
  g.fillStyle = 'rgba(0,14,8,0.35)';
  g.beginPath();
  g.arc(0.015, 0.05, 0.49, 0, TAU);
  g.fill();
  g.fillStyle = '#F7F1E4';
  g.beginPath();
  g.arc(0, 0, 0.475, 0, TAU);
  g.fill();
  ring(0.46, 0.018, '#1F5FA8');
  ring(0.4, 0.008, '#1F5FA8');
  if (left < SIMIT_BITES) {
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i % 2 ? '#C77A34' : '#E8CB8C';
      g.beginPath();
      g.arc(Math.cos(i * 2.4) * (0.05 + i * 0.02), Math.sin(i * 2.4) * (0.05 + i * 0.02), 0.012 + (i % 3) * 0.004, 0, TAU);
      g.fill();
    }
  }
  if (left <= 0) return;
  const from = -Math.PI / 2;
  const to = from + (left / SIMIT_BITES) * TAU;
  g.lineCap = 'butt';
  for (const [w, color, r] of [[0.185, '#7A3A10', 0.268], [0.165, '#B3611F', 0.268], [0.09, '#CE7E30', 0.262], [0.03, '#E7A755', 0.25]] as const) {
    g.beginPath();
    g.arc(0, 0, r, from, to);
    g.lineWidth = w;
    g.strokeStyle = color;
    g.stroke();
  }
  if (left < SIMIT_BITES) {
    // Where it was bitten one sees the soft inside.
    g.fillStyle = '#F6E3B8';
    for (const a of [from, to]) {
      for (const r of [0.215, 0.268, 0.32]) {
        g.beginPath();
        g.arc(Math.cos(a) * r, Math.sin(a) * r, 0.036, 0, TAU);
        g.fill();
      }
    }
  }
  g.fillStyle = '#FBE9BC';
  const n = Math.round((left / SIMIT_BITES) * 46);
  for (let i = 0; i < n; i++) {
    const a = from + ((i + 0.5) / n) * (to - from);
    const r = 0.268 + (((i * 0.618) % 1) - 0.5) * 0.13;
    g.beginPath();
    g.ellipse(Math.cos(a) * r, Math.sin(a) * r, 0.016, 0.009, i * 1.7, 0, TAU);
    g.fill();
  }
}

/** Round copper tray from above, 1.4 units wide. */
export function drawTray(g: Ctx): void {
  g.fillStyle = 'rgba(0,14,8,0.4)';
  g.beginPath();
  g.arc(0.02, 0.07, 0.71, 0, TAU);
  g.fill();
  const copper = g.createRadialGradient(-0.2, -0.25, 0.05, 0, 0, 0.7);
  copper.addColorStop(0, '#F4B27C');
  copper.addColorStop(0.55, '#C8743A');
  copper.addColorStop(1, '#8E4A20');
  g.fillStyle = copper;
  g.beginPath();
  g.arc(0, 0, 0.7, 0, TAU);
  g.fill();
  for (const [r, w, color] of [[0.68, 0.045, '#E9AE76'], [0.6, 0.014, '#7A3C18'], [0.36, 0.014, '#7A3C18']] as const) {
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.lineWidth = w;
    g.strokeStyle = color;
    g.stroke();
  }
  g.lineWidth = 0.012;
  g.strokeStyle = '#7A3C18';
  for (let i = 0; i < 12; i++) {
    g.beginPath();
    g.arc(Math.cos((i / 12) * TAU) * 0.48, Math.sin((i / 12) * TAU) * 0.48, 0.06, 0, TAU);
    g.stroke();
  }
}

/** Something thrown or shown, from above. `turn`: the way it faces on the canvas; `tint`: colour of the seat it comes from. */
export function drawThing(g: Ctx, kind: GestureKind, pose: ActPose, turn: number, tint: string, seed: number): void {
  const disc = (x: number, y: number, r: number, color: string) => {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fillStyle = color;
    g.fill();
  };
  const blob = (x: number, y: number, rx: number, ry: number, a: number, color: string) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, a, 0, TAU);
    g.fillStyle = color;
    g.fill();
  };
  g.lineCap = g.lineJoin = 'round';
  switch (kind) {
    case 'terlik': {
      g.rotate(turn + pose.spin * 0.8);
      // Turning over in the air it gets narrow for a moment.
      if (pose.since < 0) g.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(pose.spin * 1.2)));
      const sole = new Path2D('M-.46 0C-.48-.2-.17-.14 0-.16.2-.22.5-.24.49 0 .5.24.2.22 0 .16-.17.14-.48.2-.46 0Z');
      g.fillStyle = '#3A2114';
      g.fill(sole);
      g.scale(0.9, 0.84);
      g.fillStyle = '#DDBF90';
      g.fill(sole);
      g.scale(1 / 0.9, 1 / 0.84);
      g.fillStyle = '#A82A34';
      g.beginPath();
      g.moveTo(0.06, -0.185);
      g.bezierCurveTo(0.24, -0.25, 0.51, -0.24, 0.5, 0);
      g.bezierCurveTo(0.51, 0.24, 0.24, 0.25, 0.06, 0.185);
      g.quadraticCurveTo(0.13, 0, 0.06, -0.185);
      g.fill();
      g.lineWidth = 0.045;
      g.strokeStyle = '#F1E3C4';
      g.beginPath();
      g.moveTo(0.06, -0.18);
      g.quadraticCurveTo(0.13, 0, 0.06, 0.18);
      g.stroke();
      disc(0.24, 0, 0.065, '#F1E3C4');
      return;
    }
    case 'gul': {
      g.rotate(turn + 0.6 + pose.spin + pose.lean * 0.5);
      g.lineWidth = 0.05;
      g.strokeStyle = '#2F7A3A';
      g.beginPath();
      g.moveTo(-0.55, 0.03);
      g.quadraticCurveTo(-0.1, -0.05, 0.22, 0);
      g.stroke();
      blob(-0.24, -0.1, 0.13, 0.055, -0.7, '#3C9148');
      blob(-0.1, 0.09, 0.13, 0.055, 0.7, '#57B65A');
      for (const [n, r, s, color] of [[6, 0.13, 0.115, '#DB3349'], [5, 0.085, 0.095, '#C41D35'], [3, 0.04, 0.07, '#A8142A']] as const) {
        for (let i = 0; i < n; i++) disc(0.33 + Math.cos((i / n) * TAU + r * 9) * r, Math.sin((i / n) * TAU + r * 9) * r, s, color);
        g.lineWidth = 0.012;
        g.strokeStyle = 'rgba(90,6,20,0.55)';
        for (let i = 0; i < n; i++) {
          g.beginPath();
          g.arc(0.33 + Math.cos((i / n) * TAU + r * 9) * r, Math.sin((i / n) * TAU + r * 9) * r, s, (i / n) * TAU - 0.9, (i / n) * TAU + 1.6);
          g.stroke();
        }
      }
      disc(0.33, 0, 0.045, '#7E0C1E');
      return;
    }
    case 'domates':
      if (pose.since >= 0) {
        const juice = '#C4200F';
        g.beginPath();
        for (let i = 0; i <= 40; i++) {
          const a = (i / 40) * TAU;
          const r = 0.46 * (0.78 + 0.2 * Math.sin(a * 5 + seed * 40) + 0.12 * Math.sin(a * 9 + seed * 90));
          g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.fillStyle = '#8E1408';
        g.fill();
        g.save();
        g.scale(0.86, 0.86);
        g.fillStyle = juice;
        g.fill();
        g.restore();
        for (let i = 0; i < 9; i++) disc(Math.cos(i * 2.4 + seed * 30) * (0.52 + ((i * 0.618) % 1) * 0.2), Math.sin(i * 2.4 + seed * 30) * (0.52 + ((i * 0.618) % 1) * 0.2), 0.025 + ((i * 0.377) % 1) * 0.03, juice);
        for (let i = 0; i < 12; i++) blob(Math.cos(i * 2.4) * 0.09 * Math.sqrt(i + 1), Math.sin(i * 2.4) * 0.09 * Math.sqrt(i + 1), 0.028, 0.016, i, '#F5C04A');
        blob(-0.12, -0.13, 0.09, 0.045, -0.7, 'rgba(255,220,200,0.6)');
        return;
      }
      g.rotate(pose.spin);
      disc(0, 0, 0.27, '#8E1408');
      disc(0, 0, 0.25, '#D9301F');
      blob(-0.09, -0.1, 0.08, 0.05, -0.7, 'rgba(255,225,205,0.75)');
      for (let i = 0; i < 5; i++) blob(Math.cos((i / 5) * TAU) * 0.08, Math.sin((i / 5) * TAU) * 0.08, 0.09, 0.028, (i / 5) * TAU, '#3F8A3C');
      return;
    case 'seker':
      g.rotate(pose.spin);
      g.fillStyle = '#D8D0BE';
      g.fillRect(-0.1, -0.08, 0.22, 0.22);
      g.fillStyle = '#FFFDF6';
      g.fillRect(-0.12, -0.12, 0.22, 0.22);
      return;
    case 'nazarlik':
      g.rotate(pose.lean * 0.8 + (pose.since < 0 ? pose.spin : 0));
      g.lineWidth = 0.03;
      g.strokeStyle = '#E9DDC0';
      g.beginPath();
      g.moveTo(0, -0.62);
      g.lineTo(0, -0.3);
      g.stroke();
      disc(0, -0.32, 0.055, '#D9A441');
      disc(0.012, 0.03, 0.31, 'rgba(0,10,8,0.35)');
      disc(0, 0, 0.3, '#123F9E');
      blob(-0.12, -0.17, 0.09, 0.045, -0.6, 'rgba(190,215,255,0.6)');
      disc(0, 0, 0.195, '#F7F4EA');
      disc(0, 0, 0.13, '#5AB4E6');
      disc(0, 0, 0.065, '#0B0D18');
      return;
    case 'ucak': {
      g.rotate(turn - pose.lean * 0.5);
      g.scale(1, 1 - Math.abs(pose.lean) * 0.45);
      const wing = (s: number, color: string) => {
        g.fillStyle = color;
        g.beginPath();
        g.moveTo(0.56, 0);
        g.lineTo(-0.44, 0.39 * s);
        g.lineTo(-0.36, 0.03 * s);
        g.closePath();
        g.fill();
      };
      wing(1, '#D9D6CC');
      wing(-1, '#FBF9F2');
      g.fillStyle = '#B9B6AC';
      g.beginPath();
      g.moveTo(0.56, 0);
      g.lineTo(-0.36, 0.045);
      g.lineTo(-0.44, 0);
      g.lineTo(-0.36, -0.045);
      g.closePath();
      g.fill();
      g.lineWidth = 0.012;
      g.strokeStyle = '#8FA4C4';
      for (const s of [0.13, 0.24]) {
        g.beginPath();
        g.moveTo(0.3, -s * 0.36);
        g.lineTo(-0.38, -s);
        g.stroke();
      }
      return;
    }
    case 'tas': {
      g.rotate((seed - 0.5) * 0.5);
      const [w, h] = [0.52, 0.74];
      g.fillStyle = '#BCAE8E';
      g.fillRect(-w / 2, -h / 2 + 0.05, w, h);
      g.fillStyle = '#F3E9D2';
      g.fillRect(-w / 2, -h / 2, w, h);
      g.lineWidth = 0.02;
      g.strokeStyle = '#CDBF9F';
      g.strokeRect(-w / 2 + 0.03, -h / 2 + 0.03, w - 0.06, h - 0.06);
      g.fillStyle = '#C22C22';
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.07 : 0.17;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r - 0.08);
      }
      g.closePath();
      g.fill();
      disc(0, 0.2, 0.06, '#C22C22');
      disc(0, 0.2, 0.028, '#F3E9D2');
      return;
    }
    case 'alkis':
      for (const s of [1, -1]) {
        g.save();
        g.translate(s * (0.075 + pose.open * 0.24), 0);
        g.rotate(s * (0.1 + pose.open * 0.35));
        g.scale(s, 1);
        g.lineWidth = 0.13;
        g.strokeStyle = 'rgba(20,8,4,0.55)';
        const fingers = () => {
          for (const [x, y] of [[0.05, -0.36], [0.12, -0.33], [0.18, -0.26]] as const) {
            g.beginPath();
            g.moveTo(x * 0.7, -0.06);
            g.lineTo(x, y);
            g.stroke();
          }
          g.beginPath();
          g.moveTo(0.02, 0.02);
          g.lineTo(-0.05, -0.16);
          g.stroke();
        };
        fingers();
        blob(0.07, 0.03, 0.15, 0.18, 0, 'rgba(20,8,4,0.55)');
        g.lineWidth = 0.09;
        g.strokeStyle = tint;
        fingers();
        blob(0.07, 0.03, 0.13, 0.16, 0, tint);
        g.fillStyle = '#F3E9D2';
        g.fillRect(-0.04, 0.19, 0.22, 0.09);
        g.restore();
      }
      return;
    case 'sapka': {
      // Seen from the front while it is lifted and tipped.
      g.rotate(pose.lean * 0.55);
      blob(0, 0.05, 0.47, 0.2, 0, '#4A3E31');
      g.fillStyle = '#75644F';
      g.beginPath();
      g.moveTo(-0.45, 0.05);
      g.bezierCurveTo(-0.5, -0.36, 0.5, -0.36, 0.45, 0.05);
      g.quadraticCurveTo(0, 0.2, -0.45, 0.05);
      g.fill();
      g.lineWidth = 0.014;
      g.strokeStyle = 'rgba(40,30,20,0.7)';
      for (const x of [-0.3, -0.12, 0.12, 0.3]) {
        g.beginPath();
        g.moveTo(0, -0.25);
        g.quadraticCurveTo(x, -0.2, x * 1.25, 0.08);
        g.stroke();
      }
      disc(0, -0.255, 0.035, '#4A3E31');
      g.fillStyle = '#4A3E31';
      g.beginPath();
      g.moveTo(-0.31, 0.11);
      g.quadraticCurveTo(0, 0.42, 0.31, 0.11);
      g.quadraticCurveTo(0, 0.24, -0.31, 0.11);
      g.fill();
      return;
    }
  }
}
