import { reviveGame, saveGame } from '../worker/saved';
import { bishopLines, rookLines } from '../shared/board';
import { describe, expect, it } from 'vitest';
import {
  applyAction, attackersOf, blastOf, botAction, boardOf, cellAt, createGame, dropCells, legalMoves, outerRing, ownHalf, teamOf, tick, whyNot,
  type Action, type GameEvent, type GameState, type ModeId, type Owner, type PieceType, type TeamMode,
} from '@shared';

const T0 = 1_000_000;
type Man = [owner: Owner, type: PieceType, q: number, r: number];

/** A position on a hexagon of radius 6; ids are 1, 2, 3, … Seat 0 sits at the corner [0, 6], with two seats 1 at [0, -6]. */
function game(mode: ModeId, n: number, men: Man[], teams: TeamMode = 'ffa'): GameState {
  const s = createGame({
    mode, teams, turnMs: 20_000, seed: 5,
    seats: Array.from({ length: n }, (_, seat) => ({ seat, name: `S${seat}`, playerId: `p${seat}`, bot: false, team: teamOf(mode, teams, seat) })),
  }, T0);
  s.config.board = 'hex';
  s.board = boardOf({ kind: 'hex', size: 6, cut: 0 });
  s.hidden.outerRing = outerRing(s.board);
  s.dice = null;
  s.movesLeft = 1;
  s.pieces = men.map(([owner, type, q, r], i) => ({
    id: i + 1, type, owner, cell: at(s, q, r), home: at(s, q, r), moved: false, forward: owner === 0 ? 3 : 0,
    hp: 1, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null,
  }));
  return s;
}
const at = (s: GameState, q: number, r: number) => cellAt(s.board, q, r, 0)!;
const man = (s: GameState, id: number) => s.pieces.find((p) => p.id === id);
function act(s: GameState, seat: number, action: Action): GameEvent[] {
  const done = applyAction(s, seat, action, T0);
  if (!done.ok) throw new Error(done.error);
  return done.events;
}
const move = (s: GameState, seat: number, piece: number, q: number, r: number) => act(s, seat, { type: 'move', piece, to: at(s, q, r) });
const drop = (s: GameState, piece: PieceType, q: number, r: number): Action => ({ type: 'drop', piece, to: at(s, q, r) });

describe('zar', () => {
  const men: Man[] = [[0, 'K', 0, 6], [0, 'R', -3, 5], [0, 'N', 3, 2], [1, 'K', 0, -6], [1, 'R', 3, -5]];

  it('lets only the rolled types move, and says so', () => {
    const s = game('zar', 2, men);
    s.dice = ['R', 'K'];
    expect(legalMoves(s, 3, T0)).toEqual([]);
    expect(legalMoves(s, 2, T0).length).toBeGreaterThan(0);
    s.dice = ['R', 'R'];
    const to = legalMoves({ ...s, dice: null }, 3, T0)[0]!;
    expect(whyNot(s, 3, to, T0)).toBe('dice');
    expect(applyAction(s, 0, { type: 'move', piece: 3, to }, T0)).toMatchObject({ ok: false, error: expect.stringContaining('Zarda') });
    // The next seat keeps its own moves out of these dice.
    expect(legalMoves(s, 5, T0).length).toBeGreaterThan(0);
  });

  it('gives two moves for a double, also with one piece, and rolls for the next seat', () => {
    const s = game('zar', 2, men);
    s.dice = ['R', 'R'];
    s.movesLeft = 2;
    move(s, 0, 2, -3, 4);
    expect([s.turn, s.movesLeft]).toEqual([0, 1]);
    const events = move(s, 0, 2, -3, 3);
    expect(s.turn).toBe(1);
    const rolled = events.find((x) => x.e === 'dice');
    expect(rolled).toMatchObject({ seat: 1, faces: s.dice });
    expect(s.dice!.every((x) => ['K', 'R'].includes(x))).toBe(true);
    expect(s.movesLeft).toBe(s.dice![0] === s.dice![1] ? 2 : 1);
  });

  it('does not count in check, where every escape is allowed', () => {
    const s = game('zar', 2, [[0, 'K', 0, 6], [0, 'R', 3, 0], [0, 'N', 3, 2], [1, 'K', 0, -6], [1, 'R', 5, -5]]);
    s.dice = ['R', 'R'];
    s.movesLeft = 1;
    const events = move(s, 0, 2, 0, 0);
    expect(s.checks.map((x) => x.seat)).toEqual([1]);
    expect(s.dice).toBeNull();
    expect(events.some((x) => x.e === 'dice')).toBe(false);
    expect(legalMoves(s, 4, T0).length).toBeGreaterThan(0);
  });

  it('rolls the first dice before the game begins', () => {
    const s = createGame({ mode: 'zar', teams: 'ffa', turnMs: 20_000, seed: 9, seats: [0, 1].map((seat) => ({ seat, name: 'S', playerId: `p${seat}`, bot: false, team: seat })) }, T0);
    expect(s.dice!.some((x) => x === 'P' || x === 'N')).toBe(true);
  });
});

