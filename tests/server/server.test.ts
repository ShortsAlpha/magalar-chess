import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UNFINISHED, type LobbyServerMsg, type ModeId, type RoomConfig } from '@shared';
import { BASE, CODE, lobby, login, NAMES, open, Player, post, Server, sleep, type LobbyPeer } from './harness';

const server = new Server();
const cookies: Record<string, string> = {};
const peers: { close(): void }[] = [];

beforeAll(async () => {
  await server.start();
  for (const id of ['p1', 'p2', 'p3', 'p4']) cookies[id] = await login(id);
});
afterAll(async () => {
  for (const p of peers) p.close();
  await server.dispose();
});

type LobbyState = Extract<LobbyServerMsg, { t: 'lobby' }>;
const isLobby = (m: LobbyServerMsg): m is LobbyState => m.t === 'lobby';

function enter(id: string, code: string): Player {
  const p = new Player(id, code, cookies[id]!);
  peers.push(p);
  return p;
}
async function hall(id = 'p4'): Promise<LobbyPeer> {
  const l = lobby(cookies[id]!);
  peers.push(l);
  await l.until(isLobby);
  return l;
}
async function newRoom(mode: ModeId, host = 'p1'): Promise<string> {
  const l = lobby(cookies[host]!);
  await l.until(isLobby);
  l.send({ t: 'create', mode });
  const { code } = await l.until((m): m is Extract<LobbyServerMsg, { t: 'created' }> => m.t === 'created');
  l.close();
  return code;
}

it('refuses modes that are not finished', async () => {
  for (const mode of UNFINISHED) {
    const l = lobby(cookies.p1!);
    await l.until(isLobby);
    l.send({ t: 'create', mode });
    await l.until((m) => m.t === 'error' && m.error.includes('hazır değil'));
    l.close();
    const host = enter('p1', await newRoom('meydan'));
    await host.when(() => host.room !== null);
    host.send({ t: 'config', patch: { mode } });
    await host.until((m) => m.t === 'error' && m.error.includes('hazır değil'));
    expect(host.room!.config.mode).toBe('meydan');
    host.close();
  }
});

/** p1 hosts, the others sit down, bots fill the rest, and the game starts. */
async function table(mode: ModeId, ids: string[], patch: Partial<RoomConfig>, bots: number[] = []): Promise<Player[]> {
  const code = await newRoom(mode, ids[0]);
  const players = ids.map((id) => enter(id, code));
  await Promise.all(players.map((p) => p.when(() => p.room !== null)));
  const host = players[0]!;
  host.send({ t: 'config', patch });
  await host.when(() => host.room!.config.seatCount === (patch.seatCount ?? 4));
  players.forEach((p, i) => i && p.send({ t: 'sit', seat: i }));
  for (const seat of bots) host.send({ t: 'bot', seat, on: true });
  await host.when(() => host.room!.seats.every((s) => s.bot || s.playerId));
  host.send({ t: 'start' });
  await Promise.all(players.map((p) => p.when(() => p.view !== null && p.room!.status === 'playing')));
  return players;
}

/** Keeps a player acting until the game is over. Turn modes answer to their turn, realtime every 350 ms. */
async function play(p: Player, isGone: () => boolean = () => false): Promise<void> {
  let asked = '';
  while (p.view!.phase !== 'over' && !isGone()) {
    const v = p.view!;
    const me = v.seats[p.seat]!;
    const realtime = v.phase === 'play' && v.turn === null;
    const moment = `${v.round}:${v.turn}:${v.movesLeft}:${v.pieces.length}`;
    if (me.alive && (realtime || (v.turn === p.seat && moment !== asked))) {
      const action = p.idea(Date.now());
      if (action) p.act(action);
      asked = moment;
    }
    await sleep(realtime ? 350 : 10);
  }
}

