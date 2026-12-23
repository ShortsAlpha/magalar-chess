import { describe, expect, it } from 'vitest';
import { withMotifs } from '@shared/classic/coach';
import { clockLeft, MAX_PLIES, MAX_REVIEW, type TimeId } from '@shared/classic/net';
import { openBook } from '@shared/classic/openings';
import { makeReview } from '@shared/classic/review';
import { parsePgn, timeSpent } from '@shared/classic/rules';
import { REVIEW_VERSION, START_FEN, type Color, type Review } from '@shared/classic/types';
import { briefOf, checkGame, checkReview, depthOf } from '../worker/classic/checks';
import { abandon, advance, canMate, clockOf, draw, dueAt, move, newGame, record, resign, SAME, takeback, type LiveGame } from '../worker/classic/game';
import { CLUB, FAMOUS, fromRecord, recorded } from './classic/games';

const T = 1_000_000;
const start = (time: TimeId = '5+0') => newGame('abc', 'p1', 'p2', time, T);
/** Plays moves one second apart and returns the time after the last one. */
function play(g: LiveGame, moves: string, from = T): number {
  let now = from;
  for (const uci of moves.split(' ')) expect(move(g, g.moves.length % 2 ? 'b' : 'w', g.moves.length, uci, (now += 1_000))).toBeNull();
  return now;
}
const left = (g: LiveGame, side: Color, now: number) => clockLeft(clockOf(g)!, side, now);

describe('clocks', () => {
  it('start once both have moved', () => {
    const g = start();
    play(g, 'e2e4');
    expect(clockOf(g)!.running).toBeNull();
    const now = play(g, 'e7e5', T + 30_000);
    expect(g.moves.map((m) => m.left)).toEqual([300_000, 300_000]);
    expect(clockOf(g)!.running).toBe('w');
    expect(left(g, 'w', now + 5_000)).toBe(295_000);
    expect(left(g, 'b', now + 5_000)).toBe(300_000);
    expect(move(g, 'w', 2, 'g1f3', now + 5_000)).toBeNull();
    expect(g.left!.w).toBe(295_000);
  });

  it.each([['5+0', 300_000], ['60+0', 3_600_000]] as const)('let the flag fall to the millisecond at %s, also long afterwards', (time, base) => {
    for (const late of [0, 86_400_000]) {
      const g = start(time);
      const now = play(g, 'e2e4 e7e5');
      expect(dueAt(g)).toBe(now + base);
      expect(advance(g, now + base - 1)).toBe(false);
      expect(advance(g, now + base + late)).toBe(true);
      expect(g.result).toEqual({ result: '0-1', reason: 'time' });
      expect(g.left).toEqual({ w: 0, b: base });
      expect(advance(g, now + 1e9)).toBe(false);
    }
  });

  it('call the game off when a first move does not come', () => {
    const g = start();
    expect(dueAt(g)).toBe(T + 60_000);
    play(g, 'e2e4', T + 50_000);
    expect(advance(g, T + 60_000)).toBe(false);
    expect(advance(g, T + 111_000)).toBe(true);
    expect(g.result!.reason).toBe('aborted');
  });

  it('are absent without a time control', () => {
    const g = start('unlimited');
    play(g, 'e2e4 e7e5');
    expect([clockOf(g), dueAt(g), g.moves[0]!.left]).toEqual([null, null, null]);
    abandon(g, T);
    expect(g.result).toEqual({ result: '*', reason: 'abandoned' });
  });

  it('give a draw when the other side could never mate', () => {
    const fen = (men: string) => `${men} w - - 0 1`;
    expect(canMate(fen('4k3/8/8/8/8/8/4P3/4K3'), 'w')).toBe(true);
    expect(canMate(fen('4k3/8/8/8/8/8/4P3/4K3'), 'b')).toBe(false);
    expect(canMate(fen('4k1n1/8/8/8/8/8/4P3/4K3'), 'b')).toBe(false);
    expect(canMate(fen('4k1b1/8/8/8/8/8/4P3/4K3'), 'b')).toBe(false);
    expect(canMate(fen('4k1bn/8/8/8/8/8/8/4K3'), 'b')).toBe(true);
    expect(canMate(fen('4k1nn/8/8/8/8/8/8/4K3'), 'b')).toBe(false);
    expect(canMate(fen('4k1nn/8/8/8/8/8/4P3/4K3'), 'b')).toBe(true);
    const g = start('60+0');
    const now = play(g, 'e2e4 e7e5');
    g.fen = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    advance(g, now + 3_600_000);
    expect(g.result).toEqual({ result: '1/2-1/2', reason: 'timeMaterial' });
  });
});

