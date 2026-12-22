import { describe, expect, it } from 'vitest';
import { causeOf, discoveries, forkBy, loose, matePattern, netOf, offer, outcome, passed, pinsBy, skewersBy, tacticIn, trapped } from '@shared/classic/motifs';
import { at, Pos, walk } from '@shared/classic/pos';

/** Every motif with positions where it is there and look-alikes where it is not. */

const line = (fen: string, moves: string) => {
  const start = Pos.from(fen);
  const list = moves.split(' ');
  const steps = walk(start, list);
  if (steps.length !== list.length) throw new Error(`illegal: ${list[steps.length]}`);
  return { start, steps, tactic: tacticIn(steps) };
};
const after = (fen: string, move: string) => line(fen, move).steps[0]!;

describe('fork', () => {
  it('knight hits king and rook', () => {
    const { tactic } = line('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7 e8d7 c7a8');
    expect(tactic).toMatchObject({ kind: 'fork', key: 0, prey: { s: at('a8') }, second: { s: at('e8') } });
  });
  it('is none when the fork can be taken', () => {
    const { tactic, steps } = line('r3k3/8/n7/3N4/8/8/8/4K3 w - - 0 1', 'd5c7 a6c7');
    expect(tactic).toBeNull();
    expect(forkBy(steps[0]!.after, at('c7'))).toBeNull();
  });
  it('is none when both targets are protected equals', () => {
    // Rook hits two protected rooks.
    expect(forkBy(after('r3r1k1/1p3p2/2p3p1/8/8/8/8/3R2K1 w - - 0 1', 'd1d8').after, at('d8'))).toBeNull();
  });
  it('is none for a queen that offers a trade', () => {
    expect(forkBy(after('4k3/8/8/8/1q6/8/8/R3KQ2 b - - 0 1', 'b4e4').after, at('e4'))).toBeNull();
  });
});

describe('pin', () => {
  it('nails the queen to the king, even if she may take', () => {
    expect(line('4k3/4q3/8/8/8/8/5K2/R7 w - - 0 1', 'a1e1 e7e1 f2e1').tactic).toMatchObject({ kind: 'pin', prey: { s: at('e7') }, second: { s: at('e8') } });
  });
  it('is none with a second piece in between, and knows who is nailed', () => {
    const free = after('4k3/4p3/4q3/8/8/8/5K2/R7 w - - 0 1', 'a1e1').after;
    expect(pinsBy(free, at('e1'))).toEqual([]);
    expect(free.pinnedBy(at('e6'))).toBeNull();
    expect(Pos.from('4k3/4n3/8/8/8/8/8/4R1K1 b - - 0 1').pinnedBy(at('e7'))).toBe(at('e1'));
  });
});

describe('skewer', () => {
  it('king steps aside, queen falls', () => {
    expect(line('8/8/8/8/2k4q/8/8/R5K1 w - - 0 1', 'a1a4 c4b3 a4h4').tactic).toMatchObject({ kind: 'skewer', prey: { s: at('h4') }, second: { s: at('c4') } });
  });
  it('wins nothing when the piece behind is protected', () => {
    const { steps, tactic } = line('8/8/6n1/8/2k4r/8/8/R5K1 w - - 0 1', 'a1a4 c4b3 a4h4 g6h4');
    expect(tactic).toBeNull();
    expect(skewersBy(steps[0]!.after, at('a4'))).toHaveLength(1);
  });
});

describe('discovered attack', () => {
  it('knight leaves the line with check from behind', () => {
    expect(line('4k3/8/8/8/4N3/8/q7/4R1K1 w - - 0 1', 'e4c3 e8f7 c3a2').tactic).toMatchObject({ kind: 'discovered', check: 'discovered', by: { s: at('e1') }, prey: { s: at('a2') } });
  });
  it('double check is called double only when both give check', () => {
    expect(discoveries(after('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4f6'))[0]).toMatchObject({ double: true });
    expect(discoveries(after('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4c3'))[0]).toMatchObject({ double: false });
  });
  it('is none when the line stays blocked', () => {
    expect(discoveries(after('4k3/4p3/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4c3'))).toEqual([]);
  });
});

