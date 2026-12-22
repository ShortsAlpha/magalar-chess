import { describe, expect, it } from 'vitest';
import {
  applyAction, botAction, castlingAt, castlings, createBoard, HILL, legalMoves, MODES, nextWakeAt, pawnCells, REALTIME, rookLines, SECRET, SUDDEN_DEATH, COLLAPSE, tick, viewFor,
  type Action, type CellId, type GameEvent, type GameState, type ModeId, type Piece, type PieceType,
} from '@shared';
import { reviveGame, saveGame } from '../worker/saved';
import { newGame, playOut } from './playout';

const start = (mode: ModeId, n: number, seed = 3) => newGame({ mode, n, teams: 'ffa' }, seed, n);
const king = (s: GameState, seat: number) => s.pieces.find((p) => p.type === 'K' && p.owner === seat)!;
/** The rooks of a seat, the nearer one (short side) first. */
const rooks = (s: GameState, seat: number) => {
  const line = (r: Piece) => rookLines(s.board, king(s, seat).home).find((l) => l.includes(r.home))!.indexOf(r.home);
  return s.pieces.filter((p) => p.type === 'R' && p.owner === seat).sort((a, b) => line(a) - line(b));
};
/** The cells between king and rook, from the king outwards. */
const gap = (s: GameState, k: Piece, r: Piece): CellId[] => {
  const line = rookLines(s.board, k.home).find((l) => l.includes(r.home))!;
  return line.slice(0, line.indexOf(r.home));
};
const take = (s: GameState, cells: CellId[]) => { s.pieces = s.pieces.filter((p) => p.cell === null || !cells.includes(p.cell)); };
/** Clears both sides of the back rank. */
function open(s: GameState, seat: number) {
  const k = king(s, seat);
  const [short, long] = rooks(s, seat) as [Piece, Piece];
  take(s, [...gap(s, k, short), ...gap(s, k, long)]);
  return { k, short, long, ways: [gap(s, k, short), gap(s, k, long)] as [CellId[], CellId[]] };
}
let ids = 9_000;
/** Puts an enemy rook in front of a back rank cell, where it attacks nothing else on that rank. */
function attack(s: GameState, seat: number, cell: CellId, type: PieceType = 'R'): Piece {
  const front = pawnCells(s.board, cell, king(s, seat).forward).ahead!;
  take(s, [front]);
  const foe = (seat + 1) % s.seats.length;
  const p: Piece = { ...king(s, foe), id: ids++, type, cell: front, home: front, moved: true };
  s.pieces.push(p);
  s.checks = [];
  return p;
}
function act(s: GameState, seat: number, action: Action, now = s.startedAt): GameEvent[] {
  const done = applyAction(s, seat, action, now);
  if (!done.ok) throw new Error(done.error);
  return done.events;
}
const kinds = (events: GameEvent[]) => events.map((e) => e.e);

const seats = [2, 3, 4, 5].flatMap((n) => Array.from({ length: n }, (_, seat) => ({ n, seat })));

