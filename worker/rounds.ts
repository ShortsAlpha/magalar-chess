import {
  SIMIT_BITES, type Bill, type DrinkKind, type GameState, type Seat, type SeatExtras, type SocialServerMsg, type TableGesture, type ThrownGesture,
} from '@shared';

/** Sips in one glass, for the bill. */
const GLASS = 6;
const SIP_GAP_MS = 3_000;
const CLINK_MS = 2_000;
const ORDER_GAP_MS = 5_000;
const GESTURE_GAP_MS = 4_000;
/** How long a thrown thing is on its way, and how many may be at once. */
const AIR_MS = 1_200;
const IN_AIR = 2;
/** The last seconds of somebody's own turn belong to them. */
const LAST_MS = 5_000;
const MAX_ORDERS = 40;

/** Kept with the room and saved whenever the room is, never for its own sake. By person: a player id or `bot-<seat>`. */
export interface Tab {
  offers: Record<string, { from: string; kind: DrinkKind }>;
  simit: Record<string, number>;
  sips: Record<string, Partial<Record<DrinkKind, number>>>;
  simits: Record<string, number>;
  orders: { from: string; to: string; kind: DrinkKind | 'simit' }[];
}
export const emptyTab = (): Tab => ({ offers: {}, simit: {}, sips: {}, simits: {}, orders: [] });
/** The persons on the seats, null where nobody sits. */
export type Persons = readonly (string | null)[];

/** What came of a wish: a text when refused; `news` for everyone; `changed` when the room view has changed. */
export interface Outcome { error?: string; news?: SocialServerMsg[]; changed?: boolean }

/** Drinks for others, simit, clinking and gestures. */
export class Rounds {
  private readonly sipped = new Map<string, number>();
  private readonly ordered = new Map<string, number>();
  private readonly moved = new Map<string, number>();
  private readonly air = new Map<Seat, number[]>();
  private lastSip: { seat: Seat; at: number } | null = null;

  /** null when it came too soon. */
  sip(tab: Tab, who: string, seat: Seat, kind: DrinkKind, now: number): Outcome | null {
    if (now - (this.sipped.get(who) ?? 0) < SIP_GAP_MS) return null;
    this.sipped.set(who, now);
    const mine = (tab.sips[who] ??= {});
    mine[kind] = (mine[kind] ?? 0) + 1;
    const bite = (tab.simit[who] ?? 0) > 0;
    if (bite) tab.simit[who]!--;
    const other = this.lastSip;
    const clink = other !== null && other.seat !== seat && now - other.at <= CLINK_MS;
    this.lastSip = clink ? null : { seat, at: now };
    return { changed: bite, news: clink ? [{ t: 'clink', a: other.seat, b: seat }] : [] };
  }

  order(tab: Tab, people: Persons, from: Seat, to: Seat, kind: DrinkKind | 'simit', now: number): Outcome {
    const me = people[from]!;
    const friend = people[to];
    if (!friend) return { error: 'O yerde kimse yok.' };
    if (from === to && kind !== 'simit') return { error: 'Kendi içeceğini bardağından seçersin.' };
    if (now - (this.ordered.get(me) ?? 0) < ORDER_GAP_MS) return { error: 'Garson daha dönmedi, biraz bekle.' };
    if (kind === 'simit') {
      if ((tab.simit[friend] ?? 0) > 0) return { error: from === to ? 'Önündeki simit daha bitmedi.' : 'Önünde simit var zaten.' };
      tab.simit[friend] = SIMIT_BITES;
      tab.simits[friend] = (tab.simits[friend] ?? 0) + 1;
    } else {
      if (tab.offers[friend]) return { error: 'Önündeki tepsi daha duruyor.' };
      tab.offers[friend] = { from: me, kind };
    }
    this.ordered.set(me, now);
    if (from !== to) tab.orders = [...tab.orders.slice(1 - MAX_ORDERS), { from: me, to: friend, kind }];
    return { changed: true, news: [{ t: 'order', from, to, kind }] };
  }

  /** The drink to put before this person, or null when they keep their own or nothing was offered. */
  answer(tab: Tab, who: string, yes: boolean): { drink: DrinkKind | null; changed: boolean } {
    const offer = tab.offers[who];
    delete tab.offers[who];
    return { drink: offer && yes ? offer.kind : null, changed: offer !== undefined };
  }

  gesture(game: GameState | null, people: Persons, from: Seat, to: Seat | null, kind: ThrownGesture | TableGesture, now: number): Outcome {
    const me = people[from]!;
    if (now - (this.moved.get(me) ?? 0) < GESTURE_GAP_MS) return {};
    if (to !== null) {
      if (!people[to] || to === from) return { error: 'O yerde kimse yok.' };
      if (game && game.phase !== 'over' && game.turn === to && game.deadline !== null && game.deadline - now < LAST_MS) {
        return { error: 'Süresi bitiyor, şimdi rahat bırak.' };
      }
      const flying = (this.air.get(to) ?? []).filter((at) => now - at < AIR_MS);
      if (flying.length >= IN_AIR) return { error: 'Ona zaten yeterince şey uçuyor.' };
      this.air.set(to, [...flying, now]);
    }
    this.moved.set(me, now);
    return { news: [{ t: 'gesture', from, to, kind }] };
  }
}

export function extrasOf(tab: Tab, people: Persons, who: string | null): SeatExtras {
  const offer = who === null ? undefined : tab.offers[who];
  const from = offer ? people.indexOf(offer.from) : -1;
  return { offer: offer && from >= 0 ? { from, kind: offer.kind } : null, simit: who === null ? null : tab.simit[who] ?? null };
}

export function billOf(tab: Tab, people: Persons): Bill {
  const drunk = people.flatMap((who, seat): Bill['drunk'] => {
    if (who === null) return [];
    const items: Bill['drunk'][number]['items'] = Object.entries(tab.sips[who] ?? {})
      .map(([kind, sips]) => ({ kind: kind as DrinkKind, n: Math.ceil(sips / GLASS) }));
    const simits = tab.simits[who];
    if (simits) items.push({ kind: 'simit', n: simits });
    return items.length ? [{ seat, items }] : [];
  });
  const orders = tab.orders.flatMap(({ from, to, kind }) => {
    const [a, b] = [people.indexOf(from), people.indexOf(to)];
    return a >= 0 && b >= 0 ? [{ from: a, to: b, kind }] : [];
  });
  return { drunk, orders };
}
