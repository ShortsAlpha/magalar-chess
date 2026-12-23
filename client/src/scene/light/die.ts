import { GLYPHS } from '../glyphs';
import { SIDES } from '../roll';
import type { DiePose } from '../roll';
import type { Ctx, Look } from './ground';

/** A die as seen from straight above, whatever way it is turned: every side that faces up, in its own perspective. */
export function drawDie(g: Ctx, look: Look, pose: DiePose, size: number): void {
  const { m } = pose;
  const [x, y] = look.at(pose.x, pose.z);
  const half = (size * look.unit) / 2;
  const world = (a: readonly number[], j: number) => a[0]! * m[j]! + a[1]! * m[3 + j]! + a[2]! * m[6 + j]!;
  /** A direction of the die on the picture, as long as half an edge looks from above. */
  const flat = (a: readonly number[]): [number, number] => {
    const [dx, dz] = [world(a, 0) * half, world(a, 2) * half];
    return [dx * look.cos - dz * look.sin, dx * look.sin + dz * look.cos];
  };
  g.translate(x, y);

  // The shadow slips away as the die rises.
  g.fillStyle = `rgba(0,10,6,${(0.42 - Math.min(0.2, pose.lift * 0.12)).toFixed(2)})`;
  g.beginPath();
  g.ellipse(half * 0.12, half * 0.2 + pose.lift * look.unit * 0.12, half * 1.2, half * 1.15, 0, 0, Math.PI * 2);
  g.fill();
  g.translate(0, -pose.lift * look.unit * 0.42);
  const near = 1 + pose.lift * 0.12;
  g.scale(near, near);

  for (const side of SIDES) {
    const up = world(side.n, 1);
    if (up < 0.03) continue;
    const [nx, ny] = flat(side.n);
    const [ux, uy] = flat(side.u);
    const [vx, vy] = flat(side.v);
    g.save();
    // One unit is half an edge; y runs down, as on every canvas.
    g.transform(ux, uy, -vx, -vy, nx, ny);
    g.beginPath();
    g.roundRect(-1, -1, 2, 2, 0.26);
    g.fillStyle = up > 0.9 ? '#D9A441' : '#A87324';
    g.fill();
    g.beginPath();
    g.roundRect(-0.84, -0.84, 1.68, 1.68, 0.16);
    const light = Math.round(150 + 93 * Math.min(1, up * 1.05));
    g.fillStyle = `rgb(${light},${Math.round(light * 0.955)},${Math.round(light * 0.85)})`;
    g.fill();
    const [fill, cut] = GLYPHS[side.type];
    g.scale(1.62 / 100, 1.62 / 100);
    g.translate(-50, -52);
    g.fillStyle = '#4A130C';
    g.fill(new Path2D(fill));
    if (cut) {
      g.lineWidth = 4;
      g.lineCap = 'round';
      g.strokeStyle = '#F3E9D2';
      g.stroke(new Path2D(cut));
    }
    g.restore();
  }
}
