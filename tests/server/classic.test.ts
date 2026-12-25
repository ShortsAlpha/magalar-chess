import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ClassicReserved, LobbyServerMsg } from '@shared';
import {
  clockLeft, MAX_REVIEW, PING,
  type ClassicClientMsg, type ClassicRoomView, type ClassicServerMsg, type ClassicTable, type ColorWish, type GameDetail, type GamePage,
  type ReportResponse, type SaveResponse, type TimeId,
} from '@shared/classic/net';
import { parsePgn } from '@shared/classic/rules';
import { REVIEW_VERSION, START_FEN, type Color, type Review } from '@shared/classic/types';
import { BASE, lobby, login, NAMES, open, Peer, Server, sleep } from './harness';

/** Everything takes a tenth: 6 s for a first move, a minute for an empty room and for a 10-minute clock, 6 minutes for an hour. */
const server = new Server(0.1);
const cookies: Record<string, string> = {};
const peers: { close(): void }[] = [];

beforeAll(async () => {
  await server.start();
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) cookies[id] = await login(id);
});
afterAll(async () => {
  for (const p of peers) p.close();
  await server.dispose();
});

class Seat extends Peer<ClassicServerMsg, ClassicClientMsg> {
  /** Server time minus ours, roughly. */
  private offset = 0;
  constructor(readonly id: string, readonly code: string) {
    super(`/api/ws/klasik/${code}`, cookies[id]!);
    this.onMessage = (m) => m.t === 'state' && (this.offset = m.now - Date.now());
    peers.push(this);
  }
  get room(): ClassicRoomView {
    const state = this.got.findLast((m) => m.t === 'state');
    if (state?.t !== 'state') throw new Error('no state yet');
    return state.room;
  }
  async when(fits: (r: ClassicRoomView) => boolean, ms?: number): Promise<ClassicRoomView> {
    await this.until((m) => m.t === 'state' && fits(this.room), 0, ms);
    return this.room;
  }
  left(side: Color): number {
    return clockLeft(this.room.clock!, side, Date.now() + this.offset);
  }
  get at(): { game: number; ply: number } {
    return { game: this.room.game, ply: this.room.moves.length };
  }
  /** Sends something that has to be refused, and waits for the reason. */
  async refused(msg: ClassicClientMsg, text: string): Promise<void> {
    const since = this.got.length;
    this.send(msg);
    await this.until((m) => m.t === 'error' && m.error.includes(text), since);
  }
}

