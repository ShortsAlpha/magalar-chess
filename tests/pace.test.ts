import { describe, expect, it } from 'vitest';
import {
  applyAction, attackersOf, BOT_MS, BOT_PACE, boardOf, createBoard, legalMoves, nextWakeAt, Pacer, SECRET, showMs, tick, viewFor,
  type Action, type BotPace, type GameEvent, type GameState, type ModeId, type RoomConfig,
} from '@shared';
import { reviveConfig, reviveGame, saveGame, STATE_VERSION } from '../worker/saved';
import { newGame, playOut } from './playout';

interface Deed { at: number; seat: number; action: Action; events: GameEvent[]; phaseLeft: number }
/** The first `count` things done in a game, humans and bots, and everything the engine did in between. */
function watch(s: GameState, count: number, pace: BotPace = 'sakin', idle: number[] = []): Deed[] {
  const out: Deed[] = [];
  let ends = s.deadline ?? 0;
  try {
    playOut(s, {
      pace, idle, noTakeover: idle.length > 0,
      onStep: (events, _known, by, now) => {
        if (by) out.push({ at: now, ...by, events, phaseLeft: ends - now });
        ends = s.deadline ?? 0;
        if (out.length === count) throw new Error('enough');
      },
    });
  } catch (e) {
    if ((e as Error).message !== 'enough') throw e;
  }
  // Once the last human is out the bots are in no need to be calm.
  const gone = out.findIndex((d) => d.events.some((e) => e.e === 'eliminate' && e.seat === 0));
  return gone < 0 ? out : out.slice(0, gone);
}
const start = (mode: ModeId, n: number, humans: number, seed = 5) => newGame({ mode, n, teams: 'ffa' }, seed, humans);

describe('turn modes', () => {
  it.each(['sakin', 'normal', 'hizli'] as const)('bots think long enough at %s, after the last move has been shown', (pace) => {
    const s = start('meydan', 4, 1);
    const deeds = watch(s, 60, pace);
    const pauses: number[] = [];
    deeds.forEach((d, i) => {
      const before = deeds[i - 1];
      if (d.seat !== 0 && before) pauses.push(d.at - before.at - showMs(before.events));
    });
    const [min, max] = BOT_MS.turn;
    expect(pauses.length).toBeGreaterThan(20);
    expect(Math.min(...pauses)).toBeGreaterThanOrEqual(min / BOT_PACE[pace] - 1);
    expect(Math.max(...pauses)).toBeLessThanOrEqual(max / BOT_PACE[pace] + 1);
    // Not like a metronome.
    expect(Math.max(...pauses) - Math.min(...pauses)).toBeGreaterThan(1_000 / BOT_PACE[pace]);
  });

  it('takes longer over a capture or a check', () => {
    const quiet: number[] = [];
    const loud: number[] = [];
    const deeds = watch(start('meydan', 4, 1), 160);
    deeds.forEach((d, i) => {
      const before = deeds[i - 1];
      if (d.seat === 0 || !before) return;
      const hard = d.events.some((e) => e.e === 'capture' || (e.e === 'check' && e.seat !== d.seat));
      (hard ? loud : quiet).push(d.at - before.at - showMs(before.events));
    });
    const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
    expect(mean(loud)).toBeGreaterThan(mean(quiet) + 400);
  });

  it('runs at normal pace once only bots are left', () => {
    const s = start('meydan', 4, 1);
    expect(applyAction(s, 0, { type: 'resign' }, s.startedAt).ok).toBe(true);
    const deeds = watch(s, 30);
    const pauses = deeds.slice(1).map((d, i) => d.at - deeds[i]!.at - showMs(deeds[i]!.events));
    expect(Math.min(...pauses)).toBeLessThan(BOT_MS.turn[0] - 200);
    expect(Math.min(...pauses)).toBeGreaterThanOrEqual(BOT_MS.turn[0] / BOT_PACE.normal - 1);
  });
});

describe('realtime modes', () => {
  it('bots launch every few seconds, one at a time, and hold back at the start', () => {
    const s = start('taht', 4, 1);
    const deeds = watch(s, 60).filter((d) => d.seat !== 0);
    expect(deeds[0]!.at - s.startedAt).toBeGreaterThanOrEqual(BOT_MS.realtime[0]);
    expect(deeds.filter((d) => d.at - s.startedAt < BOT_MS.startMs).length).toBeLessThanOrEqual(6);
    for (let i = 1; i < deeds.length; i++) expect(deeds[i]!.at - deeds[i - 1]!.at).toBeGreaterThanOrEqual(BOT_MS.apart - 1);
    for (const seat of [1, 2, 3]) {
      const mine = deeds.filter((d) => d.seat === seat).map((d) => d.at);
      const gaps = mine.slice(1).map((at, i) => at - mine[i]!);
      expect(gaps.reduce((a, b) => a + b, 0) / gaps.length).toBeGreaterThan(BOT_MS.realtime[0]);
    }
  });

  it('a bot in check does not wait for its turn in the queue', () => {
    const s = start('simsek', 2, 1);
    const pacer = new Pacer(() => 1);
    const now = s.startedAt;
    expect(pacer.next(s, now, 'sakin')).toBe(now + BOT_MS.realtime[1] * BOT_MS.slow);
    s.checks = [{ seat: 1, by: [1], until: now + 8_000 }];
    expect(pacer.next(s, now + 100, 'sakin')).toBe(now + 100 + BOT_MS.check[1]);
  });
});

