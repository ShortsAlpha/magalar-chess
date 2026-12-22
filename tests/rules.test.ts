import { describe, expect, it } from 'vitest';
import {
  applyAction, boardOf, botAction, cellAt, COLLAPSE, COOP, createGame, dirCount, finishNow, HILL, humansOut, legalMoves, MODES,
  nextWakeAt, outerRing, REALTIME, setAuto, shiftClock, squareAt, teamOf, tick, tileTargets, viewFor, whyNot,
  type Action, type BoardKind, type CellId, type GameEvent, type GameState, type ModeId, type Owner, type PieceType,
  type TeamMode, type TileId,
} from '@shared';
import { newGame, playOut } from './playout';

const T0 = 1_000_000;
type Man = [owner: Owner, type: PieceType, a: number, b: number, sector?: number];

/**
 * A game with its own position: `men` replace the armies. Ids are 1, 2, 3, … in the order given.
 * The board may be another one than the seats would get, so that a position needs no more seats than it is about.
 */
function game(mode: ModeId, n: number, men: Man[], o: { board?: BoardKind; teams?: TeamMode; humans?: number } = {}) {
  const { board = 'hex', teams = 'ffa', humans = n } = o;
  const s = createGame({
    mode, teams, turnMs: 20_000, seed: 5,
    seats: Array.from({ length: n }, (_, seat) => ({
      seat, name: `S${seat}`, playerId: seat < humans ? `p${seat}` : null, bot: seat >= humans, team: teamOf(mode, teams, seat),
    })),
  }, T0);
  const { army } = MODES[mode];
  s.config.board = board;
  s.board = boardOf(board === 'hex'
    // Small boards, so that a position needs few pieces.
    ? { kind: board, size: mode === 'meydan' ? 8 : army === 'guard' ? 7 : 6, cut: 0 }
    : { kind: board, size: 7, cut: 3 });
  s.hidden.outerRing = outerRing(s.board);
  if (s.hill.length) s.hill = s.board.cells.filter((c) => c.ring <= HILL.ring).map((c) => c.id);
  if (s.potCells.length) s.potCells = [at(s, 0, 0)];
  const sides = board === 'cross' ? [0, 2] : [[], [0], [0, 3], [0, 2, 4], [0, 1, 3, 4]][n]!;
  const half = dirCount(board) / 2;
  s.pieces = men.map(([owner, type, a, b, sector], i) => ({
    id: i + 1, type, owner, cell: at(s, a, b, sector), home: at(s, a, b, sector), moved: false,
    forward: owner >= 0 ? (sides[owner]! + (army === 'guard' ? 0 : half)) % (2 * half) : 0,
    hp: 1, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null,
  }));
  return s;
}
/** Axial q, r on hex; file, rank on the cross; distances within a sector on the others. */
function at(s: GameState, a: number, b: number, sector = 0): CellId {
  return (s.board.kind === 'cross' ? squareAt(s.board, a, b) : cellAt(s.board, a, b, sector))!;
}
const man = (s: GameState, id: number) => s.pieces.find((p) => p.id === id);
const kinds = (events: GameEvent[]) => events.map((x) => x.e);
const spots = (s: GameState, id: number, now = T0) => legalMoves(s, id, now).sort((a, b) => a - b);
const cells = (s: GameState, ...list: [number, number][]) => list.map(([a, b]) => at(s, a, b)).sort((a, b) => a - b);

function act(s: GameState, seat: number, action: Action, now = T0): GameEvent[] {
  const done = applyAction(s, seat, action, now);
  if (!done.ok) throw new Error(done.error);
  return done.events;
}
const move = (s: GameState, seat: number, piece: number, a: number, b: number, now = T0) =>
  act(s, seat, { type: 'move', piece, to: at(s, a, b) }, now);
function refused(s: GameState, seat: number, action: Action, now = T0): string {
  const before = JSON.stringify(s);
  const done = applyAction(s, seat, action, now);
  expect(done.ok).toBe(false);
  expect(JSON.stringify(s)).toBe(before);
  return done.ok ? '' : done.error;
}
function give(s: GameState, seat: number, tile: TileId): number {
  const uid = 900 + s.hidden.nextId++;
  s.hidden.hands[seat]!.push({ uid, tile });
  s.seats[seat]!.tileCount++;
  return uid;
}

describe('pawns', () => {
  it('step towards the centre and capture 60 degrees to either side on hex', () => {
    const s = game('meydan', 2, [
      [0, 'P', 0, 5], [1, 'P', -1, 5], [1, 'P', 1, 4], [0, 'K', 0, 8], [1, 'K', 3, -8], [0, 'P', 4, 1], [1, 'P', 4, 0],
    ]);
    expect(spots(s, 1)).toEqual(cells(s, [0, 4], [0, 3], [-1, 5], [1, 4]));
    expect(spots(s, 6)).toEqual([]); // blocked straight ahead, nothing to take
    man(s, 1)!.moved = true;
    expect(spots(s, 1)).toEqual(cells(s, [0, 4], [-1, 5], [1, 4]));
  });

  it('promote one row past the middle on hex', () => {
    const s = game('meydan', 2, [[0, 'P', 0, 1], [0, 'K', 0, 8], [1, 'K', 3, -8], [1, 'P', 5, 0]]);
    expect(kinds(move(s, 0, 1, 0, 0))).not.toContain('promote');
    move(s, 1, 4, 5, 1);
    expect(kinds(move(s, 0, 1, 0, -1))).toContain('promote');
    expect(man(s, 1)!.type).toBe('Q');
  });

  it('promote on the 8th rank from their side on the cross', () => {
    const s = game('meydan', 2, [[0, 'P', 5, 5], [0, 'K', 6, 0], [1, 'K', 6, 13], [1, 'P', 9, 9]], { board: 'cross' });
    expect(kinds(move(s, 0, 1, 5, 6))).not.toContain('promote');
    move(s, 1, 4, 9, 8);
    expect(kinds(move(s, 0, 1, 5, 7))).toContain('promote');
    expect(kinds(move(s, 1, 4, 9, 7))).not.toContain('promote');
  });
});

/** Hex: seat 0 mates the king in the corner by moving piece 4 to (0, -4), a third rook beside two others. */
const mating = (victim: number): Man[] => [
  [0, 'K', 0, -8], [0, 'R', 1, 0], [0, 'R', -1, 0], [0, 'R', 3, -4], [victim, 'K', 0, 8], [victim, 'P', -5, 0],
];
const third = (seat: number): Man[] => [[seat, 'K', 8, -8], [seat, 'P', 6, 0]];