describe('esir', () => {
  const men: Man[] = [[0, 'K', 0, 6], [0, 'R', 3, 0], [1, 'K', -1, -5], [1, 'N', 3, -3], [1, 'P', -5, 1]];

  it('takes a prisoner and puts it down as its own', () => {
    const s = game('esir', 2, men);
    expect(move(s, 0, 2, 3, -3)).toContainEqual({ e: 'prisoner', seat: 0, type: 'N', from: 1 });
    expect(s.racks).toEqual([[{ type: 'N', from: 1 }], []]);
    move(s, 1, 5, -5, 2);
    const to = dropCells(s, 0, 'N')[0]!;
    const events = act(s, 0, { type: 'drop', piece: 'N', to });
    expect(events[0]).toMatchObject({ e: 'drop', seat: 0, type: 'N', cell: to });
    expect(s.pieces.at(-1)).toMatchObject({ owner: 0, type: 'N', cell: to, moved: true });
    expect([s.racks![0], s.turn]).toEqual([[], 1]);
  });

  it('only on empty cells of the own half, a pawn off the back row, and never with check', () => {
    const s = game('esir', 2, men);
    s.racks![0] = [{ type: 'P', from: 1 }, { type: 'R', from: 1 }];
    const half = ownHalf(s.board, 2, 0);
    expect(half).toContain(at(s, 0, 5));
    expect(half).not.toContain(at(s, 0, 0));
    expect(half).not.toContain(at(s, 0, -5));
    expect(dropCells(s, 0, 'R').every((c) => half.includes(c))).toBe(true);
    expect(dropCells(s, 0, 'R')).not.toContain(at(s, 0, 6));
    expect(dropCells(s, 0, 'R')).not.toContain(at(s, -1, 5)); // the enemy king is on that line
    expect(dropCells(s, 0, 'P')).toContain(at(s, 0, 5));
    expect(applyAction(s, 0, drop(s, 'Q', 0, 5), T0)).toMatchObject({ ok: false });
    expect(applyAction(game('meydan', 2, men), 0, drop(s, 'R', 0, 5), T0)).toMatchObject({ ok: false });
  });

  it('may only block when the king is in check, and a possible block is no mate', () => {
    const s = game('esir', 2, [[0, 'K', 0, 6], [1, 'K', -1, -5], [1, 'R', 0, 0]]);
    s.racks![0] = [{ type: 'N', from: 1 }];
    expect(dropCells(s, 0, 'N').sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5].map((r) => at(s, 0, r)).sort((a, b) => a - b));
  });

  it('blocks on the right line where a straight and a slanted one join the same cells, as on the triangle', () => {
    const s = createGame({ mode: 'esir', teams: 'ffa', turnMs: 20_000, seed: 5, seats: [0, 1, 2].map((seat) => ({ seat, name: 'S', playerId: `p${seat}`, bot: false, team: seat })) }, T0);
    expect(s.board.kind).toBe('tri');
    const { forward } = s.pieces.find((p) => p.owner === 0)!;
    const put = (id: number, type: PieceType, owner: number, cell: number) => ({
      id, type, owner, cell, home: cell, moved: true, forward, hp: 1, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null,
    });
    s.racks![0] = [{ type: 'N', from: 1 }];
    let doubled = 0;
    let offers = 0;
    for (const king of ownHalf(s.board, 3, 0)) {
      const slanted = new Set(bishopLines(s.board, king).flat());
      for (const from of new Set(rookLines(s.board, king).flat())) {
        if (!slanted.has(from)) continue;
        doubled++;
        for (const type of ['R', 'B', 'Q'] as const) {
          s.pieces = [put(1, 'K', 0, king), put(2, type, 1, from)];
          for (const cell of dropCells(s, 0, 'N')) {
            offers++;
            const after = { ...s, pieces: [...s.pieces, put(3, 'N', 0, cell)] };
            expect(attackersOf(after, king, 0)).toEqual([]);
          }
        }
      }
    }
    expect(doubled).toBeGreaterThan(0);
    expect(offers).toBeGreaterThan(0);
  });

  it('gives the prisoner to the next partner, and a promoted queen comes as a pawn', () => {
    const s = game('esir', 4, [[0, 'K', 0, 6], [0, 'R', 3, 0], [1, 'K', -6, 0], [1, 'Q', 3, -3], [2, 'K', 0, -6], [3, 'K', 6, -6]], '2v2');
    s.hidden.promoted.push(4);
    move(s, 0, 2, 3, -3);
    expect(s.racks).toEqual([[], [], [{ type: 'P', from: 1 }], []]);
  });

  it('holds eight at most', () => {
    const s = game('esir', 2, men);
    s.racks![0] = Array.from({ length: 8 }, () => ({ type: 'P' as const, from: 1 }));
    expect(move(s, 0, 2, 3, -3).some((x) => x.e === 'prisoner')).toBe(false);
    expect(s.racks![0]).toHaveLength(8);
  });
});

