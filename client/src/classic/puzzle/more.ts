import { FIRST_DAY } from '@shared/classic/school/daily';
import type { DailyMonth } from '@shared/classic/school/net';
import { daysOf, otherMonth } from './days';

/** So many months are asked for at most to find one puzzle. */
export const MOST = 4;

/**
 * "Bir tane daha": the newest day before `day` without a result, or, when there is none left, the newest one up to today.
 * Months in `known` cost nothing. Whoever has filled so many months in a row that `MOST` are not enough gets the last day of the
 * next one unseen; the search goes on from there. null: every puzzle there is has a result.
 */
export async function oneMore(day: string, today: string, known: ReadonlyMap<string, DailyMonth>, ask: (month: string) => Promise<DailyMonth>): Promise<string | null> {
  let asked = 0;
  const first = FIRST_DAY.slice(0, 7);
  const search = async (before: (d: string) => boolean, from: string): Promise<string | null> => {
    for (let month = from; month >= first; month = otherMonth(month, -1)) {
      const days = daysOf(month).filter((d) => d >= FIRST_DAY && before(d));
      if (!days.length) continue;
      let have = known.get(month);
      if (!have) {
        if (asked++ >= MOST) return days.at(-1)!;
        have = await ask(month);
      }
      const open = days.findLast((d) => !have.days[d]);
      if (open) return open;
    }
    return null;
  };
  return await search((d) => d < day, day.slice(0, 7)) ?? search((d) => d <= today && d !== day, today.slice(0, 7));
}
