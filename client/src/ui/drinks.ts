import { computed, effect, signal } from '@preact/signals';
import type { DrinkKind } from '@shared';
import { sound } from '../audio';
import { serverNow } from '../net/clock';
import { me, mySeat, onRoomOpen, onSip, room, roomLink, tell, view } from '../net/store';
import { DRINKS } from './Drink';
import { spell } from './fal';
import { smallPicture } from './Portrait';
import { setPlates } from './social';
import { onDrinkTap, setDrinks, setFaces, showSip } from './table';

/** Who drinks what at an arcade table, and who just took a sip. Never touches the game. */

const KEY = 'icecek';
function remembered(): DrinkKind | null {
  try {
    const kind = localStorage.getItem(KEY);
    return DRINKS.find((k) => k === kind) ?? null;
  } catch { return null; }
}
/** What this device asks for; at a table the room has the last word. */
const wish = signal<DrinkKind | null>(remembered());

export const drinkOf = (seat: number): DrinkKind => room.value?.seats[seat]?.drink ?? 'cay';
export const myDrink = computed<DrinkKind>(() =>
  room.value?.seats.find((s) => s.playerId !== null && s.playerId === me.value?.id)?.drink ?? wish.value ?? 'cay');
/** Sips by seat, counted up; a drink in the HUD moves when its number changes. */
export const sips = signal<Record<number, number>>({});

export function pickDrink(kind: DrinkKind): void {
  wish.value = kind;
  try { localStorage.setItem(KEY, kind); } catch { /* private mode */ }
  tell({ t: 'drink', kind });
}
// Once per visit, so that two devices of one player do not keep changing each other's order.
onRoomOpen(() => { if (wish.value) roomLink.send({ t: 'drink', kind: wish.value }); });

/** The server lets one through every 3 s; a little longer here, so that what I see the others see too. */
const GAP_MS = 3200;
let last = -GAP_MS;

export function takeSip(): void {
  const seat = mySeat.value;
  if (seat === null || performance.now() - last < GAP_MS) return;
  last = performance.now();
  roomLink.send({ t: 'sip' });
  drink(seat, 1);
}
onSip((seat) => {
  // My own comes back too; it has already been seen, unless I took it in another tab.
  if (seat === mySeat.value && performance.now() - last < GAP_MS) return;
  drink(seat, 0.35);
});

function drink(seat: number, volume: number): void {
  sips.value = { ...sips.value, [seat]: (sips.value[seat] ?? 0) + 1 };
  showSip(seat);
  sound.sip(drinkOf(seat), volume);
}

/** While a game is on the screen: what the 3D table needs to know, and the bots' own thirst. */
export function serveTable(): () => void {
  const off = effect(() => {
    const seats = room.value?.seats;
    if (seats) setDrinks(Object.fromEntries(seats.map((s) => [s.seat, s.drink])));
  });
  let shown = '';
  const offFaces = effect(() => {
    const all = Object.fromEntries((room.value?.seats ?? []).map((s) => [s.seat, s.cast ? smallPicture({ cast: s.cast }) : s.playerId ? smallPicture({ player: s.playerId, name: '' }) : null]));
    const now = JSON.stringify(all);
    if (now === shown) return;
    shown = now;
    setFaces(all);
  });
  onDrinkTap(takeSip);
  const clear = setPlates();
  // Every client works out the same moments from the clock, each bot in a rhythm of its own.
  const seen = new Map<number, number>();
  const timer = setInterval(() => {
    const v = view.value;
    if (!v || v.phase === 'over' || document.hidden) return;
    for (const { seat, bot } of v.seats) {
      if (!bot) continue;
      const own = spell(`${room.value?.gameId}${seat}`);
      const turn = Math.floor((serverNow() + (own % 60_000)) / (24_000 + (own % 23_000)));
      const was = seen.get(seat);
      seen.set(seat, turn);
      if (was !== undefined && was !== turn && spell(`${own}${turn}`) % 4) drink(seat, 0.2);
    }
  }, 700);
  return () => { off(); offFaces(); clear(); onDrinkTap(null); clearInterval(timer); };
}