describe('Gizli Hamle', () => {
  it('is never cut short by bots, and never waits for them', () => {
    const s = start('gizli', 4, 1);
    const pacer = new Pacer();
    let now = s.startedAt;
    const { deadline } = s;
    for (let at = pacer.next(s, now, 'hizli'); at !== null && at < deadline!; at = pacer.next(s, now, 'hizli')) {
      now = Math.max(now, at);
      const { seat, action } = pacer.take(s, now, 'hizli')!;
      expect(applyAction(s, seat, action!, now).ok).toBe(true);
    }
    // All bots are done long before the end, and the planning goes on.
    expect(s.seats.map((x) => x.ready)).toEqual([false, true, true, true]);
    expect([s.phase, s.round, s.deadline]).toEqual(['plan', 1, s.startedAt + SECRET.planMs]);
    const done = applyAction(s, 0, { type: 'ready' }, now + 10);
    expect(done.ok && done.events[0]!.e).toBe('reveal');

    // A human who is quick does not wait either: the bots choose on the spot.
    const t = start('gizli', 4, 1);
    const quick = applyAction(t, 0, { type: 'ready' }, t.startedAt + 500);
    const reveal = quick.ok ? quick.events[0] : undefined;
    expect(reveal?.e === 'reveal' && [...new Set(reveal.plans.map((p) => p.seat))]).toEqual([1, 2, 3]);
  });

  it('waits for every human', () => {
    const s = start('gizli', 3, 2);
    applyAction(s, 0, { type: 'ready' }, s.startedAt);
    expect(s.round).toBe(1);
    applyAction(s, 1, { type: 'ready' }, s.startedAt);
    expect(s.round).toBe(2);
  });
});

