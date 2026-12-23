import { describe, expect, it, vi } from 'vitest';
import { CAST } from '@shared';
import { Pos } from '@shared/classic/pos';
import { START_FEN, type EngineLine, type Uci } from '@shared/classic/types';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal('addEventListener', () => undefined);
vi.mock('../engine', () => ({ worksQuietly: () => false, Engine: { start: () => new Promise(() => undefined) } }));
vi.mock('../../net/store', async () => { const { signal } = await import('@preact/signals'); return { me: signal({ id: 'p1', name: 'Ada' }), lobby: signal(null), say: () => undefined }; });
vi.mock('./live', async () => { const { signal } = await import('@preact/signals'); return { table: signal(null) }; });
vi.mock('../../ui/faces', () => ({ followed: () => false }));
vi.mock('../../ui/talk', () => ({ Chat: class { hear() {} clear() {} } }));
vi.mock('../../audio', () => ({ sound: new Proxy({}, { get: () => () => undefined }), playBeat: () => undefined, quietly: () => undefined }));
const pages: { white: { name: string; id?: string }; black: { name: string; id?: string } }[][] = [];
vi.mock('./archive', () => ({ archive: { list: ({ before }: { before?: string }) => { const i = Number(before ?? 0); return Promise.resolve({ games: pages[i] ?? [], next: pages[i + 1] ? String(i + 1) : null }); } } }));

const { BOTS, botOf } = await import('./bots');
const { decide } = await import('./brain');
const { liking, nap } = await import('./character');
const { momentsOf } = await import('./remarks');
const { beaten, lookUp, nextUp, won } = await import('./ladder');

