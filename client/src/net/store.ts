import { computed, signal } from '@preact/signals';
import type {
  Action, CellId, ClientMsg, EmoteId, GameEvent, GameView, LobbyClientMsg, LobbyServerMsg, MeResponse, ModeId, PlayerRef, RoomView, ServerMsg,
  SocialClientMsg, SocialServerMsg,
} from '@shared';
import { inflateView, MODES } from '@shared';
import type { ColorWish, TimeId } from '@shared/classic/net';
import { sound } from '../audio';
import * as api from './api';
import { called, clearNews, compare, lookAgain } from './arrivals';
import { hint, pong, resetClock } from './clock';
import { Link } from './link';

export type LobbyState = Extract<LobbyServerMsg, { t: 'lobby' }>;

// ---- session ----

/** undefined: not asked yet; null: not logged in. */
export const me = signal<PlayerRef | null | undefined>(undefined);
/** Goes into the links I share. */
export const inviteToken = signal('');
export const bootFailed = signal(false);
export const sessionExpired = signal(false);

export async function boot(): Promise<void> {
  bootFailed.value = false;
  try {
    const who = await api.whoAmI();
    if (who) inviteToken.value = who.invite;
    me.value = who?.me ?? null;
  } catch {
    bootFailed.value = true;
  }
}

function expire(): void {
  sessionExpired.value = true;
  me.value = null;
}

export function loggedIn(who: MeResponse): void {
  sessionExpired.value = false;
  inviteToken.value = who.invite;
  me.value = who.me;
}

export async function leaveSession(): Promise<void> {
  lobbyLink.stop();
  await api.logout();
  lobby.value = null;
  me.value = null;
}

// ---- short notices ----

export const notice = signal<{ text: string; n: number } | null>(null);
let notices = 0;
export function say(text: string): void {
  notice.value = { text, n: ++notices };
}
const NO_LINE = 'Bağlantı yok. Gelince yeniden dene.';

// ---- lobby ----

export const lobby = signal<LobbyState | null>(null);
let onCreated: ((code: string) => void) | null = null;
let onCreatedClassic: ((code: string) => void) | null = null;

export const lobbyLink = new Link<LobbyServerMsg, LobbyClientMsg>({
  onMessage(msg) {
    switch (msg.t) {
      case 'lobby':
        lobby.value = msg;
        if (compare(msg)) sound.tile();
        break;
      case 'created':
        onCreated?.(msg.code);
        onCreated = null;
        break;
      case 'createdClassic':
        onCreatedClassic?.(msg.code);
        onCreatedClassic = null;
        break;
      case 'invite':
      case 'inviteClassic':
        if (called(msg)) sound.tile();
        break;
      case 'error':
        // Refusals carry no name; it is the last call that was just refused.
        if (Date.now() - askedAt < 3000) asked.value = asked.value.slice(0, -1);
        say(msg.error);
        break;
    }
  },
  onOpen: lookAgain,
  onLost() { onCreated = onCreatedClassic = null; },
});

/** Open in the lobby and in waiting rooms; nobody is disturbed during a game. */
export function lobbyOpen(on: boolean): void {
  const { value: state } = lobbyLink.state;
  if (!on) { lobbyLink.stop(); clearNews(); }
  else if (state === 'idle' || state === 'expired') lobbyLink.start('/api/ws/lobby');
}

/** Friends I called a moment ago. The server takes a second call only after 10 s. */
export const asked = signal<string[]>([]);
let askedAt = 0;

export function callFriend(playerId: string): void {
  if (!lobbyLink.send({ t: 'invite', playerId, path: location.pathname })) { say(NO_LINE); return; }
  askedAt = Date.now();
  asked.value = [...asked.value, playerId];
  setTimeout(() => { asked.value = asked.value.filter((id) => id !== playerId); }, 10_500);
}

/** With `night` the mode is the first of a drawn program. */
export function createRoom(mode: ModeId, done: (code: string) => void, night?: true): void {
  onCreated = done;
  if (!lobbyLink.send({ t: 'create', mode, ...(night ? { night } : {}) })) say(NO_LINE);
}

/** A game of Klasik; `done` gets its code. With `friend` the seat is kept for that player. */
export function createClassic(time: TimeId, color: ColorWish, done: (code: string) => void, friend?: string): void {
  onCreatedClassic = done;
  if (!lobbyLink.send({ t: 'createClassic', time, color, ...(friend ? { friend } : {}) })) say(NO_LINE);
}

// ---- room ----

export const room = signal<RoomView | null>(null);
export const view = signal<GameView | null>(null);

export interface Pending { id: number; action: Action; at: number }
/** Sent, not yet answered. Shown at once, dropped on the answer. */
export const pending = signal<Pending[]>([]);
export const emotes = signal<{ n: number; playerId: string; id: EmoteId }[]>([]);
/** Bumped whenever the server refuses something the player tried. */
export const refused = signal(0);

export const mySeat = computed(() => {
  const seat = view.value?.seats.find((s) => s.playerId !== null && s.playerId === me.value?.id);
  return seat ? seat.seat : null;
});
export const amHost = computed(() => !!room.value && room.value.hostId === me.value?.id);

type Feed = (events: GameEvent[], view: GameView, full: boolean) => void;
const feeds = new Set<Feed>();
export function onGame(cb: Feed): () => void {
  feeds.add(cb);
  return () => feeds.delete(cb);
}

/** Once after entering a table, when its state is there. */
let entering = false;
const arrivals = new Set<() => void>();
export const onRoomOpen = (cb: () => void) => { arrivals.add(cb); };
/** Talk, gestures and rounds of drinks (ui/social.ts). */
let social: ((msg: SocialServerMsg) => void) | null = null;
export const onSocial = (cb: typeof social) => { social = cb; };
const sipFeeds = new Set<(seat: number) => void>();
export const onSip = (cb: (seat: number) => void) => { sipFeeds.add(cb); };

