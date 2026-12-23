import { computed, effect, signal } from '@preact/signals';
import { hasBets, sidesLeft, type Bet, type BetOffer, type GameResult, type GameView, type Seat } from '@shared';
import { mySeat, room, view } from '../../net/store';
import { sound } from '../../audio';
import { andList, dative } from '../ek';
import { tellTable } from './news';

/** Çayına bahis: whoever is out bets a tea on who wins. An older server sends neither field. */

export const bets = computed<Bet[]>(() => room.value?.bets ?? []);
export const myBet = computed<Bet | null>(() => bets.value.find((b) => b.by === mySeat.value) ?? null);
export const myOffer = computed<BetOffer | null>(() => (myBet.value ? null : room.value?.offers?.find((o) => o.seat === mySeat.value) ?? null));
/** Put away by hand; it can be taken out again while there is time. */
export const putAway = signal(false);

export interface Side { team: number; seats: Seat[] }
/** What there is to bet on: everybody still playing, partners together. */
export function sidesOf(v: GameView): Side[] {
  const sides = new Map<number, Seat[]>();
  for (const s of v.seats) if (s.alive) sides.set(s.team, [...(sides.get(s.team) ?? []), s.seat]);
  return [...sides].map(([team, seats]) => ({ team, seats }));
}
export const sideName = (v: GameView, seats: Seat[]): string[] => seats.map((s) => v.seats[s]!.name);
/** Who has bet on this seat or its partners. */
export const bettorsOn = (v: GameView, seat: Seat): Seat[] => bets.value.filter((b) => b.state !== 'void' && v.seats[b.on]?.team === v.seats[seat]?.team).map((b) => b.by);
/** The side of this seat went out and took their teas with it. */
export const lostOn = (v: GameView, seat: Seat): boolean => bets.value.some((b) => b.state === 'lost' && v.seats[b.on]?.team === v.seats[seat]?.team);

export const stakeText = (win: number): string => `Tutarsa ${win} çayın silinir, tutmazsa 1 çay yazılır.`;
/** What I see while the game goes on without me: what my tea stands on, and at once when it is lost. */
export function myBetText(v: GameView): string | null {
  const b = myBet.value;
  if (!b || v.phase === 'over' || (b.state !== 'open' && b.state !== 'lost')) return null;
  const names = andList(sideName(v, v.seats.filter((s) => s.team === v.seats[b.on]!.team).map((s) => s.seat)));
  return b.state === 'lost' ? `${names} elendi, bahsin tutmadı. Sana 1 çay yazılır.` : `${dative(names)} bir çay koydun. ${stakeText(b.win)}`;
}
/** Ending the game early has its price; null when no tea is on the table. */
export function endingText(): string | null {
  const open = bets.value.filter((b) => b.state === 'open');
  const mine = open.some((b) => b.by === mySeat.value);
  const others = open.length > (mine ? 1 : 0);
  return !open.length ? null : mine ? `Şimdi bitirirsen bahsin yanar, sana 1 çay yazılır.${others ? ' Ötekilerin bahsi sayılmaz.' : ''}` : 'Şimdi bitirirsen açık bahisler sayılmaz.';
}
/** Whether giving up now also gives away a bet: with two sides left the game ends anyway. */
export const betGoes = (v: GameView): boolean => room.value?.bets !== undefined && hasBets(v.config.mode)
  && v.seats.filter((s) => s.playerId !== null).length > 1 && sidesLeft(v.seats).length > 2;

/** How it went, for the result. Lost although the side has won: whoever bet has ended the game by hand. */
export const wentText = (b: Bet, v?: GameView, result?: GameResult | null): string => (b.state === 'lost' && v && result?.winners.some((x) => v.seats[x]!.team === v.seats[b.on]!.team) ? 'eli bitirince yandı, 1 çay yazıldı' : {
  open: 'belli değil', won: `tuttu, ${b.win} çay silindi`, lost: 'tutmadı, 1 çay yazıldı', void: 'sayılmadı, el erken bitti',
}[b.state]);

/** While a game is on the screen: says it when somebody bets. */
export function watchBets(): () => void {
  let known: number | null = null;
  let game = '';
  let lost = false;
  return effect(() => {
    const r = room.value;
    const all = bets.value;
    if (!r) return;
    if (r.gameId !== game) { game = r.gameId; known = all.length; lost = myBet.value?.state === 'lost'; putAway.value = false; return; }
    const v = view.peek();
    if (v && known !== null) for (const b of all.slice(known)) {
      sound.setDown('cay', 0.5, 0.05);
      const on = v.seats[b.on];
      if (on && b.by !== mySeat.peek()) tellTable(`${v.seats[b.by]!.name}, ${v.config.teams === 'ffa' ? dative(on.name) : `${on.team + 1}. takıma`} bir çay koydu`);
    }
    known = all.length;
    if (!lost && myBet.value?.state === 'lost' && v?.phase !== 'over') { lost = true; sound.no(); }
  });
}
