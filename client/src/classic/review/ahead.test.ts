import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Pos } from '@shared/classic/pos';
import { START_FEN, type Uci } from '@shared/classic/types';

/** Reviews without a browser: the engine is a stand-in that counts what it is asked. */
const asked: { moves: number; nodes: number; engine: number }[] = [];
let engines = 0, open = 0, ms = 1, laptop = true;
vi.mock('../engine', () => ({
  worksQuietly: () => laptop,
  Engine: { start: () => {
    const no = ++engines;
    open++;
    const search = async (job: { moves: Uci[]; nodes: number; lines: number }, cancel?: AbortSignal) => {
      asked.push({ moves: job.moves.length, nodes: job.nodes, engine: no });
      await new Promise((r) => setTimeout(r, ms));
      cancel?.throwIfAborted();
      let pos = Pos.from(START_FEN);
      for (const u of job.moves) pos = pos.play(pos.move(u)!);
      const name = (s: number) => `${'abcdefgh'[s & 7]}${(s >> 3) + 1}`;
      return pos.moves().slice(0, job.lines).map((m, i) => ({ score: { cp: -10 * i }, depth: 12, pv: [name(m.from) + name(m.to)] }));
    };
    return Promise.resolve({ name: 'fake', workers: 2, search, analyse: search, close: () => { open--; } });
  } },
}));
const stored: string[] = [];
vi.mock('../play/archive', () => ({ archive: { review: (id: string) => { stored.push(id); return Promise.resolve({ stored: true }); } } }));
const ahead = await import('./ahead');

const GAME = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 a2a3 h7h6 b2b4 c5b6 h2h3 a7a6 d2d3 d7d6'.split(' ');
const done = (r: { review: { value: unknown } }) => vi.waitFor(() => { if (!r.review.value) throw new Error('not yet'); }, { timeout: 8000, interval: 5 });
beforeEach(() => { ahead.halt(); ahead.rest(); ahead.forgetAll(); asked.length = 0; stored.length = 0; ms = 1; laptop = true; });

describe('reviews that begin before anybody asks', () => {
  it('whoever opens the page finds the run that is there', async () => {
    const first = ahead.review(START_FEN, GAME, { quiet: true });
    expect(ahead.review(START_FEN, [...GAME])).toBe(first);
    await done(first);
    expect(ahead.review(START_FEN, GAME)).toBe(first);
    expect(open).toBe(0);
  });
  it('is stored once, also when the archive names the game later', async () => {
    const run = ahead.review(START_FEN, GAME);
    ahead.review(START_FEN, GAME, { id: 'abc' });
    ahead.review(START_FEN, GAME, { id: 'abc' });
    await done(run);
    await vi.waitFor(() => expect(stored).toEqual(['abc']));
  });
  it('a new game stops the engine', async () => {
    ms = 20;
    const run = ahead.review(START_FEN, GAME);
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0));
    ahead.halt();
    const n = asked.length;
    await new Promise((r) => setTimeout(r, 120));
    expect(asked.length).toBeLessThanOrEqual(n + 2);
    expect(run.review.value).toBeNull();
    expect(open).toBe(0);
  });
  it('what was looked at during the game is not looked at again', async () => {
    ahead.ponder(GAME.slice(0, 12));
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(8), { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 200));
    ahead.pause();
    const early = new Set(asked.filter((a) => a.nodes > 3000).map((a) => `${a.moves}|${a.nodes}`));
    asked.length = 0;
    await done(ahead.review(START_FEN, GAME));
    expect(asked.filter((a) => early.has(`${a.moves}|${a.nodes}`))).toEqual([]);
    expect(open).toBe(0);
  });
  it('never on a phone, and it stops with my move', async () => {
    laptop = false;
    ahead.ponder(GAME);
    await new Promise((r) => setTimeout(r, 600));
    expect(asked).toEqual([]);
    laptop = true;
    ms = 30;
    ahead.ponder(GAME);
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0), { timeout: 5000 });
    ahead.pause();
    const n = asked.length;
    await new Promise((r) => setTimeout(r, 200));
    expect(asked.length).toBe(n);
  });
});
