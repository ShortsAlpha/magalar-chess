import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { vi } from 'vitest';
import { applyAction, inflateView, type ClientMsg, type GameEvent, type GameState, type GameView, type LobbyServerMsg, type ModeId, type RoomView, type Seat, type ServerMsg } from '@shared';

/**
 * A table and the lobby in one process: the real classes of the worker over SQLite, with a clock that stands still until
 * `pass`. The test file has to replace `cloudflare:workers` (vi.mock) and to call `vi.useFakeTimers()`.
 */
export type News = Extract<LobbyServerMsg, { t: 'lobby' }>;
/** What of the two classes is used here. Written out, because the types of the worker do not go with those of Node. */
interface RoomObject {
  open(code: string, host: string, mode: ModeId): void;
  fetch(request: unknown): Promise<unknown>;
  webSocketMessage(ws: Socket, text: string): void;
  webSocketClose(ws: Socket): void;
  alarm(): Promise<void>;
  publish(events: GameEvent[], now: number): void;
  game: GameState | null;
}
type LobbyObject = Record<'report' | 'reportBets' | 'reportNight' | 'updateRoom' | 'faces', (...args: unknown[]) => unknown>;
type Class<T> = new (ctx: unknown, env: unknown) => T;
const files = ['../worker/room', '../worker/lobby'];

class Socket {
  readyState = 1;
  readonly got: ServerMsg[] = [];
  private kept: unknown = null;
  constructor(readonly hear?: (text: string) => void) {}
  send(text: string): void { this.got.push(JSON.parse(text) as ServerMsg); this.hear?.(text); }
  close(): void { this.readyState = 3; }
  serializeAttachment(x: unknown): void { this.kept = x; }
  deserializeAttachment(): unknown { return this.kept; }
}
export const settled = async (): Promise<void> => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

export class Table {
  /** Whether the lobby answers. */
  reachable = true;
  private readonly db = new DatabaseSync(':memory:');
  private readonly lobbyKv = new Map<string, unknown>();
  private readonly store = new Map<string, unknown>();
  private readonly sockets = new Map<string, Socket>();
  private readonly onlooker = new Socket();
  private alarmAt: number | null = null;
  private lobby!: LobbyObject;
  private room!: RoomObject;
  private classes!: { Room: Class<RoomObject>; Lobby: Class<LobbyObject> };

  /** p1 hosts, `people` sit down one after the other, regulars take the rest of the chairs. */
  static async open(mode: ModeId, people: number, seats: number): Promise<Table> {
    const t = new Table();
    const [room, lobby] = await Promise.all(files.map((file) => import(file)));
    t.classes = { Room: room.Room, Lobby: lobby.Lobby };
    vi.stubGlobal('WebSocket', { OPEN: 1 });
    vi.stubGlobal('Response', class {});
    t.onlooker.serializeAttachment('p1');
    t.lobby = new t.classes.Lobby({
      storage: { sql: { exec: (sql: string, ...args: SQLInputValue[]) => t.sql(sql, args) }, kv: kvOf(t.lobbyKv) },
      getWebSockets: () => [t.onlooker], waitUntil() {},
    }, t.env);
    t.restart();
    t.room.open('KAHV', 'p1', mode);
    for (let i = 1; i <= people; i++) await t.join(`p${i}`);
    await t.say('p1', { t: 'config', patch: { seatCount: seats } });
    for (let i = 2; i <= people; i++) await t.say(`p${i}`, { t: 'sit', seat: i - 1 });
    for (let seat = people; seat < seats; seat++) await t.say('p1', { t: 'bot', seat, on: true });
    return t;
  }

  private sql(sql: string, args: SQLInputValue[]) {
    if (!args.length && /;\s*\S/.test(sql)) return void this.db.exec(sql);
    const rows = this.db.prepare(sql).all(...args);
    return { toArray: () => rows };
  }
  private get env() {
    const call = (name: keyof LobbyObject) => async (...args: unknown[]) => {
      if (!this.reachable && name !== 'faces') throw new Error('the lobby does not answer');
      return structuredClone(this.lobby[name](...structuredClone(args)));
    };
    const stub = { report: call('report'), reportBets: call('reportBets'), reportNight: call('reportNight'), updateRoom: call('updateRoom'), faces: call('faces') };
    return { PLAYERS: '["Ada","Işıl","Gökçe","Şule","Ömer","Çağrı"]', LOBBY: { idFromName: () => 0, get: () => stub } };
  }