describe('trapped piece', () => {
  const fen = '6k1/8/8/8/8/1P6/b1P5/2K5 w - - 0 1';
  it('bishop on a2 behind the pawn', () => {
    expect(line(fen, 'c1b2 g8g7 b2a2').tactic).toMatchObject({ kind: 'trapped', prey: { s: at('a2') } });
  });
  it('is none with a way out', () => {
    expect(trapped(after('6k1/8/8/8/8/8/b1P5/2K5 w - - 0 1', 'c1b2').after, at('a2'))).toBe(false);
  });
});

describe('the protector', () => {
  it('is taken', () => {
    expect(line('6k1/6p1/5n2/3b2B1/8/8/8/3R2K1 w - - 0 1', 'g5f6 g7f6 d1d5').tactic).toMatchObject({ kind: 'guardTaken', guard: { s: at('f6') }, prey: { s: at('d5') } });
  });
  it('is lured away', () => {
    expect(line('3q2k1/8/8/8/3r4/B7/8/3R2K1 w - - 0 1', 'a3e7 d8e7 d1d4').tactic).toMatchObject({ kind: 'guardLured', guard: { s: at('d8') }, prey: { s: at('d4') } });
  });
  it('does not matter when there is a second one', () => {
    expect(line('6k1/6p1/4pn2/3b2B1/8/8/8/3R2K1 w - - 0 1', 'g5f6 g7f6').tactic).toBeNull();
  });
});

describe('hanging pieces', () => {
  it('tells free from nailed protector from cheap attacker', () => {
    expect(line('4k3/8/8/3n4/8/8/8/3R2K1 w - - 0 1', 'd1d5').tactic).toMatchObject({ kind: 'take', why: 'free' });
    expect(line('4k3/4n3/8/3p4/8/8/8/3QR1K1 w - - 0 1', 'd1d5').tactic).toMatchObject({ kind: 'take', why: 'pinnedGuard', guard: { s: at('e7') } });
    expect(line('4k3/8/2p5/3n4/4P3/8/8/6K1 w - - 0 1', 'e4d5 c6d5').tactic).toMatchObject({ kind: 'take', why: 'cheaper' });
  });
  it('an even trade is no gain', () => {
    expect(line('4k3/8/2p5/3n4/8/2N5/8/6K1 w - - 0 1', 'c3d5 c6d5').tactic).toBeNull();
    expect(loose(Pos.from('4k3/8/2p5/3n4/8/2N5/8/6K1 w - - 0 1'), 'b')).toEqual([]);
  });
});

describe('why it could be taken', () => {
  it('walked in', () => {
    expect(causeOf(after('4k3/8/2p5/8/8/2N5/8/6K1 w - - 0 1', 'c3d5'), at('d5'))).toEqual({ kind: 'walkedIn' });
  });
  it('lost its protector', () => {
    expect(causeOf(after('3rk3/8/8/3B4/8/2N5/8/6K1 w - - 0 1', 'c3b1'), at('d5'))).toMatchObject({ kind: 'leftGuard', guard: { s: at('c3') } });
  });
  it('the line was opened', () => {
    expect(causeOf(after('3rk3/8/8/3N4/8/8/8/3Q2K1 w - - 0 1', 'd5c7'), at('d1'))).toBeNull(); // check: nothing can be taken now
    expect(causeOf(after('3rk3/8/8/3N4/8/8/8/3Q2K1 w - - 0 1', 'd5b4'), at('d1'))).toMatchObject({ kind: 'openedLine', by: { s: at('d8') } });
  });
  it('was hanging all along', () => {
    expect(causeOf(after('3rk3/8/8/3B4/8/8/7P/6K1 w - - 0 1', 'h2h3'), at('d5'))).toEqual({ kind: 'ignored' });
  });
  it('has no cause when nothing hangs', () => {
    expect(causeOf(after('3rk3/8/8/3B4/8/2N4P/8/6K1 w - - 0 1', 'h3h4'), at('d5'))).toBeNull();
  });
});

