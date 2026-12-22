import type { Owner, PieceType } from '@shared';

export const GLYPH_ORDER: readonly PieceType[] = ['P', 'N', 'B', 'R', 'Q', 'K'];

const base = 'M22 88 Q22 79 31 77 L69 77 Q78 79 78 88 Z';
/** Fill and cut lines of the flat piece icons, on a 100 × 100 grid. */
export const GLYPHS: Record<PieceType, readonly [fill: string, cut: string]> = {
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

const TAU = Math.PI * 2;

/** The seat's symbol, so that nobody has to go by colour alone. Drawn around 0, 0 about one unit wide. */
export function symbol(owner: Owner): Path2D {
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