describe('Meydan', () => {
  it('mates, petrifies the rest and ends with a tea for the last human', () => {
    const s = game('meydan', 3, [...mating(1), ...third(2)]);
    const events = move(s, 0, 4, 0, -4);
    expect(kinds(events)).toEqual(['move', 'check', 'turn', 'mate', 'eliminate', 'petrify', 'turn']);
    expect(events[1]).toEqual({ e: 'check', seat: 1, by: [4], until: null });
    expect(events[3]).toEqual({ e: 'mate', seat: 1, king: 5, by: 0 });
    expect(man(s, 5)).toBeUndefined();
    expect(man(s, 6)!.owner).toBe(-1);
    expect(s.checks).toEqual([]);
    expect(s.turn).toBe(2);
    expect(s.seats[0]!.score).toBe(10);
    expect(act(s, 2, { type: 'resign' }).at(-1)!.e).toBe('end');
    expect(s.result).toMatchObject({ winners: [0], tea: [1], reason: 'last' });
    expect(s.result!.placements.map((x) => [x.seat, x.place])).toEqual([[0, 1], [2, 2], [1, 3]]);
  });

  it('gives no tea when fewer than two humans played', () => {
    const s = game('istaka', 2, [
      [0, 'K', 0, -6], [0, 'R', 1, 0], [0, 'R', -1, 0], [0, 'R', 3, -3], [1, 'K', 0, 6], [1, 'P', -5, 0],
    ], { humans: 1 });
    s.hidden.hands[1] = [];
    move(s, 0, 4, 0, -3);
    expect(s.result).toMatchObject({ winners: [0], tea: [] });
  });

  it('gives the tea to the worst human, not to a bot below', () => {
    const s = game('meydan', 3, [...mating(2), ...third(1)], { humans: 2 });
    move(s, 0, 4, 0, -4);
    move(s, 1, 7, 7, -7);
    expect(s.seats[2]!.alive).toBe(false);
    act(s, 1, { type: 'resign' });
    expect(s.result!.tea).toEqual([1]);
  });

  it('keeps a team alive while one king stands, and teammates give no check', () => {
    const s = game('meydan', 4, [...mating(1), ...third(2), [3, 'K', -8, 2], [3, 'P', -6, 5], [0, 'R', 8, 0]], { teams: '2v2' });
    expect(spots(s, 11)).not.toContain(at(s, 8, -8));
    expect(spots(s, 11)).toContain(at(s, 8, -7));
    expect(kinds(move(s, 0, 4, 0, -4)).filter((x) => x === 'check')).toHaveLength(1);
    expect(s.checks).toEqual([]);
    expect(s.seats.map((x) => x.alive)).toEqual([true, false, true, true]);
    act(s, 3, { type: 'resign' });
    expect([...s.result!.winners].sort()).toEqual([0, 2]);
    expect([...s.result!.tea].sort()).toEqual([1, 3]);
    expect(s.result!.placements.map((x) => x.place).sort()).toEqual([1, 1, 2, 2]);
  });

  it('passes on a timeout, and hands a human over to a bot after two in a row', () => {
    const s = game('meydan', 2, [[0, 'K', 0, 8], [1, 'K', 0, -8], [0, 'P', 4, 1], [1, 'P', -4, -1]]);
    expect(kinds(tick(s, T0 + 19_999))).toEqual([]);
    expect(kinds(tick(s, T0 + 20_000))).toEqual(['pass', 'turn']);
    move(s, 1, 2, 0, -7, T0 + 20_500);
    expect(kinds(tick(s, nextWakeAt(s)!))).toContain('auto');
    expect(s.seats[0]!.auto).toBe(true);
    expect(setAuto(s, 0, false)).toEqual([{ e: 'auto', seat: 0, on: false }]);
    expect(s.hidden.missed[0]).toBe(0);
  });

  it('moves on when someone resigns on their own turn', () => {
    const s = game('meydan', 3, [[0, 'K', 0, 8], [1, 'K', 5, 0], [2, 'K', -5, 0], [0, 'P', 3, 3], [1, 'P', 2, -6]]);
    expect(kinds(act(s, 0, { type: 'resign' }))).toEqual(['eliminate', 'petrify', 'turn']);
    expect(s.turn).toBe(1);
    expect(refused(s, 0, { type: 'resign' })).toMatch(/Elendin/);
  });

  it('explains refusals and changes nothing', () => {
    const s = game('meydan', 2, [[0, 'K', 0, 8], [1, 'K', 0, -8]]);
    refused(s, 1, { type: 'move', piece: 2, to: at(s, 0, -7) });
    refused(s, 0, { type: 'move', piece: 2, to: at(s, 0, -7) });
    refused(s, 0, { type: 'move', piece: 1, to: at(s, 0, 0) });
    refused(s, 0, { type: 'move', piece: 99, to: 0 });
    refused(s, 0, { type: 'ready' });
    refused(s, 7, { type: 'resign' });
  });
});

