import { expect, it } from 'vitest';
import { allLines, banter, fill, lineCount, REGULARS } from '../shared/banter';

it('has enough to say, each line once, short and whole', () => {
  const lines = allLines();
  expect(lineCount()).toBeGreaterThanOrEqual(60);
  expect(new Set(lines.map((x) => x.text)).size).toBe(lines.length);
  for (const { who, moment, text } of lines) {
    const full = fill(text, { ad: 'Ada', tas: 'Q', tasim: 'N' });
    expect(full, `${who} ${moment}`).toMatch(/^[\p{Lu}\d].*[.!?]$/u);
    expect(full!.length, text).toBeLessThanOrEqual(70);
    expect(full).not.toMatch(/[{}]/);
  }
});

it('puts the pieces into the sentence and says nothing half', () => {
  expect(fill('{tas} aldım.', { tas: 'Q' })).toBe('Vezirini aldım.');
  expect(fill('{tas} aldım.', { tas: 'N' })).toBe('Atını aldım.');
  expect(fill('Vay, {tasim}!', { tasim: 'R' })).toBe('Vay, kalem!');
  expect(fill('Sağ ol {ad}.', {})).toBeNull();
});

it('finds a line for every moment and does not repeat itself', () => {
  for (const who of REGULARS) {
    const first = banter(who, 'capture', { tas: 'P' }, [], 0)!;
    expect(first).toBeTruthy();
    expect(banter(who, 'capture', { tas: 'P' }, [first], 0)).not.toBe(first);
    expect(banter(who, 'mate', {}, [], 0.99)).toBeTruthy();
  }
});
