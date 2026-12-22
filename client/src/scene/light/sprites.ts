import type { DrinkKind, Owner, PieceType } from '@shared';
import { tintOf } from '../colors';
import { GLYPHS } from '../glyphs';
import { sheet } from './ground';
import type { Ctx } from './ground';

const TAU = Math.PI * 2;

/** The seat's symbol, so that nobody has to go by colour alone. Drawn around 0, 0 about one unit wide. */
function symbol(owner: Owner): Path2D {
  const p = new Path2D();
  const poly = (pts: readonly (readonly [number, number])[]) => {
    pts.forEach(([x, y], i) => { if (i) p.lineTo(x, y); else p.moveTo(x, y); });
    p.closePath();
  };
  switch (owner) {
    case 0: poly([[0, -0.42], [0.42, 0.34], [-0.42, 0.34]]); break;
    case 1: p.arc(0, 0, 0.36, 0, TAU); break;
    case 2: poly([[-0.32, -0.32], [0.32, -0.32], [0.32, 0.32], [-0.32, 0.32]]); break;
    case 3: poly([[0, -0.46], [0.37, 0], [0, 0.46], [-0.37, 0]]); break;
    case 4: poly(Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 0.2 : 0.47;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      return [Math.cos(a) * r, Math.sin(a) * r] as const;
    })); break;
    case 5: p.rect(-0.14, -0.4, 0.28, 0.8); p.rect(-0.4, -0.14, 0.8, 0.28); break;
    default: break;
  }
  return p;
}

/** Half the side of a token's picture, measured in token radii: room for the shadow and the badge. */
export const TOKEN_REACH = 1.24;

/** Ready-made pictures of the pieces in one size. */
export class Tokens {
  readonly radius: number;
  private readonly made = new Map<string, HTMLCanvasElement>();

  constructor(radius: number) {
    this.radius = radius;
  }

  get(type: PieceType, owner: Owner, frozen: boolean, cooling: boolean): HTMLCanvasElement {
    const key = `${type}${owner}${frozen ? 'f' : ''}${cooling ? 'c' : ''}`;
    let c = this.made.get(key);
    if (!c) this.made.set(key, c = this.draw(type, owner, frozen, cooling));
    return c;
  }

  private draw(type: PieceType, owner: Owner, frozen: boolean, cooling: boolean): HTMLCanvasElement {
    const r = this.radius;
    const half = Math.ceil(r * TOKEN_REACH);
    const g = sheet(half * 2, half * 2);
    const t = tintOf(owner);
    g.translate(half, half);
    const disc = (radius: number, y = 0) => {
      g.beginPath();
      if (owner === -2) {
        // Horde pieces are splintered around the edge.
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * TAU;
          const k = radius * (i % 2 ? 1.05 : 0.9);
          g.lineTo(Math.cos(a) * k, Math.sin(a) * k + y);
        }
        g.closePath();
      } else g.arc(0, y, radius, 0, TAU);
    };
    for (let i = 3; i >= 1; i--) {
      g.fillStyle = 'rgba(12,4,0,0.17)';
      disc(r * (0.97 + i * 0.035), r * 0.07);
      g.fill();
    }
    const body = g.createLinearGradient(0, -r, 0, r);
    body.addColorStop(0, mix(t.body, '#FFFFFF', owner === 3 ? 0.14 : 0.2));
    body.addColorStop(0.45, t.body);
    body.addColorStop(1, mix(t.body, '#000000', 0.2));
    disc(r * 0.96);
    g.fillStyle = body;
    g.fill();
    g.lineWidth = Math.max(1, r * 0.05);
    g.strokeStyle = owner === -2 ? '#FF6A1F' : mix(t.body, '#000000', 0.5);
    g.stroke();
    g.beginPath();
    g.arc(0, 0, r * 0.85, 0, TAU);
    g.lineWidth = Math.max(1, r * 0.06);
    g.strokeStyle = t.ink;
    g.globalAlpha = 0.9;
    g.stroke();
    g.globalAlpha = 1;

