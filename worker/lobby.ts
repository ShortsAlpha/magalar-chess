import { DurableObject } from 'cloudflare:workers';
import {
  MODES, type CoopBest, type LedgerRow, type LobbyServerMsg, type ModeId, type RoomSummary,
} from '@shared';
import { hangUp, nameOf, PLAYER_HEADER, roomOf, roster, send, type Env } from './env';

/** No letters that look alike, and none that change under Turkish upper case. */
const LETTERS = 'ABCDEFGHJKLMNPRSTUVYZ';
export const ROOM_CODE = /^[A-HJ-NPR-VYZ]{4}$/;

const MAX_ROOMS = 20;
/** Between two invites from the same person to the same person. */
const INVITE_GAP_MS = 10_000;
const WRONG_CODES = 8;
const WRONG_CODES_MS = 10 * 60_000;
/** Rooms clean up after themselves; this only catches one that could not. */
const ROOM_MAX_AGE_MS = 24 * 60 * 60_000;

export interface GameReport {
  gameId: string;
  humans: string[];
  winners: string[];
  tea: string[];
  coop: { won: boolean; wave: number } | null;
}

/** One instance: who is online, open tables, the ledger, and the count of wrong codes. */
export class Lobby extends DurableObject<Env> {
  private readonly sql = this.ctx.storage.sql;
  /** When someone last invited someone, by "from to". */
  private readonly invitedAt = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS ledger (player TEXT PRIMARY KEY, games INTEGER, wins INTEGER, teas INTEGER);
      CREATE TABLE IF NOT EXISTS reported (game TEXT PRIMARY KEY, at INTEGER);
      CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, summary TEXT, present TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS wrong (address TEXT PRIMARY KEY, n INTEGER, until INTEGER);
    `);
  }

  // ---- called by the worker ----

  /** Counts wrong codes per address. */
  guard(address: string, right: boolean): 'ok' | 'wrong' | 'blocked' {
    const now = Date.now();
    const row = this.sql
      .exec<{ n: number; until: number }>('SELECT n, until FROM wrong WHERE address = ? AND until > ?', address, now)
      .toArray()[0];
    if (row && row.n >= WRONG_CODES) return 'blocked';
    if (right) return 'ok';
    this.sql.exec('DELETE FROM wrong WHERE until <= ?', now);
    this.sql.exec(
      'INSERT INTO wrong VALUES (?, 1, ?) ON CONFLICT (address) DO UPDATE SET n = n + 1',
      address, now + WRONG_CODES_MS,
    );
    return 'wrong';
  }

  online(): string[] {
    const ids = this.ctx.getWebSockets().map((ws) => this.playerOf(ws));
    return [...new Set([...ids, ...this.rooms().flatMap((r) => r.present)])];
  }

  hasRoom(code: string): boolean {
    return this.sql.exec('SELECT 1 FROM rooms WHERE code = ?', code).toArray().length > 0;
  }

  override async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(request.headers.get(PLAYER_HEADER));
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---- called by rooms ----

  /** A room tells what the lobby shows of it; `null` when it closes. */
  updateRoom(code: string, summary: RoomSummary | null, present: string[]): void {
    if (summary) {
      this.sql.exec(
        'INSERT OR REPLACE INTO rooms VALUES (?, ?, ?, ?)',
        code, JSON.stringify(summary), JSON.stringify(present), Date.now(),
      );
    } else this.sql.exec('DELETE FROM rooms WHERE code = ?', code);
    this.broadcast();
  }

  /** Writes a finished game into the ledger. Safe to call again with the same game. */
  report(game: GameReport): void {
    if (this.sql.exec('SELECT 1 FROM reported WHERE game = ?', game.gameId).toArray().length) return;
    this.sql.exec('INSERT INTO reported VALUES (?, ?)', game.gameId, Date.now());
    if (game.humans.length >= 2) {
      for (const id of game.humans) {
        const win = game.winners.includes(id) ? 1 : 0;
        const tea = game.tea.includes(id) ? 1 : 0;
        this.sql.exec(
          `INSERT INTO ledger VALUES (?1, 1, ?2, ?3)
           ON CONFLICT (player) DO UPDATE SET games = games + 1, wins = wins + ?2, teas = teas + ?3`,
          id, win, tea,
        );
      }
    }
    if (game.coop) {
      const { won, wave } = game.coop;
      const best = this.coopBest();
      const better = !best || (won !== best.won ? won : wave > best.wave);
      if (better) {
        const names = game.humans.map((id) => nameOf(this.env, id));
        this.ctx.storage.kv.put<CoopBest>('coopBest', { won, wave, names });
      }
    }
    this.broadcast();
  }

  // ---- sockets ----

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string' || message.length > 500) return this.refuse(ws, 'Bu mesaj anlaşılmadı.');
    let msg: { t?: unknown; mode?: unknown; playerId?: unknown; path?: unknown } | null;
    try {
      msg = JSON.parse(message) as typeof msg;
    } catch {
      msg = null;
    }
    if (msg?.t === 'invite' && typeof msg.playerId === 'string' && typeof msg.path === 'string') {
      return this.invite(ws, msg.playerId, msg.path);
    }
    if (msg?.t !== 'create' || typeof msg.mode !== 'string' || !Object.hasOwn(MODES, msg.mode)) {
      return this.refuse(ws, 'Bu mesaj anlaşılmadı.');
    }
    if (this.rooms().length >= MAX_ROOMS) return this.refuse(ws, 'Çok fazla açık masa var. Birine otur ya da biraz bekle.');
    const code = this.freeCode();
    await roomOf(this.env, code).open(code, this.playerOf(ws), msg.mode as ModeId);
    this.say(ws, { t: 'created', code });
  }

  override webSocketClose(ws: WebSocket): void {
    hangUp(ws, 1000);
    this.broadcast(ws);
  }

  override webSocketError(ws: WebSocket): void {
    this.broadcast(ws);
  }

  private invite(ws: WebSocket, to: string, path: string): void {
    const players = roster(this.env);
    const from = players.find((x) => x.id === this.playerOf(ws));
    const friend = players.find((x) => x.id === to);
    if (!from || !friend || friend === from) return this.refuse(ws, 'Bu isim listede yok.');
    const code = path.match(/^\/masa\/([^/]+)$/)?.[1];
    const room = this.rooms().find((r) => r.summary.code === code);
    if (!room) return this.refuse(ws, 'Böyle bir masa yok.');
    if (!room.present.includes(from.id)) return this.refuse(ws, 'Önce o masaya geç, sonra davet et.');

    const now = Date.now();
    const pair = `${from.id} ${to}`;
    if (now - (this.invitedAt.get(pair) ?? 0) < INVITE_GAP_MS) return this.refuse(ws, `${friend.name} daveti az önce aldı, biraz bekle.`);
    const doors = this.ctx.getWebSockets().filter((x) => x.readyState === WebSocket.OPEN && this.playerOf(x) === to);
    if (!doors.length) {
      const busy = this.online().includes(to);
      return this.refuse(ws, busy ? `${friend.name} şu an başka bir masada, davet ulaşmadı.` : `${friend.name} şu an sitede değil. Ona davet linkini gönder.`);
    }
    this.invitedAt.set(pair, now);
    for (const door of doors) this.say(door, { t: 'invite', from, path, mode: room.summary.mode });
  }

  private refuse(ws: WebSocket, error: string): void {
    this.say(ws, { t: 'error', error });
  }

  private say(ws: WebSocket, msg: LobbyServerMsg): void {
    send(ws, JSON.stringify(msg));
  }

  private playerOf(ws: WebSocket): string {
    return ws.deserializeAttachment() as string;
  }

  private freeCode(): string {
    for (;;) {
      const bytes = crypto.getRandomValues(new Uint8Array(4));
      const code = [...bytes].map((x) => LETTERS[x % LETTERS.length]).join('');
      if (!this.hasRoom(code)) return code;
    }
  }

  private rooms(): { summary: RoomSummary; present: string[] }[] {
    return this.sql
      .exec<{ summary: string; present: string }>(
        'SELECT summary, present FROM rooms WHERE at > ? ORDER BY at DESC', Date.now() - ROOM_MAX_AGE_MS,
      )
      .toArray()
      .map((r) => ({ summary: JSON.parse(r.summary) as RoomSummary, present: JSON.parse(r.present) as string[] }));
  }

  private coopBest(): CoopBest | null {
    return this.ctx.storage.kv.get<CoopBest>('coopBest') ?? null;
  }

  private broadcast(leaving?: WebSocket): void {
    const sockets = this.ctx.getWebSockets().filter((ws) => ws !== leaving && ws.readyState === WebSocket.OPEN);
    if (!sockets.length) return;
    const players = roster(this.env);
    const rooms = this.rooms();
    const here = new Set(sockets.map((ws) => this.playerOf(ws)));
    const rows = new Map(
      this.sql.exec<{ player: string; games: number; wins: number; teas: number }>('SELECT * FROM ledger').toArray()
        .map((r) => [r.player, r]),
    );
    const ledger = players.map(({ id, name }): LedgerRow => {
      const r = rows.get(id);
      return { playerId: id, name, games: r?.games ?? 0, wins: r?.wins ?? 0, teas: r?.teas ?? 0 };
    });
    const shared = {
      players: players.map((x) => {
        const room = rooms.find((r) => r.present.includes(x.id))?.summary.code ?? null;
        return { ...x, online: room !== null || here.has(x.id), room };
      }),
      rooms: rooms.map((r) => r.summary),
      ledger: ledger.sort((a, b) => b.teas - a.teas || b.wins - a.wins || b.games - a.games),
      coopBest: this.coopBest(),
    };
    for (const ws of sockets) {
      const me = players.find((x) => x.id === this.playerOf(ws));
      if (me) this.say(ws, { t: 'lobby', me, ...shared });
      else hangUp(ws, 4401);
    }
  }
}