describe('check and mate', () => {
  it('holds a pinned piece on its line and says why', () => {
    const s = game('meydan', 2, [[0, 'K', 0, 8], [0, 'R', 0, 5], [1, 'R', 0, -2], [1, 'K', 4, -8]]);
    expect(spots(s, 2)).toEqual(cells(s, [0, 7], [0, 6], [0, 4], [0, 3], [0, 2], [0, 1], [0, 0], [0, -1], [0, -2]));
    expect(whyNot(s, 2, at(s, 3, 5), T0)).toBe('pinned');
    expect(whyNot(s, 2, at(s, 0, 4), T0)).toBeNull();
    expect(whyNot(s, 2, at(s, 1, 1), T0)).toBeNull(); // no rook move at all
    expect(refused(s, 0, { type: 'move', piece: 2, to: at(s, 3, 5) })).toMatch(/açıkta/);
    const cross = game('meydan', 2, [[0, 'K', 6, 0], [0, 'B', 7, 1], [1, 'B', 10, 4], [1, 'K', 6, 13]], { board: 'cross' });
    expect(spots(cross, 2)).toEqual(cells(cross, [8, 2], [9, 3], [10, 4]));
  });

  it('answers a check with a block, a capture or a king move, and with nothing else', () => {
    const s = game('meydan', 2, [[0, 'K', 0, 8], [0, 'R', 5, 0], [0, 'R', 3, 3], [0, 'N', -4, 0], [1, 'R', 0, 0], [1, 'K', 4, -8]]);
    s.turn = 1;
    move(s, 1, 6, 4, -7);
    expect(s.checks).toEqual([{ seat: 0, by: [5], until: null }]);
    expect(viewFor(s, 1).checks).toEqual(s.checks);
    expect(spots(s, 2)).toEqual(cells(s, [0, 0], [0, 5]));
    expect(spots(s, 3)).toEqual(cells(s, [0, 3], [0, 6]));
    expect(spots(s, 4)).toEqual([]);
    expect(spots(s, 1)).not.toContain(at(s, 0, 7));
    expect(spots(s, 1).length).toBeGreaterThan(0);
    expect(whyNot(s, 3, at(s, 3, 2), T0)).toBe('inCheck');
    expect(whyNot(s, 1, at(s, 0, 7), T0)).toBe('kingAttacked');
    expect(kinds(move(s, 0, 2, 0, 0))).toContain('capture');
    expect(s.checks).toEqual([]);
  });

  it('leaves only king moves against two attackers from two seats', () => {
    const s = game('meydan', 3, [[0, 'K', 0, 8], [0, 'R', 6, 0], [1, 'R', 0, 0], [1, 'K', 4, -8], [2, 'R', 4, 3], [2, 'K', -7, 1]]);
    s.turn = 2;
    const events = move(s, 2, 5, 5, 3); // onto the line q + r = 8
    expect(events.find((x) => x.e === 'check')).toEqual({ e: 'check', seat: 0, by: expect.arrayContaining([3, 5]), until: null });
    expect(spots(s, 2)).toEqual([]);
    expect(spots(s, 1).length).toBeGreaterThan(0);
  });

  it('lets one piece block two diagonals that meet at the centre of a pentagon', () => {
    const s = game('meydan', 3, [
      [0, 'K', 4, 4, 0], [0, 'R', 5, 3, 0], [1, 'B', 4, 4, 2], [2, 'B', 4, 4, 3], [1, 'K', 0, 5, 1], [2, 'K', 0, 5, 3],
    ], { board: 'penta' });
    s.turn = 2;
    act(s, 2, { type: 'move', piece: 6, to: at(s, 0, 4, 3) });
    expect(s.checks).toEqual([{ seat: 0, by: expect.arrayContaining([3, 4]), until: null }]);
    expect(spots(s, 2)).toEqual([at(s, 5, 5, 0)]);
  });

  it('never offers a king as a target', () => {
    const s = game('meydan', 2, mating(1));
    man(s, 4)!.cell = at(s, 0, -4);
    expect(spots(s, 4)).not.toContain(at(s, 0, 8));
    expect(refused(s, 0, { type: 'move', piece: 4, to: at(s, 0, 8) })).toMatch(/Şah yenmez/);
  });

  // The king stands at the end of a back row; coordinates are those of sector 0.
  it.each([['tri', 3], ['penta', 5]] as const)('mates, and passes a stalemate, on the %s', (board, n) => {
    const king: Man[] = [[0, 'K', 5, 0, 1], [1, 'K', 0, 3]];
    const s = game('meydan', 2, [...king, [0, 'R', 4, 4], [0, 'R', 5, 6]], { board });
    expect(kinds(move(s, 0, 4, 5, 3))).toEqual(['move', 'check', 'turn', 'mate', 'eliminate', 'end']);
    const still = game('meydan', 2, [...king, [0, 'R', 4, 4], [0, 'R', 4, 2, n - 1]], { board });
    const events = act(still, 0, { type: 'move', piece: 4, to: at(still, 4, 1, n - 1) });
    expect(kinds(events)).toEqual(['move', 'turn', 'pass', 'round', 'turn']);
  });

  it('mates, and passes a stalemate, on the cross and the hexagon', () => {
    const s = game('meydan', 2, [[0, 'K', 10, 0], [0, 'R', 4, 8], [0, 'R', 8, 9], [1, 'K', 3, 0], [1, 'P', 9, 9]], { board: 'cross' });
    s.pieces[4]!.cell = at(s, 12, 9);
    expect(kinds(move(s, 0, 3, 3, 9))).toEqual(['move', 'check', 'turn', 'mate', 'eliminate', 'petrify', 'end']);
    const hex = game('meydan', 2, [[0, 'K', 0, -8], [0, 'R', 1, 0], [0, 'R', -1, 0], [0, 'R', -6, 6], [1, 'K', 0, 8]]);
    const cross = game('meydan', 2, [[0, 'K', 10, 13], [0, 'R', 4, 8], [0, 'R', 9, 2], [1, 'K', 3, 0]], { board: 'cross' });
    for (const [x, events] of [[hex, move(hex, 0, 4, -6, 7)], [cross, move(cross, 0, 3, 9, 1)]] as const) {
      expect(kinds(events)).toEqual(['move', 'turn', 'pass', 'round', 'turn']);
      expect(events[2]).toMatchObject({ seat: 1, why: 'stuck' });
      expect(x.seats[1]!.alive).toBe(true);
    }
  });

  it('judges mate only on the own turn: someone else may save the king first', () => {
    const s = game('meydan', 3, [...mating(2), [1, 'K', 8, -8], [1, 'N', 3, -3]]);
    move(s, 0, 4, 0, -4);
    expect(s.checks).toEqual([{ seat: 2, by: [4], until: null }]);
    expect(s.seats[2]!.alive).toBe(true);
    move(s, 1, 8, 0, -2); // stands in the way
    expect(s.turn).toBe(2);
    expect(s.checks).toEqual([]);
    expect(s.seats[2]!.alive).toBe(true);
  });

  it('forgets the check when the attacker is eliminated before the turn comes', () => {
    const s = game('meydan', 3, [...mating(2), ...third(1)]);
    move(s, 0, 4, 0, -4);
    expect(s.checks).toHaveLength(1);
    act(s, 0, { type: 'resign' });
    expect(s.checks).toEqual([]);
    move(s, 1, 7, 7, -7);
    expect(s.turn).toBe(2);
    expect(s.seats[2]!.alive).toBe(true);
  });

  it('plays an escape when the time runs out in check, and still counts the missed turn', () => {
    const s = game('meydan', 2, [[0, 'K', 0, 8], [0, 'R', 5, 0], [1, 'R', 0, 0], [1, 'K', 4, -8], [1, 'P', 2, -5]]);
    s.turn = 1;
    move(s, 1, 4, 3, -8);
    const events = tick(s, nextWakeAt(s)!);
    expect(kinds(events)).toContain('move');
    expect(kinds(events)).not.toContain('pass');
    expect(s.checks.some((x) => x.seat === 0)).toBe(false);
    expect(s.hidden.missed[0]).toBe(1);
  });

  it('gives the mate to the attacker that moved last', () => {
    const s = game('meydan', 3, [...mating(2), [1, 'K', 8, -8], [1, 'R', 8, -1]]);
    move(s, 0, 4, 0, -4);
    expect(kinds(move(s, 1, 8, 8, 0))).toContain('mate'); // along the line q + r = 8
    expect(s.seats.map((x) => x.score)).toEqual([0, 10, 0]);
  });

  it('ends on points as soon as only kings are left', () => {
    const s = game('meydan', 3, [[0, 'K', 0, 8], [1, 'K', 5, 0], [2, 'K', -5, 0], [2, 'P', -1, 7], [-1, 'R', 3, -3]]);
    expect(kinds(move(s, 0, 1, -1, 7))).toEqual(['move', 'capture', 'end']);
    expect(s.result).toMatchObject({ winners: [0], reason: 'points' });
  });
});

