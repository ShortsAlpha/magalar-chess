import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { START_FEN } from '@shared/classic/types';
import { readInfo, UciEngine, type Port } from './uci';

/** Answers like an engine, but only when told to. */
function fake(answers = true) {
  const sent: string[] = [];
  const port: Port & { closed: boolean } = {
    onLine: null, onDeath: null, closed: false,
    send(line) {
      sent.push(line);
      if (answers && line === 'uci') { port.onLine!('id name Fake 1'); port.onLine!('uciok'); }
      if (answers && line === 'isready') port.onLine!('readyok');
    },
    close() { port.closed = true; },
  };
  return { port, sent, say: (l: string) => port.onLine!(l) };
}

describe('reading engine output', () => {
  it('turns scores to White and keeps mates', () => {
    const line = 'info depth 12 seldepth 18 multipv 2 score cp -35 nodes 9000 nps 120000 time 75 pv e7e5 g1f3';
    expect(readInfo(line, true)).toEqual({ rank: 2, bound: false, nps: 120000, line: { score: { cp: 35 }, depth: 12, pv: ['e7e5', 'g1f3'] } });
    expect(readInfo(line, false)!.line.score).toEqual({ cp: -35 });
    expect(readInfo('info depth 9 score mate -3 pv a1a2', true)!.line.score).toEqual({ mate: 3 });
    expect(Object.is(readInfo('info depth 9 score cp 0 pv a7a6', true)!.line.score.cp, 0)).toBe(true);
    expect(readInfo('info depth 9 score cp 20 lowerbound nodes 1 pv a1a2', false)!.bound).toBe(true);
    expect(readInfo('info string NNUE evaluation enabled', false)).toBeNull();
    expect(readInfo('info depth 3 currmove e2e4 currmovenumber 1', false)).toBeNull();
  });
});

describe('talking to the engine', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('sends position and limits, returns the lines in order', async () => {
    const f = fake(), engine = await UciEngine.open(f.port, { Hash: 32 });
    expect(engine.name).toBe('Fake 1');
    const seen: number[] = [];
    const found = engine.search({ startFen: START_FEN, moves: ['e2e4'], lines: 2, nodes: 500, only: ['e7e5', 'c7c5'] }, undefined, (l) => seen.push(l.length));
    expect(f.sent).toContain(`position fen ${START_FEN} moves e2e4`);
    expect(f.sent.at(-1)).toBe('go nodes 500 searchmoves e7e5 c7c5');
    f.say('info depth 5 multipv 1 score cp -20 pv e7e5');
    f.say('info depth 5 multipv 2 score cp -40 pv c7c5');
    f.say('bestmove e7e5 ponder g1f3');
    expect(await found).toMatchObject({ best: 'e7e5', lines: [{ score: { cp: 20 } }, { score: { cp: 40 } }] });
    expect(seen.at(-1)).toBe(2);
  });
  it('has no best move in a finished game', async () => {
    const f = fake(), engine = await UciEngine.open(f.port);
    const found = engine.search({ startFen: START_FEN, depth: 1 });
    f.say('bestmove (none)');
    expect(await found).toEqual({ best: null, lines: [], nps: 0 });
  });
  it('stops when aborted, waits for the engine to let go, and can go on', async () => {
    const f = fake(), engine = await UciEngine.open(f.port), stop = new AbortController();
    const found = engine.search({ startFen: START_FEN, infinite: true }, stop.signal);
    stop.abort();
    expect(f.sent.at(-1)).toBe('stop');
    f.say('bestmove e2e4');
    await expect(found).rejects.toThrow(/abort/i);
    const again = engine.search({ startFen: START_FEN, depth: 1 });
    f.say('bestmove d2d4');
    expect((await again).best).toBe('d2d4');
  });
  it('puts the options of a weak opponent back afterwards', async () => {
    const f = fake(), engine = await UciEngine.open(f.port);
    const weak = engine.search({ startFen: START_FEN, depth: 1, options: { 'Skill Level': 2 } });
    f.say('bestmove e2e4');
    await weak;
    const strong = engine.search({ startFen: START_FEN, depth: 1 });
    f.say('bestmove e2e4');
    await strong;
    expect(f.sent.filter((l) => l.includes('Skill Level'))).toEqual(['setoption name Skill Level value 2', 'setoption name Skill Level value 20']);
  });
  it('gives up on a silent engine, but not while it is still downloading', async () => {
    const f = fake(false);
    let error = '';
    const opened = UciEngine.open(f.port, {}, 1000).catch((e: Error) => { error = e.message; });
    await vi.advanceTimersByTimeAsync(900);
    f.port.onProgress!();
    await vi.advanceTimersByTimeAsync(900);
    expect(error).toBe('');
    await vi.advanceTimersByTimeAsync(200);
    await opened;
    expect(error).toMatch(/no answer/);
    expect(f.port.closed).toBe(true);
  });
  it('fails a running search when the engine dies', async () => {
    const f = fake(), engine = await UciEngine.open(f.port);
    const found = engine.search({ startFen: START_FEN, infinite: true });
    f.port.onDeath!('crashed');
    await expect(found).rejects.toThrow('crashed');
    expect(engine.dead).toBe('crashed');
  });
});
