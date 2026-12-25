import { describe, expect, it } from 'vitest';
import { FIRST_DAY } from '@shared/classic/school/daily';
import type { DailyMonth } from '@shared/classic/school/net';
import { dayText, daysOf, monthsBack, otherDay, otherMonth, weekday } from './days';
import { MOST, oneMore } from './more';

const TODAY = '2027-01-20';
/** A player who has done every day that `done` says. */
function player(done: (day: string) => boolean) {
  const seen = new Map<string, DailyMonth>(), asked: string[] = [];
  const ask = async (month: string): Promise<DailyMonth> => {
    asked.push(month);
    const got: DailyMonth = { month, days: Object.fromEntries(daysOf(month).filter(done).map((d) => [d, 'late' as const])) };
    seen.set(month, got);
    return got;
  };
  return { asked, next: (day: string) => oneMore(day, TODAY, seen, ask) };
}

describe('one more puzzle', () => {
  it('is the day before, and asks for each month once', async () => {
    const p = player((d) => d === TODAY);
    let day = TODAY;
    for (let i = 0; i < 25; i++) { const next = (await p.next(day))!; expect(next).toBe(otherDay(day, -1)); day = next; }
    expect(p.asked).toEqual(['2027-01', '2026-12']);
  });
  it('skips what has a result, over the end of the year', async () => {
    const p = player((d) => d > '2026-12-13' || d === '2026-12-11');
    expect(await p.next(TODAY)).toBe('2026-12-13');
    expect(await p.next('2026-12-12')).toBe('2026-12-10');
    expect(await p.next('2027-01-01')).toBe('2026-12-13');
    expect(p.asked).toEqual(['2027-01', '2026-12']);
  });
  it('never asks for more than a few months, however many are full', async () => {
    const p = player((d) => d >= '2025-06-10');
    let day = TODAY;
    for (let i = 0; day >= '2025-06-10'; i++) {
      const before = p.asked.length;
      day = (await p.next(day))!;
      expect(p.asked.length - before).toBeLessThanOrEqual(MOST);
      expect(i).toBeLessThan(10);
    }
    expect(day).toBe('2025-06-09');
    expect(new Set(p.asked).size).toBe(p.asked.length);
  });
  it('begins again from today when nothing earlier is left, and knows the end', async () => {
    const p = player((d) => d !== '2027-01-18' && d !== FIRST_DAY);
    expect(await p.next('2025-01-04')).toBe(FIRST_DAY);
    expect(await p.next(FIRST_DAY)).toBe('2027-01-18');
    const all = player(() => true);
    let day: string | null = TODAY;
    for (let i = 0; i < 20 && day; i++) day = await all.next(day);
    expect(day).toBeNull();
    expect(all.asked.every((m) => m >= '2025-01' && m <= '2027-01')).toBe(true);
  });
});

describe('days', () => {
  it('go over months, years and leap days', () => {
    expect([otherDay('2026-12-31', 1), otherDay('2027-01-01', -1), otherDay('2028-02-28', 1)]).toEqual(['2027-01-01', '2026-12-31', '2028-02-29']);
    expect([otherMonth('2026-01', -1), otherMonth('2026-12', 1)]).toEqual(['2025-12', '2027-01']);
    expect(monthsBack('2025-11', '2026-02')).toEqual(['2026-02', '2026-01', '2025-12', '2025-11']);
    expect(weekday(FIRST_DAY)).toBe(2);
  });
  it('name the year only where it is another one', () => {
    expect(dayText('2026-12-25', '2026-12-31')).toBe('25 Aralık Cuma');
    expect(dayText('2025-03-10', '2026-12-31')).toBe('10 Mart 2025 Pazartesi');
  });
});