async function create(host: string, time: TimeId, color: ColorWish = 'w', friend?: string): Promise<string> {
  const l = lobby(cookies[host]!);
  l.ws.onopen = () => l.send({ t: 'createClassic', time, color, ...(friend ? { friend } : {}) });
  const made = await l.until((m) => m.t === 'createdClassic');
  l.close();
  return (made as Extract<LobbyServerMsg, { t: 'createdClassic' }>).code;
}
/** The first player has white. */
async function pair(a: string, b: string, time: TimeId): Promise<[Seat, Seat]> {
  const code = await create(a, time);
  const [white, black] = [new Seat(a, code), new Seat(b, code)];
  await Promise.all([white.when(() => true), black.when(() => true)]);
  black.send({ t: 'join' });
  await Promise.all([white.when((r) => r.status === 'playing'), black.when((r) => r.status === 'playing')]);
  return [white, black];
}
async function play(white: Seat, black: Seat, moves: string): Promise<void> {
  for (const move of moves.split(' ')) {
    const { game, ply } = white.at;
    (white.room.turn === 'w' ? white : black).send({ t: 'move', game, ply, move });
    await Promise.all([white, black].map((p) => p.when((r) => r.moves.length === ply + 1)));
  }
}
async function api<T>(method: string, path: string, who: string | null, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: T }> {
  const res = await fetch(`${BASE}/api/klasik/${path}`, {
    method, headers: { Origin: BASE, ...(who ? { Cookie: cookies[who]! } : {}), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  return { status: res.status, body: (await res.json()) as T };
}

const FOOL = 'f2f3 e7e5 g2g4 d8h4';
/** Leaves black with a bare king and white to move. */
const BARE = 'g1h3 h7h5 h3g1 c7c6 d2d4 d7d5 d1d2 c8h3 g1h3 g8h6 d2h6 f7f6 h6h8 a7a5 h8f8 e8d7 f8d8 d7e6 d8b8 a8a6 b8b7 a5a4 b7a6 f6f5 a6a4 g7g5 '
  + 'c1g5 f5f4 h3f4 e6d6 f4d5 e7e6 a4c6 d6c6 d5f6 e6e5 f6h5 e5e4 g5f6 c6b6 f6e7 e4e3 f2e3 b6a5';

it('plays to mate, saves once, rates both and swaps colours for the rematch', async () => {
  const [white, black] = await pair('p5', 'p6', '60+0');
  expect(white.room).toMatchObject({ game: 1, white: { id: 'p5', name: NAMES[4], online: true }, black: { id: 'p6' }, clock: { running: null, w: 360_000 } });
  await black.refused({ t: 'move', game: 1, ply: 0, move: 'e7e5' }, 'Sıra sende değil');
  await white.refused({ t: 'move', game: 1, ply: 0, move: 'e2e5' }, 'kurallara uymuyor');
  await white.refused({ t: 'move', game: 1, ply: 3, move: 'e2e4' }, 'değişti');
  white.send({ t: 'move', game: 1, ply: 0, move: 'f2f3' });
  white.send({ t: 'move', game: 1, ply: 0, move: 'f2f3' });
  await black.when((r) => r.moves.length === 1);
  await play(white, black, 'e7e5');
  expect(white.room.clock!.running).toBe('w');
  await play(white, black, 'g2g4 d8h4');
  expect(white.room.result).toEqual({ result: '0-1', reason: 'mate' });
  const { saved } = await white.when((r) => r.saved !== null);
  expect(saved!.rating).toEqual({ w: [1200, 1176], b: [1200, 1224] });
  expect(white.got.some((m) => m.t === 'error' && !/Sıra|kurallara|değişti/.test(m.error))).toBe(false);

  const kept = await api<GameDetail>('GET', `games/${saved!.id}`, 'p1');
  expect(kept.body).toMatchObject({ mine: false, review: null, game: { source: 'friend', reason: 'mate', result: '0-1', white: { id: 'p5', rating: 1200 } } });
  const read = parsePgn(kept.body.game.pgn);
  expect(read.ok && read.game.moves.map((m) => m.uci).join(' ')).toBe(FOOL);

  // Nothing said about the old game does anything now, however often.
  black.send({ t: 'resign', game: 1 });
  white.send({ t: 'rematch', game: 1, do: 'offer' });
  white.send({ t: 'rematch', game: 1, do: 'offer' });
  await black.when((r) => r.rematch === 'w');
  black.send({ t: 'rematch', game: 1, do: 'offer' });
  black.send({ t: 'rematch', game: 1, do: 'offer' });
  black.send({ t: 'resign', game: 1 });
  await Promise.all([white, black].map((p) => p.when((r) => r.game === 2)));
  black.send({ t: 'sync', c: 7 });
  await black.until((m) => m.t === 'synced' && m.c === 7);
  expect(black.room).toMatchObject({ game: 2, status: 'playing', white: { id: 'p6' }, black: { id: 'p5' }, moves: [], result: null, saved: null, rematch: null });

  await play(black, white, FOOL);
  const second = await black.when((r) => r.saved !== null);
  // Expected score of the higher rated was a little above a half.
  expect(second.saved!.rating).toEqual({ w: [1224, 1197], b: [1176, 1203] });
  const { body: table } = await api<ClassicTable>('GET', 'table', 'p1');
  expect(table.players.find((p) => p.id === 'p5')).toEqual({ id: 'p5', name: NAMES[4], face: null, elo: 1203, games: 2, wins: 1, draws: 0, losses: 1, results: 2, grade: null });
  expect(table.duels).toEqual([{ a: 'p5', b: 'p6', aWins: 1, bWins: 1, draws: 0 }]);
  const { body: page } = await api<GamePage>('GET', 'games?player=p5&opponent=p6', 'p1');
  expect(page.games.map((g) => [g.id, g.plies])).toEqual([[second.saved!.id, 4], [saved!.id, 4]]);
});

describe('all at once', () => {
  it.concurrent('the flag falls by itself, to the moment, with nobody asking', { timeout: 120_000 }, async () => {
    const [white, black] = await pair('p1', 'p2', '10+0');
    await play(white, black, 'e2e4 e7e5');
    const due = white.room.clock!.at + white.room.clock!.w;
    await sleep(20_000);
    // The one whose clock runs closes the page; that does not help.
    white.close();
    await black.when((r) => !r.white!.online);
    const over = await black.until((m) => m.t === 'state' && m.room.status === 'over', 0, 90_000);
    if (over.t !== 'state') throw new Error('unreachable');
    expect(over.room).toMatchObject({ result: { result: '0-1', reason: 'time' }, clock: { w: 0, running: null } });
    const first = black.got.find((m) => m.t === 'state' && m.room.status === 'over');
    expect(first!.t === 'state' && first!.now - due).toBeGreaterThanOrEqual(0);
    expect(first!.t === 'state' && first!.now - due).toBeLessThan(1_500);
  });

  it.concurrent('a flag that falls long after everyone has left still counts', { timeout: 240_000 }, async () => {
    // Two minutes on the clock, and an empty room is cleared away after one.
    const [white, black] = await pair('p1', 'p4', '20+0');
    await play(white, black, 'e2e4 e7e5');
    white.close();
    black.close();
    const kept = async () => (await api<GamePage>('GET', 'games?player=p1&opponent=p4', 'p1')).body.games.filter((g) => g.timeControl?.base === 1_200);
    for (let i = 0; i < 160 && !(await kept()).length; i++) await sleep(1_000);
    const games = await kept();
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ result: '0-1', reason: 'time', plies: 2 });
    // It was rated, and whoever comes back finds the result.
    expect(games[0]!.white.rating).toBeGreaterThan(0);
    const back = new Seat('p1', white.code);
    const { result, saved } = await back.when((r) => r.saved !== null);
    expect([result, saved!.id]).toEqual([{ result: '0-1', reason: 'time' }, games[0]!.id]);
    const { w } = saved!.rating!;
    expect(w[1]).toBeLessThan(w[0]);
  });

  it.concurrent('a seat kept for a friend is theirs until the host opens it', async () => {
    const [mine, friend, other] = [lobby(cookies.p3!), lobby(cookies.p4!), lobby(cookies.p2!)];
    peers.push(mine, friend, other);
    const code = await create('p3', '30+0', 'w', 'p4');
    const sees = (l: typeof mine) => l.until((m) => m.t === 'lobby' && !!m.classic?.some((g) => g.code === code));
    const shown = await sees(friend);
    expect(shown.t === 'lobby' && shown.classic!.find((g) => g.code === code)!.reserved).toEqual({ id: 'p4', name: NAMES[3], face: null });
    await sees(mine);
    // The same wish again finds the same game; without the friend it is another one.
    expect(await create('p3', '30+0', 'w', 'p4')).toBe(code);
    const hers = new Seat('p3', code);
    expect(await hers.when(() => true)).toMatchObject({ status: 'waiting', reserved: { id: 'p4' } });
    const stranger = new Seat('p2', code);
    await stranger.when(() => true);
    await stranger.refused({ t: 'join' }, `${NAMES[3]} için ayrıldı`);
    stranger.ws.send('{"t":"open"}');
    await stranger.until((m) => m.t === 'error' && m.error.includes('oyunu kuran'));
    await mine.until((m) => m.t === 'lobby' && !!m.classic?.some((g) => g.code === code && g.present.includes('p3')));
    mine.send({ t: 'invite', playerId: 'p2', path: `/klasik/oyun/${code}` });
    await mine.until((m) => m.t === 'error' && m.error.includes('herkese aç'));
    expect(other.got.some((m) => m.t === 'lobby' && m.classic!.some((g) => g.code === code))).toBe(false);

    hers.ws.send('{"t":"open"}');
    expect(await stranger.when((r) => !(r as ClassicReserved).reserved)).toMatchObject({ status: 'waiting' });
    await sees(other);
    stranger.send({ t: 'join' });
    expect(await hers.when((r) => r.status === 'playing')).toMatchObject({ white: { id: 'p3' }, black: { id: 'p2' }, reserved: null });

    // The friend it is kept for just sits down.
    const second = await create('p3', '30+0', 'b', 'p4');
    const guest = new Seat('p4', second);
    await guest.when(() => true);
    guest.send({ t: 'join' });
    expect(await guest.when((r) => r.status === 'playing')).toMatchObject({ white: { id: 'p4' } });
    mine.ws.send('{"t":"createClassic","time":"5+0","color":"w","friend":"p9"}');
    await mine.until((m) => m.t === 'error' && m.error.includes('listede yok'));
  });

  it.concurrent('a flag against a bare king is a draw', { timeout: 150_000 }, async () => {
    const [white, black] = await pair('p3', 'p4', '10+0');
    await play(white, black, BARE);
    expect((await black.when((r) => r.status === 'over', 90_000)).result).toEqual({ result: '1/2-1/2', reason: 'timeMaterial' });
    expect((await black.when((r) => r.saved !== null)).saved!.rating).not.toBeNull();
  });

  it.concurrent('reconnecting finds the clock where it should be', async () => {
    const [white, black] = await pair('p1', 'p3', '60+0');
    await play(white, black, 'e2e4 e7e5');
    white.close();
    await sleep(3_000);
    const back = new Seat('p1', white.code);
    await back.when((r) => r.white!.online);
    expect(back.left('w')).toBeLessThan(357_100);
    expect(back.left('w')).toBeGreaterThan(340_000);
    expect(back.left('b')).toBe(360_000);
    await play(back, black, 'g1f3');
    expect(back.room.moves[2]!.left).toBeLessThan(357_100);
  });

  it.concurrent('a game without a first move is called off and not kept', async () => {
    const [white, black] = await pair('p4', 'p2', '10+0');
    expect(white.room.firstMoveBy).not.toBeNull();
    const over = await black.when((r) => r.status === 'over', 20_000);
    expect(over).toMatchObject({ result: { result: '*', reason: 'aborted' }, saved: null });
    await sleep(500);
    expect((await api<GamePage>('GET', 'games?player=p4&opponent=p2', 'p1')).body.games).toEqual([]);
    // The rematch keeps the colours.
    white.send({ t: 'rematch', game: 1, do: 'offer' });
    black.send({ t: 'rematch', game: 1, do: 'offer' });
    expect(await black.when((r) => r.game === 2)).toMatchObject({ white: { id: 'p4' }, status: 'playing' });
  });

  it.concurrent('draw offers and takebacks need the other side', async () => {
    const [white, black] = await pair('p2', 'p1', '60+0');
    await play(white, black, 'e2e4 e7e5 g1f3');
    white.send({ t: 'takeback', ...white.at, do: 'offer' });
    expect((await black.when((r) => r.takeback !== null)).takeback).toEqual({ by: 'w', to: 2 });
    await sleep(1_500);
    black.send({ t: 'takeback', ...black.at, do: 'accept' });
    black.send({ t: 'takeback', ...black.at, do: 'accept' });
    await white.when((r) => r.moves.length === 2);
    expect(white.room).toMatchObject({ takeback: null, turn: 'w', clock: { w: 360_000, b: 360_000, running: 'w' } });
    await play(white, black, 'f1c4');

    black.send({ t: 'draw', ...black.at, do: 'offer' });
    await white.when((r) => r.draw === 'b');
    white.send({ t: 'draw', ...white.at, do: 'decline' });
    await black.when((r) => r.draw === null);
    await black.refused({ t: 'draw', ...black.at, do: 'offer' }, 'Az önce sordun');
    await play(white, black, 'b8c6');
    white.send({ t: 'draw', ...white.at, do: 'offer' });
    await black.when((r) => r.draw === 'w');
    black.send({ t: 'draw', ...black.at, do: 'accept' });
    black.send({ t: 'draw', ...black.at, do: 'accept' });
    const over = await white.when((r) => r.saved !== null);
    expect(over.result).toEqual({ result: '1/2-1/2', reason: 'agreement' });
    expect(over.saved!.rating).not.toBeNull();
    expect(black.got.filter((m) => m.t === 'error')).toHaveLength(1);
  });

  it.concurrent('watchers only watch, and two tabs are one player', async () => {
    const [white, black] = await pair('p3', 'p1', '60+0');
    const watcher = new Seat('p4', white.code);
    const tab = new Seat('p3', white.code);
    await watcher.when((r) => r.watchers.some((x) => x.id === 'p4'));
    await tab.when(() => true);
    await watcher.refused({ t: 'join' }, 'izleyebilirsin');
    for (const msg of [
      { t: 'move', game: 1, ply: 0, move: 'e2e4' }, { t: 'resign', game: 1 }, { t: 'draw', game: 1, ply: 0, do: 'offer' },
      { t: 'takeback', game: 1, ply: 0, do: 'accept' }, { t: 'rematch', game: 1, do: 'offer' },
    ] satisfies ClassicClientMsg[]) await watcher.refused(msg, 'izleyicisin');
    tab.send({ t: 'move', game: 1, ply: 0, move: 'd2d4' });
    await Promise.all([white, black, watcher].map((p) => p.when((r) => r.moves.length === 1)));
    white.close();
    await play(tab, black, 'd7d5 c2c4');
    expect(black.room.white!.online).toBe(true);
    for (const junk of ['x', '[]', '{"t":"move"}', `{"t":"move","game":1,"ply":3,"move":"${'e7e6'.repeat(200)}"}`]) {
      const since = black.got.length;
      black.ws.send(junk);
      await black.until((m) => m.t === 'error' && m.error.includes('anlaşılmadı'), since);
    }
  });

  it.concurrent('drinks are seen by all, sipped by players only, and never saved', async () => {
    const [white, black] = await pair('p4', 'p3', 'unlimited');
    const watcher = new Seat('p1', white.code);
    expect((await watcher.when(() => true)).white!.drink).toBe('cay');
    white.send({ t: 'drink', kind: 'kahve' });
    await Promise.all([black, watcher].map((p) => p.when((r) => r.white!.drink === 'kahve' && r.black!.drink === 'cay')));
    // A second tab of the same player has the same cup.
    const tab = new Seat('p4', white.code);
    expect((await tab.when(() => true)).white!.drink).toBe('kahve');
    const sips = (p: Seat) => p.got.flatMap((m) => (m.t === 'sip' ? [m.side] : []));
    watcher.send({ t: 'sip' });
    white.send({ t: 'sip' });
    white.send({ t: 'sip' });
    tab.send({ t: 'sip' });
    black.send({ t: 'sip' });
    await watcher.until(() => sips(watcher).length === 2);
    await sleep(3_200);
    expect(sips(watcher).sort()).toEqual(['b', 'w']);
    white.send({ t: 'sip' });
    await black.until(() => sips(black).length === 3);
    expect(black.got.some((m) => m.t === 'error')).toBe(false);
    black.ws.send('{"t":"drink","kind":"rakı"}');
    await black.until((m) => m.t === 'error');
  });

  it.concurrent('the lobby shows open games and carries invites to them', async () => {
    const [mine, friend] = [lobby(cookies.p5!), lobby(cookies.p6!)];
    peers.push(mine, friend);
    mine.ws.onopen = () => {
      mine.send({ t: 'createClassic', time: 'unlimited', color: 'b' });
      mine.send({ t: 'createClassic', time: 'unlimited', color: 'b' });
    };
    const twice = () => mine.got.filter((m) => m.t === 'createdClassic');
    await mine.until(() => twice().length === 2);
    const [first, second] = twice() as Extract<LobbyServerMsg, { t: 'createdClassic' }>[];
    expect(second!.code).toBe(first!.code);
    const { code } = first!;
    const seen = await friend.until((m) => m.t === 'lobby' && !!m.classic?.some((g) => g.code === code));
    expect(seen.t === 'lobby' && seen.classic!.find((g) => g.code === code)).toMatchObject({ status: 'waiting', time: 'unlimited', color: 'b', host: { id: 'p5' }, white: null });
    const path = `/klasik/oyun/${code}`;
    const a = new Seat('p5', code);
    await mine.until((m) => m.t === 'lobby' && !!m.classic?.some((g) => g.code === code && g.present.includes('p5')));
    mine.send({ t: 'invite', playerId: 'p6', path });
    expect(await friend.until((m) => m.t === 'inviteClassic')).toEqual({ t: 'inviteClassic', from: { id: 'p5', name: NAMES[4] }, path, time: 'unlimited' });
    await a.refused({ t: 'join' }, 'Rakibini bekliyorsun');
    const b = new Seat('p6', code);
    await b.when(() => true);
    await b.refused({ t: 'close' }, 'oyunu kuran');
    b.send({ t: 'join' });
    b.send({ t: 'join' });
    // No clock and no hurry: the first move may take as long as it likes.
    expect(await a.when((r) => r.status === 'playing')).toMatchObject({ clock: null, firstMoveBy: null, white: { id: 'p6' }, black: { id: 'p5' } });
    await sleep(8_000);
    await play(b, a, FOOL);
    expect((await a.when((r) => r.saved !== null)).saved!.rating).toBeNull();
    // Pings are answered without the room being woken.
    b.ws.send(PING);
    await b.until((m) => m.t === 'pong');
  });

  it.concurrent('an unwanted game can be closed, an empty one goes away', { timeout: 150_000 }, async () => {
    const code = await create('p2', '30+0', 'random');
    const host = new Seat('p2', code);
    await host.when(() => true);
    host.send({ t: 'close' });
    expect(await host.gone()).toBe(4404);
    expect((await fetch(`${BASE}/api/ws/klasik/${code}`, { headers: { Cookie: cookies.p2! } })).status).toBe(404);
    const left = await create('p2', '5+0');
    const probe = () => fetch(`${BASE}/api/ws/klasik/${left}`, { headers: { Cookie: cookies.p2! } }).then((r) => r.status);
    expect(await probe()).toBe(426);
    for (let i = 0; i < 100 && (await probe()) !== 404; i++) await sleep(1_000);
    expect(await probe()).toBe(404);
  });
});

it('goes on after a restart: the clock kept running, days without a clock do not matter', { timeout: 200_000 }, async () => {
  const [white, black] = await pair('p1', 'p4', '60+0');
  const [slowWhite, slowBlack] = await pair('p2', 'p4', 'unlimited');
  const [lost, won] = await pair('p3', 'p2', '10+0');
  await play(white, black, 'e2e4 e7e5');
  await play(slowWhite, slowBlack, 'd2d4');
  await play(lost, won, 'c2c4 c7c5');
  const { at } = white.room.clock!;
  const due = lost.room.clock!.at + 60_000;
  await server.stop();
  await sleep(3_000);
  await server.start();

  const [w, b] = [new Seat('p1', white.code), new Seat('p4', black.code)];
  await Promise.all([w.when((r) => r.black!.online), b.when((r) => r.white!.online)]);
  expect(w.room.clock).toEqual({ w: 360_000, b: 360_000, running: 'w', at });
  expect(w.left('w')).toBeLessThan(357_000);
  await play(w, b, 'g1f3 b8c6');
  const [sw, sb] = [new Seat('p2', slowWhite.code), new Seat('p4', slowBlack.code)];
  await Promise.all([sw.when((r) => r.black!.online), sb.when((r) => r.white!.online)]);
  await play(sw, sb, 'd7d5 c2c4');

  // This flag falls after the restart, or while the server was away.
  const back = new Seat('p2', lost.code);
  const over = await back.when((r) => r.status === 'over' && r.saved !== null, 90_000);
  expect(over).toMatchObject({ result: { result: '0-1', reason: 'time' }, clock: { w: 0, b: 60_000 } });
  expect(over.clock!.at).toBeGreaterThanOrEqual(due);
  const { body } = await api<GamePage>('GET', 'games?player=p3&opponent=p2', 'p1');
  expect(body.games.filter((g) => g.id === over.saved!.id)).toHaveLength(1);
});

describe('the archive', () => {
  const pgn = (n: number) => `[Event "Live Chess"]\n[White "biri"]\n[Black "baska"]\n[Result "1-0"]\n[Date "2026.12.${n}"]\n[TimeControl "180+2"]\n[Termination "biri won by resignation"]\n\n1. e4 {[%clk 0:03:01]} e5 {[%clk 0:03:00]} 2. Nf3 1-0`;
  const line = { score: { cp: 30 }, depth: 14, pv: ['e2e4', 'e7e5'] };
  const side = { accuracy: 88.5, strength: { low: 900, high: 1100 }, counts: { best: 2 }, phases: { opening: 88.5 } };
  const review = (depth: number, moves = ['e2e4', 'e7e5', 'g1f3']): Review => ({
    version: REVIEW_VERSION, engine: 'test', madeAt: '2026-12-22T00:00:00Z', startFen: START_FEN,
    plies: moves.map((uci) => ({ uci, san: 'x', cls: 'best', before: 50, after: 50, loss: 0, accuracy: 100 })),
    lines: Array.from({ length: moves.length + 1 }, () => [{ ...line, depth }]),
    opening: { eco: 'C40', name: 'Şah atı açılışı', plies: 3 }, middlegame: null, endgame: null, white: side, black: side, moments: [1],
  });

  it('is closed without a session and to other sites', async () => {
    for (const [method, path] of [['GET', 'games'], ['GET', 'table'], ['GET', 'games/aaaaaaaaaaaa'], ['POST', 'games'], ['DELETE', 'games/aaaaaaaaaaaa']] as const) {
      expect((await api(method, path, null)).status).toBe(401);
    }
    expect((await api('POST', 'games', 'p1', { source: 'import', pgn: pgn(1) }, { Origin: 'https://evil.example' })).status).toBe(403);
    const bare = open('/api/ws/klasik/ABCD', { Origin: BASE });
    expect(await new Promise((done) => { bare.onopen = () => done('open'); bare.onerror = () => done('refused'); })).toBe('refused');
  });

  it('keeps imports and bot games once, and lists them in pages', async () => {
    const add = (who: string, body: unknown) => api<SaveResponse & { error: string }>('POST', 'games', who, body);
    const one = await add('p6', { source: 'import', pgn: pgn(10), side: 'w' });
    expect(one.status).toBe(201);
    expect(await add('p6', { source: 'import', pgn: pgn(10), side: 'w' })).toEqual({ status: 200, body: { id: one.body.id } });
    for (const n of [11, 12, 13, 14]) await add('p6', { source: 'import', pgn: pgn(n) });
    const bot = await add('p6', { source: 'bot', side: 'b', bot: { name: 'Usta', rating: 1200 }, pgn: '1. f3 e5 2. g4 Qh4#' });
    expect(bot.status).toBe(201);
    expect((await add('p6', { source: 'bot', side: 'b', bot: { name: 'Usta' }, pgn: '1. e4 e5 *' })).body.error).toContain('bitmemiş');
    expect((await add('p6', { source: 'import', pgn: 'merhaba' })).status).toBe(400);
    expect((await add('p6', { source: 'import', pgn: 'x'.repeat(200_000) })).status).toBe(413);
    expect((await add('p6', { source: 'import', pgn: `1. e4 {${'x'.repeat(70_000)}} *` })).body.error).toContain('KB');
    expect((await add('p6', 'no')).status).toBe(400);

    const first = await api<GamePage>('GET', 'games?player=p6&source=import&limit=3', 'p1');
    expect(first.body.games.map((g) => g.date)).toEqual(['2026-12-14', '2026-12-13', '2026-12-12']);
    const rest = await api<GamePage>('GET', `games?player=p6&source=import&limit=3&before=${first.body.next}`, 'p1');
    expect([rest.body.games.length, rest.body.next]).toEqual([2, null]);
    expect(rest.body.games[1]).toMatchObject({ id: one.body.id, owner: { id: 'p6' }, side: 'w', reason: 'resign', timeControl: { base: 180, increment: 2 } });
    const wins = await api<GamePage>('GET', 'games?player=p6&result=win&source=bot', 'p1');
    expect(wins.body.games.map((g) => g.id)).toEqual([bot.body.id]);
    expect((await api('GET', 'games?result=win', 'p1')).status).toBe(400);
    expect((await api('GET', "games?player=p6'--", 'p1')).status).toBe(400);
    // Neither of these counts for the table.
    const { body: table } = await api<ClassicTable>('GET', 'table', 'p1');
    expect(table.players.find((p) => p.id === 'p6')!.games).toBe(2);
  });

  it('keeps the better review, and only the owner deletes an import', async () => {
    const { body: { id } } = await api<SaveResponse>('POST', 'games', 'p5', { source: 'import', pgn: pgn(20) });
    const put = (body: unknown, who = 'p1') => api<{ stored: boolean; error: string }>('PUT', `games/${id}/review`, who, body);
    expect((await put(review(14))).body).toEqual({ stored: true });
    expect((await put(review(12))).body).toEqual({ stored: false });
    expect((await put(review(20), 'p2')).body).toEqual({ stored: true });
    expect((await put(review(20, ['e2e4', 'e7e5', 'f1c4']))).status).toBe(400);
    expect((await put({ ...review(20), version: 99 })).status).toBe(400);
    // Not deeper than an engine goes, and only about this very game.
    expect((await put(review(300))).status).toBe(400);
    expect((await put({ ...review(30), startFen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' })).status).toBe(400);
    expect((await put({ ...review(30), moments: [3] })).status).toBe(400);
    expect((await put({ ...review(30), lines: review(30).lines.slice(1) })).status).toBe(400);
    expect((await put({ ...review(20), junk: 'x'.repeat(MAX_REVIEW) })).status).toBe(413);
    const { body: kept } = await api<GameDetail>('GET', `games/${id}`, 'p5');
    expect([kept.mine, kept.review!.lines[0]![0]!.depth, kept.summary.accuracy, kept.summary.opening]).toEqual([true, 20, { w: 88.5, b: 88.5 }, 'Şah atı açılışı']);
    expect((await api<GamePage>('GET', 'games?reviewed=1', 'p1')).body.games.map((g) => g.id)).toEqual([id]);

    // The report: only mine, only where my side is known, and light.
    expect((await api<ReportResponse>('GET', 'report', 'p5')).body.games).toEqual([]);
    const mine: string[] = [];
    for (const [n, color] of [[21, 'w'], [22, 'b'], [23, 'w']] as const) {
      const { body } = await api<SaveResponse>('POST', 'games', 'p5', { source: 'import', pgn: pgn(n), side: color });
      expect((await api('PUT', `games/${body.id}/review`, 'p5', review(14))).status).toBe(200);
      mine.unshift(body.id);
    }
    const { body: report } = await api<ReportResponse>('GET', 'report?limit=2', 'p5');
    expect(report.games.map((g) => g.game.id)).toEqual(mine.slice(0, 2));
    expect(report.games.map((g) => [g.game.white.id, g.game.black.id])).toEqual([['p5', undefined], [undefined, 'p5']]);
    expect(report.games[0]).toMatchObject({ game: { pgn: '' }, review: { lines: [], white: { accuracy: 88.5 }, plies: [{ uci: 'e2e4' }, {}, {}] } });
    expect(report.games[0]!.game.clocks).toBeUndefined();
    expect((await api<ReportResponse>('GET', 'report', 'p5')).body.games).toHaveLength(3);
    expect((await api<ReportResponse>('GET', 'report', 'p1')).body.games).toEqual([]);
    expect((await api('GET', 'report?limit=x', 'p5')).status).toBe(400);
    expect((await api('GET', 'report', null)).status).toBe(401);
    for (const x of mine) expect((await api('DELETE', `games/${x}`, 'p5')).status).toBe(200);
    expect((await api<ReportResponse>('GET', 'report', 'p5')).body.games).toEqual([]);

    expect((await api('DELETE', `games/${id}`, 'p1')).status).toBe(403);
    const friendly = (await api<GamePage>('GET', 'games?source=friend&limit=1', 'p1')).body.games[0]!;
    expect((await api('DELETE', `games/${friendly.id}`, friendly.white.id!)).status).toBe(403);
    expect((await api('DELETE', `games/${id}`, 'p5')).status).toBe(200);
    expect((await api('GET', `games/${id}`, 'p5')).status).toBe(404);
    expect((await api<GamePage>('GET', 'games?reviewed=1', 'p1')).body.games).toEqual([]);
  });
});
