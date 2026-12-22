import type { Color, GameResult } from '@shared/classic/types';
import { playBeat, quietly, sound } from '../audio';

/** Klasik is the quiet table: the same wood, played softly. */
const SOFT = 0.45;
export const move = (san: string): void => quietly(SOFT, () => {
  if (san.includes('=')) playBeat('promote', 0.4);
  playBeat('move', /[+#]/.test(san) ? 0.8 : san.includes('x') ? 0.55 : 0.2);
});
export const start = (): void => quietly(SOFT, sound.spoon);
/** An offer or request came in. */
export const knock = (): void => quietly(0.8, sound.tile);
export const no = (): void => sound.no();
export const hurry = (): void => sound.tile();
export function over(result: GameResult, side: Color | null): void {
  if (result === '*') return;
  if (!side || result === '1/2-1/2') sound.spoon();
  else if ((result === '1-0') === (side === 'w')) sound.win();
  else sound.lose();
}
