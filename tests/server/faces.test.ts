import { afterAll, beforeAll, expect, it } from 'vitest';
import type { FaceId, LobbyServerMsg, LoginResponse, MeResponse } from '@shared';
import type { ClassicClientMsg, ClassicServerMsg, ClassicTable, GamePage } from '@shared/classic/net';
import { BASE, CODE, lobby, login, NAMES, Peer, Player, post, Server, type LobbyPeer } from './harness';

const server = new Server();
const cookies: Record<string, string> = {};
const peers: { close(): void }[] = [];
beforeAll(async () => {
  await server.start();
  for (const id of ['p1', 'p2', 'p3']) cookies[id] = await login(id);
});
afterAll(async () => {
  for (const p of peers) p.close();
  await server.dispose();
});

type LobbyState = Extract<LobbyServerMsg, { t: 'lobby' }>;
const isLobby = (m: LobbyServerMsg): m is LobbyState => m.t === 'lobby';
async function hall(id: string): Promise<LobbyPeer> {
  const l = lobby(cookies[id]!);
  peers.push(l);
  await l.until(isLobby);
  return l;
}
const get = async <T>(path: string, id = 'p1') => (await (await fetch(`${BASE}${path}`, { headers: { Cookie: cookies[id]! } })).json()) as T;
const wears = (l: LobbyPeer, id: string, face: FaceId | null) =>
  l.until((m) => isLobby(m) && m.players.find((p) => p.id === id)!.face === face && l.got.findLast(isLobby) === m);

it('gives every person a character of their own, everywhere at once and for good', async () => {
  const [a, b] = [await hall('p1'), await hall('p2')];
  expect(a.got.findLast(isLobby)!.players.every((p) => p.face === null)).toBe(true);

  // A game that is running, a waiting room and a classic game, all with p1 in them.
  const make = async () => {
    const since = a.got.length;
    a.send({ t: 'create', mode: 'meydan' });
    return (await a.until((m) => m.t === 'created', since) as Extract<LobbyServerMsg, { t: 'created' }>).code;
  };
  const enter = async (id: string, code: string) => {
    const p = new Player(id, code, cookies[id]!);
    peers.push(p);
    await p.when(() => p.room !== null);
    return p;
  };
  const running = await enter('p1', await make());
  const watcher = await enter('p2', running.code);
  for (const seat of [1, 2, 3]) running.send({ t: 'bot', seat, on: true });
  await running.when(() => running.room!.seats.every((s) => s.bot || s.playerId));
  running.send({ t: 'start' });
  await watcher.when(() => watcher.view !== null);
  const waiting = await enter('p2', await make());
  a.send({ t: 'createClassic', time: 'unlimited', color: 'w' });
  const { code } = await a.until((m) => m.t === 'createdClassic') as Extract<LobbyServerMsg, { t: 'createdClassic' }>;
  const classic = ['p1', 'p2', 'p3'].map((id) => new Peer<ClassicServerMsg, ClassicClientMsg>(`/api/ws/klasik/${code}`, cookies[id]!));
  peers.push(...classic);
  const [white, black, third] = classic as [Peer<ClassicServerMsg, ClassicClientMsg>, Peer<ClassicServerMsg, ClassicClientMsg>, Peer<ClassicServerMsg, ClassicClientMsg>];
  await Promise.all(classic.map((p) => p.until((m) => m.t === 'state')));
  black.send({ t: 'join' });
  await third.until((m) => m.t === 'state' && m.room.status === 'playing');

  a.send({ t: 'face', id: 'korsan' });
  await wears(b, 'p1', 'korsan');
  await watcher.when(() => watcher.room!.seats[0]!.face === 'korsan');
  await third.until((m) => m.t === 'state' && m.room.white?.face === 'korsan' && m.room.host.face === 'korsan');
  expect(watcher.view!.phase).toBe('play');
  expect(watcher.room!.seats[1]).toMatchObject({ bot: true, face: null });
  expect(watcher.room!.spectators).toEqual([{ playerId: 'p2', name: NAMES[1], face: null }]);
  expect(waiting.room!.seats[0]!.face).toBe('korsan');
  expect(b.got.findLast(isLobby)!.classic!.find((g) => g.code === code)).toMatchObject({ host: { face: 'korsan' }, white: { face: 'korsan' }, black: { face: null } });

  // Taken is taken, and one hears whose it is.
  b.send({ t: 'face', id: 'korsan' });
  await b.until((m) => m.t === 'error' && m.error.includes(NAMES[0]!));
  b.send({ t: 'face', id: 'panda' });
  await wears(a, 'p2', 'panda');
  await third.until((m) => m.t === 'state' && m.room.black?.face === 'panda');
  await watcher.when(() => watcher.room!.spectators[0]!.face === 'panda');
  a.send({ t: 'face', id: 'robot' });
  await wears(b, 'p1', 'robot');
  b.send({ t: 'face', id: 'korsan' }); // free again
  await wears(a, 'p2', 'korsan');
  b.send({ t: 'face', id: null });
  await wears(a, 'p2', null);
  for (const junk of ['{"t":"face","id":"kral"}', '{"t":"face"}', '{"t":"face","id":"toString"}']) {
    const since = b.got.length;
    b.ws.send(junk);
    await b.until((m) => m.t === 'error' && m.error.includes('anlaşılmadı'), since);
  }

  // The rack at the door, my own page, and what is written down.
  const names = (await (await post('/api/login', { code: CODE })).json()) as LoginResponse;
  expect(names.players.slice(0, 2).map((p) => p.face)).toEqual(['robot', null]);
  expect((await (await post('/api/login', { code: CODE, playerId: 'p1' })).json()) as MeResponse).toMatchObject({ me: { id: 'p1', face: 'robot' } });
  expect((await get<MeResponse>('/api/me')).me).toEqual({ id: 'p1', name: NAMES[0], face: 'robot' });
  for (const [i, move] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) {
    (i % 2 ? black : white).send({ t: 'move', game: 1, ply: i, move });
    await third.until((m) => m.t === 'state' && m.room.moves.length === i + 1);
  }
  await third.until((m) => m.t === 'state' && m.room.saved !== null);
  const [game] = (await get<GamePage>('/api/klasik/games')).games;
  expect(game).toMatchObject({ white: { id: 'p1', face: 'robot' }, black: { id: 'p2', face: null } });
  a.send({ t: 'face', id: 'baykus' });
  await wears(b, 'p1', 'baykus');
  expect((await get<GamePage>('/api/klasik/games')).games[0]!.white.face).toBe('baykus'); // as of now, not of then
  expect((await get<ClassicTable>('/api/klasik/table')).players.find((p) => p.id === 'p1')!.face).toBe('baykus');

  // A restart changes nothing, and a room nobody was in catches up when somebody comes.
  const { code: table } = running;
  await server.stop();
  await server.start();
  expect((await get<MeResponse>('/api/me')).me.face).toBe('baykus');
  const again = await hall('p1');
  again.send({ t: 'face', id: 'asci' });
  await wears(again, 'p1', 'asci');
  const back = await enter('p2', table);
  await back.when(() => back.room!.seats[0]!.face === 'asci');
}, 240_000);
