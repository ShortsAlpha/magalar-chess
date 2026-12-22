import { describe, expect, it } from 'vitest';
import { legalTargets, tryMove } from '@shared/classic/rules';
import type { Square } from '@shared/classic/types';
import { castles, rights } from './castle';
import { follow } from './men';

const men = (fen: string) => new Map(follow({ fen: '', list: [], gone: [] }, fen, null).list.map((m) => [m.square, m]));
const legal = (fen: string, king: Square) => castles(king, legalTargets(fen).get(king) ?? [], men(fen));

describe('castling by hand', () => {
  it.each([['w', 'e1', '1'], ['b', 'e8', '8']] as const)('both ways for %s, and the rook counts', (c, king, row) => {
    const fen = `r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R ${c} KQkq - 0 1`;
    const found = legal(fen, king);
    expect(found).toHaveLength(2);
    expect(found).toEqual(expect.arrayContaining([{ to: `g${row}`, rook: `h${row}`, onto: true }, { to: `c${row}`, rook: `a${row}`, onto: true }]));
    expect(found.map((x) => tryMove(fen, { from: king, to: x.to })!.san).sort()).toEqual(['O-O', 'O-O-O']);
  });
  it('not through check, not without the right, not for a king who has walked', () => {
    expect(legal('4k3/8/8/8/8/5r2/8/R3K2R w KQ - 0 1', 'e1').map((x) => x.to)).toEqual(['c1']);
    expect(legal('4k3/8/8/8/8/8/8/R3K2R w - - 0 1', 'e1')).toEqual([]);
    expect(legal('4k3/8/8/8/8/8/8/R4K1R w - - 0 1', 'f1')).toEqual([]);
  });
  it('premove: only with the right, and the rook stays a rook while men stand between', () => {
    expect(rights('r3k2r/8/8/8/8/8/8/R3K2R b Kq - 0 1', 'w')).toEqual(['g1']);
    expect(rights('r3k2r/8/8/8/8/8/8/R3K2R w Kq - 0 1', 'b')).toEqual(['c8']);
    expect(castles('e1', ['g1'], men('4k3/8/8/8/8/8/8/4KB1R b K - 0 1'))[0]!.onto).toBe(false);
    expect(castles('e1', ['g1'], men('4k3/8/8/8/8/8/8/4K2R b K - 0 1'))[0]!.onto).toBe(true);
  });
});