let lastSeq = -1;
let nextId = 1;
let emoteCount = 0;
/** Where I sent each piece last. Tells my own moves from those the server made for me. */
const sentTo = new Map<number, CellId>();
export const askedFor = (piece: number, to: CellId) => sentTo.get(piece) === to;

/** The server gives up on a silent player after about 15 s while a realtime game runs. */
const PING_MS = 10_000;
const REALTIME_PING_MS = 5000;
const PENDING_MS = 5000;

export const roomLink = new Link<ServerMsg | SocialServerMsg, ClientMsg | SocialClientMsg>({
  onOpen() {
    // The full state that follows starts a new sequence.
    lastSeq = -1;
    resetClock();
  },
  ping() {
    roomLink.send({ t: 'ping', c: Date.now() });
    const v = view.value;
    return v && v.phase !== 'over' && MODES[v.config.mode].tempo === 'realtime' ? REALTIME_PING_MS : PING_MS;
  },
  onLost() {
    // Never resend: the state that arrives after reconnecting says whether the move counted.
    pending.value = [];
  },
  onMessage(msg) {
    switch (msg.t) {
      case 'room':
        room.value = msg.room;
        if (msg.room.status === 'waiting') view.value = null;
        if (entering) { entering = false; for (const cb of arrivals) cb(); }
        break;
      case 'game': {
        // A mode from after this page was opened: nothing here could show it, and the screen says so from the room (ui/App.tsx).
        if (!Object.hasOwn(MODES, msg.view.config.mode)) { view.value = null; return; }
        if (!msg.full && msg.seq <= lastSeq) return;
        lastSeq = msg.seq;
        hint(msg.now);
        const next = inflateView(msg.view);
        view.value = next;
        settle(msg.events, next, msg.full);
        for (const feed of feeds) feed(msg.events, next, msg.full);
        break;
      }
      case 'reject':
        if (silent.delete(msg.id)) break;
        pending.value = pending.value.filter((p) => p.id !== msg.id);
        refused.value++;
        say(msg.error);
        break;
      case 'emote': {
        const one = { n: ++emoteCount, playerId: msg.playerId, id: msg.id };
        emotes.value = [...emotes.value.filter((x) => x.playerId !== msg.playerId), one];
        setTimeout(() => { emotes.value = emotes.value.filter((x) => x !== one); }, 2600);
        break;
      }
      case 'sip':
        for (const cb of sipFeeds) cb(msg.seat);
        break;
      case 'chat': case 'order': case 'clink': case 'gesture':
        social?.(msg);
        break;
      case 'pong':
        pong(msg.c, msg.now);
        break;
      case 'error':
        refused.value++;
        say(msg.error);
        break;
    }
  },
});

function settle(events: GameEvent[], v: GameView, full: boolean): void {
  if (!pending.value.length) return;
  const seat = mySeat.value;
  const answered = ({ action }: Pending): boolean => {
    if (full || v.phase === 'over') return true;
    switch (action.type) {
      case 'move':
        return events.some((e) => (e.e === 'move' || e.e === 'launch' || e.e === 'bounce') && e.piece === action.piece)
          || events.some((e) => e.e === 'castle' && e.king === action.piece)
          || v.plans.some((p) => p.piece === action.piece && p.to === action.to)
          || (v.turn !== null && v.turn !== seat);
      case 'unplan': return !v.plans.some((p) => p.piece === action.piece);
      case 'tile': return !v.hand.some((h) => h.uid === action.uid);
      case 'drop': return events.some((e) => e.e === 'drop' && e.seat === seat) || (v.turn !== null && v.turn !== seat);
      case 'ready': return seat === null || v.seats[seat]!.ready || events.some((e) => e.e === 'phase');
      case 'resign': return seat === null || !v.seats[seat]!.alive;
    }
  };
  const left = pending.value.filter((p) => !answered(p));
  if (left.length !== pending.value.length) pending.value = left;
}

export function enterRoom(code: string): void {
  forgetRoom();
  entering = true;
  roomLink.start(`/api/ws/room/${encodeURIComponent(code)}`);
}

export function leaveRoom(): void {
  roomLink.stop();
  forgetRoom();
}

function forgetRoom(): void {
  room.value = null;
  view.value = null;
  pending.value = [];
  sentTo.clear();
  emotes.value = [];
}

export function tell(msg: Exclude<ClientMsg, { t: 'act' } | { t: 'ping' }>): void {
  if (!roomLink.send(msg)) say(NO_LINE);
}

export function act(action: Action): boolean {
  const id = nextId++;
  if (!roomLink.send({ t: 'act', id, action })) {
    say(NO_LINE);
    return false;
  }
  if (action.type === 'move') sentTo.set(action.piece, action.to);
  pending.value = [...pending.value, { id, action, at: Date.now() }];
  setTimeout(() => {
    if (pending.value.some((p) => p.id === id)) pending.value = pending.value.filter((p) => p.id !== id);
  }, PENDING_MS);
  return true;
}

/** Ids whose refusal is expected and not worth a word. */
const silent = new Set<number>();

/**
 * Takes the seat back from the bot. The server does that on any action, even one it then refuses,
 * so this sends one that can never do anything: piece 0 does not exist.
 */
export function takeBack(): void {
  const id = nextId++;
  silent.add(id);
  if (!roomLink.send({ t: 'act', id, action: { type: 'unplan', piece: 0 } })) say(NO_LINE);
}

for (const link of [lobbyLink, roomLink]) {
  link.state.subscribe((state) => { if (state === 'expired') expire(); });
}

