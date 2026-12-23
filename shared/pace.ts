import { botAction } from './bot';
import { humansOut, isHuman, isOver, tempoOf } from './rules';
import { BOT_MS, BOT_PACE } from './tuning';
import type { Action, BotPace, GameEvent, GameState, Seat } from './types';

/** Roughly how long a client needs to show an event, in ms. What is not listed happens alongside something else. */
const SHOW: Partial<Record<GameEvent['e'], number>> = {
  move: 650, castle: 900, dice: 900, drop: 500, prisoner: 250, breaking: 300, bounce: 500, promote: 500, mate: 1_700, petrify: 500, crack: 260, collapse: 1_100, tile: 1_000, freeze: 320, teleport: 700,
  swap: 700, convert: 400, bomb: 420, explode: 800, reveal: 1_300, clash: 320, spawn: 900, wave: 380, pot: 400, end: 600,
};
/** The horde comes as a swarm. */
const HORDE_MOVE = 95;

export function showMs(events: readonly GameEvent[]): number {
  let horde = false;
  let sum = 0;
  for (const e of events) {
    if (e.e === 'phase') horde = e.phase === 'horde';
    sum += e.e === 'move' && horde ? HORDE_MOVE : SHOW[e.e] ?? 0;
  }
  return sum;
}

/** Humans that still play for themselves. */
const active = (s: GameState): Seat[] =>
  s.seats.filter((x) => x.alive && isHuman(s, x.seat) && !x.auto).map((x) => x.seat);

/** `action` is null where the bot only makes up its mind when the time has come. */
interface Step { at: number; key: string; action: Action | null }

/**
 * Decides when bots act, so that nobody at the table is rushed. Ask `next` for the time, call `take` once it has
 * come, and tell `saw` about everything that was sent to the clients. Holds nothing that has to survive a restart.
 */
export class Pacer {
  private readonly steps = new Map<Seat, Step>();
  /** When the clients will be done showing what they have been sent. */
  private shownAt = 0;
  private lastAt = 0;
  /** Çaydanlık: since when the humans have been done, in which round. */
  private done: { round: number; at: number } | null = null;

  constructor(private readonly random: () => number = Math.random) {}

  /** Forgets every plan: after a pause, or when a seat changes hands. */
  reset(): void {
    this.steps.clear();
    this.done = null;
  }

  saw(events: readonly GameEvent[], now: number): void {
    this.shownAt = Math.max(this.shownAt, now) + showMs(events);
  }

  /** When the next bot acts; null when none has anything to do. */
  next(s: GameState, now: number, pace: BotPace): number | null {
    const step = this.first(s, now, pace);
    return step && step[1].at;
  }

  /** The bot whose time has come. `action` is null when it finds nothing to do; just ask again. */
  take(s: GameState, now: number, pace: BotPace): { seat: Seat; action: Action | null } | null {
    const first = this.first(s, now, pace);
    if (!first || first[1].at > now) return null;
    const [seat, step] = first;
    this.steps.delete(seat);
    const action = step.action ?? botAction(s, seat, now)?.action ?? null;
    if (tempoOf(s) === 'realtime') {
      const again = action ? this.interval(s, now, pace) : 1_000;
      this.steps.set(seat, { at: now + again, key: step.key, action: null });
    }
    // Only what can be seen needs a pause after it.
    if (action?.type === 'move' && s.phase !== 'plan') this.lastAt = now;
    return { seat, action };
  }

  private first(s: GameState, now: number, pace: BotPace): [Seat, Step] | null {
    if (isOver(s)) return null;
    // With only bots left nobody needs the time.
    const speed = BOT_PACE[pace === 'sakin' && humansOut(s) ? 'normal' : pace];
    const bots = s.seats.filter((x) => x.alive && !x.ready && (x.bot || x.auto)).map((x) => x.seat);
    const tempo = tempoOf(s);
    for (const seat of [...this.steps.keys()]) if (!bots.includes(seat) || (tempo === 'turn' && seat !== s.turn)) this.steps.delete(seat);
    if (tempo === 'coop') return this.coop(s, bots, now, speed);
    for (const seat of tempo === 'turn' ? bots.filter((x) => x === s.turn) : bots) {
      if (tempo === 'realtime') this.realtime(s, seat, now, pace, speed);
      else this.think(s, seat, now, speed);
    }
    let first: [Seat, Step] | null = null;
    for (const x of this.steps) if (!first || x[1].at < first[1].at) first = x;
    return first;
  }

  /** Turns and secret plans: nothing changes while the bot thinks, so it decides now and waits. */
  private think(s: GameState, seat: Seat, now: number, speed: number): void {
    const key = `${s.round} ${s.turn} ${s.tileUsed} ${s.movedThisTurn} ${s.hidden.planned[seat]!.length}`;
    if (this.steps.get(seat)?.key === key) return;
    const idea = botAction(s, seat, now);
    if (!idea) return void this.steps.delete(seat);
    const at = Math.max(now, this.shownAt) + idea.delayMs / speed;
    this.steps.set(seat, { at: Math.max(now, Math.min(at, s.deadline! - 1_000)), key, action: idea.action });
  }

  private realtime(s: GameState, seat: Seat, now: number, pace: BotPace, speed: number): void {
    const check = s.checks.find((x) => x.seat === seat);
    const key = check ? 'check' : '';
    const step = this.steps.get(seat);
    let at = step?.at ?? now + this.interval(s, now, pace);
    if (check && step?.key !== key) {
      const [min, max] = BOT_MS.check;
      at = Math.min(at, now + (min + this.random() * (max - min)) / speed);
    } else if (!check) at = Math.max(at, this.lastAt + BOT_MS.apart / speed);
    this.steps.set(seat, { at, key, action: null });
  }

  /** From one launch to the next. */
  private interval(s: GameState, now: number, pace: BotPace): number {
    const speed = BOT_PACE[pace === 'sakin' && humansOut(s) ? 'normal' : pace];
    const [min, max] = BOT_MS.realtime;
    const slow = now - s.startedAt < BOT_MS.startMs ? BOT_MS.slow : 1;
    return ((min + this.random() * (max - min)) * slow) / speed;
  }

  /** Bots move last, one after the other, and still finish in time. */
  private coop(s: GameState, bots: Seat[], now: number, speed: number): [Seat, Step] | null {
    const [seat] = bots;
    if (seat === undefined || s.phase !== 'players') return null;
    const finished = active(s).every((x) => s.seats[x]!.ready);
    if (!finished) this.done = null;
    else if (this.done?.round !== s.round) this.done = { round: s.round, at: now };
    const moves = bots.reduce((sum, x) => sum + s.hidden.seatMoves[x]!, 0);
    const begin = this.done ? Math.max(this.done.at, this.shownAt) : s.deadline! - BOT_MS.coopLeft;
    const left = Math.max(0, s.deadline! - 1_000 - Math.max(now, begin));
    const pause = Math.min(BOT_MS.coopPause / speed, left / moves);
    const at = Math.max(begin + (this.done ? pause : 0), this.lastAt + pause);
    return [seat, { at, key: '', action: null }];
  }
}
