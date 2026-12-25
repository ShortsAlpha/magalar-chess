/** Days as `2026-12-25` in Turkish. Always reckoned in UTC: a day is a name here, not a moment. */
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const WEEK = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const SHORT_WEEK = ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'];

const parts = (day: string) => day.split('-').map(Number) as [number, number, number];
/** 0 is Monday. */
export function weekday(day: string): number { return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; }
/** 25 Aralık Cuma, and with the year where it is not the one of `today`. */
export function dayText(day: string, today = day): string {
  const [y, m, d] = parts(day);
  return `${d} ${MONTHS[m - 1]}${day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`} ${WEEK[weekday(day)]}`;
}
export const otherDay = (day: string, step: 1 | -1): string => new Date(Date.parse(`${day}T00:00:00Z`) + step * 86_400_000).toISOString().slice(0, 10);
/** Aralık 2026 */
export function monthText(month: string): string { const [y, m] = parts(`${month}-01`); return `${MONTHS[m - 1]} ${y}`; }
export function otherMonth(month: string, step: 1 | -1): string { const [y, m] = parts(`${month}-01`); return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7); }
/** Every month from `first` to `last`, newest first. */
export function monthsBack(first: string, last: string): string[] {
  const out: string[] = [];
  for (let m = last; m >= first; m = otherMonth(m, -1)) out.push(m);
  return out;
}
export function daysOf(month: string): string[] {
  const [y, m] = parts(`${month}-01`);
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