    g.save();
    const k = (r * 1.52) / 100;
    g.scale(k, k);
    g.translate(-50, -50);
    const [fill, cut] = GLYPHS[type];
    g.fillStyle = g.strokeStyle = t.ink;
    g.lineJoin = g.lineCap = 'round';
    g.lineWidth = 2;
    g.fill(new Path2D(fill));
    g.stroke(new Path2D(fill));
    if (cut) {
      g.strokeStyle = t.body;
      g.lineWidth = 4.5;
      g.stroke(new Path2D(cut));
    }
    g.restore();

    if (owner >= 0) {
      const b = r * 0.33;
      g.save();
      g.translate(r * 0.72, r * 0.72);
      g.beginPath();
      g.arc(0, 0, b, 0, TAU);
      g.fillStyle = t.ink;
      g.fill();
      g.lineWidth = Math.max(1, r * 0.05);
      g.strokeStyle = mix(t.body, '#000000', 0.35);
      g.stroke();
      g.scale(b * 1.5, b * 1.5);
      g.fillStyle = t.body;
      g.fill(symbol(owner));
      g.restore();
    }
    if (cooling) {
      disc(r * 0.98);
      g.fillStyle = 'rgba(10,8,8,0.5)';
      g.fill();
    }
    if (frozen) {
      disc(r * 0.98);
      g.fillStyle = 'rgba(170,222,248,0.5)';
      g.fill();
      g.strokeStyle = 'rgba(240,252,255,0.95)';
      g.lineCap = 'round';
      g.lineWidth = Math.max(1, r * 0.085);
      for (let i = 0; i < 6; i++) {
        g.save();
        g.rotate((i / 6) * TAU);
        g.beginPath();
        g.moveTo(0, -r * 0.62);
        g.lineTo(0, -r * 1.08);
        g.moveTo(-r * 0.14, -r * 1.0);
        g.lineTo(0, -r * 0.86);
        g.lineTo(r * 0.14, -r * 1.0);
        g.stroke();
        g.restore();
      }
    }
    return g.canvas;
  }
}

