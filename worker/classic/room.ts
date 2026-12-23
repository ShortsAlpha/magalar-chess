import { DurableObject } from 'cloudflare:workers';
import type { ChatLine, ClassicReserved, ClassicRoomMsg, ClassicRoomNews, DrinkKind } from '@shared';
import {
  PING, PONG,
  type ClassicRoomView, type ClassicSummary, type ColorWish, type RatingChange, type TimeId,
} from '@shared/classic/net';
import { turnOf } from '@shared/classic/rules';
import { START_FEN, type ClassicGame, type Color } from '@shared/classic/types';
import { Chat, tidy } from '../chat';
import { Faces, type FaceList } from '../faces';
import { archiveOf, hangUp, lobbyOf, nameOf, PLAYER_HEADER, send, type Env } from '../env';
import * as live from './game';
import { MAX_MESSAGE, parseMessage } from './messages';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How long a room stays when nobody is connected. An unlimited game may be played over days. */
const KEEP = { waiting: 10 * MINUTE, waitingUnlimited: 7 * DAY, playing: 30 * DAY, over: 10 * MINUTE };
/** While someone is connected, look now and then whether they still are. */
const LOOK_MS = 15 * MINUTE;
/** Clients ping every 10 s, hidden tabs once a minute. After this a socket is dead. */
const SILENT_MS = 90_000;
const RETRY_MS = 20_000;
/** Messages a socket may send: a burst, then a steady rate. */
const BURST = 40;
const PER_SECOND = 15;
const SIP_GAP_MS = 3_000;

interface State {
  code: string;
  hostId: string;
  /** The friend the other seat is kept for. */
  reserved?: string | null;
  time: TimeId;
  color: ColorWish;
  /** Counts the games. */
  no: number;
  game: live.LiveGame | null;
  rematch: Color | null;
  saved: ClassicRoomView['saved'];
  /** Finished games the archive has not confirmed yet. */
  unsaved: ClassicGame[];
  emptySince: number | null;
  alarmAt: number | null;
  /** What the lobby last heard from us. */
  told: string;
  /** The last game after which the players were shown what the watchers had said. */
  shown?: number;
}
/** Travels with the socket through hibernation, without touching storage. */
interface Tag { id: string; at: number; drink: DrinkKind }

/**
 * One classic game between two friends, with its rematches. It keeps no timers: every deadline is an
 * alarm, so the object can sleep between moves and an unlimited game costs nothing while nobody plays.
 */
export class ClassicRoom extends DurableObject<Env> {
  private state: State | null;
  private readonly rates = new Map<WebSocket, { tokens: number; at: number }>();
  private readonly heard = new Map<WebSocket, number>();
  private readonly sips = new Map<string, number>();
  private readonly chat: Chat;
  private readonly faces: Faces;
  private delivering = false;
  private readonly scale: number;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.scale = Number(env.WAIT_SCALE ?? 1);
    this.chat = new Chat(ctx.storage.kv);
    this.faces = new Faces(ctx.storage.kv);
    this.state = ctx.storage.kv.get<State>('state') ?? null;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  // ---- called by the lobby ----

  /** Returns once the lobby lists the game, so a second click there finds it. */
  async open(code: string, hostId: string, time: TimeId, color: ColorWish, reserved: string | null): Promise<void> {
    if (this.state) return;
    this.state = {
      code, hostId, reserved, time, color, no: 0, game: null, rematch: null, saved: null, unsaved: [], emptySince: Date.now(), alarmAt: null, told: '',
    };
    await this.commit(Date.now());
  }

  /** The characters people have chosen, whenever one of them changes. */
  setFaces(list: FaceList): void {
    if (this.state && this.faces.take(list)) this.sayAll({ t: 'state', now: Date.now(), room: this.view() });
  }

  // ---- sockets ----

  override async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const response = new Response(null, { status: 101, webSocket: client });
    if (!this.state) {
      hangUp(server, 4404, 'Böyle bir oyun yok.');
      return response;
    }
    const now = Date.now();
    const id = request.headers.get(PLAYER_HEADER)!;
    server.serializeAttachment({ id, at: now, drink: this.drinkOf(id) } satisfies Tag);
    this.advance(now);
    this.commit(now);
    this.recall(server, id);
    this.ctx.waitUntil(lobbyOf(this.env).faces().then((list) => this.setFaces(list), () => undefined));
    return response;
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    const now = Date.now();
    const tag = ws.deserializeAttachment() as Tag | null;
    if (!this.state || !tag) return hangUp(ws, 4404);
    this.heard.set(ws, now);