describe('Çöküş', () => {
  it('cracks, then drops the ring with a king on it', () => {
    const s = game('cokus', 3, [[0, 'K', 0, 6], [0, 'R', 0, -1], [1, 'K', 1, 1], [2, 'K', -2, 0], [1, 'P', 3, -3]]);
    const seen: string[] = [];
    while (s.round < COLLAPSE.firstFallRound) {
      const events = tick(s, nextWakeAt(s)!);
      seen.push(...kinds(events).map((e) => `${s.round}:${e}`));
    }
    expect(seen).toContain(`${COLLAPSE.firstCrackRound}:crack`);
    expect(seen).toContain(`${COLLAPSE.firstFallRound}:collapse`);
    expect(seen.indexOf(`${COLLAPSE.firstFallRound}:collapse`)).toBeLessThan(seen.indexOf(`${COLLAPSE.firstFallRound}:eliminate`));
    expect(s.seats[0]).toMatchObject({ alive: false, score: 0 });
    expect(man(s, 1)).toBeUndefined();
    expect(man(s, 2)!.owner).toBe(-1);
    expect(s.turn).toBe(1);
    expect(s.cracked.every((c) => s.board.cells[c]!.ring === 5)).toBe(true);
  });

  const falling: Man[] = [[0, 'K', 0, 6], [1, 'K', 0, -6], [0, 'P', 1, 1], [1, 'P', -1, -1]];
  it('gives a sensible result when the last kings fall together', () => {
    const s = game('cokus', 2, falling);
    s.seats[1]!.score = 4;
    while (s.phase !== 'over') tick(s, nextWakeAt(s)!);
    expect(s.result).toMatchObject({ winners: [1], tea: [0], reason: 'last' });
    const tie = game('cokus', 2, falling);
    while (tie.phase !== 'over') tick(tie, nextWakeAt(tie)!);
    expect(tie.result).toMatchObject({ winners: [0, 1], tea: [] });
  });
});

describe('Istaka', () => {
  const men: Man[] = [[0, 'K', 0, 6], [0, 'R', 0, 0], [0, 'N', 2, 2], [1, 'K', 1, -6], [1, 'P', 3, 0], [1, 'B', -3, 0]];

  it('explodes a bomb at the start of the next own turn, but no king', () => {
    const s = game('istaka', 2, [[0, 'K', 0, 6], [0, 'R', -2, 0], [1, 'K', 1, -4], [1, 'P', 2, -3], [1, 'P', 5, -2]]);
    act(s, 0, { type: 'tile', uid: give(s, 0, 'bomba'), picks: [at(s, 1, -3)] });
    expect(s.turn).toBe(0);
    move(s, 0, 2, -2, 1);
    expect(s.bombs).toHaveLength(1);
    const events = tick(s, nextWakeAt(s)!);
    expect(events.find((x) => x.e === 'explode')).toMatchObject({ cell: at(s, 1, -3), pieces: [4] });
    expect(s.seats).toMatchObject([{ score: 1 }, { alive: true }]);
    expect(man(s, 3)!.cell).toBe(at(s, 1, -4));
  });

  it('is only mate if no tile in hand helps', () => {
    const position = () => game('istaka', 2, [
      [0, 'K', 0, -6], [0, 'R', 1, 0], [0, 'R', -1, 0], [0, 'R', 3, -3], [1, 'K', 0, 6], [1, 'P', -5, 0], [1, 'N', 5, -4],
    ]);
    const lost = position();
    lost.hidden.hands[1] = [{ uid: 1, tile: 'kalkan' }, { uid: 2, tile: 'cift' }, { uid: 3, tile: 'asir' }];
    expect(kinds(move(lost, 0, 4, 0, -3))).toContain('mate');

    for (const tile of ['buz', 'cukur', 'isinlan', 'takas'] as const) {
      const s = position();
      s.hidden.hands[1] = [{ uid: 1, tile }];
      move(s, 0, 4, 0, -3);
      expect(s.seats[1]!.alive, tile).toBe(true);
      expect(s.turn, tile).toBe(1);
      expect(s.pieces.filter((p) => p.owner === 1).flatMap((p) => spots(s, p.id)), tile).toEqual([]);
      if (tile === 'buz') expect(tileTargets(viewFor(s, 1), 1, 'buz', [])).toContain(at(s, 0, -3));
      // The clock runs out: the engine finds the way out by itself.
      expect(kinds(tick(s, nextWakeAt(s)!)), tile).toContain('tile');
      expect(s.checks.some((x) => x.seat === 1), tile).toBe(false);
      expect(s.seats[1]!.alive, tile).toBe(true);
    }
  });

  it('refuses a tile that leaves the own king in danger', () => {
    const s = game('istaka', 2, [[0, 'K', 0, 6], [0, 'R', 0, 3], [1, 'R', 0, -2], [1, 'K', 4, -6]]);
    const uid = give(s, 0, 'isinlan');
    expect(refused(s, 0, { type: 'tile', uid, picks: [at(s, 0, 3), at(s, 2, 2)] })).toMatch(/açıkta/);
    expect(tileTargets(s, 0, 'isinlan', [at(s, 0, 3)]).every((c) => s.board.cells[c]!.a === 0)).toBe(true);
    act(s, 0, { type: 'tile', uid, picks: [at(s, 0, 3), at(s, 0, 1)] });
    expect(s.turn).toBe(1);
  });

  it('explodes even when its owner is already out', () => {
    const s = game('istaka', 3, [[0, 'K', 0, 6], [0, 'R', 0, 0], [1, 'K', 5, 1], [2, 'K', -5, -1], [2, 'R', -5, 4]]);
    act(s, 0, { type: 'tile', uid: give(s, 0, 'bomba'), picks: [at(s, 0, 3)] });
    move(s, 0, 2, 0, 2);
    act(s, 0, { type: 'resign' });
    move(s, 1, 3, 4, 1);
    const events = move(s, 2, 5, -4, 4);
    expect(kinds(events)).toContain('explode');
    expect(s.bombs).toEqual([]);
    expect(s.turn).toBe(1);
  });

  it('throws an attacker back from a shield once', () => {
    const s = game('istaka', 2, men);
    act(s, 0, { type: 'tile', uid: give(s, 0, 'kalkan'), picks: [at(s, 0, 0)] });
    move(s, 0, 3, 3, -1);
    man(s, 6)!.type = 'R';
    const events = move(s, 1, 6, 0, 0);
    expect(kinds(events).slice(0, 3)).toEqual(['move', 'shield', 'bounce']);
    expect(man(s, 6)!.cell).toBe(at(s, -3, 0));
    expect(man(s, 2)).toMatchObject({ shield: false, cell: at(s, 0, 0) });
    move(s, 0, 3, 2, 2);
    expect(kinds(move(s, 1, 6, 0, 0))).toContain('capture');
  });

  it('allows two moves with different pieces', () => {
    const s = game('istaka', 2, men);
    act(s, 0, { type: 'tile', uid: give(s, 0, 'cift'), picks: [] });
    move(s, 0, 3, 3, -1);
    expect(s.turn).toBe(0);
    expect(spots(s, 3)).toEqual([]);
    expect(viewFor(s, 0).movedThisTurn).toEqual([3]);
    refused(s, 0, { type: 'move', piece: 3, to: at(s, 2, 2) });
    move(s, 0, 2, 0, -1);
    expect(s.turn).toBe(1);
  });

  it('freezes a piece for exactly two of its owner\'s turns', () => {
    const s = game('istaka', 2, men);
    refused(s, 0, { type: 'tile', uid: give(s, 0, 'buz'), picks: [at(s, 1, -6)] });
    act(s, 0, { type: 'tile', uid: give(s, 0, 'buz'), picks: [at(s, -3, 0)] });
    s.hidden.hands[0] = [];
    move(s, 0, 2, 0, 1);
    for (const [a, b] of [[2, -6], [1, -6]] as const) {
      expect(spots(s, 6)).toEqual([]);
      move(s, 1, 4, a, b);
      move(s, 0, 2, 0, s.round % 2 ? 1 : 2);
    }
    expect(spots(s, 6).length).toBeGreaterThan(0);
  });

  it('plays one tile a turn, before the move, and ends the turn after some', () => {
    const s = game('istaka', 2, men);
    const [a, b] = [give(s, 0, 'cukur'), give(s, 0, 'isinlan')];
    act(s, 0, { type: 'tile', uid: a, picks: [at(s, 0, 2)] });
    expect(s.holes).toEqual([at(s, 0, 2)]);
    expect(spots(s, 2)).not.toContain(at(s, 0, 3));
    refused(s, 0, { type: 'tile', uid: b, picks: [at(s, 0, 0), at(s, 1, 1)] });
    move(s, 0, 3, 3, -1);
    move(s, 1, 4, 2, -6);
    refused(s, 0, { type: 'tile', uid: b, picks: [at(s, 0, 0), at(s, -5, 0)] });
    act(s, 0, { type: 'tile', uid: b, picks: [at(s, 0, 0), at(s, -4, 0)] });
    expect(s.turn).toBe(1);
  });

  it('turns an adjacent pawn, steals a tile, swaps and promotes', () => {
    const s = game('istaka', 2, [...men, [0, 'P', 2, 0]]);
    s.hidden.hands[1] = [{ uid: 777, tile: 'buz' }];
    act(s, 0, { type: 'tile', uid: give(s, 0, 'ajan'), picks: [at(s, 3, 0)] });
    expect(man(s, 5)).toMatchObject({ owner: 0, forward: man(s, 1)!.forward });
    move(s, 1, 4, 2, -6);
    s.hidden.hands[0] = [];
    act(s, 0, { type: 'tile', uid: give(s, 0, 'asir'), picks: [] });
    expect(s.hidden.hands[0]!.map((x) => x.uid)).toEqual([777]);
    expect(s.seats.map((x) => x.tileCount)).toEqual([1, 0]);
    s.tileUsed = false;
    act(s, 0, { type: 'tile', uid: give(s, 0, 'takas'), picks: [at(s, 0, 6), at(s, 0, 0)] });
    expect([man(s, 1)!.cell, man(s, 2)!.cell]).toEqual([at(s, 0, 0), at(s, 0, 6)]);
    s.tileUsed = false;
    act(s, 0, { type: 'tile', uid: give(s, 0, 'terfi'), picks: [at(s, 2, 0)] });
    expect(['N', 'B', 'R']).toContain(man(s, 7)!.type);
  });

  it('draws on every second own turn and never holds more than four', () => {
    const s = newGame({ mode: 'istaka', n: 2, teams: 'ffa' }, 1, 2);
    const counts: number[] = [];
    while (s.round < 12) {
      tick(s, nextWakeAt(s)!);
      if (s.turn === 0) counts.push(s.seats[0]!.tileCount);
    }
    expect(counts.slice(0, 7)).toEqual([2, 2, 3, 3, 4, 4, 4]);
  });
});

