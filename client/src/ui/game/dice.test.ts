import { expect, it, vi } from 'vitest';
import type { GameView, PieceType } from '@shared';

vi.mock('../../net/store', async () => ({ view: (await import('@preact/signals')).signal(null) }));
vi.mock('../table', () => ({ tableBusy: () => busy }));
let busy = true;
const { dicePrompt, diceText, rolling, usedDice } = await import('./dice');
const { view } = await import('../../net/store');

const v = (dice: [PieceType, PieceType] | null, moved: number[] = [], turn = 0) => ({ dice, movedThisTurn: moved, movesLeft: dice && dice[0] === dice[1] && !moved.length ? 2 : 1, turn, round: 3, startedAt: 1 }) as unknown as GameView;

it('says what the dice allow', () => {
  expect(dicePrompt(v(['N', 'R']))).toBe('Zarda at ve kale var, birini oyna');
  expect([dicePrompt(v(['N', 'N'])), dicePrompt(v(['N', 'N'], [4]))]).toEqual(['Çift at! İki hamlen var', 'Bir at hamlen daha var']);
  expect(dicePrompt(v(null))).toBeNull();
  expect([diceText(['K', 'P']), diceText(['P', 'P'])]).toEqual(['Şah ya da piyon', 'Çift piyon, iki hamle']);
});

it('counts a castling as one move, although two pieces have moved', () => {
  expect([usedDice(v(['K', 'K'])), usedDice(v(['K', 'K'], [1, 5])), usedDice(v(['K', 'R'], [1]))]).toEqual([0, 1, 0]);
});

it('gives the throw away only when it lies still, once per turn', async () => {
  vi.useFakeTimers();
  view.value = v(['N', 'R']);
  await vi.advanceTimersByTimeAsync(600);
  expect(rolling.value).toBe(true);
  busy = false;
  await vi.advanceTimersByTimeAsync(100);
  expect(rolling.value).toBe(false);
  view.value = v(['N', 'R'], [7]);
  expect(rolling.value).toBe(false);
  view.value = v(['N', 'R'], [], 1);
  expect(rolling.value).toBe(true);
  busy = true;
  await vi.advanceTimersByTimeAsync(3400);
  expect(rolling.value).toBe(false);
  view.value = null;
  vi.useRealTimers();
});