describe.each(seats)('castling with $n players, seat $seat', ({ n, seat }) => {
  const fresh = () => start('cokus', n);

  it('goes two cells to either side, the rook over the king', () => {
    const s = fresh();
    expect(castlings(s, king(s, seat).id, 0)).toEqual([]); // everyone is still in between
    const { k, short, long, ways } = open(s, seat);
    expect(ways.map((w) => w.length)).toEqual([2, 3]);
    const found = castlings(viewFor(s, seat), k.id, 0);
    expect(found).toHaveLength(2);
    [short, long].forEach((r, i) => {
      const [over, to] = ways[i]!;
      const wanted = { king: k.id, to, rook: r.id, rookFrom: r.home, rookTo: over };
      expect(found).toContainEqual(wanted);
      expect(legalMoves(s, k.id, 0)).toContain(to);
      expect(castlingAt(s, k.id, to!, 0)).toEqual(wanted);
      expect(castlingAt(s, k.id, r.home, 0)).toEqual(wanted);
    });
    expect(castlingAt(s, k.id, ways[0][0]!, 0)).toBeNull(); // one step is just a step
  });

  it('needs an empty way, and two men that have never moved', () => {
    for (const side of [0, 1] as const) {
      const can = (change: (s: GameState, x: ReturnType<typeof open>) => void) => {
        const s = fresh();
        const x = open(s, seat);
        change(s, x);
        return castlings(s, x.k.id, 0).some((c) => c.rook === (side ? x.long : x.short).id);
      };
      const rook = (x: ReturnType<typeof open>) => (side ? x.long : x.short);
      expect(can(() => {})).toBe(true);
      expect(can((_, x) => { x.k.moved = true; })).toBe(false);
      expect(can((_, x) => { rook(x).moved = true; })).toBe(false);
      expect(can((_, x) => { rook(x).frozen = 1; })).toBe(false);
      expect(can((_, x) => { rook(x).readyAt = 5; })).toBe(false);
      expect(can((s, x) => { s.movedThisTurn = [rook(x).id]; })).toBe(false);
      expect(can((s, x) => { s.pieces = s.pieces.filter((p) => p !== rook(x)); })).toBe(false);
      for (let i = 0; i < 2 + side; i++) {
        expect(can((s, x) => { s.holes = [x.ways[side][i]!]; })).toBe(false);
        expect(can((s, x) => { s.pieces.push({ ...x.k, id: ids++, type: 'N', cell: x.ways[side][i]!, moved: true }); })).toBe(false);
      }
    }
  });

  it('is off while the king is in check, crosses or reaches an attacked cell, but the rook may be attacked', () => {
    for (const side of [0, 1] as const) {
      const with_ = (cell: (x: ReturnType<typeof open>) => CellId) => {
        const s = fresh();
        const x = open(s, seat);
        attack(s, seat, cell(x));
        return castlings(s, x.k.id, 0).some((c) => c.rook === (side ? x.long : x.short).id);
      };
      expect(with_((x) => x.k.home)).toBe(false);
      expect(with_((x) => x.ways[side][0]!)).toBe(false);
      expect(with_((x) => x.ways[side][1]!)).toBe(false);
      expect(with_((x) => (side ? x.long : x.short).home)).toBe(true);
      if (side) expect(with_((x) => x.ways[1][2]!)).toBe(true);
    }
  });
});

it('does not exist on the hexagon and without kings', () => {
  const s = start('cokus', 6);
  for (const { seat } of s.seats) {
    const k = king(s, seat);
    s.pieces = s.pieces.filter((p) => p.owner !== seat || p === k || p.type === 'R');
    expect(castlings(s, k.id, 0)).toEqual([]);
  }
  expect(start('caydanlik', 3).pieces.some((p) => p.type === 'K')).toBe(false);
});