describe('moves', () => {
  it('are refused when illegal, stale or out of turn, and ignored when sent twice', () => {
    const g = start();
    expect(move(g, 'b', 0, 'e7e5', T)).toContain('Sıra');
    expect(move(g, 'w', 0, 'e2e5', T)).toContain('kurallara');
    expect(move(g, 'w', 0, 'e2e4', T)).toBeNull();
    expect(move(g, 'w', 0, 'e2e4', T)).toBe(SAME);
    expect(move(g, 'w', 0, 'd2d4', T)).toContain('değişti');
    expect(move(g, 'w', 1, 'd2d4', T)).toContain('Sıra');
    expect(g.moves).toHaveLength(1);
  });

  it('end the game by mate, stalemate and repetition', () => {
    const mate = start();
    play(mate, 'f2f3 e7e5 g2g4 d8h4');
    expect(mate.result).toEqual({ result: '0-1', reason: 'mate' });
    expect(clockOf(mate)!.running).toBeNull();
    expect(move(mate, 'w', 4, 'e2e4', T)).toBe(SAME);
    const again = start();
    play(again, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
    expect(again.result!.reason).toBe('threefold');
    const stale = start();
    play(stale, 'e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6');
    expect(stale.result!.reason).toBe('stalemate');
  });

  it('need the piece for a promotion', () => {
    const g = start();
    play(g, 'a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 b8c6');
    expect(move(g, 'w', 8, 'b7a8', T + 9_000)).toContain('kurallara');
    expect(move(g, 'w', 8, 'b7a8n', T + 9_000)).toBeNull();
    expect(g.moves.at(-1)!.san).toBe('bxa8=N');
  });
});

describe('offers', () => {
  it('draw: stands until the other side moves, once per position', () => {
    const g = start();
    expect(draw(g, 'w', 0, 'offer', T)).toContain('erken');
    let now = play(g, 'e2e4 e7e5');
    expect(draw(g, 'w', 2, 'offer', now)).toBeNull();
    expect(draw(g, 'w', 2, 'offer', now)).toBe(SAME);
    now = play(g, 'g1f3', now);
    expect(g.draw).toBe('w');
    now = play(g, 'b8c6', now);
    expect(g.draw).toBeNull();
    expect(draw(g, 'b', 4, 'accept', now)).toContain('geçerli değil');
    expect(draw(g, 'b', 4, 'offer', now)).toBeNull();
    expect(draw(g, 'w', 4, 'decline', now)).toBeNull();
    expect(draw(g, 'b', 4, 'offer', now)).toContain('Az önce');
    expect(draw(g, 'w', 4, 'offer', now)).toBeNull();
    expect(draw(g, 'b', 4, 'accept', now + 1_000)).toBeNull();
    expect(g.result).toEqual({ result: '1/2-1/2', reason: 'agreement' });
    expect(g.left!.w).toBe(300_000 - 1_000 - 1_000);
    expect(draw(g, 'b', 4, 'accept', now)).toBe(SAME);
  });

  it('takeback: my last move, with the clocks as they were', () => {
    const g = start();
    expect(takeback(g, 'b', 0, 'offer', T)).toContain('Geri alacak');
    let now = play(g, 'e2e4 e7e5 g1f3 b8c6');
    const after = structuredClone(g.left);
    now = play(g, 'f1c4', now + 20_000);
    // White has just moved: one half-move back.
    expect(takeback(g, 'w', 5, 'offer', now)).toBeNull();
    expect(takeback(g, 'b', 5, 'offer', now)).toContain('Önce');
    expect(takeback(g, 'b', 5, 'accept', now + 9_000)).toBeNull();
    expect(takeback(g, 'b', 5, 'accept', now + 9_000)).toBe(SAME);
    expect(g.moves).toHaveLength(4);
    expect(g.left).toEqual(after);
    expect(left(g, 'w', now + 10_000)).toBe(after!.w - 1_000);
    // White is to move: black's reply goes as well.
    expect(takeback(g, 'w', 4, 'offer', now + 10_000)).toBeNull();
    expect(g.takeback).toEqual({ by: 'w', to: 2 });
    expect(takeback(g, 'b', 4, 'decline', now + 10_000)).toBeNull();
    expect(takeback(g, 'w', 4, 'offer', now + 10_000)).toContain('Az önce');
    expect(takeback(g, 'b', 4, 'offer', now + 10_000)).toBeNull();
    play(g, 'f1b5', now + 10_000);
    expect(g.takeback).toBeNull();
  });

  it('resigning before both have moved calls the game off', () => {
    const g = start();
    play(g, 'e2e4');
    resign(g, 'b', T);
    expect(g.result!.reason).toBe('aborted');
    const h = start();
    play(h, 'e2e4 e7e5');
    expect([resign(h, 'b', T + 2_000), resign(h, 'w', T + 2_000)]).toEqual([null, SAME]);
    expect(h.result).toEqual({ result: '1-0', reason: 'resign' });
  });
});

describe('what the archive takes', () => {
  const me = { id: 'p1', name: 'Ada' };

  it('writes a finished game with its clocks', () => {
    const g = start();
    play(g, 'f2f3 e7e5 g2g4 d8h4');
    const kept = record(g, (id) => (id === 'p1' ? 'Ada' : 'Işıl'));
    const back = parsePgn(kept.pgn);
    expect(back.ok && [back.game.clocks, back.game.result, back.game.headers.White]).toEqual([g.moves.map((m) => m.left), '0-1', 'Ada']);
    expect(timeSpent(kept)).toEqual([0, 0, 1_000, 1_000]);
  });

  it('replays bot games and does not believe a wrong result', () => {
    const bot = { source: 'bot', side: 'w', bot: { name: 'Usta', rating: 1200 }, pgn: '1. f3 e5 2. g4 Qh4# 1-0' };
    const mated = checkGame(bot, 'x', me);
    expect(mated.ok && [mated.game.result, mated.game.reason, mated.game.white.id, mated.game.black.bot]).toEqual(['0-1', 'mate', 'p1', true]);
    const open = { ...bot, pgn: '1. e4 e5 *' };
    expect(checkGame(open, 'x', me).ok).toBe(false);
    expect(checkGame({ ...open, result: '1-0', reason: 'mate' }, 'x', me).ok).toBe(false);
    expect(checkGame({ ...open, result: '1/2-1/2', reason: 'resign' }, 'x', me).ok).toBe(false);
    expect(checkGame({ ...open, result: '0-1', reason: 'resign' }, 'x', me).ok).toBe(true);
    expect(checkGame({ ...open, result: '0-1', reason: 'resign', clocks: [1] }, 'x', me).ok).toBe(false);
    const timed = (base: number, increment = 0) => checkGame({ ...bot, timeControl: { base, increment } }, 'x', me).ok;
    expect([timed(300), timed(600), timed(1200), timed(300, 2)]).toEqual([true, true, false, false]);
    expect(checkGame({ ...bot, pgn: '1. e4 e5 2. Ke3' }, 'x', me)).toMatchObject({ ok: false, error: expect.stringContaining('2.') });
  });

  it('limits imports and cleans names', () => {
    const pgn = '[White "A\u202Eli\u0007"]\n[Black "?"]\n[Date "2026.19.99"]\n[WhiteElo "99999"]\n\n1. e4 e5 *';
    const read = checkGame({ source: 'import', pgn }, 'x', me);
    expect(read.ok && [read.game.white, read.game.black, read.game.date]).toEqual([{ name: 'Ali' }, { name: 'Siyah' }, undefined]);
    const long = `1. ${'Nf3 Nf6 Ng1 Ng8 '.repeat(151)}*`;
    expect(checkGame({ source: 'import', pgn: long }, 'x', me)).toMatchObject({ error: expect.stringContaining('çok uzun') });
    // As long as a PGN may be, and nothing but moves: reading stops at the limit instead of blocking everyone.
    const endless = 'Nf3 Nf6 Ng1 Ng8 '.repeat(4_000);
    const start = performance.now();
    expect(parsePgn(endless)).toMatchObject({ ok: false, error: expect.stringContaining('çok uzun') });
    expect(performance.now() - start).toBeLessThan(10_000);
    const most = 'Nf3 Nf6 Ng1 Ng8 '.repeat(MAX_PLIES / 4);
    expect(parsePgn(most)).toMatchObject({ ok: true });
    expect(parsePgn(`${most} e4`).ok).toBe(false);
    expect(checkGame({ source: 'import', pgn: `1. e4 {${'x'.repeat(70_000)}} *` }, 'x', me)).toMatchObject({ error: expect.stringContaining('KB') });
  });

  it('takes a review only if it fits the game', () => {
    const line = { score: { cp: 20 }, depth: 12, pv: ['e2e4'] };
    const side = { accuracy: 90, strength: null, counts: { best: 1 }, phases: { opening: 90 } };
    const ply = { uci: 'e2e4', san: 'e4', cls: 'best', before: 52, after: 52, loss: 0, accuracy: 100 };
    const review: Review = {
      version: REVIEW_VERSION, engine: 'test', madeAt: 'now', startFen: START_FEN, plies: [ply] as Review['plies'], lines: [[line], [line]],
      opening: null, middlegame: null, endgame: null, white: side, black: side, moments: [0],
    };
    expect(checkReview({ ...review, extra: 1 }, START_FEN, ['e2e4'])).toEqual(review);
    expect(checkReview(review, START_FEN, ['d2d4'])).toBeNull();
    expect(checkReview({ ...review, lines: [[line]] }, START_FEN, ['e2e4'])).toBeNull();
    expect(checkReview({ ...review, version: 99 }, START_FEN, ['e2e4'])).toBeNull();
    expect(checkReview({ ...review, startFen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' }, START_FEN, ['e2e4'])).toBeNull();
    for (const moments of [[1], [-1], [0, 0], [0.5]]) expect(checkReview({ ...review, moments }, START_FEN, ['e2e4'])).toBeNull();
    expect(checkReview({ ...review, middlegame: 2 }, START_FEN, ['e2e4'])).toBeNull();
    const deep = (depth: number) => ({ ...review, lines: [[{ ...line, depth }], [line]] });
    expect(checkReview(deep(300), START_FEN, ['e2e4'])).toBeNull();
    // What Stockfish reports in a decided position is allowed, but does not make a review better.
    expect(depthOf(checkReview(deep(245), START_FEN, ['e2e4'])!)).toBe(21);
    expect(checkReview({ ...review, lines: [[{ ...line, score: {} }], []] }, START_FEN, ['e2e4'])).toBeNull();
  });

  it.each([...Object.keys(FAMOUS), ...CLUB])('takes the real review of %s whole', async (name) => {
    const r = recorded(name)!;
    const parsed = parsePgn(r.pgn);
    if (!parsed.ok) throw new Error(parsed.error);
    const moves = parsed.game.moves.map((m) => m.uci);
    const review = withMotifs(await makeReview({ startFen: parsed.game.startFen, moves, engine: 'recorded', book: openBook(), analyse: fromRecord(r) }));
    const sent = JSON.stringify(review);
    expect(checkReview(JSON.parse(sent), parsed.game.startFen, moves)).toEqual(JSON.parse(sent));
    const brief = JSON.stringify(briefOf(review));
    // The lines are what makes a review big; a game of two moves has hardly any.
    expect(brief.length).toBeLessThan(sent.length * (moves.length > 10 ? 0.5 : 0.65));
    // Room for games several times as long.
    expect(sent.length / moves.length).toBeLessThan(MAX_REVIEW / 600);
  });
});
