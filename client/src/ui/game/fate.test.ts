import { expect, it } from 'vitest';
import type { GameResult, SeatInfo } from '@shared';
import { decidedBy } from './fate';

const seats = (...alive: boolean[]) => alive.map((x) => ({ alive: x })) as SeatInfo[];
const last = { reason: 'last' } as GameResult;

it('says who is left standing only when somebody is', () => {
  expect(decidedBy(last, seats(true, false), false)).toBe('Ayakta kalan son şah.');
  expect(decidedBy(last, seats(true, false, true, false), true)).toBe('Ayakta kalan son takım.');
  expect(decidedBy(last, seats(false, false, false), false)).toBe('Ayakta kimse kalmadı, puanlar belirledi.');
  expect(decidedBy({ reason: 'points' } as GameResult, seats(true, true), false)).toBe('Oyun puanla bitti.');
});
