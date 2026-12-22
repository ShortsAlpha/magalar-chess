import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LobbyServerMsg, ModeId } from '@shared';
import { lobby, login, Player, Server, sleep } from './harness';

/** Everything a table waits for takes a twentieth: 3 min become 9 s, 10 min 30 s, 30 s 1.5 s. */
const server = new Server(0.05);
let cookies: Record<string, string> = {};
type LobbyState = Extract<LobbyServerMsg, { t: 'lobby' }>;
const isLobby = (m: LobbyServerMsg): m is LobbyState => m.t === 'lobby';

beforeAll(async () => {
  await server.start();
  cookies = { p1: await login('p1'), p2: await login('p2'), p3: await login('p3') };
});
afterAll(() => server.dispose());

const enter = async (id: string, code: string) => {
  const p = new Player(id, code, cookies[id]!);
  await p.when(() => p.room !== null);
  return p;
};
async function newRoom(mode: ModeId): Promise<string> {
  const l = lobby(cookies.p1!);
  await l.until(isLobby);
  l.send({ t: 'create', mode });
  const { code } = await l.until((m): m is Extract<LobbyServerMsg, { t: 'created' }> => m.t === 'created');
  l.close();
  return code;
}
async function start(host: Player, seatCount: number, bots: number[]): Promise<void> {
  host.send({ t: 'config', patch: { seatCount } });
  await host.when(() => host.room!.config.seatCount === seatCount);
  for (const seat of bots) host.send({ t: 'bot', seat, on: true });
  await host.when(() => host.room!.seats.every((s) => s.bot || s.playerId));
  host.send({ t: 'start' });
  await host.when(() => host.view !== null);
}

it('passes the host role on and frees the seat after the longer wait before a game', async () => {
  const code = await newRoom('meydan');
  const [a, b] = [await enter('p1', code), await enter('p2', code)];
  a.close();
  await b.when(() => !b.room!.seats[0]!.online);
  await sleep(5_000); // the wait during a game (0.5 s and 1.5 s here) is long over
  expect(b.room!.hostId).toBe('p1');
  expect(b.room!.seats[0]!.playerId).toBe('p1');
  await b.when(() => b.room!.hostId === 'p2' && b.room!.seats[0]!.playerId === null, 10_000);
  b.close();
});

it('lets a human end the game once only bots are left', async () => {
  const code = await newRoom('simsek');
  const [a, b] = [await enter('p1', code), await enter('p2', code)];
  await start(a, 4, [1, 2, 3]);
  await b.when(() => b.view !== null);
  b.send({ t: 'finish' });
  await b.until((m) => m.t === 'error' && m.error.includes('izleyici'));
  a.send({ t: 'finish' });
  await a.until((m) => m.t === 'error' && m.error.includes('hâlâ biri var'));
  a.act({ type: 'resign' });
  await a.when(() => !a.view!.seats[0]!.alive);
  a.send({ t: 'finish' });
  await b.when(() => b.view!.phase === 'over' && b.room!.status === 'over', 5_000);
  expect(b.view!.result).toMatchObject({ reason: 'points', tea: [] });
  a.close();
  b.close();
});

it('treats a silent phone as away in a realtime game, and a silent human as absent', async () => {
  const code = await newRoom('taht');
  const [a, b] = [await enter('p1', code), await enter('p2', code)];
  b.send({ t: 'sit', seat: 1 });
  await a.when(() => a.room!.seats[1]!.playerId === 'p2');
  await start(a, 2, []);
  await b.when(() => b.view !== null);
  // b pings but does nothing; a says nothing at all, with its socket still open.
  const pings = setInterval(() => b.send({ t: 'ping', c: 1 }), 5_000);
  const from = Date.now();
  try {
    await b.when(() => !b.room!.seats[0]!.online, 25_000);
    expect(Date.now() - from).toBeGreaterThan(13_000);
    await b.when(() => b.view!.seats[0]!.auto, 10_000);
    expect(b.view!.seats[1]!.auto).toBe(false);
    a.send({ t: 'ping', c: 1 });
    await b.when(() => b.room!.seats[0]!.online);
    expect(b.view!.seats[0]!.auto).toBe(true); // only a move takes the seat back
    a.act({ type: 'ready' });
    await b.when(() => !b.view!.seats[0]!.auto);
    await b.when(() => b.view!.seats[1]!.auto, 50_000);
    expect(Date.now() - from).toBeGreaterThan(43_000);
    b.act({ type: 'ready' });
    await b.when(() => !b.view!.seats[1]!.auto);
  } finally {
    clearInterval(pings);
  }
  a.close();
  b.close();
}, 120_000);

it('clears tables away after a restart although nobody comes back', async () => {
  const [waiting, running] = [await newRoom('meydan'), await newRoom('taht')];
  await enter('p1', waiting);
  await start(await enter('p1', running), 2, [1]);
  await sleep(1_000);
  await server.stop(); // with the connections still open
  await server.start();
  const watcher = lobby(cookies.p3!);
  const { rooms } = await watcher.until(isLobby);
  expect(rooms.map((r) => r.code)).toEqual(expect.arrayContaining([waiting, running]));
  await watcher.until((m) => isLobby(m) && !m.rooms.some((r) => r.code === waiting || r.code === running), 0, 170_000);
  watcher.close();
}, 260_000);
