import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nightTable, NIGHT_LIVELY, type ClientMsg, type LobbyServerMsg, type ModeId } from '@shared';
import { lobby, login, Player, Server, sleep } from './harness';

/** Waits are a tenth: a host may be away for 1 s after a game, a chair is kept for 18 s. */
const server = new Server(0.1);
const cookies: Record<string, string> = {};
type News = Extract<LobbyServerMsg, { t: 'lobby' }>;
const isNews = (m: LobbyServerMsg): m is News => m.t === 'lobby';

beforeAll(async () => {
  await server.start();
  for (const id of ['p1', 'p2', 'p3', 'p4']) cookies[id] = await login(id);
});
afterAll(() => server.dispose());

async function news(fits: (n: News) => boolean = () => true): Promise<News> {
  const l = lobby(cookies.p4!);
  try {
    return await l.until((m): m is News => isNews(m) && fits(m), 0, 20_000);
  } finally {
    l.close();
  }
}
const book = (n: News) => Object.fromEntries(n.ledger.map((r) => [r.playerId, { games: r.games, wins: r.wins, teas: r.teas, nights: r.nights }]));

async function enter(id: string, code: string): Promise<Player> {
  const p = new Player(id, code, cookies[id]!);
  await p.when(() => p.room !== null);
  return p;
}
async function open(mode: ModeId, ids: string[], bots: number[], night?: true): Promise<Player[]> {
  const l = lobby(cookies[ids[0]!]!);
  await l.until(isNews);
  l.send({ t: 'create', mode, ...(night ? { night } : {}) });
  const { code } = await l.until((m): m is Extract<LobbyServerMsg, { t: 'created' }> => m.t === 'created');
  l.close();
  const players: Player[] = [];
  for (const id of ids) players.push(await enter(id, code));
  const host = players[0]!;
  const seatCount = ids.length + bots.length;
  host.send({ t: 'config', patch: { seatCount } });
  await host.when(() => host.room!.config.seatCount === seatCount);
  players.forEach((p, i) => i && p.send({ t: 'sit', seat: i }));
  for (const seat of bots) host.send({ t: 'bot', seat, on: true });
  await host.when(() => host.room!.seats.every((s) => s.bot || s.playerId));
  return players;
}
async function begin(host: Player, others: Player[], how: 'start' | 'next' = 'start'): Promise<void> {
  const before = host.room!.gameId;
  host.send({ t: how });
  for (const p of [host, ...others]) await p.when(() => p.room!.status === 'playing' && p.room!.gameId !== before && p.view !== null && p.view.phase !== 'over');
}
async function refused(p: Player, msg: ClientMsg, text: string): Promise<void> {
  const since = p.got.length;
  p.send(msg);
  await p.until((m) => m.t === 'error' && m.error.includes(text), since);
}
async function resign(p: Player): Promise<void> {
  p.act({ type: 'resign' });
  await p.when(() => !p.view!.seats.find((s) => s.playerId === p.id)!.alive);
}

/** Meydan with three seats: the first one is mated after nine moves. Piece and cell; if armies or boards change, look for another one. */
const MATE: [piece: number, to: number][] = [[12, 11], [29, 35], [47, 62], [3, 7], [20, 7], [46, 68], [5, 7], [22, 34], [45, 76]];