describe('Gizli Hamle', () => {
  const plan = (s: GameState, seat: number, piece: number, a: number, b: number) => move(s, seat, piece, a, b);
  const ready = (s: GameState) => s.seats.filter((x) => x.alive).flatMap((x) => (s.phase === 'plan' ? act(s, x.seat, { type: 'ready' }) : []));
  const men: Man[] = [[0, 'K', 0, 6], [0, 'R', 0, 0], [1, 'K', 1, -6], [1, 'R', 3, 0], [1, 'B', 3, 3]];

  it('destroys everything that lands on one cell', () => {
    const s = game('gizli', 2, men);
    plan(s, 0, 2, 2, 0);
    plan(s, 1, 4, 2, 0);
    const events = ready(s);
    expect(kinds(events)).toEqual(['reveal', 'clash', 'round', 'phase']);
    expect(man(s, 2)).toBeUndefined();
    expect(man(s, 4)).toBeUndefined();
    expect(s.seats.map((x) => x.score)).toEqual([0, 0]);
  });

  it('moves in when the target has left, even when two pieces trade places', () => {
    const s = game('gizli', 2, men);
    plan(s, 0, 2, 3, 0);
    plan(s, 1, 4, 0, 0);
    expect(kinds(ready(s))).not.toContain('capture');
    expect([man(s, 2)!.cell, man(s, 4)!.cell]).toEqual([at(s, 3, 0), at(s, 0, 0)]);
  });

  it('captures a target that stayed, and spares it when two attackers clash above it', () => {
    const list: Man[] = [[0, 'K', -1, 6], [0, 'R', 0, 0], [1, 'K', 5, -6], [1, 'R', 3, 3], [2, 'K', -5, 4], [2, 'N', 3, 0]];
    const s = game('gizli', 3, list);
    plan(s, 0, 2, 3, 0);
    plan(s, 1, 4, 3, 0);
    ready(s);
    expect(man(s, 6)!.cell).toBe(at(s, 3, 0));
    const t = game('gizli', 3, list);
    plan(t, 0, 2, 3, 0);
    expect(kinds(ready(t))).toContain('capture');
  });

  it('breaks whatever lands together with a king, and sends two kings back', () => {
    const s = game('gizli', 2, [[0, 'K', 0, 1], [1, 'K', 0, -6], [1, 'P', 0, -1], [0, 'P', -5, 5]]);
    plan(s, 0, 1, 0, 0);
    plan(s, 1, 3, 0, 0);
    expect(ready(s).find((x) => x.e === 'clash')).toEqual({ e: 'clash', cell: at(s, 0, 0), pieces: [3] });
    expect(man(s, 1)!.cell).toBe(at(s, 0, 0));
    expect(man(s, 3)).toBeUndefined();

    const mates = game('gizli', 4, [[0, 'K', 0, 1], [2, 'K', 0, -1], [1, 'K', 6, 0], [3, 'K', -6, 0], [1, 'P', 5, -4]], { teams: '2v2' });
    plan(mates, 0, 1, 0, 0);
    plan(mates, 2, 2, 0, 0);
    const back = ready(mates);
    expect(back.flatMap((x) => (x.e === 'bounce' ? [x.piece] : []))).toEqual([1, 2]);
    expect([man(mates, 1)!.cell, man(mates, 2)!.cell]).toEqual([at(mates, 0, 1), at(mates, 0, -1)]);
  });

  it('wants the escape first, plans one if none comes, and mates when there is none', () => {
    const start = () => {
      const s = game('gizli', 2, [[0, 'K', 0, 6], [0, 'R', 5, 1], [0, 'N', -4, 0], [1, 'R', 3, 0], [1, 'K', 4, -6], [1, 'P', 5, -4]]);
      plan(s, 1, 4, 0, 0);
      ready(s);
      expect(s.checks).toEqual([{ seat: 0, by: [4], until: null }]);
      return s;
    };
    const s = start();
    expect(spots(s, 3)).toEqual([]);
    plan(s, 0, 2, 0, 1); // stands in the way
    const [hop] = spots(s, 3) as [number];
    act(s, 0, { type: 'move', piece: 3, to: hop });
    expect(s.hidden.planned[0]).toHaveLength(2);
    // Without the block the knight would leave the king in check, so its plan goes too.
    act(s, 0, { type: 'unplan', piece: 2 });
    expect(s.hidden.planned[0]).toEqual([]);

    const late = start();
    expect(tick(late, nextWakeAt(late)!)[0]).toMatchObject({ e: 'reveal', plans: [{ seat: 0 }] });
    expect(late.checks).toEqual([]);

    const lost = game('gizli', 2, [
      [0, 'K', 0, -6], [0, 'R', 1, 0], [0, 'R', -1, 0], [0, 'R', 3, -3], [1, 'K', 0, 6], [1, 'P', -5, 0],
    ]);
    plan(lost, 0, 4, 0, -3);
    expect(kinds(ready(lost))).toEqual(['reveal', 'round', 'check', 'mate', 'eliminate', 'petrify', 'end']);
  });

  it('keeps plans secret, limits them to two and lets them change', () => {
    const s = game('gizli', 2, men);
    plan(s, 1, 4, 2, 0);
    plan(s, 1, 4, 1, 0);
    refused(s, 1, { type: 'move', piece: 5, to: at(s, 1, 0) });
    plan(s, 1, 3, 1, -5);
    refused(s, 1, { type: 'move', piece: 5, to: at(s, 2, 2) });
    expect(viewFor(s, 1)).toMatchObject({ movesLeft: 0, plans: [{ piece: 4 }, { piece: 3 }] });
    expect(viewFor(s, 0)).toMatchObject({ movesLeft: 2, plans: [] });
    expect(viewFor(s, null).plans).toEqual([]);
    act(s, 1, { type: 'unplan', piece: 4 });
    expect(viewFor(s, 1).plans).toHaveLength(1);
  });

  it('reveals at the deadline with whatever is there', () => {
    const s = game('gizli', 2, men);
    plan(s, 0, 2, 3, 0);
    const events = tick(s, nextWakeAt(s)!);
    expect(events[0]).toMatchObject({ e: 'reveal', plans: [{ piece: 2 }] });
    expect(kinds(events)).toContain('capture');
  });
});

