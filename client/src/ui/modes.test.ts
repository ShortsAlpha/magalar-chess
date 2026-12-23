import { expect, it } from 'vitest';
import { knows, modeName, NEW_MODE, OPEN_MODES } from './modes';

it('has a word for a mode that came after this page was opened', () => {
  expect(OPEN_MODES.every(knows)).toBe(true);
  expect([modeName('meydan'), modeName('bilardo'), modeName('toString')]).toEqual(['Meydan', NEW_MODE, NEW_MODE]);
});
