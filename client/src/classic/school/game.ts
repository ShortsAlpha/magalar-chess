import { signal } from '@preact/signals';
import { me } from '../../net/store';
import { match } from '../play/botgame';
import type { BotId } from '../play/bots';

/**
 * The bot game that belongs to a node of the path. Remembered, so that the way back to Perihan is there after a reload too,
 * and for each player on its own, like the match itself in play/botgame.ts: a browser can change hands.
 */

export interface LessonGame { grade: number; bot: BotId; /** `key` of the match in play/botgame.ts. */ key: string; /** The match whose review has been opened: nothing more to say about it. */ seen?: string }

const slotOf = (player: string): string => `okul-maci-${player}`;
const read = (player: string): LessonGame | null => {
  try {
    const v = JSON.parse(localStorage.getItem(slotOf(player)) ?? 'null') as LessonGame | null;
    return v && typeof v.grade === 'number' && typeof v.bot === 'string' && typeof v.key === 'string' ? v : null;
  } catch { return null; }
};

export const lessonGame = signal<LessonGame | null>(null);
let owner: string | null = null;
me.subscribe((who) => {
  const id = who?.id ?? null;
  if (id === owner) return;
  owner = id;
  lessonGame.value = id ? read(id) : null;
});
export function setLessonGame(game: LessonGame | null): void {
  lessonGame.value = game;
  if (!owner) return;
  try { if (game) localStorage.setItem(slotOf(owner), JSON.stringify(game)); else localStorage.removeItem(slotOf(owner)); } catch { /* private mode */ }
}
/** Whether the game in the archive under this id is the one Perihan sent me to. */
export const isLessonGame = (id: string): boolean => !!lessonGame.value && match.value?.key === lessonGame.value.key && match.value.saved === id;
export function lessonGameSeen(): void { if (lessonGame.value) setLessonGame({ ...lessonGame.value, seen: lessonGame.value.key }); }
