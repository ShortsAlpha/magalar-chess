import { describe, expect, it } from 'vitest';
import { eloOf, type Theme } from '@shared/classic/school/puzzle';
import { draw } from './pool';

describe('the pool', () => {
  it('finds puzzles for every class and theme within its strength', async () => {
    const classes: [number, number, Theme[]][] = [
      [100, 400, ['mateIn1', 'hangingPiece']], [400, 700, ['hangingPiece', 'mateIn1', 'fork']], [700, 950, ['fork', 'pin', 'skewer', 'backRankMate', 'mateIn1']],
      [950, 1200, ['discoveredAttack', 'capturingDefender', 'mateIn2', 'fork', 'pin']], [1200, 1450, ['deflection', 'attraction', 'mateIn2', 'discoveredAttack', 'rookEndgame']],
      [1450, 1700, ['intermezzo', 'sacrifice', 'mateIn3', 'defensiveMove', 'kingsideAttack']], [1700, 2000, ['interference', 'quietMove', 'defensiveMove', 'pawnEndgame', 'queenEndgame']],
      [2000, 2300, ['zugzwang', 'quietMove', 'rookEndgame', 'sacrifice', 'mateIn3']],
    ];
    for (const [from, to, themes] of classes) {
      const avoid = new Set<string>();
      // Five exams without the same puzzle twice.
      for (let i = 0; i < 5; i++) {
        const got = await draw(themes, { from, to }, 8, avoid);
        expect(got).toHaveLength(8);
        for (const p of got) {
          expect(avoid.has(p.id)).toBe(false);
          avoid.add(p.id);
          expect(eloOf(p.rating)).toBeGreaterThanOrEqual(from);
          expect(eloOf(p.rating)).toBeLessThanOrEqual(to);
          expect(themes).toContain(p.themes[0]);
        }
        expect(got.map((p) => p.rating)).toEqual(got.map((p) => p.rating).sort((a, b) => a - b));
        const each = themes.map((t) => got.filter((p) => p.themes[0] === t).length);
        expect(Math.max(...each) - Math.min(...each)).toBeLessThanOrEqual(1);
      }
    }
  });
  it('takes the nearest where there is nothing, and seen ones only at the end', async () => {
    const hard = await draw(['mateIn1'], { from: 2300, to: 2400 }, 5);
    expect(hard).toHaveLength(5);
    expect(Math.min(...hard.map((p) => p.rating))).toBeGreaterThan(1800);
    const all = await draw(['zugzwang'], { from: 100, to: 2400 }, 10_000);
    expect(all.length).toBeGreaterThan(100);
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    const last = all.at(-1)!.id;
    expect((await draw(['zugzwang'], { from: 100, to: 400 }, 1, new Set(all.map((p) => p.id).filter((id) => id !== last))))[0]!.id).toBe(last);
  });
});