describe('Çaydanlık', () => {
  it('lets bots move after the humans, one after the other', () => {
    const s = start('caydanlik', 4, 2);
    const deeds = watch(s, 120);
    let humansDone = 0;
    let checked = 0;
    let last = -Infinity;
    const used = [0, 0];
    for (const d of deeds) {
      if (d.seat < 2) {
        used[d.seat]! += d.action.type === 'ready' ? 2 : 1;
        if (used.every((x) => x >= 2)) humansDone = d.at;
      } else {
        expect(used.every((x) => x >= 2) || d.phaseLeft <= BOT_MS.coopLeft).toBe(true);
        if (d.action.type === 'move') {
          expect(d.at - Math.max(last, humansDone)).toBeGreaterThanOrEqual(BOT_MS.coopPause - 1);
          last = d.at;
          checked++;
        }
      }
      if (d.events.some((e) => e.e === 'round')) used.fill(0);
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('waits for a human who is still thinking until ten seconds are left, and still gets everything done', () => {
    const s = start('caydanlik', 6, 1);
    const deeds = watch(s, 10, 'sakin', [0]);
    expect(deeds[0]!.phaseLeft).toBeLessThanOrEqual(BOT_MS.coopLeft);
    // Five bots with two moves each, all within the first round and before its end.
    expect(deeds.every((d) => d.seat !== 0 && d.phaseLeft > 0)).toBe(true);
    expect(s.round).toBe(1);
    expect(s.seats.map((x) => x.ready)).toEqual([false, true, true, true, true, true]);
    expect(nextWakeAt(s)).toBe(s.deadline);
  });

  it('leaves alone what a human has just aimed at', () => {
    const s = start('caydanlik', 2, 1);
    const horde = s.pieces.filter((p) => p.owner === -2);
    const rook = s.pieces.find((p) => p.owner === 0 && p.type === 'R')!;
    const queen = s.pieces.find((p) => p.owner === 1 && p.type === 'Q')!;
    const [prey] = horde;
    s.pieces = [rook, queen, prey!];
    // One enemy, in reach of both.
    const reach = (id: number, owner: number) => new Set(attackersOf(viewFor(s, 0), prey!.cell!, -2).filter((x) => x === id).map(() => owner));
    const cells = s.board.cells.filter((c) => c.ring > 1).map((c) => c.id);
    prey!.cell = cells.find((c) => s.board.cells[c]!.ring === 4)!;
    rook.cell = cells.find((c) => c !== prey!.cell && ((rook.cell = c), (queen.cell = null), reach(rook.id, 0).size > 0))!;
    queen.cell = cells.find((c) => c !== prey!.cell && c !== rook.cell && ((queen.cell = c), reach(queen.id, 1).size > 0))!;
    applyAction(s, 0, { type: 'ready' }, s.startedAt);
    const choice = () => new Pacer(() => 0.5).take(s, s.startedAt, 'sakin');
    const wait = new Pacer(() => 0.5);
    const at = wait.next(s, s.startedAt, 'sakin')!;
    expect(choice()).toBeNull();
    expect(wait.take(s, at, 'sakin')!.action).toEqual({ type: 'move', piece: queen.id, to: prey!.cell });
    s.recent = [{ n: 1, seat: 0, piece: rook.id, type: 'R', from: 0, to: rook.cell!, took: null, round: s.round }];
    const again = new Pacer(() => 0.5);
    const other = again.take(s, again.next(s, s.startedAt, 'sakin')!, 'sakin')!.action!;
    expect(other.type === 'move' && other.to).not.toBe(prey!.cell);
  });
});

describe('recent moves', () => {
  it('tell who moved what where and what it took, twelve at most', () => {
    const s = start('meydan', 4, 0);
    const seen: { seat: number; piece: number; from: number; to: number; took: string | null }[] = [];
    const types = new Map(s.pieces.map((p) => [p.id, p.type]));
    const owners = new Map(s.pieces.map((p) => [p.id, p.owner]));
    playOut(s, {
      onStep: (events, _known, by) => {
        for (const e of events) {
          if (e.e === 'petrify') for (const id of e.pieces) owners.set(id, -1);
          if (e.e === 'castle') seen.push({ seat: e.seat, piece: e.king, from: e.from, to: e.to, took: null });
          if (e.e !== 'move') continue;
          const hit = events.find((x) => x.e === 'capture' && x.by === e.piece);
          seen.push({ seat: by!.seat, piece: e.piece, from: e.from, to: e.to, took: hit?.e === 'capture' ? `${types.get(hit.piece)}${owners.get(hit.piece)}` : null });
        }
        for (const e of events) if (e.e === 'promote') types.set(e.piece, e.to);
        const got = viewFor(s, 0).recent;
        expect(got.length).toBeLessThanOrEqual(12);
        expect(got.map((r) => ({ seat: r.seat, piece: r.piece, from: r.from, to: r.to, took: r.took && `${r.took.type}${r.took.owner}` }))).toEqual(seen.slice(-12));
      },
    });
    expect(seen.length).toBeGreaterThan(40);
    expect(s.recent.at(-1)!.n).toBe(seen.length);
    expect(seen.some((x) => x.took)).toBe(true);
  });

  it('come with the reveal, not before, and leave the horde out', () => {
    const s = start('gizli', 2, 2);
    const p = s.pieces.find((x) => x.owner === 0 && legalMoves(s, x.id, s.startedAt).length)!;
    applyAction(s, 0, { type: 'move', piece: p.id, to: legalMoves(s, p.id, s.startedAt)[0]! }, s.startedAt);
    expect(viewFor(s, 1).recent).toEqual([]);
    tick(s, s.deadline!);
    expect(viewFor(s, 1).recent).toMatchObject([{ seat: 0, piece: p.id, round: 1 }]);
    const c = start('caydanlik', 1, 1);
    tick(c, c.deadline!);
    expect(c.recent).toEqual([]);
  });
});

describe('an update while a game is running', () => {
  /** A game as the version before kept it: no recent moves, and one of the small boards of that time. */
  function old(mode: ModeId) {
    const s = start(mode, 3, 1);
    const board = createBoard('tri', 6, 3);
    const free = board.cells.filter((c) => c.ring > 1);
    s.pieces = s.pieces.filter((p) => p.type !== 'P' && p.type !== 'B').map((p, i) => ({ ...p, cell: free[i * 4]!.id, home: free[i * 4]!.id }));
    const { recent: _, ...state } = s;
    const saved = saveGame({ ...state, board } as GameState, s.startedAt);
    return JSON.parse(JSON.stringify({ ...saved, version: 3 })) as typeof saved;
  }

  it.each(['cokus', 'simsek', 'gizli'] as const)('goes on on its old board in %s', (mode) => {
    const s = reviveGame(old(mode))!;
    expect([s.board.size, s.board.cells.length, s.recent]).toEqual([6, 81, []]);
    // Positions like this may hold anything; what matters is that the game runs on and ends.
    playOut(s, { onStep: () => {} });
    expect(s.result).not.toBeNull();
  });

  it('gives up on what it cannot read, and brings settings up to date', () => {
    const s = start('meydan', 3, 1);
    expect(reviveGame(saveGame(s, 0))).toEqual({ ...s, board: boardOf(s.board) });
    expect(reviveGame({ ...saveGame(s, 0), version: 2 })).toBeNull();
    expect(reviveGame({ ...saveGame(s, 0), version: STATE_VERSION + 1 })).toBeNull();
    expect(reviveGame(undefined)).toBeNull();
    const before: Omit<RoomConfig, 'botPace'> = { mode: 'taht', board: 'tri', teams: 'ffa', turnMs: 10_000, seatCount: 3 };
    expect(reviveConfig(before)).toEqual({ ...before, turnMs: 30_000, botPace: 'sakin' });
    expect(reviveConfig({ ...before, turnMs: 20_000, botPace: 'hizli' })).toMatchObject({ turnMs: 20_000, botPace: 'hizli' });
  });
});
