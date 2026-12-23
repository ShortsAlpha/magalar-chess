import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LobbyServerMsg } from '@shared';

vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(readonly ctx: unknown, readonly env: unknown) {} } }));
/** What rooms call. Written out, and the file imported by a variable, because the types of the worker do not go with those of Node. */
interface GameReport { gameId: string; humans: string[]; winners: string[]; tea: string[]; coop: null }
interface BetsReport { betsOf: string; teas: Record<string, number> }
interface NightReport { nightId: string; best: string[]; winners: string[]; payers: string[]; teas: number; games: number }
interface LobbyObject { report(x: GameReport): void; reportBets(x: BetsReport): void; reportNight(x: NightReport): void; updateRoom(code: string, summary: null, present: string[]): void }
const file = '../worker/lobby';
const { Lobby } = (await import(file)) as { Lobby: new (ctx: unknown, env: unknown) => LobbyObject };

type News = Extract<LobbyServerMsg, { t: 'lobby' }>;
/** The lobby with a real database behind it and one person looking on. */
function openLobby(db: DatabaseSync, kv: Map<string, unknown>): { lobby: LobbyObject; news: () => News } {
  const heard: string[] = [];
  const socket = { readyState: 1, deserializeAttachment: () => 'p1', send: (x: string) => heard.push(x), close() {} };
  const exec = (sql: string, ...args: SQLInputValue[]) => {
    if (!args.length && /;\s*\S/.test(sql)) return void db.exec(sql);
    const rows = db.prepare(sql).all(...args);
    return { toArray: () => rows };
  };
  const ctx = {
    storage: { sql: { exec }, kv: { get: (k: string) => structuredClone(kv.get(k)), put: (k: string, v: unknown) => void kv.set(k, structuredClone(v)) } },
    getWebSockets: () => [socket], waitUntil() {},
  };
  const env = { PLAYERS: '["Ada","Işıl","Gökçe"]' };
  const lobby = new Lobby(ctx, env);
  return { lobby, news: () => JSON.parse(heard.at(-1)!) as News };
}
const rowsOf = (n: News) => Object.fromEntries(n.ledger.map((r) => [r.playerId, [r.games, r.wins, r.teas, r.nights]]));

const game = (gameId: string, more: Partial<GameReport> = {}): GameReport => ({ gameId, humans: ['p1', 'p2', 'p3'], winners: ['p1'], tea: ['p3'], coop: null, ...more });
const night: NightReport = { nightId: 'n1', best: ['p1'], winners: ['Ada', 'Rasim'], payers: ['p2', 'p3'], teas: 3, games: 3 };

let db: DatabaseSync;
let kv: Map<string, unknown>;
beforeEach(() => {
  vi.stubGlobal('WebSocket', { OPEN: 1 });
  db = new DatabaseSync(':memory:');
  kv = new Map();
});

describe('the notebook', () => {
  it('counts a game and a night once, however often they are delivered', () => {
    let { lobby, news } = openLobby(db, kv);
    for (let i = 0; i < 3; i++) {
      lobby.report(game('g1', { tea: [] }));
      lobby.reportBets({ betsOf: 'g1', teas: { p2: -2, p3: 1 } });
      lobby.reportNight(night);
      // The object starts anew in between.
      ({ lobby, news } = openLobby(db, kv));
    }
    lobby.updateRoom('NOPE', null, []);
    expect(rowsOf(news())).toEqual({ p1: [1, 1, 0, 1], p2: [1, 0, 1, 0], p3: [1, 0, 4, 0] });
    expect(news().lastNight).toMatchObject({ winners: ['Ada', 'Rasim'], payers: ['Işıl', 'Gökçe'], teas: 3, games: 3 });
  });

  it('lets the house owe somebody, and keeps bets and the tea of the game apart', () => {
    const { lobby, news } = openLobby(db, kv);
    lobby.report(game('g1'));
    lobby.reportBets({ betsOf: 'g1', teas: { p2: -3, p3: 1 } });
    expect(rowsOf(news())).toMatchObject({ p2: [1, 0, -3, 0], p3: [1, 0, 2, 0] });
    // Most teas first, those the house owes at the end.
    expect(news().ledger.map((r) => r.playerId)).toEqual(['p3', 'p1', 'p2']);
  });

  it('goes on with the notebook from before the nights, without losing a debt', () => {
    db.exec(`
      CREATE TABLE ledger (player TEXT PRIMARY KEY, games INTEGER, wins INTEGER, teas INTEGER);
      CREATE TABLE reported (game TEXT PRIMARY KEY, at INTEGER);
      CREATE TABLE rooms (code TEXT PRIMARY KEY, summary TEXT, present TEXT, at INTEGER);
      INSERT INTO ledger VALUES ('p1', 12, 5, 3), ('p2', 12, 2, 7);
      INSERT INTO reported VALUES ('old', 1);
    `);
    db.prepare('INSERT INTO rooms VALUES (?, ?, ?, ?)').run('KAHV', JSON.stringify({ code: 'KAHV', mode: 'zar', status: 'playing', hostName: 'Ada', seated: ['Ada'], seatCount: 4 }), '["p1"]', Date.now());
    for (let start = 0; start < 2; start++) {
      const { lobby, news } = openLobby(db, kv);
      // A table from before says nothing about bets.
      lobby.report(game('old'));
      lobby.report(game('g2', { tea: ['p2'] }));
      lobby.updateRoom('NOPE', null, []);
      expect(rowsOf(news())).toEqual({ p1: [13, 6, 3, 0], p2: [13, 2, 8, 0], p3: [1, 0, 0, 0] });
      expect(news().rooms[0]).toMatchObject({ code: 'KAHV', night: null });
      expect(news().lastNight).toBeNull();
    }
    // And that version could go on with it: it writes four values.
    expect(db.prepare('PRAGMA table_info(ledger)').all()).toHaveLength(4);
  });
});

