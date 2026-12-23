import { dirAngle, outerRing } from './board';
import { coopAction, hordeIfReady, playersTimeout, startWave } from './coop';
import { MODES } from './modes';
import { castlingAt } from './moves';
import { pick } from './rng';
import { realtimeAction, realtimeStep, realtimeWake } from './realtime';
import { context, finish, finishCoop, humansOut, isOver, refreshChecks, settle, tempoOf, watchRim, type Ctx } from './rules';
import { planTimeout, revealIfReady, secretAction } from './secret';
import { armyPlacements, boardFor, boardOf, seatSides } from './setup';
import { COLLAPSE, COOP, HAND, HILL, SECRET, TILE_IDS } from './tuning';
import { nextTurn, reconsider, rollDice, turnAction, turnTimeout } from './turn';
import type { Action, BoardKind, GameConfig, GameEvent, GameState, GameView, Seat, SeatInfo } from './types';

// Global in browsers, Node and Workers, but not part of the ES lib this folder compiles against.
declare const structuredClone: <T>(value: T) => T;

/** `seats` must be numbered 0, 1, 2, … without gaps. The board follows from their number, whatever the setup says. */
export function createGame(setup: Omit<GameConfig, 'board'> & { board?: BoardKind }, now: number): GameState {
  const { mode } = setup;
  const { tempo, army } = MODES[mode];
  const board = boardOf(boardFor(mode, setup.seats.length));
  const config: GameConfig = { ...setup, board: board.kind };
  const sides = seatSides(board.kind, setup.seats.length);
  const coop = tempo === 'coop';

  const seats = config.seats.map((x): SeatInfo => ({
    ...x,
    auto: false, alive: true, eliminatedAt: null, score: 0, tileCount: 0, ready: false,
    angle: dirAngle(board.kind, sides[x.seat]!), deadline: null,
  }));
  const each = <T>(value: () => T): T[] => seats.map(value);

  const s: GameState = {
    config, board, holes: [], cracked: [], crackFallsAt: null,
    rim: coop || mode === 'taht' ? null : mode === 'cokus' ? { state: 'set', at: COLLAPSE.firstCrackRound } : { state: 'late', at: null },
    hill: mode === 'taht' ? board.cells.filter((c) => c.ring <= (board.kind === 'hex' ? HILL.hexRing : HILL.ring)).map((c) => c.id) : [],
    potCells: coop ? board.cells.filter((c) => c.ring === 0).map((c) => c.id) : [],
    seats, pieces: [], bombs: [], checks: [],
    phase: tempo === 'secret' ? 'plan' : coop ? 'players' : 'play',
    round: 1, turn: tempo === 'turn' ? 0 : null,
    deadline: {
      turn: now + config.turnMs, secret: now + SECRET.planMs, coop: now + COOP.playerMs, realtime: null,
    }[tempo],
    movesLeft: 1, tileUsed: false, movedThisTurn: [], hand: [], plans: [], dice: null, racks: mode === 'esir' ? each(() => []) : [],
    wave: coop ? 1 : 0, waves: coop ? COOP.waves : 0,
    potHp: coop ? COOP.potHp : 0, potMaxHp: coop ? COOP.potHp : 0,
    recent: [], startedAt: now, endsAt: mode === 'taht' ? now + HILL.limitMs : null, result: null,
    hidden: {
      rng: config.seed | 0, nextId: 1, hands: each(() => []), planned: each(() => []),
      seatMoves: each(() => COOP.movesPerSeat), turnsTaken: each(() => 0), missed: each(() => 0),
      trail: each(() => []), moveOrder: [], attacks: each(() => []), rescue: each(() => null), immuneUntil: each(() => 0), lastLaunch: each(() => 0), eliminations: 0,
      outerRing: 0, crackAt: null, warned: false, finalAt: null,
      hillAt: mode === 'taht' ? now + HILL.pointMs : null, hillSeat: null,
      promoted: [], lost: [], waveRounds: 0, queue: [],
    },
  };
  const { hidden } = s;
  hidden.outerRing = outerRing(board);
  if (tempo === 'turn') hidden.turnsTaken[0] = 1;

  for (const { seat } of seats) {
    for (const { type, cell, forward } of armyPlacements(board, army, sides[seat]!)) {
      s.pieces.push({
        id: hidden.nextId++, type, owner: seat, cell, home: cell, moved: false, forward,
        hp: 1, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null,
      });
    }
    if (mode === 'istaka') {
      const hand = hidden.hands[seat]!;
      while (hand.length < HAND.start) hand.push({ uid: hidden.nextId++, tile: pick(hidden, TILE_IDS) });
    }
  }
  if (coop) startWave(s);
  rollDice(context(s, now), 0);
  refreshSeats(s);
  return s;
}

/** Fields of SeatInfo that follow from the rest of the state. */
function refreshSeats(s: GameState): void {
  const tempo = tempoOf(s);
  for (const x of s.seats) {
    x.tileCount = s.hidden.hands[x.seat]!.length;
    x.deadline = x.alive && (tempo !== 'turn' || s.turn === x.seat) ? s.deadline : null;
  }
}

/**
 * Mutates `s` only when it returns ok. Errors are Turkish and shown to the player. For a human on
 * `auto`, call `setAuto(s, seat, false)` as well: the engine cannot tell who sent the action.
 */
