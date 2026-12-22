import { computed, signal } from '@preact/signals';
import type { ClassicReserved, ClassicRoomMsg, ClassicRoomNews, DrinkKind } from '@shared';
import { clockLeft, type ClassicRoomView } from '@shared/classic/net';
import { legalTargets, tryMove, type PlayedMove } from '@shared/classic/rules';
import type { BoardMove, Color } from '@shared/classic/types';
import { hint, pong, resetClock, serverNow } from '../../net/clock';
import { Link } from '../../net/link';
import { me, say } from '../../net/store';
import { choose, drink, myKind } from './cups';
import { heard, hush } from './LiveChat';
import * as hear from '../sounds';

/** The live game against a friend. The server decides; my own move only shows a moment early. */

export const table = signal<(ClassicRoomView & ClassicReserved) | null>(null);
/** My move, on its way. */
export const sent = signal<{ game: number; ply: number; move: PlayedMove } | null>(null);
export const premove = signal<BoardMove | null>(null);

const uci = (m: BoardMove) => m.from + m.to + (m.promotion ?? '');

/** null for a spectator. */
export const mySide = computed<Color | null>(() => {
  const t = table.value, id = me.value?.id;
  return !t || !id ? null : t.white?.id === id ? 'w' : t.black?.id === id ? 'b' : null;
});
/** The position to show: the server's, plus my move that is still on its way. */
export const current = computed(() => {
  const t = table.value;
  if (!t) return null;
  const mine = sent.value;
  const ahead = mine && mine.game === t.game && mine.ply === t.moves.length ? mine.move : null;
  return { fen: ahead?.after ?? t.fen, ahead, turn: ahead ? (t.turn === 'w' ? 'b' as const : 'w' as const) : t.turn };
});

const PING_MS = 10_000;
let beats = 0;
export const link = new Link<ClassicRoomNews, ClassicRoomMsg | { t: 'ping' }>({
  onOpen() {
    // The next state may be missing a move of mine that never got out.
    fresh = true;
    resetClock();
    beats = 0;
    ordered = false;
    link.send({ t: 'sync', c: Date.now() });
  },
  ping() {
    link.send({ t: 'ping' });
    // A few at the start find the clock offset. No more after that: unlike a ping, each one wakes the room.
    if (++beats < 5) link.send({ t: 'sync', c: Date.now() });
    return beats < 5 ? 1500 : PING_MS;
  },
  onMessage(msg) {
    if (msg.t === 'synced') pong(msg.c, msg.now);
    else if (msg.t === 'sip') sipped(msg.side);
    else if (msg.t === 'chat') { const t = table.peek(); heard(msg, t, t?.status === 'playing' && t.turn === mySide.peek()); }
    else if (msg.t === 'error') { sent.value = null; premove.value = null; say(msg.error); hear.no(); } else if (msg.t === 'state') take(msg.room, msg.now);
  },
});

let fresh = true;
function take(room: ClassicRoomView, now: number): void {
  hint(now);
  const before = table.value;
  const mine = sent.value;
  table.value = room;
  // After a lost connection the move may never have arrived. Sending it twice does no harm.
  if (mine && (room.game !== mine.game || room.moves.length !== mine.ply || room.status !== 'playing')) sent.value = null;
  else if (mine && fresh) tell({ t: 'move', game: mine.game, ply: mine.ply, move: mine.move.uci });
  if (!fresh && before) sounds(before, room, mine?.move.uci ?? null);
  fresh = false;
  if (before && before.game !== room.game) premove.value = null;
  order(room);
  runPremove();
}

function sounds(was: ClassicRoomView, is: ClassicRoomView, mine: string | null): void {
  const side = mySide.value;
  if (is.game !== was.game) { hear.start(); return; }
  if (is.moves.length > was.moves.length) {
    const last = is.moves.at(-1)!;
    // My own move already sounded when I made it.
    if (last.uci !== mine) hear.move(last.san);
  }
  if (is.result && !was.result) hear.over(is.result.result, side);
  else if ((is.draw && is.draw !== side && is.draw !== was.draw) || (is.takeback && is.takeback.by !== side && !was.takeback)) hear.knock();
}

function runPremove(): void {
  const t = table.value, p = premove.value, side = mySide.value;
  if (!t || !p || !side || t.status !== 'playing' || t.turn !== side || sent.value) return;
  premove.value = null;
  if (!legalTargets(t.fen).get(p.from)?.includes(p.to)) return;
  // A piece on the last rank becomes a queen; there is no time to ask.
  play(tryMove(t.fen, p) ? p : { ...p, promotion: 'q' });
}

export function tell(msg: ClassicRoomMsg): boolean {
  if (link.send(msg)) return true;
  say('Bağlantı yok. Gelince yeniden dene.');
  return false;
}

export function play(m: BoardMove): void {
  const t = table.value;
  if (!t || t.status !== 'playing' || t.turn !== mySide.value || sent.value) return;
  const move = tryMove(t.fen, m);
  if (!move) return;
  sent.value = { game: t.game, ply: t.moves.length, move };
  hear.move(move.san);
  // Without a line it stays on the board and goes out on reconnecting.
  link.send({ t: 'move', game: t.game, ply: t.moves.length, move: uci(m) });
}

/** What a clock shows now. After my own move mine stands still at once. */
export function left(side: Color): number | null {
  const t = table.value;
  if (!t?.clock) return null;
  const ahead = current.value?.ahead;
  if (ahead && t.clock.running === side) return (stopped ??= clockLeft(t.clock, side, serverNow()));
  if (!ahead) stopped = null;
  return clockLeft(t.clock, side, serverNow());
}
let stopped: number | null = null;

let asked = 0;
/** A clock at zero: the server only looks when someone asks. */
export function flagged(): void {
  if (Date.now() - asked < 1000) return;
  asked = Date.now();
  link.send({ t: 'sync', c: Date.now() });
}

/** The server does not keep my order, so it goes out again on every connection. */
let ordered = false;
function order(room: ClassicRoomView): void {
  const seat = room.white?.id === me.value?.id ? room.white : room.black?.id === me.value?.id ? room.black : null;
  if (!seat?.drink || ordered) return;
  ordered = true;
  if (seat.drink !== myKind.value) link.send({ t: 'drink', kind: myKind.value });
}
export function pick(kind: DrinkKind): void {
  choose(kind);
  link.send({ t: 'drink', kind });
}
export function sip(): void {
  const side = mySide.value;
  if (side && drink(side, true)) link.send({ t: 'sip' });
}
/** My own sip comes back too; it has already been seen. */
function sipped(side: Color): void {
  if (side !== mySide.value) drink(side, false, table.value?.[side === 'w' ? 'white' : 'black']?.drink);
}

export function enter(code: string): void {
  leave();
  fresh = true;
  ordered = false;
  link.start(`/api/ws/klasik/${encodeURIComponent(code)}`);
}
export function leave(): void {
  link.stop();
  hush();
  table.value = null;
  sent.value = null;
  premove.value = null;
  stopped = null;
}
