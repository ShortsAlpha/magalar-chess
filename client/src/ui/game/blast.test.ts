import { describe, expect, it } from 'vitest';
import type { GameView, Owner, PieceType } from '@shared';
import { blastText, lastOnes } from './blast';

const view = (teams: number[], men: [Owner, PieceType][]) => ({
  config: { mode: 'barut' }, seats: ['Ada', 'Umut', 'Ege'].map((name, seat) => ({ seat, name, team: teams[seat]! })),
  pieces: men.map(([owner, type], i) => ({ id: i + 1, owner, type, cell: i })),
}) as unknown as GameView;
const all = (v: GameView) => ({ cells: [], pieces: v.pieces.map((p) => p.id) });

describe('what a blast takes', () => {
  it('names my own losses first and counts equal pieces', () => {
    const v = view([0, 1, 2], [[1, 'P'], [1, 'P'], [0, 'N'], [2, 'Q'], [0, 'R']]);
    expect(blastText(v, all(v), 0)).toBe("Senden kale ve at, Umut'tan 2 piyon, Ege'den vezir gider.");
    expect(blastText(v, all(v), 2)).toBe("Senden vezir, Ada'dan kale ve at, Umut'tan 2 piyon gider.");
  });
  it('knows when only my king would be left', () => {
    const v = view([0, 1, 2], [[0, 'K'], [0, 'N'], [0, 'P'], [1, 'Q'], [1, 'R']]);
    expect(lastOnes(v, { cells: [], pieces: [2, 3, 4] }, 0)).toBe(true);
    expect(lastOnes(v, { cells: [], pieces: [2, 4] }, 0)).toBe(false);
    expect(lastOnes(v, { cells: [], pieces: [2, 3, 4] }, 1)).toBe(false);
  });
  it('points out the partner, and stone', () => {
    const v = view([0, 1, 0], [[0, 'N'], [2, 'Q'], [-1, 'P']]);
    expect(blastText(v, all(v), 0)).toBe("Senden at, ortağın Ege'den vezir, taş kesmişlerden piyon gider.");
  });
});