export function applyAction(
  s: GameState, seat: Seat, action: Action, now: number,
): { ok: true; events: GameEvent[] } | { ok: false; error: string } {
  if (isOver(s)) return { ok: false, error: 'Oyun bitti.' };
  if (!s.seats[seat]?.alive) return { ok: false, error: 'Elendin, artık izliyorsun.' };
  const c = context(s, now);
  // Castling may also be said as king onto rook.
  const castling = action.type === 'move' ? castlingAt(s, action.piece, action.to, now) : null;
  const meant = castling ? { type: 'move' as const, piece: castling.king, to: castling.to } : action;
  const error = meant.type === 'resign' ? resign(c, seat) : actions[tempoOf(s)](c, seat, meant);
  if (error !== null) return { ok: false, error };
  refreshChecks(c);
  // In the other modes the round looks after this.
  if (tempoOf(s) === 'realtime') watchRim(c, now);
  refreshSeats(s);
  return { ok: true, events: c.ev };
}

const actions = { turn: turnAction, secret: secretAction, realtime: realtimeAction, coop: coopAction };

function resign(c: Ctx, seat: Seat): null {
  const { s } = c;
  c.fallen.push({ seat, by: null });
  if (settle(c)) return null;
  if (s.turn === seat) nextTurn(c);
  else if (tempoOf(s) === 'turn') reconsider(c);
  if (s.phase === 'plan') revealIfReady(c);
  if (s.phase === 'players') hordeIfReady(c);
  return null;
}

/** Timeouts, landings, collapse, reveal, horde, scoring: everything that is due by `now`. */
export function tick(s: GameState, now: number): GameEvent[] {
  const all: GameEvent[] = [];
  for (let at = nextWakeAt(s); at !== null && at <= now; at = nextWakeAt(s)) {
    const tempo = tempoOf(s);
    const c = context(s, tempo === 'realtime' ? at : now);
    if (tempo === 'realtime') realtimeStep(c);
    else if (tempo === 'turn') turnTimeout(c);
    else if (tempo === 'secret') planTimeout(c);
    else playersTimeout(c);
    refreshChecks(c);
    all.push(...c.ev);
  }
  refreshSeats(s);
  return all;
}

/** When `tick` must run next; null once the game is over. */
export function nextWakeAt(s: GameState): number | null {
  if (isOver(s)) return null;
  return tempoOf(s) === 'realtime' ? realtimeWake(s) : s.deadline;
}

/** Hands a seat to a bot, or back to its human. */
export function setAuto(s: GameState, seat: Seat, on: boolean): GameEvent[] {
  const info = s.seats[seat]!;
  s.hidden.missed[seat] = 0;
  if (info.auto === on) return [];
  info.auto = on;
  return [{ e: 'auto', seat, on }];
}

/** Ends the game on the spot, on points; only once `humansOut`. */
export function finishNow(s: GameState, now: number): GameEvent[] {
  if (isOver(s) || !humansOut(s)) return [];
  const c = context(s, now);
  if (tempoOf(s) === 'coop') finishCoop(c, false);
  else finish(c, 'points');
  refreshSeats(s);
  return c.ev;
}

/** Moves every time in the state by `ms`, for a server that was down for that long. */
export function shiftClock(s: GameState, ms: number): void {
  const { hidden } = s;
  const later = (t: number | null) => (t === null ? null : t + ms);
  s.startedAt += ms;
  s.deadline = later(s.deadline);
  s.endsAt = later(s.endsAt);
  hidden.hillAt = later(hidden.hillAt);
  hidden.lastLaunch = hidden.lastLaunch.map((t) => t + ms);
  if (tempoOf(s) === 'realtime') {
    s.crackFallsAt = later(s.crackFallsAt);
    hidden.crackAt = later(hidden.crackAt);
    hidden.finalAt = later(hidden.finalAt);
    if (s.rim) s.rim = { ...s.rim, at: later(s.rim.at) };
  }
  s.checks = s.checks.map((x) => ({ ...x, until: later(x.until) }));
  hidden.attacks = hidden.attacks.map((list) => list.map((x) => ({ ...x, since: x.since + ms })));
  hidden.rescue = hidden.rescue.map((x) => x && { due: x.due + ms, until: x.until + ms });
  hidden.immuneUntil = hidden.immuneUntil.map((t) => (t ? t + ms : 0));
  for (const p of s.pieces) {
    if (p.readyAt) p.readyAt += ms;
    p.respawnAt = later(p.respawnAt);
    if (p.flight) p.flight = { ...p.flight, startAt: p.flight.startAt + ms, arriveAt: p.flight.arriveAt + ms };
  }
  refreshSeats(s);
}

/** The state without other people's secrets; `null` is a spectator. */
export function viewFor(s: GameState, seat: Seat | null): GameView {
  const { hidden, config, ...open } = s;
  const { seed: _seed, ...shown } = config;
  const plans = seat === null ? [] : hidden.planned[seat]!;
  const movesLeft =
    seat === null || s.phase === 'play' ? s.movesLeft
    : s.phase === 'plan' ? SECRET.movesPerRound - plans.length
    : s.phase === 'players' ? hidden.seatMoves[seat]!
    : 0;
  const { board, ...rest } = open;
  return {
    ...structuredClone({ ...rest, config: shown, hand: seat === null ? [] : hidden.hands[seat]!, plans, movesLeft }),
    board,
  };
}
