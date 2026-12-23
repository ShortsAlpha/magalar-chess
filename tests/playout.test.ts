import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { attackersOf, legalMoves, sameSide, viewFor, type GameEvent, type GameState } from '@shared';
import { allSetups, newGame, playOut } from './playout';

/** Piece ids an event talks about. */
function mentioned(x: GameEvent): number[] {
  const out: number[] = [];
  if ('piece' in x) out.push(x.piece);
  if ('pieces' in x) out.push(...x.pieces);
  if ((x.e === 'capture' || x.e === 'hit' || x.e === 'pot') && x.by !== null) out.push(x.by);
  if (x.e === 'check') out.push(...x.by);
  if (x.e === 'mate') out.push(x.king);
  if (x.e === 'castle') out.push(x.king, x.rook);
  if (x.e === 'swap') out.push(x.a, x.b);
  if (x.e === 'reveal') out.push(...x.plans.map((p) => p.piece));
  return out;
}

/** Kings on the board before the step, by piece id. */
type Kings = Map<number, number>;
const kingsOf = (s: GameState): Kings => new Map(s.pieces.filter((p) => p.type === 'K').map((p) => [p.id, p.owner]));

function check(s: GameState, events: GameEvent[], known: Set<number>, kings: Kings): void {
  const fail = (why: string) => {
    throw new Error(`${s.config.mode} round ${s.round}: ${why}`);
  };
  const cells = s.pieces.filter((p) => p.cell !== null).map((p) => p.cell!);
  if (new Set(cells).size !== cells.length) fail('two pieces on one cell');
  const holes = new Set(s.holes);
  if (holes.size !== s.holes.length) fail('a hole twice');
  if (cells.some((c) => holes.has(c))) fail('a piece on a hole');
  for (const p of s.pieces) {
    if (p.owner >= 0 && !s.seats[p.owner]!.alive) fail(`seat ${p.owner} is out but owns a piece`);
    if ([p.cell !== null, p.flight !== null, p.respawnAt !== null].filter(Boolean).length !== 1) fail('a piece is nowhere, or twice');
  }
  for (const x of s.seats) {
    if (x.alive && !['taht', 'caydanlik'].includes(s.config.mode) && !s.pieces.some((p) => p.owner === x.seat && p.type === 'K')) {
      fail(`seat ${x.seat} is alive without a king`);
    }
    const rack = s.racks![x.seat];
    if (rack && (rack.length > 8 || (rack.length && !x.alive) || rack.some((r) => r.type === 'K' || r.from < 0))) fail('a rack is wrong');
    if (x.tileCount !== s.hidden.hands[x.seat]!.length || x.tileCount > 4) fail('tile count');
  }
  for (const x of events) {
    for (const id of mentioned(x)) if (!known.has(id)) fail(`${x.e} mentions unknown piece ${id}`);
    if (x.e === 'capture' && x.seat !== null && x.points < 0) fail('negative points');
  }
  if (s.config.mode === 'zar' && s.phase !== 'over') {
    if (!s.dice !== s.checks.some((x) => x.seat === s.turn)) fail('dice count in check, or are missing');
    if (s.dice && !s.pieces.some((p) => p.owner === s.turn && legalMoves(s, p.id, s.startedAt).length)) fail('dice nobody can use');
  } else if (s.dice) fail('dice');
  // A king goes by mate or with its cell, never by capture.
  const mated = new Set(events.flatMap((x) => (x.e === 'mate' ? [x.king] : [])));
  const fallen = new Set(events.flatMap((x) => (x.e === 'collapse' ? x.pieces : [])));
  const alone = new Set(events.flatMap((x) => (x.e === 'eliminate' && x.why === 'alone' ? [x.seat] : [])));
  if (s.config.mode === 'barut' && s.seats.some((x) => x.alive && !s.pieces.some((p) => p.owner === x.seat && p.type !== 'K'))) fail('a king alone plays on');
  const now = kingsOf(s);
  for (const [id, seat] of kings) {
    if (!now.has(id) && !mated.has(id) && !fallen.has(id) && !alone.has(seat)) fail(`the king of seat ${seat} vanished`);
    if (events.some((x) => (x.e === 'capture' && x.piece === id) || ((x.e === 'clash' || x.e === 'explode') && x.pieces.includes(id)))) fail('a king was taken');
  }
  for (const id of now.keys()) kings.set(id, now.get(id)!);
  for (const id of [...kings.keys()]) if (!now.has(id)) kings.delete(id);
  // `checks` is always the present truth.
  if (s.phase !== 'over' && s.config.mode !== 'caydanlik') {
    for (const { seat, alive } of s.seats) {
      const king = alive ? s.pieces.find((p) => p.type === 'K' && p.owner === seat && p.cell !== null) : undefined;
      const by = king ? attackersOf(s, king.cell!, seat) : [];
      const told = s.checks.find((x) => x.seat === seat);
      if (s.hidden.immuneUntil[seat] === 0 && JSON.stringify(told?.by ?? []) !== JSON.stringify(by)) fail(`checks are out of date for seat ${seat}`);
    }
  }
  if (events.some((x, i) => x.e === 'end' && i !== events.length - 1)) fail('events after the end');
}

