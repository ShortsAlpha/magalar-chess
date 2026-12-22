import {
  applyAction, botAction, createGame, MODES, nextWakeAt, teamModesFor, teamOf, tick,
  type Action, type GameEvent, type GameState, type ModeId, type TeamMode,
} from '@shared';

export interface Setup { mode: ModeId; n: number; teams: TeamMode }

export const allSetups: Setup[] = (Object.keys(MODES) as ModeId[]).flatMap((mode) =>
  [1, 2, 3, 4, 5, 6]
    .filter((n) => n >= MODES[mode].minSeats)
    .flatMap((n) => teamModesFor(mode, n).map((teams) => ({ mode, n, teams }))),
);

export function newGame({ mode, n, teams }: Setup, seed: number, humans = 0): GameState {
  return createGame({
    mode, teams, turnMs: 20_000, seed,
    seats: Array.from({ length: n }, (_, seat) => ({
      seat, name: `S${seat}`, playerId: seat < humans ? `p${seat}` : null, bot: seat >= humans,
      team: teamOf(mode, teams, seat),
    })),
  }, 1_000_000);
}

export interface Playout { state: GameState; steps: number; turns: number; ms: number; slowest: number; botMs: number; botCalls: number }

/**
 * Plays a game to the end on a simulated clock. Seats in `idle` never act,
 * except through the bot that takes over after missed turns; with `noTakeover` not even that. `onStep` runs after
 * every change with the events of that step and the piece ids known before it.
 */
export function playOut(
  state: GameState,
  { idle = [], noTakeover = false, onStep, maxSteps = 40_000 }: {
    idle?: number[]; noTakeover?: boolean; maxSteps?: number;
    onStep?: (events: GameEvent[], known: Set<number>) => void;
  } = {},
): Playout {
  let now = state.startedAt;
  const waiting = new Map<number, { at: number; action: Action | null }>();
  const out: Playout = { state, steps: 0, turns: 0, ms: 0, slowest: 0, botMs: 0, botCalls: 0 };
  const step = (run: () => GameEvent[]) => {
    const known = new Set(state.pieces.map((p) => p.id));
    const events = run();
    for (const p of state.pieces) known.add(p.id);
    out.steps++;
    out.turns += events.filter((x) => x.e === 'turn').length;
    onStep?.(events, known);
  };

  while (state.phase !== 'over') {
    if (out.steps > maxSteps) throw new Error(`no end after ${maxSteps} steps`);
    for (const { seat, alive } of state.seats) {
      if (!alive || waiting.has(seat) || (idle.includes(seat) && (noTakeover || !state.seats[seat]!.auto))) continue;
      const start = performance.now();
      const idea = botAction(state, seat, now);
      const took = performance.now() - start;
      out.botCalls++;
      out.botMs += took;
      out.slowest = Math.max(out.slowest, took);
      if (idea) waiting.set(seat, { at: now + idea.delayMs, action: idea.action });
      else if (state.phase === 'play' && state.turn === null) waiting.set(seat, { at: now + 1_000, action: null });
    }
    const next = [...waiting].sort((a, b) => a[1].at - b[1].at)[0];
    const wake = nextWakeAt(state)!;
    if (!next || wake <= next[1].at) {
      now = Math.max(now, wake);
      step(() => tick(state, now));
      continue;
    }
    now = next[1].at;
    waiting.delete(next[0]);
    const { action } = next[1];
    if (action && state.seats[next[0]]!.alive) {
      step(() => {
        const done = applyAction(state, next[0], action, now);
        if (!done.ok) {
          // Only realtime moves on while a bot thinks.
          if (MODES[state.config.mode].tempo === 'turn') throw new Error(`bot move refused: ${done.error}`);
          return [];
        }
        // Only things that happen after the move may open a line to the mover's king.
        const later = ['explode', 'collapse', 'eliminate', 'thaw'];
        if (
          action.type === 'move' && MODES[state.config.mode].tempo === 'turn' &&
          state.checks.some((x) => x.seat === next[0]) && !done.events.some((x) => later.includes(x.e))
        ) throw new Error('left the own king in check');
        return done.events;
      });
    }
  }
  out.ms = now - state.startedAt;
  return out;
}

