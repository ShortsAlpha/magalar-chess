import { bishopLines, rookLines } from '@shared';
import type { Board, CellId, PieceType } from '@shared';
import type { Pt } from './shape';

/** Where the cells of a board are. */
export interface Plan { readonly board: Board; readonly x: ArrayLike<number>; readonly z: ArrayLike<number> }

/**
 * The way a piece takes from cell to cell, as the corner points of a line on the table. Straight on most boards, but on
 * an arm board the rows bend at the seams, and a rook that cut the corner would run over cells it never passes.
 */
export function routeOf(board: Plan, type: PieceType, from: CellId, to: CellId): Pt[] {
  const at = (c: CellId): Pt => [board.x[c]!, board.z[c]!];
  const lines = [
    ...(type === 'R' || type === 'Q' ? rookLines(board.board, from) : []),
    ...(type === 'B' || type === 'Q' ? bishopLines(board.board, from) : []),
  ];
  let best: readonly CellId[] = [];
  for (const line of lines) {
    const n = line.indexOf(to);
    if (n > 0 && (!best.length || n < best.length)) best = line.slice(0, n);
  }
  const points = [at(from), ...best.map(at), at(to)];
  return points.filter((p, i) => {
    const a = points[i - 1];
    const b = points[i + 1];
    return !a || !b || Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-3;
  });
}

/** Walks along a route: `at(k)` for k from 0 to 1 leaves the place in `x`, `z` and the heading in `dx`, `dz`. */
export class Walk {
  readonly length: number;
  x = 0; z = 0; dx = 1; dz = 0;
  private readonly points: Pt[];

  constructor(points: Pt[]) {
    this.points = points;
    this.length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i]![0], p[1] - points[i]![1]), 0);
    this.at(0);
  }

  at(k: number): void {
    let left = k * this.length;
    const last = this.points.length - 1;
    for (let i = 1; i <= last; i++) {
      const p = this.points[i - 1]!;
      const q = this.points[i]!;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (left > l && i < last) {
        left -= l;
        continue;
      }
      const t = l > 0 ? left / l : 1;
      this.x = p[0] + (q[0] - p[0]) * t;
      this.z = p[1] + (q[1] - p[1]) * t;
      if (l > 0) {
        this.dx = (q[0] - p[0]) / l;
        this.dz = (q[1] - p[1]) / l;
      }
      if (k >= 1) [this.x, this.z] = q;
      return;
    }
  }
}