  /** The object goes away and comes back from what it has saved, without its connections; `change` works on the saved room. */
  restart(change?: (room: Record<string, unknown>) => void): void {
    vi.clearAllTimers();
    if (change) change(this.store.get('room') as Record<string, unknown>);
    this.sockets.clear();
    const ctx = {
      storage: { kv: kvOf(this.store), setAlarm: async (at: number) => { this.alarmAt = at; }, deleteAll: async () => this.store.clear() },
      getWebSockets: () => [...this.sockets.values()].filter((x) => x.readyState === 1),
      acceptWebSocket: () => {}, waitUntil: (x?: Promise<unknown>) => void x?.catch(() => {}),
    };
    this.room = new this.classes.Room(ctx, this.env);
  }

  async join(id: string): Promise<void> {
    const socket = new Socket();
    vi.stubGlobal('WebSocketPair', class { 0 = {}; 1 = socket; });
    socket.serializeAttachment(id);
    this.sockets.set(id, socket);
    await this.room.fetch({ headers: { get: () => id } });
    await settled();
  }
  async leave(id: string): Promise<void> {
    const socket = this.sockets.get(id)!;
    this.sockets.delete(id);
    this.room.webSocketClose(socket);
    await settled();
  }
  /** What the server refused, if it did. */
  async say(id: string, msg: ClientMsg): Promise<string | null> {
    const socket = this.sockets.get(id)!;
    const before = socket.got.length;
    this.room.webSocketMessage(socket, JSON.stringify(msg));
    await settled();
    const no = socket.got.slice(before).find((m) => m.t === 'error' || m.t === 'reject');
    return no && 'error' in no ? no.error : null;
  }
  resign(id: string): Promise<string | null> {
    return this.say(id, { t: 'act', id: 1, action: { type: 'resign' } });
  }
  /** These go out in one step without having given up, as by mate. */
  async mate(...seats: Seat[]): Promise<void> {
    const events: GameEvent[] = [];
    for (const seat of seats) {
      const done = applyAction(this.room.game!, seat, { type: 'resign' }, Date.now());
      if (!done.ok) throw new Error(done.error);
      events.push(...done.events);
    }
    this.room.publish(events, Date.now());
    await settled();
  }
  /** Time goes by; everybody who is here pings, as the site does. */
  async pass(ms: number): Promise<void> {
    for (const end = Date.now() + ms; Date.now() < end;) {
      await vi.advanceTimersByTimeAsync(Math.min(5_000, end - Date.now()));
      if (this.alarmAt !== null && this.alarmAt <= Date.now()) {
        this.alarmAt = null;
        await this.room.alarm();
      }
      for (const id of [...this.sockets.keys()]) await this.say(id, { t: 'ping', c: 1 });
    }
  }

  get view(): RoomView {
    const all = [...this.sockets.values()].flatMap((x) => x.got.flatMap((m) => (m.t === 'room' ? [m.room] : [])).slice(-1));
    return all[0]!;
  }
  get game(): GameView {
    const [socket] = this.sockets.values();
    return inflateView(socket!.got.findLast((m) => m.t === 'game')!.view);
  }
  get news(): News {
    this.lobby.updateRoom('NOPE', null, []);
    return this.onlooker.got.at(-1) as unknown as News;
  }
  /** Teas owed, by player. */
  get teas(): Record<string, number> {
    return Object.fromEntries(this.news.ledger.map((r) => [r.playerId, r.teas]));
  }
}
const kvOf = (map: Map<string, unknown>) => ({
  get: (k: string) => structuredClone(map.get(k)), put: (k: string, v: unknown) => void map.set(k, structuredClone(v)), delete: (k: string) => map.delete(k),
});
