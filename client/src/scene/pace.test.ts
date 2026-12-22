import { describe, expect, it } from 'vitest';
import { Judge, Pace } from './pace';

/** Gaps between drawn pictures on a screen of `hz`, after half a second to get to know it. */
function drawn(hz: number, busy: (t: number) => boolean, late: (n: number) => boolean = () => false): number[] {
  const pace = new Pace();
  const step = 1000 / hz;
  const at: number[] = [];
  let last = 0;
  for (let n = 1; n * step < 4000; n++) {
    if (late(n)) continue;
    const t = n * step + ((n * 7) % 5) * 0.02;
    if (pace.due(t - last, busy(t)) && t > 500) at.push(t);
    last = t;
  }
  return at.slice(1).map((t, i) => t - at[i]!);
}
const spread = (gaps: number[]) => Math.max(...gaps) - Math.min(...gaps);

describe('pace', () => {
  it.each([[60, 60], [75, 75], [90, 90], [100, 100], [120, 60], [144, 72], [164, 82], [165, 82.5], [240, 60]])('a %i Hz screen at rest shows %f even pictures a second', (hz, fps) => {
    const gaps = drawn(hz, () => false);
    expect(spread(gaps)).toBeLessThan(0.3);
    expect(1000 / (gaps.reduce((a, b) => a + b) / gaps.length)).toBeCloseTo(fps, 0);
  });
  it('draws every refresh while something moves, and does not flutter between two short moves', () => {
    const gaps = drawn(144, (t) => Math.floor(t / 150) % 2 === 0);
    expect(spread(gaps)).toBeLessThan(0.3);
    expect(gaps[0]).toBeCloseTo(1000 / 144, 0);
  });
  it('is not misled by missed refreshes', () => {
    const gaps = drawn(144, () => false, (n) => n % 9 === 0);
    expect(Math.max(...gaps)).toBeLessThan(3.1 * (1000 / 144));
  });
});

describe('judge', () => {
  /** Feeds pictures and says after how many ms which verdict fell. */
  const first = (gaps: (n: number) => number) => {
    const judge = new Judge();
    for (let n = 0, t = 0; n < 400; n++) {
      const gap = gaps(n);
      t += gap;
      const verdict = judge.see(gap);
      if (verdict) return { ...verdict, after: t };
    }
    return null;
  };
  it('knows a slide show within seconds, also at one picture a second', () => {
    expect(first(() => 300)).toMatchObject({ awful: true });
    expect(first(() => 300)!.after).toBeLessThan(2500);
    expect(first(() => 1200)!.after).toBeLessThan(5000);
    expect(first(() => 1200)).toMatchObject({ awful: true });
  });
  it('does not condemn a fast table for one hiccup, nor a 30 Hz screen', () => {
    expect(first((n) => (n === 40 ? 1600 : 7))).toMatchObject({ awful: false });
    expect(first(() => 33)).toMatchObject({ awful: false });
  });
  it('ignores the time nobody was looking', () => {
    expect(first((n) => (n % 60 === 30 ? 60_000 : 7))).toMatchObject({ awful: false, mean: 7 });
  });
});
