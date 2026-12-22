import { expect, it } from 'vitest';
import { alarmAfter, QUIET } from './alarm';

/** How many times "Şah!" is called while these attackers follow each other. */
const calls = (...steps: number[][]) => steps.reduce(alarmAfter, QUIET).n;

it('calls once for a check that stays on, whatever its clock does', () => {
  expect(calls([7], [7], [7])).toBe(1);
  expect(calls([7, 9], [9, 7], [9], [9])).toBe(1);
});
it('calls again for a new attacker and for a new check', () => {
  expect(calls([7], [7, 9])).toBe(2);
  expect(calls([7], [9])).toBe(2);
  expect(calls([7], [], [7])).toBe(2);
  expect(calls([], [])).toBe(0);
});