describe('Şimşek', () => {
  const men: Man[] = [[0, 'K', 0, 6], [0, 'R', 0, 0], [1, 'K', 1, -6], [1, 'R', 3, 0], [0, 'R', 3, 3]];
  const land = T0 + REALTIME.flightMs;

  it('lets the target dodge, and cools the piece down after landing', () => {
    const s = game('simsek', 2, men);
    move(s, 0, 2, 3, 0);
    expect(man(s, 2)).toMatchObject({ cell: null, flight: { arriveAt: land } });
    move(s, 1, 4, 3, -3, T0 + 100);
    expect(kinds(tick(s, land))).not.toContain('capture');
    expect(man(s, 2)).toMatchObject({ cell: at(s, 3, 0), readyAt: land + REALTIME.cooldownMs });
    refused(s, 0, { type: 'move', piece: 2, to: at(s, 0, 0) }, land + 100);
    move(s, 0, 2, 0, 0, land + REALTIME.cooldownMs);
  });

  it('captures what is there at landing, and the later of two landings wins', () => {
    const s = game('simsek', 2, men);
    move(s, 0, 2, 2, 0);
    move(s, 1, 4, 2, 0, T0 + 10);
    expect(kinds(tick(s, land + 10))).toEqual(['land', 'land', 'capture']);
    expect(man(s, 2)).toBeUndefined();
    expect(man(s, 4)!.cell).toBe(at(s, 2, 0));
  });

  it('refuses a cell a teammate is already flying to, and launches in a burst', () => {
    const s = game('simsek', 2, men);
    move(s, 0, 2, 3, 0);
    refused(s, 0, { type: 'move', piece: 5, to: at(s, 3, 0) }, T0 + 400);
    refused(s, 0, { type: 'move', piece: 5, to: at(s, 3, 2) }, T0 + 100);
    move(s, 0, 5, 3, 2, T0 + 400);
  });

  it('drops the flying pieces of an eliminated seat as stone', () => {
    const s = game('simsek', 3, [[0, 'K', 0, 6], [0, 'R', 0, -3], [1, 'K', 1, -6], [1, 'R', 3, 0], [2, 'K', -6, 1]]);
    move(s, 1, 4, 2, 0, T0 + 200);
    act(s, 1, { type: 'resign' }, T0 + 300);
    tick(s, land + 300);
    expect(man(s, 4)).toMatchObject({ owner: -1, cell: at(s, 2, 0), flight: null });
  });

  it('gives a king eight seconds, counted anew after every way out', () => {
    const start = () => game('simsek', 2, [[0, 'K', 0, 6], [1, 'R', 3, 0], [1, 'K', 4, -6], [0, 'P', -5, 0]]);
    const until = land + REALTIME.checkMs;
    const s = start();
    move(s, 1, 2, 0, 0);
    expect(tick(s, land).at(-1)).toEqual({ e: 'check', seat: 0, by: [2], until });
    expect(nextWakeAt(s)).toBe(until);
    expect(tick(s, until - 1)).toEqual([]);
    expect(kinds(tick(s, until))).toEqual(['mate', 'eliminate', 'petrify', 'end']);

    // Out of it at the last moment, although the king is still cooling down.
    const t = start();
    move(t, 1, 2, 0, 0);
    tick(t, land);
    man(t, 1)!.readyAt = until + 9_000;
    expect(whyNot(t, 1, at(t, 0, 5), until - 100)).toBe('kingAttacked');
    move(t, 0, 1, 1, 5, until - 100);
    expect(t.checks).toEqual([]);
    expect(kinds(tick(t, until + 1_000))).toEqual(['land']);
    const later = until + REALTIME.cooldownMs;
    move(t, 1, 2, 1, 0, later);
    tick(t, later + REALTIME.flightMs);
    expect(t.checks).toEqual([{ seat: 0, by: [2], until: later + REALTIME.flightMs + REALTIME.checkMs }]);
  });

  // A rook comes to the king's file, a bishop may join later, and my own rook can take the first of them.
  const pair: Man[] = [[0, 'K', 7, 3], [0, 'R', 3, 7], [0, 'N', 9, 9], [1, 'K', 10, 10], [1, 'R', 6, 7]];
  const shot = (...more: Man[]) => game('simsek', 2, [...pair, ...more], { board: 'cross' });
  /** Runs the clock and gathers every announced check as [attackers, until]. */
  const checksUpTo = (s: GameState, now: number): [number[], number | null][] =>
    tick(s, now).flatMap((e) => (e.e === 'check' ? [[e.by, e.until] as [number[], number | null]] : []));

  it('gives every attacker its own clock, and the oldest one still there decides', () => {
    const s = shot([1, 'B', 5, 7]);
    move(s, 1, 5, 7, 7);
    const first = land + REALTIME.checkMs;
    expect(checksUpTo(s, land)).toEqual([[[5], first]]);
    const second = first - 700 + REALTIME.checkMs;
    move(s, 1, 6, 4, 6, first - 700 - REALTIME.flightMs);
    expect(checksUpTo(s, first - 700)).toEqual([[[5, 6], first]]);
    // The first attacker is taken just in time: the bishop's own time counts from here, and everyone hears it.
    move(s, 0, 2, 7, 7, first - 660);
    expect(checksUpTo(s, first - 10)).toEqual([[[6], second]]);
    expect(s.checks).toEqual([{ seat: 0, by: [6], until: second }]);
    expect(nextWakeAt(s)).toBeLessThanOrEqual(second);
    expect(kinds(tick(s, second - 1))).not.toContain('mate');
    expect(kinds(tick(s, second))).toContain('mate');
  });

  it('waits for a rescue that is already in the air', () => {
    const s = shot();
    move(s, 1, 5, 7, 7);
    tick(s, land);
    const due = land + REALTIME.checkMs;
    move(s, 0, 2, 7, 7, due - 400);
    const lands = due - 400 + REALTIME.flightMs;
    expect(checksUpTo(s, due)).toEqual([[[5], lands]]);
    expect(viewFor(s, 0).checks).toEqual([{ seat: 0, by: [5], until: lands }]);
    expect(tick(s, lands - 1)).toEqual([]);
    const events = kinds(tick(s, lands));
    expect(events).toContain('capture');
    expect(events).not.toContain('mate');
    expect(s.checks).toEqual([]);
  });

  it('waits only once, and not for a move made too late', () => {
    const s = shot();
    move(s, 1, 5, 7, 7);
    tick(s, land);
    const due = land + REALTIME.checkMs;
    move(s, 0, 3, 10, 7, due - 400); // the knight does not help
    const lands = due - 400 + REALTIME.flightMs;
    tick(s, due);
    move(s, 0, 2, 7, 7, due + 10);
    expect(s.checks).toEqual([{ seat: 0, by: [5], until: lands }]);
    expect(kinds(tick(s, lands))).toContain('mate');
    // A launch in the very moment the time is up is too late as well.
    const t = shot();
    move(t, 1, 5, 7, 7);
    tick(t, land);
    expect(kinds(tick(t, due))).toContain('mate');
  });

  it('moves all check times along when the server was away', () => {
    const away = 50_000;
    const s = shot();
    move(s, 1, 5, 7, 7);
    tick(s, land);
    const due = land + REALTIME.checkMs;
    shiftClock(s, away);
    expect(s.checks[0]!.until).toBe(due + away);
    move(s, 0, 2, 7, 7, due + away - 400);
    tick(s, due + away);
    // Once more while the mate is on hold.
    shiftClock(s, away);
    const lands = due + 2 * away - 400 + REALTIME.flightMs;
    expect(s.checks).toEqual([{ seat: 0, by: [5], until: lands }]);
    expect(tick(s, lands - 1)).toEqual([]);
    expect(kinds(tick(s, lands))).not.toContain('mate');
    expect(s.phase).toBe('play');
  });

  it('throws back a piece that lands where a king has stepped in', () => {
    const s = game('simsek', 2, [[0, 'K', 0, 6], [1, 'R', 3, 0], [1, 'K', 4, -6], [0, 'P', -5, 0]]);
    move(s, 0, 1, 1, 5);
    man(s, 2)!.cell = at(s, 1, 0);
    move(s, 1, 2, 1, 5, T0 + 50);
    const events = tick(s, land + 50);
    expect(events.find((x) => x.e === 'bounce')).toEqual({ e: 'bounce', piece: 2, at: at(s, 1, 5), back: at(s, 1, 0) });
    expect(man(s, 1)!.cell).toBe(at(s, 1, 5));
    expect(kinds(events).at(-1)).toBe('check');
    // And it may not set off for a cell an enemy is already flying to.
    const t = game('simsek', 2, [[0, 'K', 0, 6], [1, 'P', 0, 0], [1, 'K', 4, -6], [0, 'P', -5, 0]]);
    expect(spots(t, 1)).toContain(at(t, 1, 5));
    Object.assign(man(t, 2)!, { cell: null, flight: { from: at(t, 0, 0), to: at(t, 1, 5), startAt: T0, arriveAt: land } });
    expect(spots(t, 1)).not.toContain(at(t, 1, 5));
  });

  it('keeps going after the server was away for a while', () => {
    const s = game('simsek', 2, men);
    move(s, 0, 2, 3, 0);
    shiftClock(s, 50_000);
    expect(tick(s, land + 49_999)).toEqual([]);
    expect(kinds(tick(s, land + 50_000))).toContain('capture');
  });
});