const move = (pos: Pos, uci: Uci) => pos.move(uci)!;
describe('the regulars of the coffeehouse', () => {
  it('are the twelve of the cast who play Klasik', () => {
    expect(BOTS.map((b) => b.id)).toEqual(CAST.filter((c) => c.klasik !== null).sort((a, b) => a.klasik! - b.klasik!).map((c) => c.id));
    expect(BOTS).toHaveLength(12);
    for (const b of BOTS) expect(b.text).toMatch(/[.!]$/);
  });
  it('have their likings, and all of them are small', () => {
    const pos = Pos.from('r2qk2r/ppp2ppp/2n2n2/3pp3/3PP3/2N2N2/PPP2PPP/R2QKB1R w KQkq - 0 7');
    for (const b of BOTS) for (const m of pos.moves()) expect(Math.abs(liking(b.manner, pos, m))).toBeLessThan(b.rating < 300 ? 200 : 75);
    // Bakkal Naciye swaps when she is ahead, not when she is behind.
    const ahead = move(pos, 'c3d5');
    expect(liking('ledger', pos, ahead)).toBeLessThan(40);
    const trade = Pos.from('4k3/8/3b4/8/5B2/8/PPP5/4K3 w - - 0 1');
    expect(liking('ledger', trade, move(trade, 'f4d6'))).toBeGreaterThan(30);
    const behind = Pos.from('4k3/ppp5/3b4/8/5B2/8/8/4K3 w - - 0 1');
    expect(liking('ledger', behind, move(behind, 'f4d6'))).toBeLessThan(0);
    // Taksici Rıza is drawn to the other king.
    const start = Pos.from('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
    expect(liking('rush', start, move(start, 'd1h5'))).toBeGreaterThan(liking('rush', start, move(start, 'd1e2')) + 15);
  });
  it('the cat dozes off, but never in check, and wakes up with a stroke of luck', () => {
    const cat = botOf('tekir')!, pos = Pos.from(START_FEN);
    const lines: EngineLine[] = pos.moves().slice(0, 12).map((m, i) => ({ score: { cp: 30 - 20 * i }, depth: 6, pv: [`${'abcdefgh'[m.from & 7]}${(m.from >> 3) + 1}${'abcdefgh'[m.to & 7]}${(m.to >> 3) + 1}`] }));
    expect(decide(cat, pos, lines, null, null, () => 0.01)!.move).toBe(lines[0]!.pv[0]);
    const sleepy = decide(cat, pos, lines, null, null, () => 0.1)!;
    expect(pos.move(sleepy.move)!.piece.t).toBe('p');
    expect(nap(Pos.from('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1'), Pos.from('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1').moves(), Math.random)).toBeNull();
    for (let i = 0; i < 60; i++) expect(pos.move(decide(cat, pos, lines, null, null)!.move)).toBeTruthy();
  });
});

describe('what they talk about', () => {
  const game = (moves: string, side: 'w' | 'b' = 'w', result: Parameters<typeof momentsOf>[0]['result'] = null) => ({
    v: 2 as const, key: 'x', bot: 'berber' as const, side, time: 'unlimited' as const, startedAt: 0, moves: moves ? moves.split(' ') : [], lefts: [], left: null, at: 0, result, saved: null,
  });
  it('pieces, checks and castling as everybody sees them', () => {
    expect(momentsOf(game('e2e4 e7e5'), null)).toEqual([]);
    expect(momentsOf(game('e2e4 d7d5 e4d5'), null)).toEqual([]);
    expect(momentsOf(game('b1c3 d7d5 c3d5 d8d5'), null)).toEqual(['capture']);
    expect(momentsOf(game('e2e4 g8f6 b1c3 f6e4 c3e4'), null)).toEqual(['captured']);
    expect(momentsOf(game('d2d4 e7e6 c2c4 f8b4'), null)).toEqual(['check']);
    expect(momentsOf(game('e2e4 e7e5 g1f3 g8f6 b1c3 f8c5 a2a3 e8g8'), null)).toEqual(['castle']);
  });
  it('a mistake only after the reply that made the most of it, and never before it', () => {
    const line = 'b1c3 d7d5 c3d5 d8d5';
    expect(momentsOf(game(line), { ply: 2, lost: 30, used: true })[0]).toBe('blunder');
    // The bot has not seen it either: a remark would be a hint.
    expect(momentsOf(game(line), { ply: 2, lost: 30, used: false })).toEqual(['capture']);
    // My move is made, the answer is not: whatever is known stays unsaid.
    expect(momentsOf(game('b1c3 d7d5 c3d5'), { ply: 2, lost: 30, used: true })).toEqual([]);
    // Something thought about an earlier move is stale.
    expect(momentsOf(game(line), { ply: 0, lost: 30, used: true })).toEqual(['capture']);
    expect(momentsOf(game('e2e4 e7e5'), { ply: 0, lost: -12, used: true })).toEqual(['good']);
  });
  it('the end, seen from the bot', () => {
    expect(momentsOf(game('e2e4 e7e5', 'w', { result: '1-0', reason: 'resign' }), null)).toEqual(['loss']);
    expect(momentsOf(game('e2e4 e7e5', 'b', { result: '1-0', reason: 'mate' }), null)).toEqual(['mate']);
    expect(momentsOf(game('e2e4 e7e5', 'b', { result: '1-0', reason: 'time' }), null)).toEqual(['win']);
    expect(momentsOf(game('e2e4 e7e5', 'b', { result: '1/2-1/2', reason: 'threefold' }), null)).toEqual(['draw']);
  });
});

describe('the ladder', () => {
  it('suggests the next rung, and in the end whoever was left out', () => {
    expect(nextUp(new Set())).toBe('tekir');
    expect(nextUp(new Set(['cirak', 'berber']))).toBe('balikci');
    expect(nextUp(new Set(['kahveci']))).toBe('tekir');
    expect(nextUp(new Set(BOTS.map((b) => b.id)))).toBeNull();
  });
  it('remembers wins per player and asks the archive for older ones', async () => {
    won('p1', 'cirak');
    expect([...beaten.value]).toEqual(['cirak']);
    pages.push([{ white: { name: 'Ada', id: 'p1' }, black: { name: 'Berber Nuri' } }], [{ white: { name: 'Tekir' }, black: { name: 'Ada', id: 'p1' } }, { white: { name: 'Eski Bot' }, black: { name: 'Ada', id: 'p1' } }]);
    await lookUp('p1');
    expect([...beaten.value].sort()).toEqual(['berber', 'cirak', 'tekir']);
    won('p2', 'terzi');
    expect([...beaten.value]).toEqual(['terzi']);
    pages.length = 0;
    await lookUp('p1');
    expect(beaten.value.has('berber')).toBe(true);
  });
});