describe('a table that still owes the notebook a result', () => {
  const roomFile = '../worker/room';
  const base = {
    code: 'KAHV', hostId: 'p1', status: 'waiting', seq: 0, emptySince: null, gameId: 'g1',
    config: { mode: 'zar', seatCount: 2, board: 'square', teams: 'ffa', turnMs: 30_000, botPace: 'sakin' },
    seats: [{ playerId: 'p1', bot: false, team: 0 }, { playerId: 'p2', bot: false, team: 1 }], people: [{ id: 'p1', since: 0, offAt: null }],
  };
  async function wake(room: object, asleep = 0) {
    const { Room } = (await import(roomFile)) as { Room: new (ctx: unknown, env: unknown) => { alarm(): Promise<void> } };
    const store = new Map<string, unknown>([['room', structuredClone(room)]]);
    const { lobby, news } = openLobby(db, kv);
    let failing = asleep;
    const reach = <T>(run: () => T) => (failing-- > 0 ? Promise.reject(new Error('asleep')) : Promise.resolve(run()));
    const stub = {
      report: (x: GameReport) => reach(() => lobby.report(x)), reportBets: (x: BetsReport) => reach(() => lobby.reportBets(x)), reportNight: (x: NightReport) => reach(() => lobby.reportNight(x)),
      updateRoom: async () => {}, faces: async () => ({}),
    };
    const ctx = {
      storage: {
        kv: { get: (k: string) => structuredClone(store.get(k)), put: (k: string, v: unknown) => void store.set(k, structuredClone(v)), delete: (k: string) => store.delete(k) },
        setAlarm: async () => {},
      },
      getWebSockets: () => [], waitUntil: (x: Promise<unknown>) => void x.catch(() => {}),
    };
    const env = { PLAYERS: '["Ada","Işıl","Gökçe"]', LOBBY: { idFromName: () => 0, get: () => stub } };
    return { start: () => new Room(ctx, env), saved: () => store.get('room') as { reports: unknown[]; report?: unknown; bets: unknown[] }, look: () => { lobby.updateRoom('NOPE', null, []); return rowsOf(news()); } };
  }

  it('goes on with the program when its last game cannot be read any more', async () => {
    const played = { gameId: 'g1', mode: 'zar', double: false, rows: [] };
    const t = await wake({ ...base, status: 'over', reports: [], night: { id: 'n', program: ['zar', 'esir'], games: [played], people: {}, over: false, bill: null } });
    await t.start().alarm();
    expect(t.saved()).toMatchObject({ config: { mode: 'esir' }, status: 'waiting' });
  });

  it('hands over the one it kept before the update', async () => {
    const t = await wake({ ...base, report: game('g1') });
    await t.start().alarm();
    await t.start().alarm();
    expect(t.look()).toMatchObject({ p1: [1, 1, 0, 0], p3: [1, 0, 1, 0] });
    expect(t.saved().reports).toEqual([]);
    expect(t.saved().report).toBeNull();
  });

  it('keeps the last game and the night until the lobby answers, over a restart', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = await wake({ ...base, reports: [game('g1', { tea: [] }), { betsOf: 'g1', teas: { p2: 1 } }, night] }, 4);
    const room = t.start();
    await room.alarm();
    await new Promise((done) => setTimeout(done));
    expect(t.look()).toMatchObject({ p1: [0, 0, 0, 0] });
    expect(t.saved().reports).toHaveLength(3);
    // Where the version before the nights would look for it.
    expect(t.saved().report).toEqual(game('g1', { tea: [] }));
    await room.alarm(); // the game fails once more, the others get through
    await new Promise((done) => setTimeout(done));
    expect(t.saved().reports).toHaveLength(1);
    await t.start().alarm();
    await new Promise((done) => setTimeout(done));
    expect(t.look()).toEqual({ p1: [1, 1, 0, 1], p2: [1, 0, 4, 0], p3: [1, 0, 3, 0] });
    expect(t.saved().reports).toEqual([]);
  });
});
