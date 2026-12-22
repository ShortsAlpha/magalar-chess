import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { openBook } from '@shared/classic/openings';
import { Pos, uciOf } from '@shared/classic/pos';
import { gameFromPgn, parsePgn, timeSpent, tryMove, writePgn } from '@shared/classic/rules';
import { openingName } from '@shared/classic/tr';
import { START_FEN } from '@shared/classic/types';
import { FAMOUS } from './classic/games';

describe('Pos against chess.js', () => {
  it('has the same moves, SAN, FEN, checks and mates along random games', () => {
    let seed = 12345;
    const random = () => { seed = (Math.imul(seed ^ (seed >>> 13), 0x5bd1e995) + 0x9e3779b9) >>> 0; return seed / 2 ** 32; };
    const starts = [START_FEN, 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1'];
    let positions = 0;
    for (let game = 0; game < 12; game++) {
      const chess = new Chess(starts[game % 4]);
      let pos = Pos.from(chess.fen());
      for (let ply = 0; ply < 90; ply++) {
        positions++;
        const theirs = chess.moves({ verbose: true });
        const ours = pos.moves();
        expect(ours.map((m) => `${uciOf(m)} ${pos.san(m)}`).sort()).toEqual(theirs.map((m) => `${m.lan} ${m.san}`).sort());
        expect(pos.fen()).toBe(chess.fen());
        expect(pos.checked()).toBe(chess.isCheck());
        expect(pos.mated()).toBe(chess.isCheckmate());
        if (!theirs.length) break;
        const m = theirs[Math.floor(random() * theirs.length)]!;
        chess.move(m);
        pos = pos.play(pos.move(m.lan)!);
      }
    }
    expect(positions).toBeGreaterThan(600);
  });
  it('weighs exchanges with pins and hidden attackers', () => {
    // Knight takes a protected pawn: 1 - 3.
    const a = Pos.from('4k3/2p5/3p4/8/4N3/8/8/4K3 w - - 0 1');
    expect(a.gain(a.move('e4d6')!)).toBe(-2);
    // Rook behind rook joins in.
    const b = Pos.from('3rk3/8/8/3p4/8/8/3R4/3RK3 w - - 0 1');
    expect(b.gain(b.move('d2d5')!)).toBe(1);
    // The protector is nailed to its king.
    const c = Pos.from('4k3/4n3/8/3p4/8/8/8/3QR1K1 w - - 0 1');
    expect(c.gain(c.move('d1d5')!)).toBe(1);
  });
});

describe('PGN', () => {
  const ok = (pgn: string) => { const r = parsePgn(pgn); if (!r.ok) throw new Error(r.error); return r.game; };
  it('reads a chess.com export with clocks and headers', () => {
    const r = gameFromPgn('x', `[Event "Live Chess"]\r\n[Site "Chess.com"]\r\n[Date "2026.12.20"]\r\n[White "ali"]\r\n[Black "veli_1907"]\r\n[Result "1-0"]\r\n[WhiteElo "812"]\r\n[BlackElo "798"]\r\n[TimeControl "180+2"]\r\n[Termination "ali won on time"]\r\n\r\n1. e4 {[%clk 0:03:00.9]} 1... e5 {[%clk 0:02:59]} 2. Nf3 {[%clk 0:02:55.4]} 2... Nc6 {[%clk 0:02:41]} 1-0`);
    if (!r.ok) throw new Error(r.error);
    expect(r.game).toMatchObject({ result: '1-0', reason: 'time', date: '2026-12-20', white: { name: 'ali', rating: 812 }, timeControl: { base: 180, increment: 2 }, clocks: [180900, 179000, 175400, 161000] });
    expect(timeSpent(r.game)).toEqual([1100, 3000, 7500, 20000]);
  });
  it('survives comments, nested variations, NAGs, glyphs, figurines and zero castling', () => {
    const g = ok('1.e4! {best (by test) [x]} e5 $1 2.♘f3 (2.f4 exf4 (2...d5 3.exd5 {[%clk 0:00:01]}) 3.Nf3) 2...Nc6?! ; rest of line 3.a4\n3.Bb5 a6 4.Ba4 Nf6 5.0-0 Be7 *');
    expect(g.moves.map((m) => m.san).join(' ')).toBe('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7');
    expect(g.clocks.every((c) => c === null)).toBe(true);
  });
  it('starts from a FEN, black to move', () => {
    const g = ok('[SetUp "1"]\n[FEN "8/8/8/4k3/8/8/4p1K1/8 b - - 0 60"]\n\n60... e1=Q 61. Kh2 *');
    expect(g.moves.map((m) => m.uci)).toEqual(['e2e1q', 'g2h2']);
  });
  it('takes the first of several games and says which move is wrong', () => {
    expect(ok('[White "a"]\n\n1. e4 e5 1-0\n\n[White "b"]\n\n1. d4 d5 0-1').moves).toHaveLength(2);
    expect(parsePgn('1. e4 e5 2. Ke3')).toMatchObject({ ok: false, error: expect.stringContaining('2. hamle') });
    expect(parsePgn('merhaba nasılsın').ok).toBe(false);
    expect(parsePgn('').ok).toBe(false);
  });
  it('writes what it can read again', () => {
    for (const pgn of Object.values(FAMOUS)) {
      const g = ok(pgn);
      const back = ok(writePgn({ headers: { White: 'A "x"' }, sans: g.moves.map((m) => m.san), result: g.result }));
      expect(back.moves).toEqual(g.moves);
      expect(back.result).toBe(g.result);
      expect(back.headers.White).toBe('A "x"');
    }
    const fen = '8/8/8/4k3/8/8/4p1K1/8 b - - 0 60';
    expect(ok(writePgn({ startFen: fen, sans: ['e1=Q', 'Kh2'] })).moves).toHaveLength(2);
  });
  it('needs a promotion piece', () => {
    expect(tryMove('8/4P3/8/8/8/k7/8/K7 w - - 0 1', { from: 'e7', to: 'e8', promotion: 'n' })?.san).toBe('e8=N');
    expect(tryMove('8/4P3/8/8/8/k7/8/K7 w - - 0 1', { from: 'e7', to: 'e6' })).toBeNull();
  });
});

describe('openings', () => {
  const at = (moves: string) => ok(moves).at(-1)!.after;
  const ok = (pgn: string) => { const r = parsePgn(pgn); if (!r.ok) throw new Error(r.error); return r.game.moves; };
  it('knows names, transpositions and where theory ends', () => {
    const book = openBook();
    const name = (m: string) => book.name(Pos.from(at(m)).key())?.name;
    expect(name('1. e4 c5')).toBe('Sicilian Defense');
    expect(name('1. d4 e6 2. e4')).toBe('French Defense: Normal Variation');
    expect(name('1. e4 e5 2. Nf3 f5 3. Bc4')).toBe('Latvian Gambit: Mayet Attack');
    // The Philidor countergambit, reached through the Latvian.
    expect(name('1. e4 e5 2. Nf3 f5 3. Bc4 d6')).toMatch(/^Philidor/);
    expect(book.has(Pos.from(at('1. e4 e5 2. Nf3 f5 3. Bc4 d6 4. d4')).key())).toBe(true);
    expect(book.has(Pos.from(at('1. e4 e5 2. Nf3 f5 3. Bc4 d6 4. d4 fxe4 5. Nxe5')).key())).toBe(false);
  });
  it('speaks Turkish where Turkish players do', () => {
    expect(openingName('Latvian Gambit: Mayet Attack')).toBe('Letonya Gambiti, Mayet Saldırısı');
    expect(openingName('Sicilian Defense: Najdorf Variation, English Attack')).toBe('Sicilya Savunması, Najdorf Varyantı, English Saldırısı');
    expect(openingName('Evans Gambit Accepted')).toBe('Kabul Edilen Evans Gambiti');
  });
});
