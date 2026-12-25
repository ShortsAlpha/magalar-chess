import type { DailyMonth } from '@shared/classic/school/net';
import { me } from '../../net/store';
import { school } from '../school/api';

/** The months of the calendar seen in this visit, so that neither turning its pages nor "Bir tane daha" waits for the server twice. */
let whose = '';
const seen = new Map<string, DailyMonth>();

export function known(): ReadonlyMap<string, DailyMonth> {
  const id = me.value?.id ?? '';
  if (id !== whose) { seen.clear(); whose = id; }
  return seen;
}
export async function askMonth(month: string): Promise<DailyMonth> {
  known();
  const mine = whose, got = await school.month(month);
  if (mine === whose) seen.set(month, got);
  return got;
}
/** Known at once, before the server has it, so that the next search does not lead back here. */
export function note(day: string, state: DailyMonth['days'][string]): void {
  const month = known().get(day.slice(0, 7));
  if (month && !month.days[day]) seen.set(month.month, { ...month, days: { ...month.days, [day]: state } });
}