/** Slower checks, for a sample of the steps. */
function checkCopies(s: GameState): void {
  expect(isDeepStrictEqual(JSON.parse(JSON.stringify(s)), s)).toBe(true);
  for (const { seat } of s.seats) {
    const v = viewFor(s, seat);
    const text = JSON.stringify({ ...v, board: null });
    expect(text).not.toMatch(/"hidden"|"seed"/);
    expect(v.hand).toEqual(s.hidden.hands[seat]);
    expect(v.plans).toEqual(s.hidden.planned[seat]);
    for (const other of s.seats) {
      if (other.seat === seat) continue;
      for (const { uid } of s.hidden.hands[other.seat]!) expect(text).not.toContain(`"uid":${uid},`);
    }
  }
  expect(viewFor(s, null).hand).toEqual([]);
  expect(viewFor(s, null).plans).toEqual([]);
}

function checkResult(s: GameState): void {
  const r = s.result!;
  expect(s.phase).toBe('over');
  expect(r.placements.map((x) => x.seat).sort()).toEqual(s.seats.map((x) => x.seat));
  if (!r.coop) {
    expect(r.winners.length).toBeGreaterThan(0);
    for (const seat of r.winners) {
      for (const x of s.seats) if (sameSide(s, seat, x.seat)) expect(r.winners).toContain(x.seat);
      expect(r.tea).not.toContain(seat);
    }
  }
}

describe('bots play every setup to the end', () => {
  it.each(allSetups)('$mode, $n seats, $teams', (setup) => {
    for (const seed of [1, 2]) {
      const s = newGame(setup, seed);
      let step = 0;
      const kings = kingsOf(s);
      playOut(s, {
        onStep: (events, known) => {
          check(s, events, known, kings);
          if (step++ % 40 === 0) checkCopies(s);
        },
      });
      checkCopies(s);
      checkResult(s);
    }
  });
});

describe('games end although some never act', () => {
  it.each(allSetups.filter((x) => x.teams === 'ffa'))('$mode, $n seats', (setup) => {
    // One human who never moves, with and without a bot taking over; then nobody moves at all, ever.
    const all = [0, 1, 2, 3, 4, 5].slice(0, setup.n);
    for (const [idle, noTakeover] of [[[0], false], [[0], true], [all, true]] as const) {
      const s = newGame(setup, 3, idle.length);
      const kings = kingsOf(s);
      playOut(s, { idle: [...idle], noTakeover, onStep: (events, known) => check(s, events, known, kings) });
      checkResult(s);
    }
  });
});