// The rules of the bets in detail: tests/bets.test.ts. Here a real game over the wire.
describe('tea bets', () => {
  it('are for those who are mated, not for those who give up, and last over a restart', async () => {
    let [a, b, c] = await open('meydan', ['p1', 'p2', 'p3'], []) as [Player, Player, Player];
    await begin(a, [b, c]);
    const w = await enter('p4', a.code);
    await refused(a, { t: 'bet', on: 1 }, 'Daha oyundasın');
    await refused(w, { t: 'bet', on: 1 }, 'izleyicisin');
    for (const [i, [piece, to]] of MATE.entries()) {
      const p = [a, b, c][i % 3]!;
      await p.when(() => p.view!.turn === i % 3);
      p.act({ type: 'move', piece, to });
      await p.when(() => p.view!.turn !== i % 3);
      expect(p.rejects).toEqual([]);
    }
    await w.when(() => w.room!.offers.length === 1);
    expect(w.events.some((e) => e.e === 'mate' && e.seat === 0)).toBe(true);
    expect(w.room!.offers[0]).toMatchObject({ seat: 0, win: 1 });
    await refused(a, { t: 'bet', on: 0 }, 'artık oyunda değil');
    await refused(a, { t: 'bet', on: 9 }, 'artık oyunda değil');
    // Twice in one breath: only the first one counts.
    const since = a.got.length;
    a.send({ t: 'bet', on: 2 });
    a.send({ t: 'bet', on: 1 });
    await a.until((m) => m.t === 'error' && m.error.includes('artık değişmez'), since);
    await w.when(() => w.room!.bets.length === 1);
    expect(w.room!.bets).toEqual([{ by: 0, on: 2, win: 1, state: 'open' }]);
    expect(w.room!.offers).toEqual([]);

    await server.stop();
    await server.start();
    w.close();
    [a, b, c] = [await enter('p1', a.code), await enter('p2', a.code), await enter('p3', a.code)];
    expect(a.room!.bets).toEqual([{ by: 0, on: 2, win: 1, state: 'open' }]);
    await resign(b);
    await c.when(() => c.room!.status === 'over');
    expect(c.room!.bets.map((x) => x.state)).toEqual(['won']);
    await refused(b, { t: 'bet', on: 2 }, 'oyun yok');
    // The tea of the first one out, taken off again by the bet.
    const n = await news((x) => book(x).p1!.games === 1);
    await sleep(500);
    expect(book(await news())).toMatchObject({ p1: { games: 1, teas: 0 }, p2: { games: 1, teas: 0 }, p3: { games: 1, wins: 1, teas: 0 } });
    expect(n.lastNight).toBeNull();

    a.send({ t: 'again' });
    await a.when(() => a.room!.status === 'waiting');
    expect(a.room!.bets).toEqual([]);
    await begin(a, [b, c]);
    await resign(b);
    await refused(b, { t: 'bet', on: 0 }, 'Pes ettin');
    expect(b.room!.offers).toEqual([]);
    for (const p of [a, b, c]) p.close();
  });
});

