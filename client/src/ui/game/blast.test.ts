import { describe, expect, it } from 'vitest';
import type { GameView, Owner, PieceType } from '@shared';
import { aloneText, blastText, leftAlone } from './blast';

const view = (teams: number[], men: [Owner, PieceType][]) => ({
  config: { mode: 'barut' }, seats: ['Ada', 'Umut', 'Ege'].map((name, seat) => ({ seat, name, team: teams[seat]!, alive: true })),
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
    expect(leftAlone(v, { cells: [], pieces: [2, 3, 4] }, 0)).toEqual([0]);
    expect(leftAlone(v, { cells: [], pieces: [2, 4] }, 0)).toEqual([]);
    expect(leftAlone(v, { cells: [], pieces: [2, 3, 4] }, 1)).toEqual([]);
    expect(aloneText(v, [0], 0)).toBe('Son taşın da gider, oyundan çıkarsın!');
    expect(aloneText(v, [], 0)).toBeNull();
  });
  it('and when only the king of my partner would be', () => {
    const v = view([0, 1, 0], [[0, 'K'], [0, 'N'], [0, 'P'], [2, 'K'], [2, 'R'], [1, 'K'], [1, 'Q']]);
    const alone = leftAlone(v, { cells: [], pieces: [2, 5, 7] }, 0);
    expect([alone, aloneText(v, alone, 0)]).toEqual([[2], "Ortağın Ege'nin son taşı da gider, oyundan çıkar!"]);
    const both = leftAlone(v, { cells: [], pieces: [2, 3, 5] }, 2);
    expect([both, aloneText(v, both, 2)]).toEqual([[2, 0], "Senin de ortağın Ada'nın de son taşı gider, oyundan çıkarsınız!"]);
    // Who is out already has nothing to lose, and the other side is not warned about.
    v.seats[2]!.alive = false;
    expect(leftAlone(v, { cells: [], pieces: [5, 7] }, 0)).toEqual([]);
  });
  it('points out the partner, and stone', () => {
    const v = view([0, 1, 0], [[0, 'N'], [2, 'Q'], [-1, 'P']]);
    expect(blastText(v, all(v), 0)).toBe("Senden at, ortağın Ege'den vezir, taş kesmişlerden piyon gider.");
  });
});
