import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Wire } from './backend';

/** Timers and Date on one hand-driven clock. `hidden` runs timers once a minute, as Chrome does in background tabs. */
class Clock {
  now = 1_700_000_000_000;
  hidden = false;
  private next = 1;
  private jobs = new Map<number, { at: number; run: () => void; network: boolean }>();
  after = (run: () => void, ms = 0, network = false): number => {
    this.jobs.set(this.next, { at: this.now + ms, run, network });
    return this.next++;
  };
  cancel = (id?: number) => { if (id !== undefined) this.jobs.delete(id); };
  private due(job: { at: number; network: boolean }): number {
    return this.hidden && !job.network ? Math.ceil(job.at / 60_000) * 60_000 : job.at;
  }
  async run(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      const [id, job] = [...this.jobs].sort((a, b) => this.due(a[1]) - this.due(b[1]) || a[0] - b[0])[0] ?? [];
      if (!job || this.due(job) > end) break;
      this.jobs.delete(id!);
      this.now = Math.max(this.now, this.due(job));
      job.run();
      await settled();
    }
    this.now = end;
  }
  /** The machine sleeps: time passes, nothing runs. */
  sleep(ms: number): void { this.now += ms; }
}
const { setTimeout: realTimeout } = globalThis;
const settled = () => new Promise((done) => realTimeout(done, 0));

let clock: Clock;
let opened: number[];
let pings: number[];
/** What the far end does with a connection and with a ping. The first `dead` wires get no answer whatever `answers` says. */
let line: { accepts: boolean; answers: boolean; dead: number };
let page: { hidden: boolean; show: () => void };
let http: (path: string) => Promise<Response>;
const forever = new Promise<never>(() => {});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.resetModules();
  clock = new Clock();
  opened = [];
  pings = [];
  line = { accepts: true, answers: true, dead: 0 };
  http = async (path) => (path === '/api/me' ? json({ me: { id: 'p1', name: 'Oyuncu 1' }, invite: 'x' }) : json({}, 426));
  vi.stubGlobal('setTimeout', clock.after);
  vi.stubGlobal('clearTimeout', clock.cancel);
  vi.stubGlobal('setInterval', () => 0);
  vi.spyOn(Date, 'now').mockImplementation(() => clock.now);
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('location', { pathname: '/', origin: 'http://test', search: '' });
  let shown = () => {};
  page = { hidden: false, show: () => shown() };
  vi.stubGlobal('document', Object.assign(page, { addEventListener: (_: string, run: () => void) => { shown = run; } }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function wired(greeting: unknown = { t: 'hello' }) {
  const { backend } = await import('./backend');
  backend.request = (path) => http(path);
  backend.open = () => {
    const nth = opened.push(clock.now);
    let closed = false;
    const say = (msg: unknown) => clock.after(() => { if (!closed) wire.onmessage?.({ data: JSON.stringify(msg) } as MessageEvent); }, 50, true);
    const wire: Wire = {
      onopen: null, onmessage: null, onclose: null,
      send() {
        pings.push(clock.now);
        if (line.answers && nth > line.dead) say({ t: 'pong', c: clock.now, now: clock.now });
      },
      close() { closed = true; },
    };
    clock.after(() => {
      if (closed) return;
      if (!line.accepts) return wire.onclose?.({ code: 1006 } as CloseEvent);
      wire.onopen?.(new Event('open'));
      say(greeting);
    }, 50, true);
    return wire;
  };
}

async function openLink() {
  await wired();
  const { Link } = await import('./link');
  const link: InstanceType<typeof Link<unknown, unknown>> = new Link<unknown, unknown>({ onMessage() {}, ping() { link.send({ t: 'ping' }); return 10_000; } });
  link.start('/api/ws/room/CAY7K');
  await clock.run(1000);
  expect(link.state.value).toBe('open');
  return link;
}

test('a quiet room in a hidden tab keeps its line', async () => {
  const link = await openLink();
  clock.hidden = page.hidden = true;
  await clock.run(30 * 60_000);
  expect(link.state.value).toBe('open');
  expect(opened).toHaveLength(1);
  expect(pings.length).toBeGreaterThan(25);
});

test('a dead line is noticed by the unanswered ping', async () => {
  const link = await openLink();
  line.answers = false;
  const cut = clock.now;
  await clock.run(25_000);
  expect(opened.length).toBeGreaterThan(1);
  expect(opened[1]! - cut).toBeLessThan(20_000);
  line.answers = true;
  await clock.run(20_000);
  expect(link.state.value).toBe('open');
});

test('an answer that waited while the machine slept still counts', async () => {
  await openLink();
  await clock.run(9100);
  expect(pings.at(-1)).toBe(clock.now - 50);
  clock.sleep(600_000);
  await clock.run(5000);
  expect(opened).toHaveLength(1);
});

test('coming back to a page asks at once, and replaces a line that died meanwhile', async () => {
  const link = await openLink();
  clock.hidden = page.hidden = true;
  page.show();
  line.dead = 1;
  clock.sleep(30_000);
  clock.hidden = page.hidden = false;
  const back = clock.now;
  page.show();
  expect(pings.at(-1)).toBe(back);
  await clock.run(5000);
  expect(link.state.value).toBe('open');
  expect(opened).toHaveLength(2);
});

test('requests that never answer do not hold up the next attempt', async () => {
  const link = await openLink();
  http = () => forever;
  line.accepts = line.answers = false;
  await clock.run(60_000);
  expect(link.state.value).toBe('down');
  expect(opened.length).toBeGreaterThan(5);
  line.accepts = line.answers = true;
  await clock.run(13_000);
  expect(link.state.value).toBe('open');
});

test('a refused line stops for a lost session and for a missing room', async () => {
  const link = await openLink();
  line.accepts = line.answers = false;
  http = async () => json({ error: 'Önce giriş yap.' }, 401);
  await clock.run(30_000);
  expect(link.state.value).toBe('expired');
  http = async (path) => (path === '/api/me' ? json({ me: { id: 'p1', name: 'Oyuncu 1' }, invite: 'x' }) : json({}, 404));
  link.start('/api/ws/room/YOKKI');
  await clock.run(3000);
  expect(link.state.value).toBe('missing');
  const tries = opened.length;
  await clock.run(60_000);
  expect(opened).toHaveLength(tries);
});

test.each([['simsek', 5000], ['meydan', 10_000]] as const)('%s asks every %i ms', async (mode, every) => {
  const { createGame, deflateView, viewFor } = await import('@shared');
  const game = createGame({
    mode, board: 'hex', teams: 'ffa', turnMs: 20_000, seed: 1,
    seats: [0, 1].map((seat) => ({ seat, name: `Oyuncu ${seat + 1}`, playerId: `p${seat + 1}`, bot: false, team: seat })),
  }, clock.now);
  await wired({ t: 'game', seq: 1, now: clock.now, events: [], view: deflateView(viewFor(game, 0)), full: true });
  const { enterRoom } = await import('./store');
  enterRoom('CAY7K');
  await clock.run(12_000);
  const from = pings.length;
  await clock.run(30_000);
  expect(pings.length - from).toBe(30_000 / every);
});

test('every request has a time limit', async () => {
  const { backend } = await import('./backend');
  const limit = vi.spyOn(AbortSignal, 'timeout');
  const fetched = vi.fn(async (_path: string, _init?: RequestInit) => json({}));
  vi.stubGlobal('fetch', fetched);
  await backend.request('/api/me');
  expect(limit).toHaveBeenCalledWith(8000);
  expect(fetched.mock.calls[0]![1]!.signal).toBe(limit.mock.results[0]!.value);
});