describe('one move in every tempo', () => {
  it('is one turn, also said as king onto rook, and shows as a castling', () => {
    for (const said of ['to', 'rookFrom'] as const) {
      const s = start('meydan', 3);
      const { k, short } = open(s, 0);
      const c = castlings(s, k.id, 0).find((x) => x.rook === short.id)!;
      const events = act(s, 0, { type: 'move', piece: k.id, to: c[said] });
      expect(events[0]).toEqual({ e: 'castle', seat: 0, king: k.id, from: k.home, to: c.to, rook: short.id, rookFrom: short.home, rookTo: c.rookTo, startAt: null, arriveAt: null });
      expect(kinds(events)).not.toContain('move');
      expect([k.cell, short.cell, k.moved, short.moved, s.turn]).toEqual([c.to, c.rookTo, true, true, 1]);
      expect(s.recent).toEqual([{ n: 1, seat: 0, piece: k.id, type: 'K', from: k.home, to: c.to, took: null, round: 1, castle: true }]);
    }
  });

  it('counts as one of the two moves of Çift Hamle, for both pieces', () => {
    const s = start('istaka', 2);
    const { k, short } = open(s, 0);
    s.hidden.hands[0] = [{ uid: 1, tile: 'cift' }];
    act(s, 0, { type: 'tile', uid: 1, picks: [] });
    act(s, 0, { type: 'move', piece: k.id, to: short.home });
    expect([s.turn, s.movesLeft]).toEqual([0, 1]);
    expect([legalMoves(s, k.id, 0), legalMoves(s, short.id, 0)]).toEqual([[], []]);
  });

  it('is one launch in realtime: both fly, land and cool down together', () => {
    const s = start('simsek', 2);
    const { k, long } = open(s, 0);
    const now = s.startedAt;
    const arriveAt = now + REALTIME.flightMs;
    const [event] = act(s, 0, { type: 'move', piece: k.id, to: long.home });
    expect(event).toMatchObject({ e: 'castle', king: k.id, rook: long.id, startAt: now, arriveAt });
    expect([k.cell, long.cell, k.flight!.castle, long.flight!.castle]).toEqual([null, null, 'king', 'rook']);
    const events = tick(s, arriveAt);
    expect(kinds(events)).toEqual(['land', 'land']);
    expect([k.readyAt, long.readyAt]).toEqual([arriveAt + REALTIME.cooldownMs, arriveAt + REALTIME.cooldownMs]);
    expect(s.recent).toMatchObject([{ piece: k.id, castle: true }]);
  });

  it('is refused in realtime when an enemy is already flying to the crossed cell, and meets one that sets off later', () => {
    const set = () => {
      const s = start('simsek', 2);
      const x = open(s, 0);
      const [over, to] = x.ways[0];
      // An enemy knight, as a knight can come from anywhere without giving check on the way.
      const foe: Piece = { ...king(s, 1), id: ids++, type: 'N', cell: null, moved: true };
      s.pieces.push(foe);
      const fly = (target: CellId, at: number) => { foe.flight = { from: s.board.cells.at(-1)!.id, to: target, startAt: at, arriveAt: at + REALTIME.flightMs }; };
      return { ...x, s, over: over!, to: to!, foe, fly, now: s.startedAt };
    };
    for (const which of ['over', 'to'] as const) {
      const x = set();
      x.fly(x[which], x.now - 100);
      expect(castlings(x.s, x.k.id, x.now).map((c) => c.rook)).toEqual([x.long.id]);
    }
    const late = set();
    act(late.s, 0, { type: 'move', piece: late.k.id, to: late.to }, late.now);
    late.fly(late.over, late.now + 200);
    expect(kinds(tick(late.s, late.now + 200 + REALTIME.flightMs))).toContain('capture');
    expect(late.s.pieces.some((p) => p.id === late.short.id)).toBe(false);
    expect(late.k.cell).toBe(late.to);
    const king_ = set();
    act(king_.s, 0, { type: 'move', piece: king_.k.id, to: king_.to }, king_.now);
    king_.fly(king_.to, king_.now + 200);
    expect(kinds(tick(king_.s, king_.now + 200 + REALTIME.flightMs))).toContain('bounce');
    expect(king_.k.cell).toBe(king_.to);
  });

  it('is one plan in Gizli Hamle, and the rook is taken with it', () => {
    const s = start('gizli', 2);
    const { k, short, long } = open(s, 0);
    act(s, 0, { type: 'move', piece: k.id, to: short.home });
    const c = s.hidden.planned[0]![0]!;
    expect(c).toMatchObject({ piece: k.id, rook: { piece: short.id } });
    expect(viewFor(s, 0)).toMatchObject({ movesLeft: SECRET.movesPerRound - 1, plans: [c] });
    expect(viewFor(s, 1).plans).toEqual([]);
    expect(legalMoves(s, short.id, 0)).toEqual([]);
    expect(applyAction(s, 0, { type: 'move', piece: short.id, to: c.to }, s.startedAt)).toMatchObject({ ok: false, error: expect.stringContaining('rok') });
    // Another piece may not go where the two will stand.
    for (const p of s.pieces.filter((x) => x.owner === 0)) for (const cell of [c.to, c.rook!.to]) if (p !== k) expect(legalMoves(s, p.id, 0)).not.toContain(cell);
    // A rook with a plan of its own is no longer free to castle.
    act(s, 0, { type: 'unplan', piece: k.id });
    act(s, 0, { type: 'move', piece: long.id, to: legalMoves(s, long.id, 0)[0]! });
    expect(castlings(s, k.id, 0).map((x) => x.rook)).toEqual([short.id]);
    act(s, 0, { type: 'move', piece: k.id, to: c.to });
    const events = tick(s, s.deadline!);
    expect(events[0]).toMatchObject({ e: 'reveal', plans: [{ piece: long.id }, { piece: k.id, to: c.to, castle: 'king' }, { piece: short.id, to: c.rook!.to, castle: 'rook' }] });
    expect([k.cell, short.cell]).toEqual([c.to, c.rook!.to]);
    expect(s.recent.filter((r) => r.castle).map((r) => r.piece)).toEqual([k.id]);
    expect(s.recent.some((r) => r.piece === short.id)).toBe(false);
  });

  it('meets others in Gizli Hamle: the king keeps its cell, the rook breaks', () => {
    for (const which of ['to', 'rookTo'] as const) {
      const s = start('gizli', 2);
      const { k, short } = open(s, 0);
      const c = castlings(s, k.id, 0).find((x) => x.rook === short.id)!;
      act(s, 0, { type: 'move', piece: k.id, to: c.to });
      const foe: Piece = { ...king(s, 1), id: ids++, type: 'N', cell: s.board.cells.find((x) => !s.pieces.some((p) => p.cell === x.id))!.id, moved: true };
      s.pieces.push(foe);
      s.hidden.planned[1] = [{ piece: foe.id, to: c[which] }];
      const events = tick(s, s.deadline!);
      expect(events.find((e) => e.e === 'clash')).toEqual({ e: 'clash', cell: c[which], pieces: which === 'to' ? [foe.id] : [short.id, foe.id] });
      expect(k.cell).toBe(c.to);
      expect(s.pieces.some((p) => p.id === short.id)).toBe(which === 'to');
    }
  });
});

