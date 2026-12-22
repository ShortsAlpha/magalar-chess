import { signal } from '@preact/signals';
import { DRINKS, type DrinkKind } from '@shared';
import type { Color } from '@shared/classic/types';
import { sound } from '../../audio';

/** Tea or coffee beside the clock. It never touches the game. The choice is the same one as in the arcade. */
const KEY = 'icecek';
function remembered(): DrinkKind {
  try { return DRINKS.find((k) => k === localStorage.getItem(KEY)) ?? 'cay'; } catch { return 'cay'; }
}
export const myKind = signal<DrinkKind>(remembered());
export function choose(kind: DrinkKind): void {
  myKind.value = kind;
  try { localStorage.setItem(KEY, kind); } catch { /* private mode */ }
}
/** Counted up with every sip; the picture moves when its number changes. */
export const sips = signal<Record<Color, number>>({ w: 0, b: 0 });

const GAP_MS = 3200;
let last = -GAP_MS;
/** False when it comes too soon after the one before. */
export function drink(side: Color, mine: boolean, kind: DrinkKind = myKind.value): boolean {
  if (mine) {
    if (performance.now() - last < GAP_MS) return false;
    last = performance.now();
  }
  sips.value = { ...sips.value, [side]: sips.value[side] + 1 };
  sound.sip(kind, mine ? 1 : 0.3);
  return true;
}