describe('barut', () => {
  it('takes the captor and everything around except pawns and kings, and pays for the enemies', () => {
    const s = game('barut', 2, [[0, 'K', 0, 6], [0, 'R', 3, 0], [0, 'B', 2, -3], [1, 'K', 4, -4], [1, 'N', 3, -3], [1, 'Q', 3, -4], [1, 'P', 4, -3], [1, 'R', -5, 0], [0, 'P', -2, 5]]);
    const told = blastOf(s, 2, at(s, 3, -3))!;
    expect(told.pieces.sort()).toEqual([2, 3, 5, 6]);
    expect(told.cells).toHaveLength(7);
    const events = move(s, 0, 2, 3, -3);
    const blast = events.find((x) => x.e === 'explode')!;
    expect([...blast.pieces].sort()).toEqual([2, 3, 6]);
    expect(s.pieces.map((p) => p.id)).toEqual([1, 4, 7, 8, 9]);
    expect(s.seats[0]!.score).toBe(3 + 9);
  });

  it('puts a king that is left alone out, by whoever took its last piece', () => {
    const s = game('barut', 3, [[0, 'K', 0, 6], [0, 'R', 3, 0], [0, 'P', -2, 5], [1, 'K', 0, -6], [1, 'N', 3, -3], [2, 'K', -6, 0], [2, 'R', -5, -1]]);
    const events = move(s, 0, 2, 3, -3);
    expect(events).toContainEqual({ e: 'eliminate', seat: 1, by: 0, why: 'alone' });
    expect(s.seats.map((x) => x.alive)).toEqual([true, false, true]);
    expect(s.phase).not.toBe('over');
  });

  it('ends on points when the last pieces go up together', () => {
    const s = game('barut', 2, [[0, 'K', 0, 6], [0, 'R', 3, 0], [1, 'K', 0, -6], [1, 'N', 3, -3]]);
    move(s, 0, 2, 3, -3);
    expect(s.phase).toBe('over');
    expect(s.result!.winners).toEqual([0]);
  });

  it('does not explode when a king captures', () => {
    const s = game('barut', 2, [[0, 'K', 0, 6], [1, 'N', 0, 5], [0, 'B', 1, 4], [1, 'K', 0, -6], [1, 'R', -5, 0]]);
    expect(blastOf(s, 1, at(s, 0, 5))).toBeNull();
    expect(move(s, 0, 1, 0, 5).some((x) => x.e === 'explode')).toBe(false);
    expect(man(s, 3)).toBeDefined();
  });

  it('forbids a capture whose blast opens a line to the own king', () => {
    // The bishop beside the target shields the king from the rook.
    const s = game('barut', 2, [[0, 'K', 0, 6], [0, 'B', 0, 2], [1, 'R', 0, -2], [1, 'N', 1, 1], [0, 'R', 4, 1], [1, 'K', -3, -3]]);
    expect(blastOf(s, 5, at(s, 1, 1))!.pieces).toContain(2);
    expect(legalMoves(s, 5, T0)).not.toContain(at(s, 1, 1));
  });

  it('allows a capture that blows the attacker away from beside it', () => {
    const s = game('barut', 2, [[0, 'K', 0, 6], [1, 'R', 0, 1], [1, 'N', 1, 1], [0, 'R', 4, 1], [1, 'K', -3, -3], [1, 'R', -5, 0]]);
    tick(s, T0);
    expect(legalMoves(s, 4, T0)).toContain(at(s, 1, 1));
    move(s, 0, 4, 1, 1);
    expect([man(s, 2), man(s, 3), man(s, 4)]).toEqual([undefined, undefined, undefined]);
    expect(s.checks).toEqual([]);
  });
});