    const rate = this.rates.get(ws) ?? { tokens: BURST, at: now };
    this.rates.set(ws, rate);
    rate.tokens = Math.min(BURST, rate.tokens + ((now - rate.at) / 1_000) * PER_SECOND);
    rate.at = now;
    if (--rate.tokens < 0) {
      if (rate.tokens < -BURST * 4) hangUp(ws, 1008);
      else if (rate.tokens > -2) this.refuse(ws, 'Biraz yavaşla.');
      return;
    }
    const msg = typeof message === 'string' && message.length <= MAX_MESSAGE ? parseMessage(message) : null;
    if (!msg) return this.refuse(ws, 'Bu mesaj anlaşılmadı.');
    if (msg.t === 'ping') return this.say(ws, { t: 'pong' });

    // A flag that has fallen counts before whatever arrives after it.
    if (this.advance(now)) this.commit(now);
    if (msg.t === 'sync') return this.say(ws, { t: 'synced', c: msg.c, now });
    if (msg.t === 'chat') return this.speak(ws, tag.id, msg.text, now);
    if (msg.t === 'sip') return this.sip(tag.id, now);
    if (msg.t === 'drink') return this.pour(tag.id, msg.kind, now);
    const outcome = this.handle(tag.id, msg, now);
    if (outcome === null) return void this.commit(now);
    if (outcome !== live.SAME) this.refuse(ws, outcome);
    if (this.state) this.say(ws, { t: 'state', now, room: this.view() });
  }

  override webSocketClose(ws: WebSocket): void {
    hangUp(ws, 1000);
    this.gone(ws);
  }

  override webSocketError(ws: WebSocket): void {
    this.gone(ws);
  }

  private gone(ws: WebSocket): void {
    this.rates.delete(ws);
    this.heard.delete(ws);
    if (!this.state) return;
    const now = Date.now();
    this.advance(now);
    this.commit(now, ws);
  }

  // ---- messages ----

  private handle(id: string, msg: Exclude<ClassicRoomMsg, { t: 'sync' | 'sip' | 'drink' | 'chat' }>, now: number): null | string | typeof live.SAME {
    const state = this.state!;
    const { game } = state;
    if (msg.t === 'join') {
      if (game) return live.sideOf(game, id) ? live.SAME : 'Bu oyunun iki oyuncusu da belli, izleyebilirsin.';
      if (id === state.hostId) return 'Rakibini bekliyorsun. Linki ona gönder.';
      if (state.reserved && state.reserved !== id) return `Bu yer ${nameOf(this.env, state.reserved)} için ayrıldı.`;
      const hostIsWhite = state.color === 'random' ? crypto.getRandomValues(new Uint8Array(1))[0]! < 128 : state.color === 'w';
      this.begin(hostIsWhite ? state.hostId : id, hostIsWhite ? id : state.hostId, now);
      return null;
    }
    if (msg.t === 'close') {
      if (game) return live.SAME;
      if (id !== state.hostId) return 'Bunu yalnız oyunu kuran yapabilir.';
      this.ctx.waitUntil(this.vanish());
      return live.SAME;
    }
    if (msg.t === 'open') {
      if (game || !state.reserved) return live.SAME;
      if (id !== state.hostId) return 'Bunu yalnız oyunu kuran yapabilir.';
      state.reserved = null;
      return null;
    }
    if (!game) return 'Oyun daha başlamadı.';
    const side = live.sideOf(game, id);
    if (!side) return 'Bu oyunda izleyicisin.';
    // A click meant for the game before this one.
    if (msg.game !== state.no) return live.SAME;
    switch (msg.t) {
      case 'move': return live.move(game, side, msg.ply, msg.move, now);
      case 'resign': return live.resign(game, side, now);
      case 'draw': return live.draw(game, side, msg.ply, msg.do, now);
      case 'takeback': return live.takeback(game, side, msg.ply, msg.do, now);
      case 'rematch':
        if (!game.result) return 'Bu oyun daha bitmedi.';
        if (msg.do === 'decline') {
          if (!state.rematch) return live.SAME;
          state.rematch = null;
          return null;
        }
        if (state.rematch === side) return live.SAME;
        if (state.rematch === null) state.rematch = side;
        // Colours change after a real game, not after one that never got going.
        else if (game.result.reason === 'aborted') this.begin(game.w, game.b, now);
        else this.begin(game.b, game.w, now);
        return null;
    }
  }

  // ---- talk ----

  /** While a game runs nobody may help: the players do not get what the others write. */
  private mayHear(id: string, line: ChatLine): boolean {
    const { game } = this.state!;
    return line.scope !== 'watchers' || !game || !!game.result || live.sideOf(game, id) === null;
  }

  private recall(ws: WebSocket, id: string): void {
    this.say(ws, { t: 'chat', lines: this.chat.heardBy((line) => this.mayHear(id, line)), fresh: false });
  }

  private speak(ws: WebSocket, id: string, raw: string, now: number): void {
    const text = tidy(raw);
    if (!text) return;
    if (!this.chat.allow(id, now)) return this.refuse(ws, 'Biraz soluklan, sonra yazarsın.');
    const { game } = this.state!;
    const scope = game && !game.result && live.sideOf(game, id) === null ? 'watchers' : 'all';
    const line = this.chat.add({ at: now, by: id, name: nameOf(this.env, id), seat: null, bot: false, scope, text });
    for (const to of this.sockets()) {
      if (this.mayHear((to.deserializeAttachment() as Tag).id, line)) this.say(to, { t: 'chat', lines: [line], fresh: true });
    }
  }

  // ---- drinks, only for show: nothing here is saved ----

  private sip(id: string, now: number): void {
    const { game } = this.state!;
    const side = game && live.sideOf(game, id);
    if (!side || now - (this.sips.get(id) ?? 0) < SIP_GAP_MS) return;
    this.sips.set(id, now);
    this.sayAll({ t: 'sip', side });
  }

  private pour(id: string, drink: DrinkKind, now: number): void {
    if (this.drinkOf(id) === drink) return;
    for (const ws of this.sockets()) {
      const tag = ws.deserializeAttachment() as Tag;
      if (tag.id === id) ws.serializeAttachment({ ...tag, drink } satisfies Tag);
    }
    this.sayAll({ t: 'state', now, room: this.view() });
  }

  private drinkOf(id: string): DrinkKind {
    return this.sockets().map((ws) => ws.deserializeAttachment() as Tag).find((tag) => tag.id === id)?.drink ?? 'cay';
  }

  private begin(w: string, b: string, now: number): void {
    const state = this.state!;
    const id = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => (x % 36).toString(36)).join('');
    state.game = live.newGame(id, w, b, state.time, now, this.scale);
    state.no++;
    state.rematch = state.saved = null;
    this.chat.clear();
    this.sayAll({ t: 'chat', lines: [], fresh: false });
  }

  private advance(now: number): boolean {
    const game = this.state?.game;
    return !!game && live.advance(game, now, live.FIRST_MOVE_MS * this.scale);
  }

  // ---- after every change ----

  /** Saves, tells everyone here and the lobby, and sets the next alarm. */
  private commit(now: number, leaving?: WebSocket): Promise<void> | null {
    const state = this.state!;
    const { game } = state;
    if (game?.result && game.result.reason !== 'aborted' && !state.saved && !state.unsaved.some((g) => g.id === game.id)) {
      state.unsaved.push(live.record(game, (id) => nameOf(this.env, id)));
    }
    // The game is over: what the watchers wrote is for the players as well now.
    const reveal = !!game?.result && state.shown !== state.no && this.chat.heardBy((line) => line.scope === 'watchers').length > 0;
    if (game?.result) state.shown = state.no;
    const sockets = this.sockets(leaving);
    if (sockets.length) state.emptySince = null;
    else state.emptySince ??= now;
    this.deliver();
    const news = this.tellLobby(leaving);
    this.schedule(now, sockets.length > 0);
    this.ctx.storage.kv.put('state', state);
    this.sayAll({ t: 'state', now, room: this.view(leaving) }, leaving);
    if (reveal) {
      for (const ws of sockets) {
        const { id } = ws.deserializeAttachment() as Tag;
        if (live.sideOf(game!, id)) this.recall(ws, id);
      }
    }
    if (news) this.ctx.waitUntil(news);
    return news;
  }

  /** The archive ignores a game it already has, so trying again is safe. */
  private deliver(): void {
    const next = this.state?.unsaved[0];
    if (!next || this.delivering) return;
    this.delivering = true;
    this.ctx.waitUntil(
      archiveOf(this.env).save(next).then(
        (rating) => {
          this.delivering = false;
          const { state } = this;
          if (!state) return;
          state.unsaved = state.unsaved.filter((g) => g.id !== next.id);
          if (state.game?.id === next.id) state.saved = { id: next.id, rating: rating as RatingChange | null };
          this.commit(Date.now());
        },
        (e: unknown) => {
          this.delivering = false;
          console.error('archive failed, the next alarm tries again', e);
        },
      ),
    );
  }

  private tellLobby(leaving?: WebSocket): Promise<void> | null {
    const state = this.state!;
    const { game } = state;
    const friend = (id: string) => ({ id, name: nameOf(this.env, id) });
    const summary: ClassicSummary & ClassicReserved = {
      code: state.code, status: this.status, time: state.time, color: state.color, host: friend(state.hostId),
      white: game && friend(game.w), black: game && friend(game.b), present: this.present(leaving),
      reserved: this.reserved,
    };
    const news = JSON.stringify(summary);
    if (news === state.told) return null;
    state.told = news;
    return lobbyOf(this.env).updateClassic(state.code, summary).catch((e: unknown) => {
      console.error('lobby update failed', e);
      if (this.state) this.state.told = '';
    });
  }

  // ---- alarms ----

  private get status(): ClassicRoomView['status'] {
    const game = this.state!.game;
    return !game ? 'waiting' : game.result ? 'over' : 'playing';
  }

  private get reserved(): ClassicReserved['reserved'] {
    const { reserved, game } = this.state!;
    return reserved && !game ? { id: reserved, name: nameOf(this.env, reserved) } : null;
  }

  private get keepMs(): number {
    const { status } = this;
    const unlimited = this.state!.time === 'unlimited';
    return KEEP[status === 'waiting' && unlimited ? 'waitingUnlimited' : status] * this.scale;
  }

  private schedule(now: number, someone: boolean): void {
    const state = this.state!;
    const due = [
      state.game && live.dueAt(state.game, live.FIRST_MOVE_MS * this.scale),
      state.emptySince !== null ? state.emptySince + this.keepMs : null,
      state.unsaved.length ? now + RETRY_MS : null,
      someone ? now + LOOK_MS : null,
    ].filter((x) => x !== null);
    const next = Math.max(now, Math.min(...due));
    // An alarm that comes too early only sets the next one, which costs less than moving it after every move.
    if (state.alarmAt !== null && state.alarmAt > now && state.alarmAt <= next) return;
    state.alarmAt = next;
    this.ctx.waitUntil(this.ctx.storage.setAlarm(next));
  }

  override async alarm(): Promise<void> {
    const { state } = this;
    if (!state) return;
    state.alarmAt = null;
    const now = Date.now();
    if (this.advance(now)) {
      // The game is over just now: it has to be recorded, and whoever comes back finds the result for a while.
      if (!this.sockets().length) state.emptySince = now;
      return void this.commit(now);
    }
    for (const ws of this.sockets()) if (now - this.lastHeard(ws) >= SILENT_MS) hangUp(ws, 4408);
    const empty = !this.sockets().length;
    if (empty && state.emptySince !== null && now - state.emptySince >= this.keepMs) {
      if (this.status === 'playing') {
        live.abandon(state.game!, now);
        state.emptySince = now;
      } else if (!state.unsaved.length) return this.vanish();
    }
    this.commit(now);
  }

  private async vanish(): Promise<void> {
    const { code } = this.state!;
    await lobbyOf(this.env).updateClassic(code, null);
    if (this.status === 'playing') {
      // Someone joined at the last moment.
      this.state!.told = '';
      await this.commit(Date.now());
      return;
    }
    this.state = null;
    this.chat.drop();
    for (const ws of this.ctx.getWebSockets()) hangUp(ws, 4404, 'Bu oyun kapandı.');
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  // ---- views ----

  private view(leaving?: WebSocket): ClassicRoomView & ClassicReserved {
    const { game, ...state } = this.state!;
    const present = this.present(leaving);
    const friend = (id: string) => ({ id, name: nameOf(this.env, id), face: this.faces.of(id) });
    const seat = (id: string) => ({ ...friend(id), online: present.includes(id), drink: this.drinkOf(id) });
    return {
      code: state.code, status: this.status, host: friend(state.hostId), time: state.time, color: state.color, reserved: this.reserved, game: state.no,
      white: game && seat(game.w), black: game && seat(game.b),
      fen: game?.fen ?? START_FEN, turn: turnOf(game?.fen ?? START_FEN), moves: game?.moves ?? [],
      clock: game && live.clockOf(game), firstMoveBy: game && live.firstMoveBy(game, live.FIRST_MOVE_MS * this.scale),
      draw: game?.draw ?? null, takeback: game?.takeback ?? null, rematch: state.rematch, result: game?.result ?? null, saved: state.saved,
      watchers: present.filter((id) => (game ? live.sideOf(game, id) === null : id !== state.hostId)).map(friend),
    };
  }

  private sockets(except?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN && ws.deserializeAttachment() !== null);
  }

  private present(leaving?: WebSocket): string[] {
    return [...new Set(this.sockets(leaving).map((ws) => (ws.deserializeAttachment() as Tag).id))].sort();
  }

  private lastHeard(ws: WebSocket): number {
    const pinged = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
    return Math.max(pinged, this.heard.get(ws) ?? 0, (ws.deserializeAttachment() as Tag).at);
  }

  private say(ws: WebSocket, msg: ClassicRoomNews): void {
    send(ws, JSON.stringify(msg));
  }

  private sayAll(msg: ClassicRoomNews, leaving?: WebSocket): void {
    const text = JSON.stringify(msg);
    for (const ws of this.sockets(leaving)) send(ws, text);
  }

  private refuse(ws: WebSocket, error: string): void {
    this.say(ws, { t: 'error', error });
  }
}
