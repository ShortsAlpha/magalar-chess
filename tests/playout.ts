import {
  applyAction, botAction, createGame, MODES, nextWakeAt, Pacer, teamModesFor, teamOf, tick,
  type Action, type BotPace, type GameEvent, type GameState, type ModeId, type TeamMode,
} from '@shared';

export interface Setup { mode: ModeId; n: number; teams: TeamMode }

export const allSetups: Setup[] = (Object.keys(MODES) as ModeId[]).flatMap((mode) =>
  [1, 2, 3, 4, 5, 6]
    .filter((n) => n >= MODES[mode].minSeats)
    .flatMap((n) => teamModesFor(mode, n).map((teams) => ({ mode, n, teams }))),
);

export function newGame({ mode, n, teams }: Setup, seed: number, humans = 0): GameState {
  return createGame({
    mode, teams, turnMs: 30_000, seed,
    seats: Array.from({ length: n }, (_, seat) => ({
      seat, name: `S${seat}`, playerId: seat < humans ? `p${seat}` : null, bot: seat >= humans,
      team: teamOf(mode, teams, seat),
    })),
  }, 1_000_000);
}

export interface Playout { state: GameState; steps: number; turns: number; ms: number; slowest: number; botMs: number; botCalls: number }

/** What a person takes per action, in ms, half as much either way. */
const HUMAN = { turn: 10_000, secret: 4_000, realtime: 5_000, coop: 6_000 };

/**
 * Plays a game to the end on a simulated clock: bots at the pace of the server, humans at that of `HUMAN`, playing like
 * bots. Seats in `idle` never act, except through the bot that takes over after missed turns; with `noTakeover` not
 * even that. `onStep` runs after every change with the events of that step, the piece ids known before it, who acted
 * (null: time passed) and when.
 */
export function playOut(
  state: GameState,
  { idle = [], noTakeover = false, onStep, maxSteps = 40_000, pace = 'sakin' }: {
    idle?: number[]; noTakeover?: boolean; maxSteps?: number; pace?: BotPace;
    onStep?: (events: GameEvent[], known: Set<number>, by: { seat: number; action: Action } | null, now: number) => void;
  } = {},
): Playout {
  const { tempo } = MODES[state.config.mode];
  let now = state.startedAt;
  let dice = state.config.seed;
  const random = () => (dice = (Math.imul(dice, 1_103_515_245) + 12_345) & 0x7fffffff) / 0x80000000;
  const pacer = new Pacer(random);
  const people = new Map<number, number>();
  const out: Playout = { state, steps: 0, turns: 0, ms: 0, slowest: 0, botMs: 0, botCalls: 0 };
  const timed = <T>(run: () => T): T => {
    const start = performance.now();
    const result = run();
    const took = performance.now() - start;
    out.botMs += took;
    out.slowest = Math.max(out.slowest, took);
    return result;
  };
  const step = (by: { seat: number; action: Action } | null, run: () => GameEvent[]) => {
    const known = new Set(state.pieces.map((p) => p.id));
    const events = run();
    for (const p of state.pieces) known.add(p.id);
    out.steps++;
    out.turns += events.filter((x) => x.e === 'turn').length;
    pacer.saw(events, now);
    onStep?.(events, known, by, now);
  };
  const mayAct = (seat: number) => {
    const x = state.seats[seat]!;
    return x.alive && !x.ready && !x.bot && !x.auto && !idle.includes(seat) && (tempo !== 'turn' || state.turn === seat);
  };

  while (state.phase !== 'over') {
    if (out.steps > maxSteps) throw new Error(`no end after ${maxSteps} steps`);
    for (const { seat } of state.seats) {
      if (!mayAct(seat)) people.delete(seat);
      else if (!people.has(seat)) people.set(seat, now + HUMAN[tempo] * (0.5 + random()));
    }
    const bots = noTakeover && state.seats.every((x) => !x.bot) ? null : timed(() => pacer.next(state, now, pace));
    const [person, at] = [...people].sort((a, b) => a[1] - b[1])[0] ?? [-1, Infinity];
    const wake = nextWakeAt(state)!;
    if (wake <= Math.min(at, bots ?? Infinity)) {
      now = Math.max(now, wake);
      step(null, () => tick(state, now));
      continue;
    }
    let seat = person;
    let action: Action | null;
    if (bots !== null && bots <= at) {
      now = Math.max(now, bots);
      const due = timed(() => pacer.take(state, now, pace))!;
      ({ seat, action } = due);
      out.botCalls++;
    } else {
      now = at;
      // Without `recent`, because only bots hold back from what someone else has aimed at.
      action = botAction({ ...state, recent: [] }, seat, now)?.action ?? null;
      people.delete(seat);
    }
    if (!action) continue;
    const chosen = action;
    step({ seat, action }, () => {
      const done = applyAction(state, seat, chosen, now);
      if (!done.ok) throw new Error(`bot move refused: ${done.error}`);
      // Only things that happen after the move may open a line to the mover's king.
      const later = ['explode', 'collapse', 'eliminate', 'thaw'];
      if (
        chosen.type === 'move' && tempo === 'turn' &&
        state.checks.some((x) => x.seat === seat) && !done.events.some((x) => later.includes(x.e))
      ) throw new Error('left the own king in check');
      return done.events;
    });
  }
  out.ms = now - state.startedAt;
  return out;
}
