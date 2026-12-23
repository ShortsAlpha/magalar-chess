import { describe, expect, it } from 'vitest';
import { castlings, createGame, rookLines, viewFor, type GameView, type ModeId, type RecentMove } from '@shared';
import { missed, moveText, nextUp } from './moves';

const NAMES = ['Ada', 'Kalfa', 'Usta', 'Deniz'];
const view = (recent: RecentMove[], over: Partial<GameView> = {}, mode: ModeId = 'meydan') => ({
  config: { mode }, phase: 'play', turn: 0, recent,
  seats: NAMES.map((name, seat) => ({ name, seat, alive: true })), ...over,
}) as unknown as GameView;
const move = (n: number, seat: number, more: Partial<RecentMove> = {}): RecentMove => ({ n, seat, piece: n, type: 'N', from: 0, to: 1, took: null, round: 1, ...more });

describe('a move in words', () => {
  it.each<[Partial<RecentMove>, string]>([
    [{ seat: 1 }, 'Kalfa atını oynadı'],
    [{ seat: 1, type: 'R' }, 'Kalfa kalesini oynadı'],
    [{ seat: 1, took: { type: 'B', owner: 0 } }, 'Kalfa atıyla senin filini yedi'],
    [{ seat: 1, type: 'Q', took: { type: 'R', owner: 0 } }, 'Kalfa veziriyle senin kaleni yedi'],
    [{ seat: 1, type: 'P', took: { type: 'R', owner: 2 } }, "Kalfa piyonuyla Usta'nın kalesini yedi"],
    [{ seat: 3, type: 'K', took: { type: 'P', owner: -1 } }, 'Deniz şahıyla taş kesmiş piyonu yedi'],
    [{ seat: 3, type: 'B', took: { type: 'N', owner: -2 } }, 'Deniz filiyle düşman atını yedi'],
    [{ seat: 1, type: 'R', drop: true }, 'Kalfa esir kaleyi koydu'],
    [{ seat: 0, drop: true }, 'Esir atı koydun'],
    [{ seat: 0, type: 'R' }, 'Kaleni oynadın'],
    [{ seat: 0, type: 'K' }, 'Şahını oynadın'],
    [{ seat: 0, took: { type: 'Q', owner: 3 } }, "Atınla Deniz'in vezirini yedin"],
  ])('%o', (m, text) => expect(moveText(view([]), move(1, 0, m), 0)).toBe(text));
  it('knows short from long castling on every board that has it', () => {
    for (const n of [2, 3, 4, 5]) {
      const seats = Array.from({ length: n }, (_, seat) => ({ seat, name: `S${seat}`, playerId: null, bot: true, team: seat }));
      const v = viewFor(createGame({ mode: 'cokus', teams: 'ffa', turnMs: 30_000, seed: 3, seats }, 0), 0);
      for (const { seat, name } of v.seats) {
        // Only king and rooks are left, so nothing stands in the way.
        const bare = { ...v, turn: seat, pieces: v.pieces.filter((p) => p.type === 'K' ? p.owner === seat : p.type === 'R' && p.owner === seat) };
        const king = bare.pieces.find((p) => p.type === 'K')!;
        const found = castlings(bare, king.id, 0);
        expect(found.length, `${n} seats, seat ${seat}`).toBe(2);
        const texts = found.map((x) => {
          const between = rookLines(v.board, king.cell!).find((l) => l.includes(x.rookFrom))!.indexOf(x.rookFrom);
          return [between, moveText(v, move(1, seat, { type: 'K', castle: true, from: king.cell!, to: x.to }), null)];
        }).sort();
        expect(texts).toEqual([[2, `${name} kısa rok yaptı`], [3, `${name} uzun rok yaptı`]]);
      }
    }
  });
  it('names everybody for someone who only watches', () => {
    expect(moveText(view([]), move(1, 1, { took: { type: 'B', owner: 0 } }), null)).toBe("Kalfa atıyla Ada'nın filini yedi");
  });
});

describe('what I missed', () => {
  const ns = (moves: RecentMove[]) => moves.map((m) => m.n);
  it('is the last move of every other player since my own', () => {
    expect(ns(missed(view([move(1, 2), move(2, 0), move(3, 1), move(4, 2), move(5, 3), move(6, 3, { round: 2 })]), 0))).toEqual([3, 4, 6]);
  });
  it('is everything there is before my first move, and nothing right after my own', () => {
    expect(ns(missed(view([move(1, 1), move(2, 2)]), 0))).toEqual([1, 2]);
    expect(missed(view([move(1, 1), move(2, 0)]), 0)).toEqual([]);
  });
  it('is the whole last turn of a player with two moves, so that nothing taken goes missing', () => {
    const mine = { type: 'R', owner: 0 } as const;
    const zar = [move(1, 1, { round: 1 }), move(2, 0, { round: 2 }), move(3, 1, { round: 2, took: mine }), move(4, 1, { round: 2 }), move(5, 2, { round: 2 })];
    expect(ns(missed(view(zar, {}, 'zar'), 0))).toEqual([3, 4, 5]);
    // Two turns of the same player while I had to pass: only the later one.
    expect(ns(missed(view([move(1, 0), move(2, 1, { round: 2 }), move(3, 2, { round: 2 }), move(4, 1, { round: 3 }), move(5, 1, { round: 3 })], {}, 'zar'), 0))).toEqual([3, 4, 5]);
  });
  it('is the whole last round where all move at once', () => {
    const round = [move(1, 1, { round: 1 }), move(2, 1, { round: 2 }), move(3, 0, { round: 2 }), move(4, 2, { round: 2 })];
    expect(ns(missed(view(round, {}, 'gizli'), 0))).toEqual([2, 4]);
  });
});

it('knows when I am next, past players who are out', () => {
  expect(nextUp(view([], { turn: 3 }), 0)).toBe(true);
  expect(nextUp(view([], { turn: 2 }), 0)).toBe(false);
  const out = view([], { turn: 2 });
  out.seats[3]!.alive = false;
  expect(nextUp(out, 0)).toBe(true);
  expect(nextUp(view([], { turn: 0 }), 0)).toBe(false);
});
