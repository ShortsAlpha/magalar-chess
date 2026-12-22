import { describe, expect, it } from 'vitest';
import { Detail, Governor, leastRatio, Pace } from './pace';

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

describe('detail without a graphics card', () => {
  const [LEAST, MOST] = [800 * 500, 1920 * 1080];
  const make = () => new Detail(LEAST, MOST);

  it('shows the first picture sharp, as after changing from the light table', () => {
    const d = make();
    expect(d.see(16, false)).toBe(true);
    expect(d.pixels).toBe(MOST);
  });
  it('is coarse only while something moves, and sharp again soon after, however often that happens', () => {
    const d = make();
    d.see(16, false);
    for (let i = 0; i < 20; i++) {
      expect(d.see(200, true)).toBe(true);
      expect(d.pixels).toBe(LEAST);
      expect(d.see(200, true)).toBe(false);
      let ms = 0;
      while (!d.see(50, false)) ms += 50;
      expect(ms).toBeLessThan(500);
      expect(d.pixels).toBe(MOST);
    }
  });
  it('does not change back and forth between two moves in a row', () => {
    const d = make();
    d.see(16, true);
    expect([d.see(150, false), d.see(150, true), d.see(150, false), d.see(150, true)]).toEqual([false, false, false, false]);
  });
  it('gives a slow processor fewer pixels, never fewer than while moving, and more again when it has time', () => {
    const d = make();
    d.see(16, false);
    d.took(1000);
    expect(d.pixels).toBe(MOST / 2);
    d.took(60_000);
    expect(d.pixels).toBe(LEAST);
    for (let i = 0; i < 5; i++) d.took(100);
    expect(d.pixels).toBe(MOST);
  });
});

describe('least pixel ratio', () => {
  it.each([[1, 1], [1.25, 1], [2, 1], [3, 1.5], [0.8, 0.8]])('a screen of %f never gets less than %f', (screen, least) => {
    expect(leastRatio(screen)).toBe(least);
  });
});

describe('governor', () => {
  const LAST = 3;
  interface Stretch { ms: number; gap: number | ((level: number) => number); watched?: boolean }
  /** Feeds stretches of pictures; returns every decision with its time. */
  function drive(g: Governor, ...stretches: Stretch[]): { at: number; what: number | 'heavy' }[] {
    const said: { at: number; what: number | 'heavy' }[] = [];
    let at = 0;
    for (const { ms, gap, watched = true } of stretches) {
      for (const end = at + ms; at < end;) {
        const d = typeof gap === 'number' ? gap : gap(g.level);
        at += d;
        const what = g.see(d, watched);
        if (what !== null) said.push({ at, what });
      }
    }
    return said;
  }
  const make = () => new Governor(0, LAST);

  it('leaves everything alone when the window is covered: one picture a second for 10 s, then normal', () => {
    expect(drive(make(), { ms: 5000, gap: 6 }, { ms: 10_000, gap: 1000 }, { ms: 60_000, gap: 6 })).toEqual([]);
  });
  it('does so also when a covered window still gets four or ten pictures a second, as long as it has lost the focus', () => {
    for (const gap of [100, 240, 260]) expect(drive(make(), { ms: 60_000, gap, watched: false }, { ms: 30_000, gap: 7 })).toEqual([]);
  });
  it('forgives a hiccup of two seconds, in one piece or as a stutter', () => {
    expect(drive(make(), { ms: 5000, gap: 7 }, { ms: 2000, gap: 2000 }, { ms: 20_000, gap: 7 })).toEqual([]);
    expect(drive(make(), { ms: 5000, gap: 7 }, { ms: 2000, gap: 120 }, { ms: 20_000, gap: 7 })).toEqual([]);
  });
  it('asks once on a really slow computer, not before 10 s at the lowest quality, and never decides', () => {
    const said = drive(make(), { ms: 120_000, gap: 110 });
    expect(said.map((x) => x.what)).toEqual([LAST, 'heavy']);
    expect(said[1]!.at - said[0]!.at).toBeGreaterThan(10_000);
    expect(said[1]!.at).toBeLessThan(25_000);
  });
  it('does not ask when the bad time comes in pieces', () => {
    const pieces = Array.from({ length: 12 }, () => [{ ms: 6000, gap: 110 }, { ms: 4000, gap: 7 }]).flat();
    expect(drive(make(), ...pieces).map((x) => x.what)).not.toContain('heavy');
  });
  it('tries a 30 Hz screen once with less and then stays at the best', () => {
    const g = make();
    expect(drive(g, { ms: 120_000, gap: 33.3 }).map((x) => x.what)).toEqual([1, 0]);
    expect(g.level).toBe(0);
  });
  it('finds its way back up after a busy spell', () => {
    const g = make();
    drive(g, { ms: 5000, gap: 7 }, { ms: 12_000, gap: 60 });
    expect(g.level).toBe(LAST);
    drive(g, { ms: 70_000, gap: 7 });
    expect(g.level).toBe(0);
  });
  it('is back at the best soon after a few bad seconds, as when the table was changed', () => {
    const g = make();
    const said = drive(g, { ms: 5000, gap: 7 }, { ms: 4000, gap: 60 }, { ms: 25_000, gap: 7 });
    expect(said.map((x) => x.what)).toEqual([LAST, 2, 1, 0]);
    expect(said[3]!.at - said[0]!.at).toBeLessThan(20_000);
  });
  it('leaves a card alone that is far too slow for the best: ever fewer tries', () => {
    const said = drive(make(), { ms: 600_000, gap: (level) => (level < 2 ? 60 : 15) });
    const tries = said.filter((x) => x.what === 1).map((x) => x.at);
    expect(tries.length).toBeLessThan(9);
    for (let i = 2; i < tries.length; i++) expect(tries[i]! - tries[i - 1]!).toBeGreaterThan(tries[i - 1]! - tries[i - 2]!);
  });
  it('settles where a weak card keeps up, and tries for more ever less often', () => {
    const g = make();
    const said = drive(g, { ms: 600_000, gap: (level) => (level < 2 ? 30 - level * 6 : 15) });
    expect(g.level === 2 || g.level === 1).toBe(true);
    const tries = said.filter((x) => x.what === 1 && x.at > 10_000).map((x) => x.at);
    expect(tries.length).toBeLessThan(7);
    for (let i = 2; i < tries.length; i++) expect(tries[i]! - tries[i - 1]!).toBeGreaterThan(tries[i - 1]! - tries[i - 2]!);
  });
});
