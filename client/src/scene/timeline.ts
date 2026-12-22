import type { GameEvent, GameView } from '@shared';
import type { Actor } from './actors';

interface Clip { at: number; dur: number; run: (k: number) => void; actor: Actor | null; done: boolean }

/** The animations of one batch of events. Times are milliseconds from the start of the batch. */
export class Track {
  readonly events: GameEvent[];
  readonly view: GameView;
  compiled = false;
  t = 0;
  dur = 0;
  private readonly clips: Clip[] = [];

  constructor(events: GameEvent[], view: GameView) {
    this.events = events;
    this.view = view;
  }

  /** `run` gets 0..1 and is guaranteed to see 1 exactly once. Clips with an actor keep it from being reconciled meanwhile. */
  add(at: number, dur: number, run: (k: number) => void, actor: Actor | null = null): number {
    this.clips.push({ at, dur, run, actor, done: false });
    if (actor) actor.busy++;
    this.dur = Math.max(this.dur, at + dur);
    return at + dur;
  }

  cue(at: number, run: () => void): void {
    this.add(at, 0, run);
  }

  /** Clips are sorted once so that simultaneous starts keep the order of the events. */
  seal(): void {
    this.clips.sort((a, b) => a.at - b.at);
    this.compiled = true;
  }

  advance(ms: number): void {
    this.t += ms;
    for (const c of this.clips) {
      if (c.done) continue;
      if (c.at > this.t) break;
      // Compared as a sum, because rounding could leave the quotient just short of 1 when the track ends.
      const k = this.t >= c.at + c.dur ? 1 : (this.t - c.at) / c.dur;
      if (k >= 1) {
        c.done = true;
        if (c.actor) c.actor.busy--;
      }
      c.run(k);
    }
  }

  get left(): number {
    return this.compiled ? Math.max(0, this.dur - this.t) : 500;
  }

  get over(): boolean {
    return this.compiled && this.t >= this.dur;
  }
}

export const ease = {
  in: (k: number) => k * k,
  out: (k: number) => 1 - (1 - k) * (1 - k),
  inOut: (k: number) => k * k * (3 - 2 * k),
  outCubic: (k: number) => 1 - (1 - k) ** 3,
  outBack: (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2,
  bounce: (k: number) => {
    if (k < 0.55) return (k / 0.55) ** 2;
    if (k < 0.82) return 1 - 0.18 * (1 - ((k - 0.685) / 0.135) ** 2);
    return 1 - 0.05 * (1 - ((k - 0.91) / 0.09) ** 2);
  },
};