it('is over in Taht for a king or rook that has come back', () => {
  const s = start('taht', 2);
  const { k, short, long } = open(s, 0);
  const now = s.startedAt;
  Object.assign(short, { cell: null, respawnAt: now + 10 });
  tick(s, now + 10);
  expect([short.cell, short.home === short.cell]).toEqual([short.home, true]);
  expect(castlings(s, k.id, now + 20).map((c) => c.rook)).toEqual([long.id]);
  // A pawn that comes back may still take two steps.
  const pawn = s.pieces.find((p) => p.type === 'P' && p.owner === 0)!;
  Object.assign(pawn, { cell: null, respawnAt: now + HILL.pointMs });
  tick(s, now + HILL.pointMs);
  expect(pawn.moved).toBe(false);
});

it('is something bots do', () => {
  let castled = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const s = newGame({ mode: 'meydan', n: 3, teams: 'ffa' }, seed);
    playOut(s, { onStep: (events) => { castled += events.filter((e) => e.e === 'castle').length; } });
  }
  expect(castled).toBeGreaterThan(2);
});

describe('the rim breaks up late', () => {
  /** Plays until the first crack and tells when the warning and the crack came. */
  const until = (s: GameState, stop: (s: GameState) => boolean) => {
    const seen: { e: string; at: number; round: number; now: number }[] = [];
    let now = s.startedAt;
    for (let i = 0; i < 900 && !stop(s) && s.phase !== 'over'; i++) {
      now = nextWakeAt(s)!;
      for (const e of tick(s, now)) if (e.e === 'breaking' || e.e === 'crack') seen.push({ e: e.e, at: e.e === 'breaking' ? e.at : 0, round: s.round, now });
    }
    return seen;
  };
  /** Only kings and pawns far from each other, so that nothing happens but time passing. */
  const quiet = (mode: ModeId, n: number) => {
    const s = start(mode, n);
    s.pieces = s.pieces.filter((p) => p.type !== 'B' && p.type !== 'N' && p.type !== 'Q');
    while (s.pieces.length < 16 * n) s.pieces.push({ ...king(s, 0), id: ids++, type: 'P', cell: null, respawnAt: null });
    return s;
  };

  it('in Çöküş at a round everyone knows, announced one round before', () => {
    const s = start('cokus', 4);
    expect(viewFor(s, 0).rim).toEqual({ state: 'set', at: COLLAPSE.firstCrackRound });
    const seen = until(s, (x) => x.cracked.length > 0);
    expect(seen.map((x) => [x.e, x.round])).toEqual([['breaking', COLLAPSE.firstCrackRound - 1], ['crack', COLLAPSE.firstCrackRound]]);
    expect(viewFor(s, 0)).toMatchObject({ rim: { state: 'breaking', at: null }, crackFallsAt: COLLAPSE.firstFallRound });
  });

  it('elsewhere only at the cap while everyone is still there', () => {
    const s = quiet('meydan', 4);
    const cap = SUDDEN_DEATH.turn.cap[4]!;
    expect(s.rim).toEqual({ state: 'late', at: null });
    const seen = until(s, (x) => x.cracked.length > 0);
    expect(seen).toMatchObject([{ e: 'breaking', at: cap, round: cap - 1 }, { e: 'crack', round: cap }]);
  });

  it('once two sides are left, but not before the earliest round', () => {
    const from = SUDDEN_DEATH.turn.from[4]!;
    const early = quiet('meydan', 4);
    act(early, 0, { type: 'resign' });
    act(early, 1, { type: 'resign' });
    until(early, (x) => x.round > 1);
    expect(early.rim).toEqual({ state: 'set', at: from });
    expect(until(early, (x) => x.cracked.length > 0)).toMatchObject([{ e: 'breaking', round: from - 1 }, { e: 'crack', round: from }]);

    const later = quiet('meydan', 4);
    until(later, (x) => x.round === from + 3);
    expect(later.rim!.state).toBe('late');
    act(later, 0, { type: 'resign' });
    act(later, 1, { type: 'resign' });
    expect(until(later, (x) => x.cracked.length > 0)).toMatchObject([{ e: 'breaking', at: from + 5, round: from + 4 }, { e: 'crack', round: from + 5 }]);
  });

  it.each([4, 5, 6])('in Istaka with %i late and then fast: told, cracked, fallen, a round each, and a bot gets its king off in time', (n) => {
    const cap = SUDDEN_DEATH.tile.cap[n]!;
    const s = quiet('istaka', n);
    for (const x of s.seats) x.bot = true;
    s.pieces = s.pieces.filter((p) => p.type === 'K' || p.cell === null); // the way in is free
    s.round = cap - 2;
    const seen = until(s, (x) => x.cracked.length > 0);
    expect(seen).toMatchObject([{ e: 'breaking', at: cap, round: cap - 1 }, { e: 'crack', round: cap }]);
    expect(s.crackFallsAt).toBe(cap + 1);
    // Everyone has one turn before the ring goes, and that is enough.
    let now = s.startedAt;
    for (const { seat } of s.seats) {
      expect([s.turn, s.cracked.includes(king(s, seat).cell!)]).toEqual([seat, true]);
      const { action } = botAction(s, seat, now)!;
      expect(action).toMatchObject({ type: 'move', piece: king(s, seat).id });
      act(s, seat, action, (now += 1_000));
    }
    expect([s.round, s.holes.length > 0]).toEqual([cap + 1, true]);
    expect(s.seats.every((x) => x.alive)).toBe(true);
    // The next one has cracked already and goes a round later.
    expect([s.cracked.length > 0, s.crackFallsAt]).toEqual([true, cap + 2]);
  });

  it('or few men; with two players from the start that is what counts', () => {
    const s = quiet('meydan', 3);
    s.seats.forEach((x) => { x.team = x.seat % 2; }); // two sides from the start
    until(s, (x) => x.round === 3);
    expect(s.rim!.state).toBe('late');
    s.pieces = s.pieces.filter((p) => p.type === 'K' || p.type === 'R');
    until(s, (x) => x.round === 4);
    expect(s.rim).toEqual({ state: 'set', at: SUDDEN_DEATH.turn.from[3] });
  });

  it('in realtime with a warning fifteen seconds ahead', () => {
    const { from, cap } = SUDDEN_DEATH.realtime;
    const s = quiet('simsek', 3);
    const seen = until(s, (x) => x.cracked.length > 0);
    expect(seen.map((x) => [x.e, x.now - s.startedAt])).toEqual([['breaking', cap - SUDDEN_DEATH.warnMs], ['crack', cap]]);
    const t = quiet('simsek', 3);
    act(t, 0, { type: 'resign' }, t.startedAt + from + 5_000);
    expect(t.rim).toEqual({ state: 'set', at: t.startedAt + from + 5_000 + SUDDEN_DEATH.warnMs });
    expect(MODES.taht.tempo).toBe('realtime');
    expect(start('taht', 3).rim).toBeNull();
  });
});

