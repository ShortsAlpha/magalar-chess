import { describe, expect, it } from 'vitest';
import { boardFor, boardOf } from '@shared';
import type { PieceType } from '@shared';
import { diceSpots, poseOfDie, SIDES, throwOf } from './roll';
import type { DiePose } from './roll';
import { clearance, drinkSpots, frameOf, reachOf, rimOf, tableRadiusOf } from './shape';
import type { Pt } from './shape';

const TYPES: readonly PieceType[] = ['K', 'Q', 'R', 'B', 'N', 'P'];
const dirOf = (kind: string, seat: number, count: number) => Math.PI / 2 + (seat * Math.PI * 2) / (kind === 'square' ? 2 : count);

/** The side that looks up, and how straight it does. */
function top({ m }: DiePose): { type: PieceType; up: number } {
  return SIDES.map(({ type, n }) => ({ type, up: n[0]! * m[1]! + n[1]! * m[4]! + n[2]! * m[7]! })).sort((a, b) => b.up - a.up)[0]!;
}

function table(count: number, slant: number) {
  const board = boardOf(boardFor('zar', count));
  const frame = frameOf(board, rimOf(board));
  const radius = tableRadiusOf(board, frame);
  const angles = Array.from({ length: count }, (_, seat) => dirOf(board.kind, seat, count));
  const glasses = drinkSpots(board, frame, radius, angles, false);
  const places = diceSpots(frame, radius, angles, glasses, { r: [], at: [] }, [], { angle: Math.PI / 2, slant, glass: [{ behind: 0, r: 0.6 }], inside: () => 9 });
  return { frame, radius, angles, places };
}
const over = (frame: Pt[], x: number, z: number) => reachOf(frame, Math.atan2(z, x)) > Math.hypot(x, z);

describe('the dice of Zar', () => {
  it.each([2, 3, 4, 5, 6])('with %i players they roll beside the board, stay on the felt and show the right faces', (count) => {
    for (const slant of [1, 1.27]) {
      const { frame, radius, angles, places } = table(count, slant);
      expect(places.at).toHaveLength(count);
      for (let seat = 0; seat < count; seat++) {
        for (let n = 0; n < 36; n++) {
          const faces = [TYPES[n % 6]!, TYPES[Math.floor(n / 6)]!] as const;
          const t = throwOf(seat, faces, angles[seat]!, places, frame, radius, Math.PI / 2, n * 13 + seat);
          for (const die of [0, 1] as const) {
            const end = poseOfDie(t, die, 1);
            expect(top(end).type).toBe(faces[die]);
            expect(top(end).up).toBeCloseTo(1, 6);
            expect(end.y).toBeCloseTo(places.size / 2, 6);
            expect(places.at[seat]!.some((p) => Math.hypot(p[0] - end.x, p[1] - end.z) < 1e-6)).toBe(true);
            if (n > 5) continue;
            for (let k = 0; k <= 1; k += 0.02) {
              const p = poseOfDie(t, die, k);
              expect(over(frame, p.x, p.z)).toBe(false);
              expect(clearance(frame, p.x, p.z)).toBeGreaterThan(places.size * 0.5);
              expect(Math.hypot(p.x, p.z)).toBeLessThan(radius);
              // Its lowest corner never sinks into the felt.
              const low = p.y - (places.size / 2) * (Math.abs(p.m[1]!) + Math.abs(p.m[4]!) + Math.abs(p.m[7]!));
              expect(low).toBeGreaterThan(-1e-6);
            }
          }
          const [a, b] = [poseOfDie(t, 0, 1), poseOfDie(t, 1, 1)];
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(places.size * 1.4);
        }
      }
    }
  });

  it('moves without jumps', () => {
    const { frame, radius, angles, places } = table(4, 1);
    const t = throwOf(0, ['N', 'Q'], angles[0]!, places, frame, radius, Math.PI / 2, 5);
    for (const die of [0, 1] as const) {
      let last = poseOfDie(t, die, 0);
      for (let k = 0.002; k <= 1; k += 0.002) {
        const p = poseOfDie(t, die, k);
        expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)).toBeLessThan(0.16);
        expect(Math.max(...p.m.map((v, i) => Math.abs(v - last.m[i]!)))).toBeLessThan(0.35);
        last = p;
      }
    }
  });
});