describe('login', () => {
  it('shows names only to those who know the code', async () => {
    const wrong = await post('/api/login', { code: 'yanlis' });
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).not.toContain(NAMES[0]);
    const right = await post('/api/login', { code: CODE });
    expect(await right.json()).toMatchObject({ players: [{ id: 'p1', name: 'Ada', taken: false }, {}, {}, {}, {}, {}] });
    expect(right.headers.get('set-cookie')).toBeNull();
  });

  it('opens a session with a signed cookie and closes it', async () => {
    const res = await post('/api/login', { code: CODE, playerId: 'p2' });
    expect(await res.json()).toEqual({ me: { id: 'p2', name: 'Işıl', face: null }, invite: expect.any(String) });
    const set = res.headers.get('set-cookie')!;
    expect(set).toMatch(/HttpOnly;.*SameSite=Lax; Max-Age=2592000/);
    const cookie = set.split(';')[0]!;
    const me = (c: string) => fetch(`${BASE}/api/me`, { headers: { Cookie: c } });
    expect(await (await me(cookie)).json()).toEqual({ me: { id: 'p2', name: 'Işıl', face: null }, invite: expect.any(String) });
    expect((await me(cookie.replace('p2', 'p1'))).status).toBe(401);
    expect((await me(`${cookie}x`)).status).toBe(401);
    expect((await me('masa_oturum=p1.9999999999.')).status).toBe(401);
    expect((await post('/api/logout', {})).headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('refuses bad bodies, unknown names, foreign origins and other methods', async () => {
    expect((await post('/api/login', [])).status).toBe(400);
    expect((await post('/api/login', { code: 5 })).status).toBe(400);
    expect((await post('/api/login', { code: CODE, playerId: 'p99' })).status).toBe(400);
    expect((await post('/api/login', { code: 'x'.repeat(5_000) })).status).toBe(400);
    expect((await post('/api/login', { code: CODE }, { Origin: 'https://evil.example' })).status).toBe(403);
    expect((await fetch(`${BASE}/api/login`)).status).toBe(405);
    expect((await fetch(`${BASE}/api/nothing`)).status).toBe(404);
  });
});

describe('invites', () => {
  it('open the door like the group code, and only when genuine', async () => {
    const { invite } = (await (await fetch(`${BASE}/api/me`, { headers: { Cookie: cookies.p1! } })).json()) as { invite: string };
    expect(invite).not.toContain(CODE);
    const names = await post('/api/login', { invite });
    expect(names.status).toBe(200);
    expect(((await names.json()) as { players: unknown[] }).players).toHaveLength(NAMES.length);
    const joined = await post('/api/login', { invite, playerId: 'p3' });
    expect(await joined.json()).toMatchObject({ me: { id: 'p3' } });
    const cookie = joined.headers.get('set-cookie')!.split(';')[0]!;
    expect((await fetch(`${BASE}/api/me`, { headers: { Cookie: cookie } })).status).toBe(200);

    const [expires, signature] = invite.split('.') as [string, string];
    const later = await post('/api/login', { invite: `${Number(expires) + 1}.${signature}` });
    expect(later.status).toBe(401);
    expect(((await later.json()) as { error: string }).error).toContain('davet');
    // Neither token passes for the other.
    expect((await fetch(`${BASE}/api/me`, { headers: { Cookie: `masa_oturum=p1.${invite}` } })).status).toBe(401);
    expect((await post('/api/login', { invite: cookies.p1!.split('=')[1]!.split('.').slice(1).join('.') })).status).toBe(401);
  });

  it('reach a friend who is online, from a table that exists', async () => {
    const code = await newRoom('taht');
    const path = `/masa/${code}`;
    const [mine, friend] = [lobby(cookies.p1!), lobby(cookies.p2!)];
    await Promise.all([mine.until(isLobby), friend.until(isLobby)]);
    const refusal = async (playerId: string, to: string, text: string) => {
      const since = mine.got.length;
      mine.send({ t: 'invite', playerId, path: to });
      await mine.until((m) => m.t === 'error' && m.error.includes(text), since);
    };
    await refusal('p2', path, 'Önce o masaya');
    const me = enter('p1', code);
    // Whoever waits at a table still hears who comes and goes, over the lobby socket.
    await mine.until((m) => isLobby(m) && m.players.some((p) => p.id === 'p1' && p.room === code));
    await refusal('p2', '/masa/ZZZZ', 'masa yok');
    await refusal('p4', path, 'sitede değil');
    mine.send({ t: 'invite', playerId: 'p2', path });
    expect(await friend.until((m) => m.t === 'invite')).toEqual({ t: 'invite', from: { id: 'p1', name: NAMES[0] }, path, mode: 'taht' });
    await refusal('p2', path, 'biraz bekle');
    expect(friend.got.filter((m) => m.t === 'invite')).toHaveLength(1);

    const since = mine.got.length;
    const late = lobby(cookies.p4!);
    await mine.until((m) => isLobby(m) && m.players.some((p) => p.id === 'p4' && p.online), since);
    for (const x of [mine, friend, late, me]) x.close();
  });
});

describe('sockets', () => {
  const closes = (ws: WebSocket) => new Promise<boolean>((done) => {
    ws.onopen = () => done(false);
    ws.onerror = ws.onclose = () => done(true);
  });

  it('need a session and our own origin', async () => {
    expect(await closes(open('/api/ws/lobby', { Origin: BASE }))).toBe(true);
    expect(await closes(open('/api/ws/lobby', { Origin: 'https://evil.example', Cookie: cookies.p1! }))).toBe(true);
    expect(await closes(open('/api/ws/lobby', { Cookie: cookies.p1! }))).toBe(true);
    // A dev server on another local port is fine.
    const ws = open('/api/ws/lobby', { Origin: 'http://localhost:5180', Cookie: cookies.p1! });
    expect(await closes(ws)).toBe(false);
    ws.close();
  });

  it('say when a table does not exist', async () => {
    expect(await enter('p1', 'ZZZZ').gone()).toBe(4404);
    expect((await fetch(`${BASE}/api/ws/room/ZZZZ`, { headers: { Cookie: cookies.p1! } })).status).toBe(404);
  });
});

describe('a table', () => {
  it('seats people, keeps settings consistent and lets only the host change them', async () => {
    const watcher = await hall();
    const code = await newRoom('meydan');
    const [a, b] = [enter('p1', code), enter('p2', code)];
    await b.when(() => b.room?.hostId === 'p1' && b.room.spectators.some((s) => s.playerId === 'p2'));
    expect(b.room!.config).toMatchObject({ mode: 'meydan', board: 'cross', seatCount: 4, teams: 'ffa' });
    expect(b.room!.seats[0]).toMatchObject({ playerId: 'p1', name: 'Ada' });

    b.send({ t: 'sit', seat: 0 });
    await b.until((m) => m.t === 'error');
    b.send({ t: 'config', patch: { seatCount: 6 } });
    await b.until((m) => m.t === 'error' && m.error.includes('kuran'));
    b.send({ t: 'sit', seat: 3 });
    await a.when(() => a.room!.seats[3]!.playerId === 'p2');
    a.send({ t: 'config', patch: { teams: '2v2' } });
    await a.when(() => a.room!.config.teams === '2v2');
    expect(a.room!.seats.map((s) => s.team)).toEqual([0, 1, 0, 1]);
    a.send({ t: 'config', patch: { seatCount: 3 } });
    await a.when(() => a.room!.config.seatCount === 3);
    expect(a.room!.config).toMatchObject({ teams: 'ffa', board: 'tri' });
    expect(a.room!.seats.map((s) => s.playerId)).toEqual(['p1', 'p2', null]);
    a.send({ t: 'start' });
    await a.until((m) => m.t === 'error' && m.error.includes('Boş koltuk'));
    a.send({ t: 'config', patch: { seatCount: 2 } });
    await a.until((m) => m.t === 'error' && m.error.includes('en az 3 kişi'));
    expect(a.room!.config.seatCount).toBe(3);
    a.send({ t: 'config', patch: { seatCount: 6, mode: 'gizli' } });
    await a.when(() => a.room!.config.seatCount === 6);
    expect(a.room!.config.board).toBe('hex');

    const seen = await watcher.until((m): m is LobbyState => isLobby(m) && m.rooms.some((r) => r.code === code && r.mode === 'gizli'));
    expect(seen.players.find((p) => p.id === 'p2')).toMatchObject({ online: true, room: code });
    expect(seen.rooms.find((r) => r.code === code)).toMatchObject({ hostName: 'Ada', seated: ['Ada', 'Işıl'], seatCount: 6 });

    a.close();
    b.close();
    watcher.close();
  });

  it('survives garbage', async () => {
    const code = await newRoom('meydan');
    const p = enter('p1', code);
    await p.when(() => p.room !== null);
    const junk = [
      'x', '', '[]', 'null', '1', '{}', '{"t":"act"}', '{"t":"act","id":1,"action":{"type":"move","piece":-1,"to":"a"}}',
      '{"t":"config","patch":{"mode":"__proto__"}}', '{"t":"config","patch":{"turnMs":1}}', '{"t":"config","patch":{"seatCount":1e9}}',
      '{"t":"config","patch":{"botPace":"toString"}}', '{"t":"config","patch":{"turnMs":10000}}', '{"t":"sit","seat":99}', '{"t":"team","seat":0,"team":7}', '{"t":"emote","id":"<b>"}', `{"t":"ping","c":"${'9'.repeat(50_000)}"}`,
    ];
    for (const x of junk) p.ws.send(x);
    p.ws.send(new Uint8Array([1, 2, 3]));
    p.send({ t: 'ping', c: 42 });
    await p.until((m) => m.t === 'pong' && m.c === 42);
    expect(p.got.filter((m) => m.t === 'error').length).toBeGreaterThanOrEqual(junk.length);
    expect(p.room!.config).toMatchObject({ mode: 'meydan', seatCount: 4, turnMs: 30_000, botPace: 'sakin' });
    for (let i = 0; i < 400; i++) p.send({ t: 'ping', c: i });
    expect(await p.gone()).toBe(1008);
    const again = enter('p1', code);
    await again.when(() => again.room !== null);
    again.close();
  });
});

describe('games', () => {
  let games = 0;
  const ledger = async () => {
    const l = await hall();
    const { ledger: rows } = await l.until(isLobby);
    l.close();
    return rows;
  };

  it('plays a turn game to the end, with a reload in the middle, and writes the ledger once', async () => {
    const [a, b] = await table('cokus', ['p1', 'p2'], { seatCount: 3, turnMs: 20_000, botPace: 'hizli' }, [2]) as [Player, Player];
    expect(a.view!.seats.map((s) => s.bot)).toEqual([false, false, true]);
    let old = b;
    let swapped = false;
    const first = play(a);
    const second = play(b, () => swapped);
    await b.when(() => b.view!.round >= 3 || b.view!.phase === 'over', 60_000);
    swapped = true;
    old.close();
    await second;
    old = enter('p2', a.code);
    await old.when(() => old.view !== null);
    const back = old.got.find((m) => m.t === 'game')!;
    expect(back).toMatchObject({ full: true, events: [] });
    await Promise.all([first, play(old)]);

    expect(a.view!.result).not.toBeNull();
    await old.when(() => old.view!.result !== null && old.room!.status === 'over');
    expect(old.view!.result).toEqual(a.view!.result);
    expect(a.events.filter((e) => e.e === 'end')).toHaveLength(1);
    // Every batch leads to the view that came with it: sequence numbers only go up.
    const seqs = a.got.flatMap((m) => (m.t === 'game' ? [m.seq] : []));
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));

    await sleep(500);
    games++;
    const rows = await ledger();
    const sum = (key: 'games' | 'wins' | 'teas') => rows.reduce((n, r) => n + r[key], 0);
    expect(sum('games')).toBe(2);
    expect(sum('teas')).toBe(a.view!.result!.tea.length);
    a.send({ t: 'again' });
    await a.when(() => a.room!.status === 'waiting');
    a.close();
    old.close();
  }, 400_000);

  it('plays a realtime game to the end', async () => {
    const [a, b] = await table('simsek', ['p1', 'p2'], { seatCount: 3, botPace: 'hizli' }, [2]) as [Player, Player];
    // A minute of it; left alone it may go on for a quarter of an hour.
    const until = Date.now() + 60_000;
    await Promise.all([play(a, () => Date.now() > until), play(b, () => Date.now() > until)]);
    for (const p of [a, b]) if (p.view!.phase !== 'over' && p.view!.seats[p.seat]!.alive) p.act({ type: 'resign' });
    await b.when(() => b.view!.phase === 'over' && b.room!.status === 'over');
    await a.when(() => a.view!.phase === 'over');
    expect(a.events.some((e) => e.e === 'launch')).toBe(true);
    expect(a.events.some((e) => e.e === 'land')).toBe(true);
    // Landings arrive close to the time the launch announced.
    const late = a.got.flatMap((m) => {
      if (m.t !== 'game' || !m.events.some((e) => e.e === 'land')) return [];
      const landed = m.events.flatMap((e) => (e.e === 'land' ? [e.piece] : []));
      const launches = a.events.filter((e) => e.e === 'launch' && landed.includes(e.piece) && e.arriveAt <= m.now);
      return launches.length ? [m.now - Math.max(...launches.map((e) => (e.e === 'launch' ? e.arriveAt : 0)))] : [];
    }).sort((x, y) => x - y);
    expect(late[late.length >> 1]).toBeLessThan(60);
    await sleep(500);
    games++;
    expect((await ledger()).reduce((n, r) => n + r.games, 0)).toBe(games * 2);
    a.close();
    b.close();
  }, 500_000);

  it('never tells anyone else about a secret plan', async () => {
    const [a, b, c] = await table('gizli', ['p1', 'p2', 'p3'], { seatCount: 3 }) as [Player, Player, Player];
    const plan = a.idea(Date.now())!;
    const counts = [b.got.length, c.got.length];
    a.act(plan);
    await a.when(() => a.view!.plans.length === 1);
    await sleep(300);
    expect([b.got.length, c.got.length]).toEqual(counts);
    a.act({ type: 'ready' });
    await b.when(() => b.view!.seats[a.seat]!.ready);
    for (const other of [b, c]) {
      expect(other.view!.plans).toEqual([]);
      for (const text of other.raw) expect(text).not.toMatch(/"plans":\[\{/);
      expect(other.raw.join('')).not.toMatch(/hidden|planned|"seed"/);
    }
    b.act({ type: 'ready' });
    c.act({ type: 'ready' });
    await b.when(() => b.events.some((e) => e.e === 'reveal'));
    expect(b.events.find((e) => e.e === 'reveal')).toMatchObject({ plans: [{ seat: a.seat, ...(plan as { piece: number }).piece && { piece: (plan as { piece: number }).piece } }] });
    for (const p of [a, b, c]) p.close();
  });

  it('plays for someone who misses two turns, until they do something', async () => {
    const [a, b] = await table('cokus', ['p1', 'p2'], { seatCount: 2, turnMs: 20_000 }) as [Player, Player];
    let done = false;
    const others = play(b, () => done);
    await b.when(() => b.view!.seats[0]!.auto, 65_000);
    await b.when(() => b.events.some((e) => e.e === 'turn' && e.seat === 1 && b.view!.round >= 3), 15_000); // the bot moved
    a.act({ type: 'ready' }); // not a legal action here, but a sign of life
    await b.when(() => !b.view!.seats[0]!.auto);
    expect(a.rejects).toHaveLength(1);
    done = true;
    await others;
    a.act({ type: 'resign' });
    await b.when(() => b.view!.phase === 'over');
    expect(b.view!.result).toMatchObject({ winners: [1], tea: [0] });
    games++;
    a.close();
    b.close();
  }, 150_000);

  it('lets the bots of Çaydanlık wait for the humans', async () => {
    const [a, b] = await table('caydanlik', ['p1', 'p2'], { seatCount: 4 }, [2, 3]) as [Player, Player];
    const moved = () => a.events.flatMap((e) => (e.e === 'move' ? [a.view!.recent.at(-1)?.seat] : []));
    a.act({ type: 'ready' });
    await sleep(6_000);
    expect(moved()).toEqual([]);
    expect(a.view!.round).toBe(1);
    b.act({ type: 'ready' });
    const from = Date.now();
    await a.when(() => a.view!.recent.length > 0);
    expect(a.view!.recent[0]!.seat).toBe(2);
    expect(Date.now() - from).toBeGreaterThan(1_300);
    await a.when(() => a.view!.round === 2, 20_000);
    // Whoever reloads still sees what happened.
    const again = enter('p1', a.code);
    await again.when(() => again.view !== null);
    expect(again.view!.recent).toEqual(a.view!.recent);
    for (const p of [a, b]) p.act({ type: 'resign' });
    await b.when(() => b.view!.seats.every((x) => x.alive === x.bot));
    b.send({ t: 'finish' });
    await b.when(() => b.view!.phase === 'over');
    games++;
    for (const p of [a, b, again]) p.close();
  }, 60_000);

  it('plays for someone who is away, and gives the seat back on return', async () => {
    const [a, b] = await table('caydanlik', ['p1', 'p2'], { seatCount: 2 }) as [Player, Player];
    a.close();
    await b.when(() => !b.room!.seats[0]!.online);
    expect(b.view!.seats[0]!.auto).toBe(false);
    await b.when(() => b.view!.seats[0]!.auto, 40_000);
    const back = enter('p1', b.code);
    await back.when(() => back.view !== null && !back.view.seats[0]!.auto);
    await b.when(() => !b.view!.seats[0]!.auto);
    back.act({ type: 'resign' });
    b.act({ type: 'resign' });
    await b.when(() => b.view!.phase === 'over');
    expect(b.view!.result).toMatchObject({ winners: [], tea: [0, 1], coop: { won: false } });
    games++;
    const l = await hall();
    expect((await l.until(isLobby)).coopBest).toMatchObject({ won: false, names: ['Ada', 'Işıl'] });
    l.close();
    back.close();
    b.close();
  }, 100_000);

  it('carries on after a restart of the server', async () => {
    const [a, b] = await table('taht', ['p1', 'p2'], { seatCount: 2 }) as [Player, Player];
    const players = [play(a, () => a.closed !== null), play(b, () => b.closed !== null)];
    await sleep(9_000);
    const before = a.view!;
    await server.stop();
    await Promise.all(players);
    await sleep(3_000);
    await server.start();

    const again = enter('p1', a.code);
    await again.when(() => again.view !== null);
    expect(again.view!.phase).toBe('play');
    expect(again.room!.status).toBe('playing');
    // The clock stood still while nobody was there.
    const left = (v: typeof before, now: number) => v.endsAt! - now;
    expect(left(again.view!, Date.now())).toBeGreaterThan(left(before, Date.now()));
    const n = again.events.length;
    await again.when(() => again.idea(Date.now()) !== null); // everything may still be cooling down
    again.act(again.idea(Date.now())!);
    await again.when(() => again.events.slice(n).some((e) => e.e === 'land'));
    again.act({ type: 'resign' });
    await again.when(() => again.view!.phase === 'over');
    games++;
    again.close();
    await sleep(500);
    const rows = await ledger();
    expect(rows.reduce((sum, r) => sum + r.games, 0)).toBe(games * 2);
  }, 200_000);
});

describe('wrong codes', () => {
  it('are limited, and then even the right one has to wait', async () => {
    const answers: number[] = [];
    const { invite } = (await (await fetch(`${BASE}/api/me`, { headers: { Cookie: cookies.p1! } })).json()) as { invite: string };
    // Old or broken invites are refused, but do not count.
    for (let i = 0; i < 12; i++) expect((await post('/api/login', { invite: `${i}.eski` })).status).toBe(401);
    expect((await post('/api/login', { code: CODE })).status).toBe(200);
    expect(Number(invite.split('.')[0]) - Date.now() / 1000).toBeLessThanOrEqual(7 * 24 * 60 * 60);
    for (let i = 0; i < 10; i++) answers.push((await post('/api/login', { code: `tahmin ${i}` })).status);
    expect(answers).toContain(401);
    expect(answers.at(-1)).toBe(429);
    expect((await post('/api/login', { code: CODE })).status).toBe(429);
    expect((await fetch(`${BASE}/api/me`, { headers: { Cookie: cookies.p1! } })).status).toBe(200);
  });
});
