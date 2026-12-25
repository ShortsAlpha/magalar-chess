import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LobbyServerMsg } from '@shared';
import { after, afterExam } from '@shared/classic/elo';
import type { ClassicClientMsg, ClassicServerMsg, ClassicTable, GamePage, SaveResponse } from '@shared/classic/net';
import { FIRST_DAY } from '@shared/classic/school/daily';
import type { DailyMonth, DailyView, ExamResponse, PlacementResponse, RatingCard, SchoolState } from '@shared/classic/school/net';
import { BASE, lobby, login, NAMES, Peer, Server, sleep } from './harness';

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

type Refused = { error: string };
async function api<T>(method: string, path: string, who: string | null, body?: unknown, origin = BASE): Promise<{ status: number; body: T }> {
  const res = await fetch(`${BASE}/api/klasik/${path}`, {
    method, headers: { Origin: origin, ...(who ? { Cookie: cookies[who]! } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as T };
}
const get = async <T>(path: string, who = 'p1') => (await api<T>('GET', path, who)).body;
const card = (who: string) => get<RatingCard>('puan', who);
const TIMED = { base: 600, increment: 0 };
/** Black mates; the day tells the games apart. */
const botGame = (day: number, extra: object = {}) =>
  ({ source: 'bot', side: 'b', bot: { name: 'Tekir', rating: 2900 }, timeControl: TIMED, pgn: `[Date "2026.12.${day}"]\n\n1. f3 e5 2. g4 Qh4#`, ...extra });
const add = (who: string, body: unknown) => api<SaveResponse & Refused>('POST', 'games', who, body);

/** A whole game between friends, white is mated. */
async function friendGame(white: string, black: string): Promise<string> {
  const l = lobby(cookies[white]!);
  l.ws.onopen = () => l.send({ t: 'createClassic', time: '10+0', color: 'w' });
  const { code } = (await l.until((m) => m.t === 'createdClassic')) as Extract<LobbyServerMsg, { t: 'createdClassic' }>;
  l.close();
  const seats = [white, black].map((id) => new Peer<ClassicServerMsg, ClassicClientMsg>(`/api/ws/klasik/${code}`, cookies[id]!));
  peers.push(...seats);
  await Promise.all(seats.map((s) => s.until((m) => m.t === 'state')));
  seats[1]!.send({ t: 'join' });
  for (const [ply, move] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) {
    const seat = seats[ply % 2]!;
    await seat.until((m) => m.t === 'state' && m.room.status === 'playing' && m.room.moves.length === ply);
    seat.send({ t: 'move', game: 1, ply, move });
  }
  const over = await seats[0]!.until((m) => m.t === 'state' && m.room.saved !== null);
  if (over.t !== 'state') throw new Error('unreachable');
  return over.room.saved!.id;
}

it('is closed without a session and to other sites', async () => {
  for (const path of ['puan', 'okul', 'bulmaca', 'bulmaca/ay']) expect((await api('GET', path, null)).status, path).toBe(401);
  for (const path of ['okul/yerlestirme', 'okul/ders', 'okul/sinav', 'bulmaca']) {
    expect((await api('POST', path, null, {})).status, path).toBe(401);
    expect((await api('POST', path, 'p1', {}, 'https://evil.example')).status, path).toBe(403);
    for (const junk of [null, [], 'x', {}]) expect((await api('POST', path, 'p1', junk)).status, path).toBe(400);
    expect((await api('POST', path, 'p1', { x: 'x'.repeat(20_000) })).status, path).toBe(413);
  }
  for (const path of ['okul/ders', 'okul/baska', 'puan/p1', 'bulmaca/2026']) expect((await api('GET', path, 'p1')).status, path).toBe(404);
  expect((await api('GET', 'puan?oyuncu=p9', 'p1')).status).toBe(400);
  expect(await card('p1')).toEqual({ elo: 1200, results: 0, peak: 1200, log: [] });
  expect(await get<SchoolState>('okul')).toEqual({ elo: 1200, results: 0, grade: null, placed: null, done: {}, exams: {}, bots: {} });
});

it('rates a timed bot game by the strength of the regular, once', async () => {
  const elo = after(1200, 200, 1, 'bot', 0);
  const won = await add('p1', botGame(1));
  expect(won).toEqual({ status: 201, body: { id: won.body.id, rating: [1200, Math.round(elo)] } });
  // Whatever happens in between, the same game gets the same answer.
  const drawn = await add('p1', { ...botGame(2, { bot: { name: 'Kahveci Nazmi' }, pgn: '1. e4 e5 1/2-1/2', result: '1/2-1/2', reason: 'agreement' }), side: 'w' });
  const higher = after(elo, 3000, 0.5, 'bot', 1);
  expect(drawn.body.rating).toEqual([Math.round(elo), Math.round(higher)]);
  expect(await add('p1', botGame(1))).toEqual({ status: 200, body: won.body });
  // Walking away counts as resigning.
  const left = await add('p1', { ...botGame(3, { pgn: '1. e4 e5 0-1', result: '0-1', reason: 'resign' }), side: 'w' });
  const lower = after(higher, 200, 0, 'bot', 2);
  expect(left.body.rating).toEqual([Math.round(higher), Math.round(lower)]);

  const log = await card('p1');
  expect(log).toMatchObject({ elo: Math.round(lower), results: 3, peak: Math.round(higher) });
  expect(log.log.map((s) => [s.why, s.rival, s.ref, s.elo])).toEqual([
    ['bot', 'Tekir', won.body.id, Math.round(elo)], ['bot', 'Kahveci Nazmi', drawn.body.id, Math.round(higher)], ['bot', 'Tekir', left.body.id, Math.round(lower)],
  ]);
  const { games } = await get<GamePage>('games?player=p1&source=bot');
  expect(games.at(-1)).toMatchObject({ white: { name: 'Tekir', rating: 200 }, change: { w: [200, 200], b: won.body.rating } });
  expect(await get<RatingCard>('puan?oyuncu=p1', 'p2')).toEqual(log);
});

it('does not rate what is no real result', async () => {
  const before = await card('p1');
  for (const game of [
    botGame(4, { timeControl: null }), botGame(5, { bot: { name: 'Usta Rasim', rating: 1500 } }), botGame(6, { bot: { name: 'Biri', rating: 100 } }),
    botGame(7, { pgn: '1. e4 1-0', result: '1-0', reason: 'resign', side: 'w' }),
    botGame(8, { side: 'w', pgn: '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/Q7/4K3 w - - 0 1"]\n\n1. Qa7 Kf8 1-0', result: '1-0', reason: 'resign' }),
  ]) {
    const saved = await add('p1', game);
    expect(saved).toEqual({ status: 201, body: { id: saved.body.id, rating: null } });
  }
  expect((await add('p1', botGame(9, { pgn: '1. e4 e5 *' }))).status).toBe(400);
  const loaded = await add('p1', { source: 'import', side: 'w', pgn: '[White "x"]\n[Black "y"]\n[TimeControl "600"]\n\n1. e4 e5 1-0' });
  expect(loaded.body).toEqual({ id: loaded.body.id });
  expect(await card('p1')).toEqual(before);
  // The path still sees the wins, also without a clock.
  const { bots } = await get<SchoolState>('okul');
  expect(bots).toMatchObject({ tekir: { lost: 1 }, kahveci: { won: 0, drawn: 1, lost: 0, longest: 1 } });
  expect(bots.tekir!.won).toBeGreaterThanOrEqual(2);
});

it('places, teaches and examines the one who asks, and nobody else', async () => {
  expect((await api('POST', 'okul/ders', 'p2', { id: 's1-at', stars: 3 })).status).toBe(409);
  const sit = (grade: number, right: number, key: string, more: object = {}) =>
    api<ExamResponse & Refused>('POST', 'okul/sinav', 'p2', { grade, right, of: 8, key, ...more });
  expect((await sit(1, 8, 'anahtar-0')).status).toBe(409);
  const placed = await api<PlacementResponse>('POST', 'okul/yerlestirme', 'p2', { start: 'none', answers: [], player: 'p1' });
  expect(placed).toMatchObject({ status: 200, body: { test: 300, grade: 1, rating: [1200, 300], state: { grade: 1, elo: 300, placed: { elo: 300 } } } });
  expect((await api('POST', 'okul/yerlestirme', 'p2', { start: 'new', answers: [] })).status).toBe(400);
  expect((await api<PlacementResponse>('POST', 'okul/yerlestirme', 'p2', { start: 'none', answers: [] })).body.rating).toEqual([300, 300]);

  const learn = (body: object) => api<SchoolState>('POST', 'okul/ders', 'p2', body);
  expect((await learn({ id: 's1-at', stars: 2 })).body.done).toEqual({ 's1-at': 2 });
  expect((await learn({ id: 's1-at', stars: 1 })).body.done).toEqual({ 's1-at': 2 });
  expect((await learn({ id: 's1-at', stars: 3 })).body).toMatchObject({ done: { 's1-at': 3 }, elo: 300 });
  expect((await learn({ id: 's1-at', stars: 4 })).status).toBe(400);
  expect((await learn({ id: 's9-yok', stars: 3 })).status).toBe(404);
  expect((await learn({ id: 's2-deger', stars: 3 })).status).toBe(403);

  const failed = await sit(1, 5, 'anahtar-1');
  const elo = afterExam(300, { from: 100, to: 400 }, false);
  expect(failed.body).toMatchObject({ passed: false, rating: [300, Math.round(elo)] });
  expect((await sit(1, 5, 'anahtar-2')).body.rating).toBeNull();
  const [one, two] = await Promise.all([sit(1, 6, 'anahtar-3'), sit(1, 6, 'anahtar-3')]);
  expect(one.body).toEqual(two.body);
  expect(one.body).toMatchObject({ passed: true, rating: [Math.round(elo), Math.round(afterExam(elo, { from: 100, to: 400 }, true))] });
  expect(one.body.state).toMatchObject({ grade: 2, results: 0, exams: { 1: { passed: true, tries: 3 } } });
  expect((await learn({ id: 's2-deger', stars: 3 })).status).toBe(200);
  expect((await sit(3, 8, 'anahtar-4')).status).toBe(403);
  for (const more of [{ grade: 0 }, { grade: 9 }, { right: 9 }, { right: 2.5 }, { of: 6 }, { key: 'x' }, { key: 7 }]) {
    expect((await sit(2, 6, 'anahtar-5', more)).status, JSON.stringify(more)).toBe(400);
  }
  expect((await card('p2')).log.map((s) => [s.why, s.rival])).toEqual([['placement', undefined], ['exam', '1'], ['exam', '1']]);

  // p1 was named in the request, but p2 had sent it.
  expect(await get<SchoolState>('okul')).toMatchObject({ grade: null, done: {}, exams: {} });
  const { players } = await get<ClassicTable>('table');
  expect(players.find((p) => p.id === 'p2')).toMatchObject({ grade: 2, results: 0, games: 0 });
  expect(players.find((p) => p.id === 'p1')).toMatchObject({ grade: null, results: 3, games: 0 });
});

it('has one puzzle a day for everybody', async () => {
  const mine = await get<DailyView>('bulmaca');
  expect(mine).toMatchObject({ mine: null, solvers: [], streak: { now: 0, best: 0 }, day: mine.today });
  expect(mine.puzzle.moves.length).toBeGreaterThan(1);
  const { today } = mine;
  const solve = (who: string, body: object) => api<DailyView & Refused>('POST', 'bulmaca', who, { day: today, solved: true, wrong: 0, hints: 0, ms: 1_234.5, ...body });
  expect((await solve('p2', { wrong: 2 })).body).toMatchObject({ mine: { solved: true, wrong: 2 }, streak: { now: 1, best: 1 } });
  expect((await solve('p1', { player: 'p3' })).body.solvers).toEqual([
    { id: 'p2', name: NAMES[1], face: null, clean: false }, { id: 'p1', name: NAMES[0], face: null, clean: true },
  ]);
  // The first result stays.
  expect((await solve('p2', {})).body).toMatchObject({ mine: { wrong: 2 }, puzzle: mine.puzzle });
  expect((await get<DailyView>('bulmaca', 'p3')).mine).toBeNull();
  expect(await get<DailyMonth>('bulmaca/ay', 'p2')).toEqual({ month: today.slice(0, 7), days: { [today]: 'solved' } });
  expect(await get<DailyMonth>(`bulmaca/ay?ay=${today.slice(0, 7)}`)).toEqual({ month: today.slice(0, 7), days: { [today]: 'clean' } });

  // Going back fills the calendar and leaves the streak alone.
  const old = await solve('p2', { day: FIRST_DAY });
  expect(old).toMatchObject({ status: 200, body: { day: FIRST_DAY, today, mine: { solved: true }, solvers: [{ id: 'p2' }], streak: { now: 1, best: 1 } } });
  expect((await solve('p4', { day: FIRST_DAY })).body.streak).toEqual({ now: 0, best: 0 });
  expect((await get<DailyMonth>(`bulmaca/ay?ay=${FIRST_DAY.slice(0, 7)}`, 'p2')).days).toEqual({ [FIRST_DAY]: 'late' });

  const shifted = (day: string, by: number) => new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10);
  const [tomorrow, tooEarly] = [shifted(today, 1), shifted(FIRST_DAY, -1)];
  expect((await api('GET', `bulmaca?gun=${tomorrow}`, 'p1')).status).toBe(403);
  expect((await solve('p3', { day: tomorrow })).status).toBe(403);
  expect((await api('GET', `bulmaca?gun=${tooEarly}`, 'p1')).status).toBe(404);
  expect((await solve('p3', { day: tooEarly })).status).toBe(404);
  expect((await api('GET', `bulmaca/ay?ay=${tooEarly.slice(0, 7)}`, 'p1')).status).toBe(404);
  expect((await api('GET', `bulmaca/ay?ay=${shifted(today, 40).slice(0, 7)}`, 'p1')).status).toBe(403);
  expect((await api('GET', 'bulmaca?gun=yarın', 'p1')).status).toBe(400);
  expect((await api('GET', 'bulmaca/ay?ay=2026', 'p1')).status).toBe(400);
  for (const wrong of [{ day: 5 }, { solved: 1 }, { wrong: -1 }, { hints: 0.5 }, { ms: -1 }, { ms: null }]) {
    expect((await solve('p3', wrong)).status, JSON.stringify(wrong)).toBe(400);
  }
});

it('writes nothing for a page that belongs to somebody else', async () => {
  const [mine, theirs] = [await get<SchoolState>('okul', 'p3'), await get<SchoolState>('okul', 'p4')];
  const { today } = await get<DailyView>('bulmaca', 'p4');
  const { games: [game] } = await get<GamePage>('games?source=bot&limit=1');
  for (const by of ['p3', 'p9', '', null, 4]) {
    for (const [method, path, body] of [
      ['POST', 'games', botGame(20)], ['PUT', `games/${game!.id}/review`, {}], ['POST', 'okul/yerlestirme', { start: 'none', answers: [] }],
      ['POST', 'okul/ders', { id: 's1-at', stars: 3 }], ['POST', 'okul/sinav', { grade: 1, right: 8, of: 8, key: 'anahtar-9' }],
      ['POST', 'bulmaca', { day: today, solved: true, wrong: 0, hints: 0, ms: 1 }],
    ] as const) {
      const answer = await api<Refused>(method, path, 'p4', { ...body, by });
      expect([answer.status, answer.body.error], path).toEqual([401, expect.stringContaining('başka biri')]);
    }
  }
  expect([await get<SchoolState>('okul', 'p3'), await get<SchoolState>('okul', 'p4')]).toEqual([mine, theirs]);
  expect((await get<DailyView>('bulmaca', 'p4')).mine).toBeNull();
  // The right name changes nothing, and it is no other game than the one sent without it.
  const saved = await add('p1', { ...botGame(1), by: 'p1' });
  expect([saved.status, saved.body.id]).toEqual([200, (await add('p1', botGame(1))).body.id]);
});

/** The archive's own file, while the server is away. Windows may hold it for a moment after the server was killed. */
async function inside(work: (db: DatabaseSync) => void): Promise<void> {
  const state = join(server['dir'], 'state');
  const file = readdirSync(state, { recursive: true, encoding: 'utf8' }).find((f) => /Archive[\\/][0-9a-f]{64}\.sqlite$/.test(f));
  for (const end = Date.now() + 15_000; ; await sleep(300)) {
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(join(state, file!));
      db.exec('BEGIN IMMEDIATE');
      work(db);
      db.exec('COMMIT');
      return;
    } catch (e) {
      if (Date.now() > end) throw e;
    } finally {
      db?.close();
    }
  }
}

it('takes over an archive from before: ratings stay, the log is written once', { timeout: 180_000 }, async () => {
  const first = await friendGame('p3', 'p4');
  expect(await card('p4')).toMatchObject({ elo: 1224, results: 1, log: [{ why: 'friend', rival: NAMES[2], ref: first, change: 24 }] });
  const second = await friendGame('p4', 'p3');
  const table = await get<ClassicTable>('table');
  expect(table.duels).toEqual([{ a: 'p3', b: 'p4', aWins: 1, bWins: 1, draws: 0 }]);
  const elo = Object.fromEntries(table.players.map((p) => [p.id, p.elo]));

  await server.stop();
  await inside((db) => {
    // What the version before had: no log, no class, bot games without a change.
    for (const name of ['steps', 'pupils', 'lessons', 'exams', 'daily']) db.exec(`DROP TABLE ${name}`);
    db.exec("UPDATE games SET change = 'null' WHERE source = 'bot'");
    // Rows that should never have been written must not keep the archive from starting.
    for (const [id, change] of [['tuhaf0000001', 'null'], ['tuhaf0000002', '{"w":[1200,']] as const) {
      db.prepare(`INSERT INTO games (id, source, white, black, result, rated, saved, summary, moves, game, change)
        SELECT ?, source, 'p1', 'p2', '1-0', 1, saved, summary, moves, game, ? FROM games WHERE id = ?`).run(id, change, first);
    }
  });
  await server.start();
  const now = await get<ClassicTable>('table');
  expect(Object.fromEntries(now.players.map((p) => [p.id, p.elo]))).toEqual(elo);
  expect(now.duels).toEqual([{ a: 'p1', b: 'p2', aWins: 2, bWins: 0, draws: 0 }, ...table.duels]);
  expect(Object.fromEntries(now.players.map((p) => [p.id, p.results]))).toMatchObject({ p1: 0, p2: 0, p3: 2, p4: 2 });
  const log = await card('p3');
  expect(log.log.map((s) => [s.ref, s.change, s.rival])).toEqual([[first, -24, NAMES[3]], [second, elo.p3! - 1176, NAMES[3]]]);
  expect(await card('p1')).toEqual({ elo: elo.p1, results: 0, peak: elo.p1, log: [] });
  // A bot game from before is not rated when it is sent again, but it counts on the path.
  expect(await add('p1', botGame(1))).toMatchObject({ status: 200, body: { rating: null } });
  expect((await get<SchoolState>('okul')).bots.tekir!.won).toBeGreaterThanOrEqual(2);
  const { games } = await get<GamePage>('games?source=friend');
  expect(games.map((g) => g.change && g.change.w)).toEqual([null, null, [1224, elo.p4], [1200, 1176]]);
  expect(games[2]!.id).toBe(second);

  await server.stop();
  await server.start();
  expect(await card('p3')).toEqual(log);
});
