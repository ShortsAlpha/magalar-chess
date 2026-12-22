import { expect, it, vi } from 'vitest';
import { DRINKS as SERVED } from '@shared';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
vi.stubGlobal('addEventListener', () => undefined);
vi.stubGlobal('document', { hidden: false, addEventListener: () => undefined });
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined }));
const { DRINK_NAMES, DRINKS } = await import('./Drink');

it('has on the menu exactly what the server serves, in two rows of five, each with its name', () => {
  expect([...DRINKS].sort()).toEqual([...SERVED].sort());
  expect(DRINKS.length % 5).toBe(0);
  expect(new Set(DRINKS.map((k) => DRINK_NAMES[k])).size).toBe(DRINKS.length);
});
