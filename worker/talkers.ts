import { lineFor, lineKey, type CastId, type CastLine, type GameEvent, type GameState, type Moment, type PieceType, type Seat } from '@shared';

/** At most one line in this time for all bots together, so two voices never meet. */
const QUIET_MS = 25_000;
/** Nobody talks into somebody's last seconds. */
const HUSH_MS = 10_000;
/** A human who takes longer than this part of the turn, and than so long, may hear a remark. */
const LONG_PART = 0.55;
const LONG_MS = 14_000;
/** How often a bot says something when it could. `blunder` belongs to Klasik. */
const CHANCE: Record<Moment, number> = {
  hello: 1, capture: 0.4, captured: 0.4, check: 0.4, mate: 0.9, castle: 0.7, waiting: 0.3, good: 0.35, blunder: 0, draw: 0.9, win: 0.9, loss: 0.9, treat: 1,
  double: 0.6, prisoner: 0.4, blast: 0.4,
};
const BIG: readonly PieceType[] = ['N', 'B', 'R', 'Q'];
/** Nobody says the same thing again before so many others. */
const LATELY = 24;

export interface Remark { seat: Seat; cast: CastId; line: CastLine }

/** Decides which bot says what, and when to keep quiet. Holds nothing that has to survive a restart. */
export class Talkers {
  private last = 0;
  private lately: string[] = [];
  /** The turn whose long thinking has been dealt with. */
  private waited = '';
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** A new game begins, and one of the bots says hello. */
  hello(s: GameState, now: number): Remark | null {
    this.last = 0;
    this.waited = '';
    const bots = s.seats.filter((x) => x.bot);
    return bots.length ? this.say(s, bots[Math.floor(this.random() * bots.length)]!.seat, 'hello', now) : null;
  }

  /** What a bot says about what has just happened, or null. The most telling moment wins. */
  about(s: GameState, events: readonly GameEvent[], now: number): Remark | null {
    const isBot = (seat: Seat | null): seat is Seat => seat !== null && seat >= 0 && s.seats[seat]!.bot;
    const isHuman = (seat: Seat | null): seat is Seat => seat !== null && seat >= 0 && !s.seats[seat]!.bot;
    const found: [Seat, Moment][] = [];
    for (const e of events) {
      if (e.e === 'end') {
        const { winners } = e.result;
        const winner = winners.find(isBot);
        const loser = s.seats.find((x) => x.bot);
        const shared = new Set(winners.map((x) => s.seats[x]!.team)).size > 1;
        if (winner !== undefined) found.unshift([winner, shared ? 'draw' : 'win']);
        else if (loser) found.unshift([loser.seat, 'loss']);
      } else if (e.e === 'mate') {
        if (isBot(e.by) && isHuman(e.seat)) found.unshift([e.by, 'mate']);
      } else if (e.e === 'dice') {
        if (e.faces[0] === e.faces[1] && isBot(e.seat)) found.push([e.seat, 'double']);
      } else if (e.e === 'drop') {
        if (isBot(e.seat)) found.push([e.seat, 'prisoner']);
      } else if (e.e === 'explode') {
        const bots = s.seats.filter((x) => x.bot && x.alive);
        if (s.config.mode === 'barut' && e.pieces.length > 1 && bots.length) found.push([bots[Math.floor(this.random() * bots.length)]!.seat, 'blast']);
      } else if (e.e === 'castle') {
        if (isBot(e.seat)) found.push([e.seat, 'castle']);
      } else if (e.e === 'check') {
        const by = s.pieces.find((p) => e.by.includes(p.id));
        if (by && isHuman(e.seat) && isBot(by.owner)) found.push([by.owner, 'check']);
        else if (by && isBot(e.seat) && isHuman(by.owner)) found.push([e.seat, 'good']);
      } else if (e.e === 'capture') {
        const move = s.recent.findLast((r) => r.piece === e.by && r.to === e.cell && r.took);
        if (!move?.took || !BIG.includes(move.took.type)) continue;
        if (isBot(move.seat) && isHuman(move.took.owner)) found.push([move.seat, 'capture']);
        else if (isHuman(move.seat) && isBot(move.took.owner)) found.push([move.took.owner, 'captured']);
      }
    }
    const [first] = found;
    return first ? this.say(s, ...first, now) : null;
  }

  /** When a remark about somebody's long thinking is due; null when none is. */
  waitingAt(s: GameState): number | null {
    if (s.turn === null || s.phase !== 'play' || s.deadline === null || s.seats[s.turn]!.bot || s.seats[s.turn]!.auto) return null;
    if (this.waited === `${s.round} ${s.turn}` || !s.seats.some((x) => x.bot && x.alive)) return null;
    return s.deadline - s.config.turnMs + Math.max(LONG_MS, LONG_PART * s.config.turnMs);
  }

  /** To be asked once `waitingAt` has come. */
  waiting(s: GameState, now: number): Remark | null {
    this.waited = `${s.round} ${s.turn}`;
    const bots = s.seats.filter((x) => x.bot && x.alive);
    return this.say(s, bots[Math.floor(this.random() * bots.length)]!.seat, 'waiting', now);
  }

  /** Somebody ordered something for a bot. In the waiting room there is no game yet. */
  thanks(s: GameState | null, seat: Seat, cast: CastId, now: number): Remark | null {
    return this.say(s, seat, 'treat', now, cast);
  }

  private say(s: GameState | null, seat: Seat, moment: Moment, now: number, cast = s?.seats[seat]!.cast): Remark | null {
    if (!cast || now - this.last < QUIET_MS || (s && hush(s, now)) || this.random() >= CHANCE[moment]) return null;
    const line = lineFor(cast, moment, this.lately, this.random());
    if (!line) return null;
    this.last = now;
    this.lately = [...this.lately.slice(1 - LATELY), lineKey(cast, line)];
    return { seat, cast, line };
  }
}

/** A human is running out of time. */
function hush(s: GameState, now: number): boolean {
  if (s.phase === 'over') return false;
  const human = (seat: Seat) => !s.seats[seat]!.bot && s.seats[seat]!.alive;
  if (s.checks.some((x) => x.until !== null && human(x.seat))) return true;
  const waits = s.turn !== null ? human(s.turn) : s.phase === 'plan' || s.phase === 'players';
  return waits && s.deadline !== null && s.deadline - now < HUSH_MS;
}