describe('games from before this update', () => {
  const old = (s: GameState, change: (x: GameState) => void) => {
    const saved = JSON.parse(JSON.stringify(saveGame(s, 0))) as ReturnType<typeof saveGame>;
    const { state } = saved;
    delete state.rim;
    delete (state.hidden as Partial<GameState['hidden']>).warned;
    change(state);
    return reviveGame({ ...saved, version: 4 })!;
  };

  it('go on, castle, and break up by the new rules unless they had begun to', () => {
    const s = old(start('meydan', 4), (x) => { x.hidden.crackAt = 22; });
    expect([s.rim, s.hidden.crackAt]).toEqual([{ state: 'late', at: null }, null]);
    const { k } = open(s, 0);
    expect(castlings(s, k.id, 0)).toHaveLength(2);
    playOut(s);
    expect(s.result).not.toBeNull();

    expect(old(start('cokus', 3), (x) => { x.hidden.crackAt = 4; }).rim).toEqual({ state: 'set', at: 4 });
    const falling = old(start('cokus', 3), (x) => { x.hidden.crackAt = null; x.crackFallsAt = 9; x.round = 6; x.cracked = createBoard('tri', 7, 3).cells.filter((c) => c.ring === 6).map((c) => c.id); });
    expect([falling.rim, falling.hidden.warned]).toEqual([{ state: 'breaking', at: null }, true]);
    playOut(falling);
    expect(falling.result).not.toBeNull();
    // A pit dug in Istaka is no falling rim.
    expect(old(start('istaka', 3), (x) => { x.holes = [40]; x.hidden.crackAt = 20; }).rim!.state).toBe('late');
    const taht = old(start('taht', 2), () => {});
    expect(taht.rim).toBeNull();
    expect(castlings(taht, open(taht, 0).k.id, 0)).toEqual([]);
  });
});
