import { computed, effect, signal } from '@preact/signals';
import type { GameView, PieceType } from '@shared';
import { view } from '../../net/store';
import { PIECE_NAMES } from '../art';
import { tableBusy } from '../table';

/** Zar: the dice are known the moment they leave the hand, but nobody gives them away before they lie still on the table. */

const thrown = computed(() => {
  const v = view.value;
  return v?.dice && v.turn !== null ? `${v.startedAt}:${v.round}:${v.turn}:${v.dice.join('')}` : null;
});
const seen = signal<string | null>(null);
export const rolling = computed(() => thrown.value !== null && thrown.value !== seen.value);
/** Longer than any throw; then they are shown in any case. */
const ROLL_MS = 3200;

effect(() => {
  const now = thrown.value;
  if (now === null) { seen.value = null; return; }
  if (now === seen.peek()) return;
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout>;
  const look = () => {
    if (tableBusy() && performance.now() - start < ROLL_MS) timer = setTimeout(look, 70);
    else seen.value = now;
  };
  timer = setTimeout(look, 90);
  return () => clearTimeout(timer);
});

const upper = (s: string) => s[0]!.toLocaleUpperCase('tr') + s.slice(1);
/** "At ya da kale", "Çift at, iki hamle" */
export const diceText = ([a, b]: readonly [PieceType, PieceType]) => (a === b ? `Çift ${PIECE_NAMES[a]}, iki hamle` : `${upper(PIECE_NAMES[a])} ya da ${PIECE_NAMES[b]}`);

/** How many dice of a double are used up. */
export const usedDice = (v: GameView): number => (v.dice && v.dice[0] === v.dice[1] ? Math.max(0, 2 - v.movesLeft) : 0);

/** What the dice let me do now. */
export function dicePrompt(v: GameView): string | null {
  if (!v.dice) return null;
  const [a, b] = v.dice;
  if (a !== b) return `Zarda ${PIECE_NAMES[a]} ve ${PIECE_NAMES[b]} var, birini oyna`;
  return usedDice(v) ? `Bir ${PIECE_NAMES[a]} hamlen daha var` : `Çift ${PIECE_NAMES[a]}! İki hamlen var`;
}
