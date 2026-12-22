import type { GameEvent, GameState, PieceType, Seat } from '@shared';
import { banter, REGULARS, type Moment, type Words } from '../shared/banter';

/** At most one line a minute for all bots together. */
const QUIET_MS = 60_000;
/** Nobody talks into somebody's last seconds. */
const HUSH_MS = 10_000;
/** A human who takes longer than this part of the turn, and than so long, may hear a remark. */
const LONG_PART = 0.55;
const LONG_MS = 14_000;
/** How often a bot says something when it could. */
const CHANCE: Record<Moment, number> = {
  capture: 0.4, captured: 0.4, check: 0.4, mate: 0.9, castle: 0.8, waiting: 0.35, win: 0.9, loss: 0.9, treat: 1,
};
const BIG: readonly PieceType[] = ['N', 'B', 'R', 'Q'];

export interface Remark { seat: Seat; text: string }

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

  /** For a new game: not a word in the first half minute. */
  begin(now: number): void {
    this.last = now - QUIET_MS / 2;
    this.waited = '';
  }

  /** What a bot says about what has just happened, or null. The most telling moment wins. */
  about(s: GameState, events: readonly GameEvent[], now: number): Remark | null {
    const isBot = (seat: Seat | null): seat is Seat => seat !== null && seat >= 0 && s.seats[seat]!.bot;
    const isHuman = (seat: Seat | null): seat is Seat => seat !== null && seat >= 0 && !s.seats[seat]!.bot;
    const found: [Seat, Moment, Words][] = [];
    for (const e of events) {
      if (e.e === 'end') {
        const winner = e.result.winners.find(isBot);
        const loser = s.seats.find((x) => x.bot);
        if (winner !== undefined) found.unshift([winner, 'win', {}]);
        else if (loser) found.unshift([loser.seat, 'loss', {}]);
      } else if (e.e === 'mate') {
        if (isBot(e.by) && isHuman(e.seat)) found.unshift([e.by, 'mate', {}]);
      } else if (e.e === 'castle') {
        if (isBot(e.seat)) found.push([e.seat, 'castle', {}]);
      } else if (e.e === 'check') {
        const by = isHuman(e.seat) && s.pieces.find((p) => e.by.includes(p.id) && isBot(p.owner));
        if (by) found.push([by.owner, 'check', {}]);
      } else if (e.e === 'capture') {
        const move = s.recent.findLast((r) => r.piece === e.by && r.to === e.cell && r.took);
        if (!move?.took || !BIG.includes(move.took.type)) continue;
        if (isBot(move.seat) && isHuman(move.took.owner)) found.push([move.seat, 'capture', { tas: move.took.type }]);
        else if (isHuman(move.seat) && isBot(move.took.owner)) found.push([move.took.owner, 'captured', { tasim: move.took.type }]);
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
    return this.say(s, bots[Math.floor(this.random() * bots.length)]!.seat, 'waiting', {}, now);
  }

  /** Somebody ordered something for a bot. */
  thanks(s: GameState | null, seat: Seat, name: string, now: number): Remark | null {
    return this.say(s, seat, 'treat', { ad: name }, now);
  }

  private say(s: GameState | null, seat: Seat, moment: Moment, words: Words, now: number): Remark | null {
    if (now - this.last < QUIET_MS || (s && hush(s, now)) || this.random() >= CHANCE[moment]) return null;
    const text = banter(REGULARS[seat]!, moment, words, this.lately, this.random());
    if (!text) return null;
    this.last = now;
    this.lately = [...this.lately.slice(-9), text];
    return { seat, text };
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
