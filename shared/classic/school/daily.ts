import { DAILY } from './data/daily';
import { readPuzzle, type Puzzle } from './puzzle';

/** The puzzle of the day. Everybody gets the same one, and it gets harder from Monday to Sunday. */

/** The first day there is one: long before the site had puzzles, so that there is something to go back to. */
export const FIRST_DAY = '2025-01-01';
const DAY = 86_400_000;
/** Istanbul keeps UTC+3 all year. */
const ISTANBUL = 3 * 3_600_000;

export const dayOf = (time: number): string => new Date(time + ISTANBUL).toISOString().slice(0, 10);

let lines: string[] | null = null;
/** null before the first day and for what is no day. After 420 weeks they begin again, on the same weekdays. */
export function dailyPuzzle(day: string): Puzzle | null {
  const time = /^\d{4}-\d\d-\d\d$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day) return null;
  const n = Math.round((time - Date.parse(`${FIRST_DAY}T00:00:00Z`)) / DAY);
  if (n < 0) return null;
  lines ??= DAILY.trim().split(/\r?\n/);
  return readPuzzle(lines[n % lines.length]!);
}