describe('Taht', () => {
  it('scores the hill for the strict majority and brings pieces back', () => {
    const s = game('taht', 2, [[0, 'K', 0, 6], [0, 'R', 0, 0], [1, 'K', 4, -6], [1, 'R', 5, 0]]);
    expect(tick(s, T0 + 1_000)).toEqual([{ e: 'hill', seat: 0, points: 1 }]);
    move(s, 0, 2, 5, 0, T0 + 1_100);
    const landed = T0 + 1_100 + REALTIME.flightMs;
    expect(tick(s, landed).find((x) => x.e === 'capture')).toMatchObject({ points: 0 });
    expect(man(s, 4)).toMatchObject({ cell: null, owner: 1 });
    tick(s, landed + HILL.respawnMs);
    // Its home is taken, so it lands next door.
    expect(man(s, 4)!.cell).not.toBeNull();
    expect(man(s, 4)!.cell).not.toBe(at(s, 5, 0));
  });

  it('pays for a mate and sends the king home, safe for three seconds', () => {
    const s = game('taht', 2, [[0, 'K', 4, -6], [0, 'R', 1, 0], [0, 'R', -1, 0], [0, 'R', 0, -2], [1, 'K', 0, 6]]);
    const mated = T0 + 1_000 + REALTIME.checkMs;
    man(s, 5)!.home = at(s, -4, -2); // under the eyes of the third rook
    expect(tick(s, T0 + 1_000).at(-1)).toMatchObject({ e: 'check', seat: 1, until: mated });
    expect(kinds(tick(s, mated)).slice(-2)).toEqual(['mate', 'spawn']);
    expect(s.seats).toMatchObject([{ score: 1 + REALTIME.checkMs / 1_000 + HILL.kingPoints }, { alive: true }]);
    expect(man(s, 5)!.cell).toBe(at(s, -4, -2));
    const safe = mated + HILL.immuneMs;
    tick(s, safe - 1);
    expect(s.checks).toEqual([]);
    tick(s, safe);
    expect(s.checks).toEqual([{ seat: 1, by: [4], until: safe + REALTIME.checkMs }]);
  });

  it('ends at the target score', () => {
    const s = game('taht', 2, [[0, 'K', 0, 0], [1, 'K', 0, -6]]);
    s.seats[0]!.score = HILL.target - 1;
    tick(s, T0 + 1_000);
    expect(s.result).toMatchObject({ winners: [0], tea: [1], reason: 'points' });
  });
});