export function mix(a: string, b: string, k: number): string {
  const part = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(part(a, i) + (part(b, i) - part(a, i)) * k)).join()})`;
}

export function shard(g: Ctx, x: number, y: number, size: number, turn: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.fillStyle = color;
  g.fillRect(-size / 2, -size / 2, size, size * 0.7);
  g.restore();
}

/** The brass pot from above, about one unit in radius. `damage` 0..1 soots it. */
export function drawPot(g: Ctx, r: number, damage: number): void {
  g.save();
  g.scale(r, r);
  g.fillStyle = 'rgba(8,3,0,0.35)';
  g.beginPath();
  g.ellipse(0.03, 0.1, 0.94, 0.94, 0, 0, TAU);
  g.fill();
  const brass = mix('#D9A441', '#2A1A10', damage * 0.62);
  const light = mix('#FFE4A0', '#6A4A2A', damage * 0.7);
  const dark = mix('#8A5A18', '#140C07', damage * 0.6);
  g.lineCap = 'round';
  // Handle and spout.
  g.strokeStyle = '#1B0F08';
  g.lineWidth = 0.17;
  g.beginPath();
  g.arc(-0.86, 0, 0.36, 0.62 * Math.PI, 1.38 * Math.PI);
  g.stroke();
  g.fillStyle = brass;
  g.strokeStyle = dark;
  g.lineWidth = 0.05;
  g.beginPath();
  g.moveTo(0.6, -0.26);
  g.quadraticCurveTo(1.02, -0.18, 1.3, -0.1);
  g.lineTo(1.3, 0.1);
  g.quadraticCurveTo(1.02, 0.18, 0.6, 0.26);
  g.closePath();
  g.fill();
  g.stroke();
  const body = g.createRadialGradient(-0.25, -0.32, 0.08, 0, 0, 0.88);
  body.addColorStop(0, light);
  body.addColorStop(0.42, brass);
  body.addColorStop(1, dark);
  g.fillStyle = body;
  g.beginPath();
  g.arc(0, 0, 0.84, 0, TAU);
  g.fill();
  g.stroke();
  for (const [radius, w] of [[0.5, 0.045], [0.42, 0.02]] as const) {
    g.beginPath();
    g.arc(0, 0, radius, 0, TAU);
    g.lineWidth = w;
    g.stroke();
  }
  g.fillStyle = '#1B0F08';
  g.beginPath();
  g.arc(0, 0, 0.15, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(255,240,210,0.5)';
  g.beginPath();
  g.arc(-0.045, -0.05, 0.045, 0, TAU);
  g.fill();
  if (damage > 0.25) {
    g.strokeStyle = 'rgba(12,5,2,0.85)';
    g.lineWidth = 0.04;
    g.lineCap = 'butt';
    g.beginPath();
    for (let i = 0; i < Math.round(damage * 6); i++) {
      const a = i * 2.4 + 0.7;
      g.moveTo(Math.cos(a) * 0.83, Math.sin(a) * 0.83);
      g.lineTo(Math.cos(a + 0.16) * 0.66, Math.sin(a + 0.16) * 0.66);
      g.lineTo(Math.cos(a - 0.05) * 0.54, Math.sin(a - 0.05) * 0.54);
    }
    g.stroke();
  }
  g.restore();
}

const GLASS = new Path2D('M9 4C10 13 14.5 17 14 23 13.6 29 9.5 31 10 38 10.4 44 13 47 15 48H25C27 47 29.6 44 30 38 30.5 31 26.4 29 26 23 25.5 17 30 13 31 4Z');
const CUP = new Path2D('M4.5 19.5C4.5 32 8 41 13.5 47H26.5C32 41 35.5 32 35.5 19.5Z');
const EAR = new Path2D('M34.6 23.5c5.6-.6 5.4 11-3.4 11.2');
const BAND = new Path2D('M7.4 29.5 10 25.6 12.6 29.5 15.2 25.6 17.8 29.5 20.4 25.6 23 29.5 25.6 25.6 28.2 29.5 30.8 25.6 33 29.5');

export interface DrinkLook { kind: DrinkKind; level: number; out: boolean; turned: number; lift: number; tilt: number }

/** A drink from the side, 40 units wide and 56 high, standing on 20, 49.5. */
export function drawDrink(g: Ctx, d: DrinkLook): void {
  const oval = (x: number, y: number, rx: number, ry: number, fill: string | null, line?: string) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, TAU);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (line) {
      g.lineWidth = 1.2;
      g.strokeStyle = line;
      g.stroke();
    }
  };
  const coffee = d.kind === 'kahve';
  oval(20.5, 51.5, 19, 5.4, 'rgba(0,14,8,0.4)');
  oval(20, 49.5, 18, 5, '#F7F1E4', coffee ? '#1F5FA8' : '#B3202C');
  oval(20, 49, 11, 2.7, '#DDD2BD');
  g.save();
  g.translate(20, 33);
  g.translate(0, -d.lift);
  g.rotate(d.tilt);
  if (d.turned) g.scale(1, Math.cos(d.turned * Math.PI));
  g.translate(-20, -33);
  if (coffee) {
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
    // Seen a little from above: how far the coffee has sunk shows inside the rim.
    oval(20, 19.5, 15.5, 4.2, '#E9DEC6', '#C9973A');
    if (!d.out) oval(20, 20.4 + (1 - d.level) * 1.6, 14 - (1 - d.level) * 5, 3.3 - (1 - d.level) * 1.5, d.level > 0.12 ? '#5A2C12' : '#1E0D06', d.level > 0.3 ? '#B9783B' : undefined);
  } else {
    g.fillStyle = 'rgba(238,250,246,0.2)';
    g.fill(GLASS);
    if (!d.out) {
      g.save();
      g.clip(GLASS);
      const top = 47 - 38 * Math.max(0.03, d.level);
      g.fillStyle = '#B4350F';
      g.fillRect(8, top, 24, 50);
      g.fillStyle = 'rgba(80,12,0,0.35)';
      g.fillRect(8, 36, 24, 14);
      g.fillStyle = '#E3672B';
      g.fillRect(8, top, 24, 1.6);
      g.restore();
    }
    g.lineWidth = 1.3;
    g.strokeStyle = 'rgba(248,255,252,0.9)';
    g.stroke(GLASS);
    if (d.out) {
      g.lineWidth = 1.8;
      g.lineCap = 'round';
      g.strokeStyle = '#D8CDB4';
      g.beginPath();
      g.moveTo(3, 6);
      g.lineTo(37, 2);
      g.stroke();
    }
  }
  g.restore();
}
