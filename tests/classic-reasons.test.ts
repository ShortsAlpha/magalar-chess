import { describe, expect, it } from 'vitest';
import { at, type Played, Pos, walk } from '@shared/classic/pos';
import { afterCheck, letCatch, mateThreat, nearlyQueen, outrun, plainFact, reasonFor, rimKnight, strayed, wentHome } from '@shared/classic/reasons';
import { demo, Voice } from '@shared/classic/voice';

const line = (fen: string, ucis: string) => walk(Pos.from(fen), ucis.split(' '));
const one = (fen: string, uci: string): Played => line(fen, uci)[0]!;
const RACE = '8/8/8/1p1K3k/p6P/6P1/8/8 w - - 2 45';

describe('reasons, one by one', () => {
  it('a king who leaves the square of a pawn, and one who stays in it', () => {
    expect(outrun(one(RACE, 'd5c5'))?.s).toBe(at('a4'));
    expect(outrun(one(RACE, 'd5d4'))).toBeNull();
    // With a rook on the board the rule of the square says nothing.
    expect(outrun(one('7r/8/8/1p1K3k/p6P/6P1/8/8 w - - 2 45', 'd5c5'))).toBeNull();
  });
  it('a pawn that could have run', () => {
    const fen = '8/8/8/1pK4k/p6P/6P1/8/8 b - - 3 45';
    expect(letCatch(one(fen, 'h5g6'), one(fen, 'a4a3'))?.s).toBe(at('a4'));
    expect(letCatch(one(fen, 'a4a3'), one(fen, 'a4a3'))).toBeNull();
  });
  it('mate threats at once and in two, but none that was there before', () => {
    expect(mateThreat(one('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'g2g3'))).toMatchObject({ moves: 1 });
    expect(mateThreat(one('6k1/5pp1/7p/8/8/8/5PPP/3R2K1 w - - 0 1', 'g2g3'))).toBeNull();
    // Morphy: Bxf7+ and Qe6 mate.
    expect(mateThreat(one('rn1qkb1r/ppp2ppp/5n2/4p3/2B1P3/5Q2/PPP2PPP/RNB1K2R w KQkq - 1 7', 'f3b3'))).toMatchObject({ moves: 2 });
  });
  it('homesick knights, knights on the rim, lost kings', () => {
    expect(wentHome(one('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f3g1'))).toBe(true);
    expect(wentHome(one('r1bqkbnr/pppp1ppp/2n5/8/4p3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f3g1'))).toBe(false);
    expect(rimKnight(one('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1h3'))).toBe(true);
    expect(rimKnight(one('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1f3'))).toBe(false);
    const ending = '8/1p4k1/p7/2p5/2P3PP/1P6/6K1/8 b - - 0 38';
    expect(strayed(one(ending, 'g7h7'), one(ending, 'g7f6'))).toBe(true);
    expect(strayed(one(ending, 'g7f6'), one(ending, 'g7f6'))).toBe(false);
  });
  it('a passed pawn close to its goal, only when the way is free', () => {
    expect(nearlyQueen(Pos.from('4r1k1/pp3p1p/6p1/8/7P/3p1PP1/PP6/R5K1 w - - 0 1'), 'b')).toMatchObject({ left: 2 });
    expect(nearlyQueen(Pos.from('4r1k1/pp3p1p/6p1/8/7P/3p1PP1/PP1K4/R7 w - - 0 1'), 'b')).toBeNull();
  });
  it('speaks to both sides', () => {
    const nb4 = line('1r1qk2r/2p2pbp/p4np1/1p1Np3/4P3/5P1R/PPP3P1/1K1RQB2 w k - 4 17', 'd5b4 d8c8 b4c6 b8a8');
    expect(reasonFor(new Voice('b'), nb4, 'will')?.say.text).toBe("[[Nb4]] ile at yoldan çekilir; rakibin d1'deki kalesi d8'deki vezirine saldırır.");
    expect(reasonFor(new Voice('w'), nb4, 'would')?.say.text).toBe("[[Nb4]] ile at yoldan çekilirdi; d1'deki kalen rakibin d8'deki vezirine saldırırdı.");
  });
  it('checks that collect something are a reason, checks alone are none', () => {
    const run = line('3r3r/1R3p1p/p4Qp1/1p6/1Pq5/k4PPB/2P4P/1K6 w - - 0 32', 'f6a6 a3b4 c2c3 b4c3 a6a1 c3d2 a1b2 d2d1');
    // Two pawns for two pawns: nothing is won by it.
    expect(afterCheck(new Voice('w'), run)).toBeNull();
    const greedy = line('6k1/5ppp/8/8/8/8/r4PPP/1Q4K1 w - - 0 1', 'b1b8');
    expect(afterCheck(new Voice('w'), greedy)).toBeNull();
  });
  it('a swap of like for like is nobody\'s mistake', () => {
    const fen = '4k3/1p6/n7/8/8/8/8/4KB2 w - - 0 1', [take, back] = line(fen, 'f1a6 b7a6');
    expect(plainFact(new Voice('w'), [back!], take!)).toBeNull();
    const rooks = line('3r2k1/8/8/8/8/8/8/3R2K1 w - - 0 1', 'd1d8');
    expect(plainFact(new Voice('b'), rooks, one('3r2k1/7p/8/8/8/8/8/3R2K1 b - - 0 1', 'h7h6'))?.worth).toBe(5);
  });
});

describe('where a line ends', () => {
  it('does not book what comes back a little later', () => {
    // White takes a knight, but the bishop that did it is caught.
    const pv = line('6k1/pp6/8/n7/8/8/3B4/4K3 w - - 0 1', 'd2a5 b7b6 e1d2 g8f7 d2c3 b6a5 c3b3 f7e6');
    expect(demo(new Voice('w'), Pos.from('6k1/pp6/8/n7/8/8/3B4/4K3 w - - 0 1'), pv, 'w', { score: { cp: 0 }, depth: 12, pv: [] }, 1)?.end).not.toMatch(/kazandın/);
  });
  it('says so when pieces and evaluation disagree', () => {
    const fen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', pv = line(fen, 'h2h3 h7h6 g1h2 g8h7 h2g3');
    expect(demo(new Voice('w'), Pos.from(fen), pv, 'w', { score: { cp: 10 }, depth: 12, pv: [] })?.end).toBe('Sonuç: taşça öndesin ama konum dengede.');
    expect(demo(new Voice('w'), Pos.from(fen), pv, 'w', { score: { cp: 700 }, depth: 12, pv: [] })?.end).toBe('Sonuç: kazanıyorsun.');
  });
});