describe('Çaydanlık', () => {
  it('lets horde pieces next to the pot hit it and shatter', () => {
    const s = game('caydanlik', 2, [[0, 'Q', 5, 0], [1, 'Q', -5, 0], [-2, 'R', 0, 1], [-2, 'P', 0, 3]]);
    act(s, 0, { type: 'ready' });
    const events = act(s, 1, { type: 'ready' });
    expect(s.potHp).toBe(COOP.potHp - 3);
    expect(events.find((x) => x.e === 'pot')).toEqual({ e: 'pot', hp: COOP.potHp - 3, by: 3 });
    expect(man(s, 4)!.cell).toBeDefined();
    expect(s.board.cells[man(s, 4)!.cell!]!.ring).toBe(2);
  });

  it('needs three hits for a boss and throws the attacker back', () => {
    const s = game('caydanlik', 1, [[0, 'Q', 0, 5], [-2, 'Q', 0, 2]]);
    man(s, 2)!.hp = 2;
    expect(kinds(move(s, 0, 1, 0, 2)).slice(0, 3)).toEqual(['move', 'hit', 'bounce']);
    expect(man(s, 1)!.cell).toBe(at(s, 0, 5));
    expect(kinds(move(s, 0, 1, 0, 2))).toContain('capture');
  });

  it('makes everyone owe a tea when the pot breaks', () => {
    const s = game('caydanlik', 3, [[0, 'Q', 5, 0], [-2, 'Q', 0, 1]], { humans: 2 });
    s.potHp = 2;
    tick(s, nextWakeAt(s)!);
    expect(s.result).toMatchObject({ winners: [], tea: [0, 1], coop: { won: false, wave: 1 }, reason: 'coop' });
  });
});

describe('finishing without humans', () => {
  const men: Man[] = [[0, 'K', 0, 6], [1, 'K', 5, 0], [2, 'K', 0, -6], [3, 'K', -5, 0], [2, 'P', 0, -2], [3, 'P', -2, 0]];

  it('waits until no human is alive, then ends on points', () => {
    const s = game('simsek', 4, men, { humans: 2 });
    s.seats[3]!.score = 4;
    act(s, 0, { type: 'resign' });
    expect(humansOut(viewFor(s, 0))).toBe(false);
    expect(finishNow(s, T0)).toEqual([]);
    act(s, 1, { type: 'resign' });
    expect(humansOut(viewFor(s, 0))).toBe(true);
    expect(kinds(finishNow(s, T0))).toEqual(['end']);
    expect(s.result!.placements.map((x) => x.seat)).toEqual([3, 2, 1, 0]);
    expect(s.result).toMatchObject({ winners: [3], tea: [0], reason: 'points' });
  });

  it('counts a human on a living team as still in it', () => {
    const s = game('meydan', 4, men, { humans: 1, teams: '2v2' });
    act(s, 0, { type: 'resign' });
    expect(humansOut(s)).toBe(false);
  });
});

describe('bots', () => {
  it('see a mate in one and get out of check', () => {
    const s = game('meydan', 2, mating(1));
    expect(kinds(act(s, 0, botAction(s, 0, T0)!.action))).toContain('mate');
    const t = game('simsek', 2, [[0, 'K', 0, 6], [1, 'R', 3, 0], [1, 'K', 4, -6], [0, 'R', 5, 0], [1, 'Q', 5, -5]]);
    move(t, 1, 2, 0, 0);
    tick(t, T0 + REALTIME.flightMs);
    expect(t.checks).toHaveLength(1);
    act(t, 0, botAction(t, 0, T0 + 700)!.action, T0 + 700);
    tick(t, T0 + 700 + REALTIME.flightMs);
    expect(t.checks.some((x) => x.seat === 0)).toBe(false);
  });
});

describe('determinism', () => {
  it('replays the same game from the same seed', () => {
    const run = () => {
      const s = newGame({ mode: 'istaka', n: 4, teams: '2v2' }, 11);
      playOut(s);
      return JSON.stringify(s);
    };
    expect(run()).toBe(run());
  });

  it('does not change the state when a bot thinks', () => {
    const s = newGame({ mode: 'istaka', n: 4, teams: 'ffa' }, 2);
    const before = JSON.stringify(s);
    expect(botAction(s, 0, T0)!.delayMs).toBeGreaterThanOrEqual(800);
    expect(botAction(s, 1, T0)).toBeNull();
    expect(JSON.stringify(s)).toBe(before);
  });
});
