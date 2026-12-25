import { computed, signal } from '@preact/signals';
import { preview, SETTLED } from '@shared/classic/elo';
import type { ClassicTable } from '@shared/classic/net';
import type { RatingCard } from '@shared/classic/school/net';
import { me } from '../../net/store';
import { school } from '../school/api';
import { archive, whyNot } from './archive';
import { botOf, type BotId } from './bots';

/** The Elo of everybody, as the server last told it. The lobby, the board and the result slip read it from here. */

const kept = signal<{ of: string; card: RatingCard } | null>(null);
export const myCard = computed<RatingCard | null>(() => (kept.value && kept.value.of === me.value?.id ? kept.value.card : null));
export const table = signal<ClassicTable | null>(null);
/** Why there is nothing to show, '' while all is well. */
export const cardError = signal(''), tableError = signal('');

export async function refresh(): Promise<void> {
  const of = me.peek()?.id;
  if (!of) return;
  // By name: in another tab somebody else may have logged in.
  try {
    kept.value = { of, card: await school.rating(of) };
    cardError.value = '';
  } catch (e) { cardError.value = whyNot(e); }
}
export async function refreshTable(): Promise<void> {
  try {
    table.value = await archive.table();
    tableError.value = '';
  } catch (e) { tableError.value = whyNot(e); }
}

export interface Standing { elo: number; results: number }
export const standingOf = (player: string): Standing | undefined => table.value?.players.find((p) => p.id === player);

/** The number as it is shown everywhere: "≈" while it is still settling. */
export const eloText = ({ elo, results }: Standing): string => `${results < SETTLED ? '≈' : ''}${Math.round(elo)}`;
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** What a timed game lost against this regular costs, for a sentence: " (−12)", or nothing while my Elo is not known. */
export function lossOf(bot: BotId): string {
  const card = myCard.value;
  return card ? ` (${signed(preview(card.elo, botOf(bot)!.rating, 'bot', card.results).loss)})` : '';
}
