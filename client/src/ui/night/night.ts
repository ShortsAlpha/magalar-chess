import { computed } from '@preact/signals';
import { bestPeople, countsDouble, NIGHT, nightTable, type LastNight, type ModeId, type NightView, type NightWho } from '@shared';
import { me, room } from '../../net/store';
import { ablative, andList, each, locative } from '../ek';
import { modeName } from '../modes';

/** Kahvehane gecesi, docs/DESIGN.md section 14: what the screens need to know about it, and its sentences. */

/** A server from before nights does not send the field, and then nothing of it is offered. */
export const nightly = computed(() => room.value?.night !== undefined);
export const night = computed<NightView | null>(() => room.value?.night ?? null);

/** Which game it is, from 1: the one being prepared or played, and the last one when the night is over. */
export const gameNo = (n: NightView): number => Math.min(n.games.length + 1, n.over ? n.games.length : n.program.length);
export const upNext = (n: NightView): ModeId | undefined => (n.over ? undefined : n.program[n.games.length]);
/** Whether this game counts double; of one already played the table knows it. */
export const counts2 = (n: NightView, i: number): boolean => n.games[i]?.double ?? countsDouble(n, i);
/** What the slip of the last game says about its points; nothing before that. */
export const lastText = (n: NightView): string | null => (n.games.length !== n.program.length - 1 ? null
  : counts2(n, n.games.length) ? 'Gecenin son eli, puanlar çift sayılır.' : 'Gecenin son eli. Program kısaldığı için puanlar tek sayılır.');

export const nameOf = (n: Pick<NightView, 'people'>, who: NightWho): string => n.people[who]?.name ?? '?';
export const rankOf = (n: NightView, who: NightWho | null | undefined): number | null => nightTable(n).find((r) => r.who === who)?.rank ?? null;
export const myRank = computed(() => (night.value ? rankOf(night.value, me.value?.id) : null));

/** What the game that has just ended was worth for the table, doubled where it counts double. */
export const broughtBy = (n: NightView, gameId: string | undefined, who: NightWho): number | null => {
  const last = n.games.at(-1);
  return last && last.gameId === gameId ? last.rows.find((r) => r.who === who)?.points ?? null : null;
};

/** What the sign in the game says after "2/4. el". */
export const rankText = (rank: number | null): string => (rank === null ? '' : rank === 1 ? 'birincisin' : `${rank}. sıradasın`);

export interface Ending { title: string; first: NightWho[]; /** Behind a regular: who was the best of us. */ human: string | null; bill: string }
export function endOf(n: NightView): Ending {
  const rows = nightTable(n);
  const first = rows.filter((r) => r.rank === 1).map((r) => r.who);
  const best = bestPeople(n);
  // Whoever pays as the last one is no winner of anything, also when we all came in together behind the regulars.
  const named = best.length > 0 && !best.some((who) => first.includes(who) || n.bill?.who.includes(who));
  return {
    title: first.length > 1 ? 'Gecenin galipleri' : 'Gecenin galibi',
    first,
    human: named ? `İnsanların ${best.length > 1 ? 'birincileri' : 'birincisi'} ${andList(best.map((who) => nameOf(n, who)))}.` : null,
    bill: billText(n),
  };
}
/** "Hesap Deniz'de: 4 çay." */
export function billText(n: Pick<NightView, 'bill' | 'people'>): string {
  if (!n.bill) return 'Bu gece hesap yok, kahveden olsun.';
  const names = n.bill.who.map((who) => nameOf(n, who));
  const last = names.length - 1;
  return `Hesap ${andList([...names.slice(0, last), locative(names[last]!)])}: ${names.length > 1 ? each(n.bill.teas) : n.bill.teas} çay.`;
}

/** The line in the notebook of the lobby. */
export function lastNightText({ winners, payers, teas, games }: LastNight): string {
  const won = winners.length ? `${andList(winners)} kazandı` : 'kazanan çıkmadı';
  const paid = payers.length ? `çaylar ${andList([...payers.slice(0, -1), ablative(payers.at(-1)!)])}: ${payers.length > 1 ? each(teas) : teas}` : 'hesap yok';
  return `Son gece, ${games} el: ${won}, ${paid}.`;
}

/** "40 dakika", "1 saat 40 dakika", "2 saat" */
export function duration(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h && `${h} saat`, (m || !h) && `${m} dakika`].filter(Boolean).join(' ');
}
/** "27 puan, 5 elin 2 tanesini aldı." */
export function wonText(points: number, wins: number, games: number): string {
  const took = wins === 0 ? 'hiç el almadan' : wins === games ? (games > 1 ? `${games} elin hepsini aldı` : 'tek eli aldı') : `${games} elin ${wins} tanesini aldı`;
  return `${points} puan, ${took}.`;
}

/** The rules, in as many lines as somebody reads. */
export const RULES = [
  'Geride bıraktığın her kişi 1 puan, kazanana 1 puan daha.',
  'Son el çift sayılır.',
  'Gecenin sonuncusu oynanan her el için bir çay öder.',
] as const;

/** One mode moves by one place; games already played do not. */
export function shift(program: readonly ModeId[], at: number, by: -1 | 1, played: number): ModeId[] {
  const to = at + by;
  if (at < played || to < played || to >= program.length) return [...program];
  const next = [...program];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}
/** A mode from the pool: in place of the one that is picked, otherwise at the end. */
export function put(program: readonly ModeId[], mode: ModeId, picked: number | null): ModeId[] {
  if (program.includes(mode)) return [...program];
  if (picked !== null) return program.map((m, i) => (i === picked ? mode : m));
  return program.length < NIGHT.max ? [...program, mode] : [...program];
}
export const programText = (program: readonly ModeId[]): string => program.map((m, i) => `${i + 1}. ${modeName(m)}`).join(', ');
