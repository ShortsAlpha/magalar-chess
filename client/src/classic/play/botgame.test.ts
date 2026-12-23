import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pos } from '@shared/classic/pos';
import { START_FEN } from '@shared/classic/types';

/** The bot game without a browser: storage, the page's events and the engine are stand-ins, the clock is a fake one. */
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal('addEventListener', () => undefined);
vi.stubGlobal('removeEventListener', () => undefined);
/** How long the engine takes; it plays the first legal move. */
let engineMs = 100;
vi.mock('../engine', () => ({
  worksQuietly: () => false,
  Engine: { start: () => Promise.resolve({
    search: ({ moves }: { moves: string[] }) => new Promise((done) => setTimeout(() => {
      let pos = Pos.from(START_FEN);
      for (const u of moves) pos = pos.play(pos.move(u)!);
      const m = pos.moves()[0]!, name = (s: number) => `${'abcdefgh'[s & 7]}${(s >> 3) + 1}`;
      done({ best: null, nps: 0, lines: [{ score: { cp: 0 }, depth: 5, pv: [name(m.from) + name(m.to)] }] });
    }, engineMs)),
    close: () => undefined,
  }) },
}));
vi.mock('../../audio', () => ({ sound: new Proxy({}, { get: () => () => undefined }), playBeat: () => undefined, quietly: () => undefined }));
vi.mock('../../net/store', () => ({ say: () => undefined, me: { peek: () => ({ id: 'p1' }) } }));
vi.mock('./archive', () => ({ archive: { add: () => new Promise(() => undefined) } }));
const game = await import('./botgame');

const MINUTE = 60_000;
let leave: (() => void) | null = null;
beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); engineMs = 100; });
afterEach(() => { leave?.(); leave = null; game.forget(); vi.useRealTimers(); });
/** Time in which the page does not run: a sleeping phone, a closed lid. Timers stand still, the clock on the wall does not. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);
const both = async () => {
  game.begin('berber', 'w', '5+0');
  leave = game.arrive();
  game.playMine({ from: 'e2', to: 'e4' });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(game.match.value!.moves.length).toBe(2);
};

describe('the clocks of a bot game', () => {
  it('never flags the bot for time the page was asleep', async () => {
    await both();
    engineMs = 2000;
    game.playMine({ from: 'd2', to: 'd4' });
    await vi.advanceTimersByTimeAsync(500);
    const left = game.leftOf(game.match.value!, 'b')!;
    sleep(20 * MINUTE);
    game.watchClocks();
    expect(game.match.value!.result).toBeNull();
    expect(game.leftOf(game.match.value!, 'b')!).toBeGreaterThan(left - 5000);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(game.match.value!.moves.length).toBe(4);
  });
  it('nor for a page that was closed on its move, however it is opened again', async () => {
    await both();
    engineMs = 5000;
    game.playMine({ from: 'd2', to: 'd4' });
    await vi.advanceTimersByTimeAsync(300);
    leave!();
    sleep(20 * MINUTE);
    // The screen draws and looks at the flags before it has properly arrived.
    game.watchClocks();
    expect(game.leftOf(game.match.value!, 'b')!).toBeGreaterThan(4 * MINUTE);
    leave = game.arrive();
    game.watchClocks();
    expect(game.match.value!.result).toBeNull();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(game.match.value!.moves.length).toBe(4);
  });
  it('my own clock runs on while I am away', async () => {
    await both();
    leave!();
    sleep(6 * MINUTE);
    leave = game.arrive();
    game.watchClocks();
    expect(game.match.value!.result).toEqual({ result: '0-1', reason: 'time' });
  });
  it('the bot can still lose on time while the page is awake', async () => {
    await both();
    engineMs = 10 * MINUTE;
    game.playMine({ from: 'd2', to: 'd4' });
    for (let i = 0; i < 1300 && !game.match.value!.result; i++) { await vi.advanceTimersByTimeAsync(250); game.watchClocks(); }
    expect(game.match.value!.result).toEqual({ result: '1-0', reason: 'time' });
  });
});

describe('simple endings', () => {
  it('from 1200 upwards the bots ask the engine for the way and follow it', async () => {
    const { work, decide } = await import('./brain');
    const { botOf } = await import('./bots');
    const pos = Pos.from('8/8/8/3k4/8/8/1Q6/4K3 w - - 0 1');
    const lines = [{ score: { mate: 9 }, depth: 20, pv: ['b2c3'] }, { score: { mate: 14 }, depth: 20, pv: ['e1e2'] }];
    for (const id of ['berber', 'emekli', 'ogretmen'] as const) {
      expect(work(botOf(id)!, pos).lines).toBe(1);
      for (let i = 0; i < 20; i++) expect(decide(botOf(id)!, pos, lines, null, null)!.move).toBe('b2c3');
    }
    expect(work(botOf('taksici')!, pos).lines).toBeGreaterThan(1);
  });
});

describe('a move made while the bot thinks', () => {
  const waiting = async () => {
    await both();
    engineMs = 1000;
    game.playMine({ from: 'd2', to: 'd4' });
    await vi.advanceTimersByTimeAsync(200);
    expect(game.match.value!.moves.length).toBe(3);
  };
  it('is played right after the reply', async () => {
    await waiting();
    game.premove.value = { from: 'g1', to: 'f3' };
    while (game.match.value!.moves.length < 4) await vi.advanceTimersByTimeAsync(50);
    expect(game.premove.value).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(game.match.value!.moves[4]).toBe('g1f3');
    expect(game.premove.value).toBeNull();
  });
  it('is forgotten when it is not legal any more, or taken back, or the game ends', async () => {
    await waiting();
    game.premove.value = { from: 'g1', to: 'g5' };
    await vi.advanceTimersByTimeAsync(40_000);
    expect(game.match.value!.moves.length).toBe(4);
    expect(game.premove.value).toBeNull();
    game.playMine({ from: 'b1', to: 'c3' });
    game.premove.value = { from: 'g1', to: 'f3' };
    game.premove.value = null;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(game.match.value!.moves.length).toBe(6);
    game.playMine({ from: 'g1', to: 'h3' });
    game.premove.value = { from: 'h3', to: 'g5' };
    game.giveUp();
    expect(game.premove.value).toBeNull();
  });
});