describe('a night', () => {
  it('goes through its program, counts the last game twice, and writes one bill', async () => {
    const before = book(await news());
    let [a, b] = await open('zar', ['p1', 'p2'], [2], true) as [Player, Player];
    const drawn = a.room!.night!;
    expect(drawn.program).toHaveLength(3);
    expect(drawn.program[0]).toBe('zar');
    expect(drawn.program.some((x) => NIGHT_LIVELY.includes(x))).toBe(true);
    await refused(b, { t: 'night', program: ['zar', 'esir'] }, 'masayı kuran');
    await refused(a, { t: 'night', program: ['zar', 'zar'] }, 'başka bir modda');
    await refused(a, { t: 'night', program: ['zar', 'caydanlik'] }, 'kazananı yok');
    await refused(a, { t: 'config', patch: { mode: 'barut' } }, 'program belirler');
    await refused(a, { t: 'endNight' }, 'Daha hiç el');
    await refused(a, { t: 'next' }, 'başlat');
    a.send({ t: 'night', program: ['zar', 'esir', 'cokus'] });
    await b.when(() => b.room!.night!.program[2] === 'cokus');
    expect((await news((n) => n.rooms.some((r) => r.code === a.code && r.night !== null))).rooms.find((r) => r.code === a.code)!.night).toEqual({ game: 1, of: 3, over: false });

    // First game: the regular 3 points, the second one out 1.
    await begin(a, [b]);
    await refused(a, { t: 'night', program: ['zar', 'esir'] }, 'başladı');
    await refused(a, { t: 'endNight' }, 'Önce bu el bitsin');
    await refused(a, { t: 'next' }, 'daha bitmedi');
    await resign(a);
    await resign(b);
    await a.when(() => a.room!.status === 'over');
    const regular = `bot-${a.room!.seats[2]!.cast}`;
    expect(nightTable(a.room!.night!).map((r) => [r.who, r.points])).toEqual([[regular, 3], ['p2', 1], ['p1', 0]]);

    // Straight on, with the next mode; then the host is away for a while and somebody else takes over.
    await begin(a, [b], 'next');
    expect(a.room!.config.mode).toBe('esir');
    expect(a.view!.config.mode).toBe('esir');
    await resign(b);
    await resign(a);
    await b.when(() => b.room!.status === 'over');
    a.close();
    await b.when(() => b.room!.hostId === 'p2', 10_000);
    a = await enter('p1', b.code);
    await refused(a, { t: 'next' }, 'masayı kuran');

    // Through the waiting room: another regular, another last game; what has been played stays.
    b.send({ t: 'again' });
    await b.when(() => b.room!.status === 'waiting');
    expect(b.room!.config.mode).toBe('cokus');
    await refused(b, { t: 'night', program: ['zar', 'barut', 'cokus'] }, 'Oynanmış');
    await refused(b, { t: 'night', program: ['zar', 'esir'] }, 'en az bir el');
    await refused(b, { t: 'night', program: null }, 'Gece başladı');
    b.send({ t: 'night', program: ['zar', 'esir', 'meydan'] });
    await b.when(() => b.room!.config.mode === 'meydan');
    await refused(b, { t: 'config', patch: { seatCount: 2 } }, 'en az 3');
    b.send({ t: 'bot', seat: 2, on: true, cast: regular === 'bot-usta' ? 'dayi' : 'usta' });
    await b.when(() => `bot-${b.room!.seats[2]!.cast}` !== regular);
    await begin(b, [a]);
    await resign(a);
    await resign(b);
    await a.when(() => a.room!.status === 'over');
    // Whatever happens to the server now, the bill is written once.
    await server.stop();
    await server.start();
    [a, b] = [await enter('p1', a.code), await enter('p2', a.code)];
    const night = a.room!.night!;
    const second = `bot-${a.room!.seats[2]!.cast}`;
    expect(night.over).toBe(true);
    expect(night.games.map((g) => [g.mode, g.double])).toEqual([['zar', false], ['esir', false], ['meydan', true]]);
    // Both regulars have 6 points; the first one has won twice.
    expect(nightTable(night).map((r) => [r.rank, r.who, r.points, r.played])).toEqual([[1, regular, 6, 2], [2, second, 6, 1], [3, 'p2', 3, 3], [4, 'p1', 1, 3]]);
    expect(night.bill).toEqual({ who: ['p1'], teas: 3 });
    const n = await news((x) => x.lastNight !== null);
    await sleep(3_000);
    const after = book(await news());
    expect(after.p1).toEqual({ ...before.p1!, games: before.p1!.games + 3, teas: before.p1!.teas + 3 });
    expect(after.p2).toEqual({ ...before.p2!, games: before.p2!.games + 3 });
    expect(n.lastNight).toMatchObject({ payers: ['Ada'], teas: 3, games: 3 });
    await refused(b, { t: 'next' }, 'Gece bitti');
    await refused(b, { t: 'endNight' }, 'zaten bitti');

    b.send({ t: 'again' });
    await b.when(() => b.room!.status === 'waiting');
    expect(b.room!.night).toMatchObject({ program: ['zar', 'esir', 'meydan'], games: [], over: false });
    expect(b.room!.night!.id).not.toBe(night.id);
    b.send({ t: 'night', program: null });
    await b.when(() => b.room!.night === null);
    a.close();
    b.close();
  }, 200_000);

  it('can be ended early, waits for empty chairs, and counts nights won', async () => {
    const before = book(await news());
    const [a, b, c] = await open('zar', ['p1', 'p2', 'p3'], [], true) as [Player, Player, Player];
    await begin(a, [b, c]);
    await resign(a);
    await resign(b);
    await a.when(() => a.room!.status === 'over');
    b.close();
    await a.when(() => !a.room!.seats[1]!.online);
    await sleep(19_000);
    await refused(a, { t: 'next' }, 'Boş koltuk');
    expect(a.room!.status).toBe('waiting');
    expect(a.room!.seats[1]!.playerId).toBeNull();
    expect(a.room!.config.mode).toBe(a.room!.night!.program[1]);
    a.send({ t: 'endNight' });
    await c.when(() => c.room!.night!.over);
    expect(c.room!.night!.bill).toEqual({ who: ['p1'], teas: 1 });
    await refused(a, { t: 'start' }, 'Gece bitti');
    const after = book(await news((x) => book(x).p3!.nights === before.p3!.nights + 1));
    expect(after.p1!.teas).toBe(before.p1!.teas + 1);
    expect(after.p3).toEqual({ games: before.p3!.games + 1, wins: before.p3!.wins + 1, teas: before.p3!.teas, nights: before.p3!.nights + 1 });
    a.send({ t: 'again' });
    await a.when(() => a.room!.night!.games.length === 0 && !a.room!.night!.over);
    a.close();
    c.close();
  }, 200_000);
});
