/** The pieces that attack my king, and how often "Şah!" has been called. */
export interface Alarm { by: readonly number[]; n: number }
export const QUIET: Alarm = { by: [], n: 0 };

/**
 * Only a new check or one more attacker is worth another call. The server also reports a check again when just its
 * clock has moved or an attacker is gone.
 */
export function alarmAfter(was: Alarm, by: readonly number[]): Alarm {
  return { by, n: was.n + (by.some((id) => !was.by.includes(id)) ? 1 : 0) };
}
