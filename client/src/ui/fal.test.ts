import { describe, expect, it } from 'vitest';
import type { GameResult, SeatInfo } from '@shared';
import { fortune, FORTUNES, type Fate } from './fal';
import { fateOf } from './game/fate';

const fates = Object.keys(FORTUNES) as Fate[];
const all = fates.flatMap((f) => [...FORTUNES[f]]);

describe('fortunes', () => {
  it('has at least 40 different ones, short, and each about chess', () => {
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBeGreaterThanOrEqual(40);
    for (const text of all) {
      expect(text.length, text).toBeLessThanOrEqual(125);
      expect(text, text).toMatch(/şah|vezir|kale|fil |(^|\s)at|piyon|taş|taç|kare|hamle|çaydanlık/i);
    }
  });

  it('reads the same for everyone at the table', () => {
    const result: GameResult = {
      placements: [{ seat: 1, place: 1, score: 9 }, { seat: 2, place: 2, score: 4 }, { seat: 0, place: 3, score: 2 }, { seat: 3, place: 4, score: 0 }],
      winners: [1], tea: [3], coop: null, reason: 'last',
    };
    const seats = [2, null, 3, 1].map((eliminatedAt, seat) => ({ seat, eliminatedAt, alive: eliminatedAt === null }) as SeatInfo);
    // Every client has its own copy of the public state, and nothing else goes in.
    const read = () => {
      const [r, s] = structuredClone([result, seats] as const);
      return s.map((x) => fortune('7d1f-a', x.seat, fateOf(r, s, x.seat)));
    };
    const first = read();
    for (let client = 0; client < 5; client++) expect(read()).toEqual(first);
    expect(seats.map((x) => fateOf(result, seats, x.seat))).toEqual(['long', 'won', 'long', 'early']);
  });

  it('gives no two seats of one game the same text, and other games other texts', () => {
    for (const fate of fates) {
      const table = Array.from({ length: 6 }, (_, seat) => fortune('oyun-1', seat, fate));
      expect(new Set(table).size, fate).toBe(6);
      const games = Array.from({ length: 200 }, (_, n) => fortune(`oyun-${n}`, 0, fate));
      expect(new Set(games).size, fate).toBe(FORTUNES[fate].length);
    }
  });
});