it.each<ModeId>(['zar', 'esir', 'barut'])('%s: a bot always has a legal answer in the opening', (mode) => {
  const s = createGame({ mode, teams: 'ffa', turnMs: 20_000, seed: 3, seats: [0, 1, 2].map((seat) => ({ seat, name: 'S', playerId: null, bot: true, team: seat })) }, T0);
  for (let i = 0; i < 40; i++) expect(applyAction(s, s.turn!, botAction(s, s.turn!, T0)!.action, T0).ok).toBe(true);
});

it('a game saved before these modes existed goes on', () => {
  const s = createGame({ mode: 'istaka', teams: 'ffa', turnMs: 20_000, seed: 3, seats: [0, 1].map((seat) => ({ seat, name: 'S', playerId: `p${seat}`, bot: false, team: seat })) }, T0);
  const saved = JSON.parse(JSON.stringify(saveGame(s, T0))) as ReturnType<typeof saveGame>;
  delete saved.state.dice;
  delete saved.state.racks;
  const back = reviveGame({ ...saved, version: 6 })!;
  expect([back.dice, back.racks]).toEqual([null, []]);
  expect(applyAction(back, 0, botAction(back, 0, T0)!.action, T0).ok).toBe(true);
});

describe('somebody resigns on the turn of another seat', () => {
  // The king of seat 2 stands between the rook of seat 1 and the king of seat 0, who is to move.
  const open: Man[] = [[0, 'K', 0, 6], [0, 'N', 4, -1], [0, 'P', -4, 5], [1, 'K', 5, -6], [1, 'R', 0, -2], [2, 'K', 0, 2], [2, 'P', -5, 3], [3, 'K', -6, 1], [3, 'P', -6, 4]];
  const closed: Man[] = [...open, [1, 'R', 1, -3], [1, 'R', -1, -3]];
  const modes: ModeId[] = ['meydan', 'zar', 'barut'];
  const start = (mode: ModeId, men: Man[]) => {
    const s = game(mode, 4, men);
    if (mode === 'zar') Object.assign(s, { dice: ['N', 'N'], movesLeft: 2 });
    return s;
  };

  it.each(modes)('%s: the king it uncovers may be saved with any piece, also by the clock', (mode) => {
    const s = start(mode, open);
    expect(act(s, 2, { type: 'resign' })).toContainEqual({ e: 'check', seat: 0, by: [5], until: null });
    expect([s.turn, s.movesLeft, s.dice]).toEqual([0, 1, null]);
    expect(legalMoves(s, 1, T0).length).toBeGreaterThan(0);
    tick(s, s.deadline!);
    expect(s.turn).not.toBe(0);
    expect(s.checks.some((x) => x.seat === 0)).toBe(false);
    expect(s.seats[0]!.alive).toBe(true);
  });

  it.each(modes)('%s: without an escape it is mate, and the next one plays', (mode) => {
    const s = start(mode, closed);
    expect(act(s, 2, { type: 'resign' })).toContainEqual({ e: 'mate', seat: 0, king: 1, by: 1 });
    expect(s.seats.map((x) => x.alive)).toEqual([false, true, false, true]);
    expect([s.turn, s.phase]).toEqual([1, 'play']);
  });

  it.each(modes)('%s: a table that was left like this before goes on', (mode) => {
    for (const men of [open, closed]) {
      const s = start(mode, men.filter(([owner]) => owner !== 2));
      s.seats[2]!.alive = false;
      tick(s, s.deadline!);
      expect(s.turn).not.toBe(0);
      expect(s.seats[0]!.alive).toBe(men === open);
    }
  });

  it('zar: rolls again when only a pinned type was on the dice', () => {
    const s = game('zar', 4, [...open.filter(([, type]) => type !== 'N'), [0, 'N', 0, 4]]);
    Object.assign(s, { dice: ['N', 'N'], movesLeft: 2 });
    const events = act(s, 2, { type: 'resign' });
    expect(events.some((x) => x.e === 'dice' && x.seat === 0)).toBe(true);
    expect([s.turn, s.dice!.some((x) => x !== 'N')]).toEqual([0, true]);
  });
});
