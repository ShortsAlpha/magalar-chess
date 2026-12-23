import { computed, effect, signal } from '@preact/signals';
import type { Bill, ChatLine, DrinkKind, SocialServerMsg, TableGesture, ThrownGesture } from '@shared';
import { sound } from '../audio';
import { me, mySeat, onSocial, room, roomLink, view } from '../net/store';
import type { GestureId } from './art';
import { DRINK_NAMES } from './Drink';
import { dative } from './ek';
import { tellTable } from './game/news';
import { sceneNow, tableKind } from './table';
import { Chat, type Line } from './talk';

/** Everything at an arcade table that is not the game: talk, gestures, rounds of drinks. The only place that knows their messages. */

/** Whether the server speaks all this. One that still runs an older version does not send these fields, and then nothing of it is offered. `VITE_SOHBET=kapali` leaves it out of a build. */
export const lively = computed(() => import.meta.env.VITE_SOHBET !== 'kapali' && room.value?.seats[0]?.simit !== undefined);

// ---- talk ----

export const chat = new Chat();
/** Bots have no id of their own; their seat stands for them. */
export const personAt = (playerId: string | null, seat: number) => playerId ?? `bot-${seat}`;
let lastLine = 0;

const toLine = (l: ChatLine): Line => ({
  id: l.by, name: l.name, text: l.text, color: l.seat === null ? '#5b4a36' : `var(--yazi-${l.seat})`, bot: l.bot, mine: l.by === me.peek()?.id,
  ...(l.cast ? { cast: l.cast } : {}), ...(l.line ? { voice: l.line } : {}),
  ...(l.scope === 'team' ? { aside: 'takıma' } : l.scope === 'watchers' ? { aside: 'izleyenlere' } : {}),
});
export const speak = (text: string, team: boolean) => roomLink.send({ t: 'chat', text, ...(team ? { team } : {}) });

// ---- gestures ----

const OFF = 'hareketler-kapali';
export const gesturesOff = signal((() => { try { return localStorage.getItem(OFF) === '1'; } catch { return false; } })());
export function setGesturesOff(off: boolean): void {
  sound.tile();
  gesturesOff.value = off;
  try { localStorage.setItem(OFF, off ? '1' : '0'); } catch { /* private mode */ }
}
/** What has just reached somebody, or what they did for all, shown at their name. */
export const landed = signal<Record<number, { kind: GestureId; n: number }>>({});
/** The server takes one every 4 s. */
const GAP_MS = 4200;
export const cooling = signal(false);
let count = 0;

export function gesture(kind: GestureId, to: number | null): void {
  if (cooling.value) return;
  const sent = to === null ? roomLink.send({ t: 'gesture', kind: kind as TableGesture }) : roomLink.send({ t: 'throw', kind: kind as ThrownGesture, to });
  if (!sent) return;
  cooling.value = true;
  setTimeout(() => { cooling.value = false; }, GAP_MS);
}

function show(from: number, to: number | null, kind: GestureId): void {
  if (gesturesOff.value) return;
  sceneNow()?.gesture?.(kind, from, to);
  sound.gesture(kind, from === mySeat.value || to === mySeat.value ? 1 : 0.6);
  const at = to ?? from;
  const n = ++count;
  // Together with the thing itself, which needs 0.9 s across the table.
  setTimeout(() => {
    landed.value = { ...landed.value, [at]: { kind, n } };
    setTimeout(() => {
      if (landed.value[at]?.n !== n) return;
      const { [at]: _, ...rest } = landed.value;
      landed.value = rest;
    }, 1900);
  }, to === null ? 200 : 850);
}

// ---- drinks for others, simit, the bill ----

export type Ordered = DrinkKind | 'simit';
export const orderedText = (kind: Ordered) => (kind === 'simit' ? 'simit' : DRINK_NAMES[kind].toLocaleLowerCase('tr'));
export const simitOf = (seat: number): number | null => room.value?.seats[seat]?.simit ?? null;
export const offer = computed(() => (mySeat.value === null ? null : room.value?.seats[mySeat.value]?.offer ?? null));
export const bill = computed<Bill>(() => room.value?.bill ?? { drunk: [], orders: [] });

export function order(kind: Ordered, to: number): void { roomLink.send({ t: 'order', to, kind }); }
export function askSimit(): void { if (mySeat.value !== null) order('simit', mySeat.value); }
export function answerOffer(yes: boolean): void {
  sound.tile();
  roomLink.send({ t: 'answer', yes });
}

onSocial((msg: SocialServerMsg) => {
  switch (msg.t) {
    case 'chat': {
      if (!msg.fresh) {
        lastLine = msg.lines.at(-1)?.id ?? 0;
        if (msg.lines.length) chat.recall(msg.lines.map(toLine)); else chat.clear();
        return;
      }
      // Nobody talks into the last seconds of my turn.
      const seat = mySeat.peek();
      const v = view.peek();
      const busy = seat !== null && !!v && v.turn === seat;
      for (const l of msg.lines) {
        if (l.id <= lastLine) continue;
        lastLine = l.id;
        chat.hear(toLine(l), busy);
      }
      return;
    }
    case 'order': {
      sound.order(msg.to === mySeat.peek() || msg.from === mySeat.peek() ? 1 : 0.45);
      const name = (s: number) => room.peek()?.seats[s]?.name ?? '';
      // My own simit is no news for anybody, and what is for me stands on a slip of its own as soon as my turn is over.
      const slip = msg.kind !== 'simit' && msg.to === mySeat.peek() && view.peek()?.turn !== msg.to;
      if (msg.from !== msg.to && !slip) tellTable(`${name(msg.from)}, ${dative(name(msg.to))} ${orderedText(msg.kind)} ısmarladı`);
      return;
    }
    case 'clink':
      sceneNow()?.clink?.(msg.a, msg.b);
      sound.clink(msg.a === mySeat.peek() || msg.b === mySeat.peek() ? 1 : 0.4);
      return;
    case 'gesture':
      show(msg.from, msg.to, msg.kind);
  }
});

/** While a game is on the screen: plates and trays on the 3D or the light table, also after a change from one to the other. */
export function setPlates(): () => void {
  let trays: (DrinkKind | null)[] = [];
  let bites: Record<number, number> = {};
  let on: string | null = null;
  return effect(() => {
    const seats = room.value?.seats ?? [];
    if (tableKind.value !== on) { on = tableKind.value; trays = []; }
    const scene = sceneNow();
    const left: Record<number, number> = {};
    for (const s of seats) {
      if (s.simit != null) {
        left[s.seat] = s.simit;
        if (bites[s.seat] !== undefined && s.simit < bites[s.seat]!) sound.bite(s.seat === mySeat.peek() ? 1 : 0.3, 0.9);
      }
      const tray = s.offer?.kind ?? null;
      if (tray !== (trays[s.seat] ?? null)) scene?.serveOrder?.(s.seat, tray);
      trays[s.seat] = tray;
    }
    bites = left;
    scene?.setSimit?.(left);
  });
}
