import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyRequest, DailyView } from '@shared/classic/school/net';

const TODAY = '2027-01-05';
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
vi.stubGlobal('addEventListener', () => undefined);
vi.mock('../net/route', async () => { const { signal } = await import('@preact/signals'); return { path: signal('/arcade'), go: () => undefined }; });
vi.mock('../net/store', async () => { const { signal } = await import('@preact/signals'); return { me: signal(null) }; });

/** The server: who is logged in there, what it has, and how it is doing. */
const server = { who: 'p1', have: {} as Record<string, DailyRequest>, state: 'up' as 'up' | 'down' | 'broken', posts: [] as (DailyRequest & { by: string })[], gets: 0, hold: null as Promise<void> | null };
vi.mock('../net/backend', () => ({
  backend: {
    request: async (_: string, init?: { body?: string }) => {
      const who = server.who;
      if (!init?.body) server.gets++;
      if (server.hold) await server.hold;
      if (server.state === 'down') throw new TypeError('offline');
      if (server.state === 'broken') return new Response('<html>', { status: 502 });
      const no = (status: number) => new Response(JSON.stringify({ error: 'Olmaz.' }), { status });
      let day = TODAY;
      if (init?.body) {
        const sent = JSON.parse(init.body) as DailyRequest & { by: string };
        server.posts.push(sent);
        if (sent.by !== who) return no(401);
        if (sent.day > TODAY) return no(403);
        server.have[`${who} ${sent.day}`] ??= sent;
        day = sent.day;
      }
      const mine = server.have[`${who} ${day}`];
      return new Response(JSON.stringify({ day, today: TODAY, puzzle: {}, solvers: [], streak: { now: 0, best: 0 }, mine: mine ? { solved: mine.solved, wrong: mine.wrong, hints: mine.hints, ms: mine.ms } : null } as unknown as DailyView));
    },
  },
}));

const { me } = await import('../net/store');
const { askDaily, deliverDaily, silent, today, wasDone } = await import('./daily');
const { waiting } = await import('./unsent');
const login = (id: string | null) => { if (id) server.who = id; me.value = id ? { id, name: id } : null; };
const result = (day: string, wrong = 0): DailyRequest => ({ day, solved: true, wrong, hints: 0, ms: 1000 });

beforeEach(() => {
  login(null);
  kept.clear();
  Object.assign(server, { have: {}, state: 'up', posts: [], gets: 0, hold: null });
  login('p1');
});

describe('a result the server has not heard of', () => {
  it('waits on the device and goes with the next visit to a lobby', async () => {
    await askDaily();
    server.state = 'down';
    expect((await deliverDaily(result(TODAY))).left).toBe(true);
    // The slip knows already.
    expect(today.value?.mine?.solved).toBe(true);
    login(null); login('p1');
    server.state = 'up';
    await askDaily();
    expect(server.have[`p1 ${TODAY}`]).toBeTruthy();
    expect(waiting()).toEqual([]);
    expect(today.value?.mine?.solved).toBe(true);
  });
  it('is sent even right after the slip has asked', async () => {
    await askDaily();
    server.state = 'broken';
    await deliverDaily(result(TODAY));
    server.state = 'up';
    await askDaily();
    expect(waiting()).toEqual([]);
  });
  it('is the first one of its day', async () => {
    server.state = 'down';
    await deliverDaily(result(TODAY, 1));
    await deliverDaily(result(TODAY, 5));
    await deliverDaily(result('2027-01-04', 2));
    server.state = 'up';
    await deliverDaily();
    expect(server.posts.map((r) => [r.day, r.wrong, r.by])).toEqual([[TODAY, 1, 'p1'], ['2027-01-04', 2, 'p1']]);
  });
  it('belongs to its player, also when the server knows better than the page who is there', async () => {
    server.state = 'down';
    await deliverDaily(result(TODAY));
    server.state = 'up';
    login('p2');
    expect(waiting()).toEqual([]);
    await askDaily();
    expect(server.posts).toEqual([]);
    expect(today.value?.mine).toBeNull();
    // Another tab has changed the player: the page still says p1.
    login('p1'); server.who = 'p2';
    expect((await deliverDaily()).left).toBe(true);
    expect(waiting()).toHaveLength(1);
    expect(server.have).toEqual({});
    server.who = 'p1';
    await deliverDaily();
    expect(Object.keys(server.have)).toEqual([`p1 ${TODAY}`]);
  });
  it('does not block the others when it will never be taken', async () => {
    server.state = 'down';
    await deliverDaily(result('2027-02-01'));
    await deliverDaily(result(TODAY));
    server.state = 'up';
    expect((await deliverDaily()).left).toBe(false);
    expect(Object.keys(server.have)).toEqual([`p1 ${TODAY}`]);
    expect(waiting()).toEqual([]);
  });
});

describe('another player on the same page', () => {
  it('does not see what the one before has done', async () => {
    await deliverDaily(result(TODAY));
    kept.set('gunluk-p1', new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10));
    expect([today.value?.mine?.solved, wasDone()]).toEqual([true, true]);
    login('p2');
    expect([today.value, wasDone()]).toEqual([null, false]);
    await askDaily();
    expect(server.gets).toBe(1);
    expect(today.value).toMatchObject({ day: TODAY, mine: null });
  });
  it('does not get an answer that was on its way', async () => {
    server.have[`p1 ${TODAY}`] = result(TODAY);
    let go!: () => void;
    server.hold = new Promise((done) => { go = done; });
    const late = askDaily();
    login('p2');
    server.hold = null;
    await askDaily();
    go();
    await late;
    expect(today.value?.mine).toBeNull();
    expect(silent.value).toBe(false);
  });
});