describe('mate patterns', () => {
  const mate = (fen: string, move: string) => { const p = after(fen, move).after; expect(p.mated()).toBe(true); return matePattern(p); };
  it('corridor', () => expect(mate('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8')).toBe('backRank'));
  it('smothered', () => expect(mate('6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7')).toBe('smothered'));
  it('two rooks is neither', () => expect(mate('6k1/1R6/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8')).toBe('plain'));
  it('an escape square is no mate', () => expect(after('6k1/5pp1/7p/8/8/8/8/R5K1 w - - 0 1', 'a1a8').after.mated()).toBe(false));
});

describe('sacrifice', () => {
  it('sees what is offered', () => {
    // Opera game, 16. Qb8+
    expect(offer(after('4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16', 'b3b8'))).toMatchObject({ piece: { s: at('b8') } });
  });
  it('a trade, a protected piece or a pawn is no sacrifice', () => {
    expect(offer(after('4k3/8/2p5/3n4/8/2N5/8/6K1 w - - 0 1', 'c3d5'))).toBeNull();
    expect(offer(after('4k3/8/8/3p4/8/2N5/4P3/6K1 w - - 0 1', 'e2e4'))).toBeNull();
    expect(offer(after('4k3/8/5n2/8/8/2NP4/8/6K1 w - - 0 1', 'c3e4'))).toBeNull();
  });
});

describe('pawns', () => {
  it('passed or not', () => {
    expect(passed(Pos.from('4k3/8/8/3P4/8/8/8/4K3 w - - 0 1'), at('d5'))).toBe(true);
    expect(passed(Pos.from('4k3/2p5/8/3P4/8/8/8/4K3 w - - 0 1'), at('d5'))).toBe(false);
    expect(passed(Pos.from('4k3/8/8/2pP4/8/8/8/4K3 w - - 0 1'), at('d5'))).toBe(true);
  });
});

describe('material', () => {
  it('counts captures from before the move, and a queened pawn as a pawn', () => {
    // White queens, the new queen is taken, and White takes back.
    const race = line('8/P5k1/8/8/8/8/7r/K7 w - - 0 1', 'a7a8q h2h3 a8g8 g7g8').steps;
    expect(netOf(race, 'w')).toMatchObject({ taken: -1, value: -1, lost: ['p'], made: [] });
    expect(netOf(race.slice(0, 1), 'b')).toMatchObject({ taken: 0, value: -8, lost: [], theirs: ['q'] });
  });
  it('an even trade is even whichever side began it', () => {
    const { steps } = line('4k3/1p6/n7/8/8/8/8/4KB2 w - - 0 1', 'f1a6 b7a6');
    expect(netOf(steps, 'w')).toMatchObject({ taken: 0, won: [], lost: [] });
    // Seen from the reply alone it looks like a won bishop; the move before it says otherwise.
    expect(tacticIn(steps.slice(1), steps[0])).toBeNull();
    expect(tacticIn(steps.slice(1))).toMatchObject({ kind: 'take' });
  });
  it('does not name what falls late in the line', () => {
    const { tactic } = line('4k3/pp6/8/8/7n/8/PP5R/4K3 w - - 0 1', 'a2a3 a7a6 b2b3 b7b6 e1e2 b6b5 h2h4');
    expect(tactic).toBeNull();
  });
  it('sees a queen fall even when a pawn hangs somewhere else', () => {
    const { tactic } = line('4k3/6p1/8/4b2P/8/4P3/3n4/Q3K3 b - - 0 1', 'e5a1 e1d2 g7g6 h5g6');
    expect(tactic).toMatchObject({ kind: 'take', prey: { s: at('a1') } });
  });
  it('a line settles where nothing more is to be won', () => {
    const { steps } = line('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'e4d5 e8e7 e1e2');
    expect(outcome(steps, 'w')).toMatchObject({ net: { taken: 1 } });
    expect(outcome(steps, 'w', 0)).toBeNull();
  });
});
