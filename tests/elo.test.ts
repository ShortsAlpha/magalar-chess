import { describe, expect, it } from 'vitest';
import { after, afterExam, afterPlacement, expected, LEAST_ELO, preview, SETTLED, stepOf } from '@shared/classic/elo';

describe('Elo', () => {
  it('expects what the usual formula expects', () => {
    expect(expected(1200, 1200)).toBe(0.5);
    expect(expected(1600, 1200)).toBeCloseTo(10 / 11, 10);
    expect(expected(1200, 1600)).toBeCloseTo(1 / 11, 10);
    expect(expected(900, 1430) + expected(1430, 900)).toBeCloseTo(1, 10);
  });

  it('moves in big steps for twenty games, then in half of them', () => {
    expect([0, SETTLED - 1, SETTLED, 500].map((n) => stepOf('friend', n))).toEqual([48, 48, 24, 24]);
    expect([0, SETTLED - 1, SETTLED, 500].map((n) => stepOf('bot', n))).toEqual([32, 32, 16, 16]);
    expect(after(1200, 1200, 1, 'friend', 0)).toBe(1224);
    expect(after(1200, 1200, 0, 'friend', 20)).toBe(1188);
    expect(after(1200, 1200, 0.5, 'bot', 3)).toBe(1200);
    expect(after(1200, 800, 1, 'bot', 0)).toBeCloseTo(1200 + 32 / 11, 10);
    expect(after(1200, 800, 0, 'bot', 20)).toBeCloseTo(1200 - 160 / 11, 10);
    // Drawing with somebody stronger is worth something.
    expect(after(1200, 1600, 0.5, 'bot', 20)).toBeCloseTo(1200 + 16 * (0.5 - 1 / 11), 10);
  });

  it('never falls below the least', () => {
    expect(after(105, 100, 0, 'friend', 0)).toBe(LEAST_ELO);
    expect(afterExam(101, { from: 100, to: 400 }, false)).toBe(LEAST_ELO);
    expect(afterPlacement(1200, 20, 0)).toBe(LEAST_ELO);
    expect(preview(100, 100, 'friend', 0)).toEqual({ win: 24, draw: 0, loss: 0 });
  });

  it('shows beforehand what the result slip will show', () => {
    expect(preview(1200, 800, 'bot', 0)).toEqual({ win: 3, draw: -13, loss: -29 });
    for (const mine of [812.4, 1200, 1533.5, 1999.7]) {
      const { win, draw, loss } = preview(mine, 1400, 'friend', 7);
      const shown = ([1, 0.5, 0] as const).map((score) => Math.round(after(mine, 1400, score, 'friend', 7)) - Math.round(mine));
      expect([win, draw, loss]).toEqual(shown);
    }
  });

  it('gives the largest of three for an exam passed', () => {
    // Far below the class: a quarter of the way to its top.
    expect(afterExam(300, { from: 700, to: 950 }, true)).toBe(300 + 650 / 4);
    // At its top: the unlikely part of the result.
    expect(afterExam(400, { from: 100, to: 400 }, true)).toBeCloseTo(400 + 40 * (1 - expected(400, 250)), 10);
    // Far above it: five.
    expect(afterExam(1800, { from: 100, to: 400 }, true)).toBe(1805);
  });

  it('takes at least three for one failed, and more the easier it was', () => {
    expect(afterExam(300, { from: 2000, to: 2300 }, false)).toBe(297);
    expect(afterExam(1325, { from: 1200, to: 1450 }, false)).toBe(1313);
    expect(afterExam(2000, { from: 100, to: 400 }, false)).toBeCloseTo(1976, 1);
  });

  it('lets the level test say less the more games there are', () => {
    expect(afterPlacement(1200, 500, 0)).toBe(500);
    expect(afterPlacement(1200, 500, 10)).toBe(850);
    expect(afterPlacement(1200, 500, 40)).toBe(1060);
    expect(afterPlacement(1200, 500, 400)).toBe(1060);
  });
});
