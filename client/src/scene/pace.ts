/** While only steam, glows and the slow drift move, this many pictures a second are plenty. */
const ENOUGH_HZ = 60;
/** After pieces, camera or the player's hand have moved, every refresh is drawn for this long, so the rate does not flutter. */
const LINGER_MS = 400;
const WINDOW = 24;

/**
 * Decides which screen refreshes get a new picture. Counts refreshes instead of milliseconds: a limit in time beats
 * against the rate of the screen, and the eye sees that as stutter.
 */
export class Pace {
  /** Time between two refreshes of this screen. */
  refresh = 1000 / 60;
  /** At rest every n-th refresh is drawn. */
  every = 1;
  private readonly gaps: number[] = [];
  private since = 0;
  private lively = 0;

  /** Call at every refresh with the time since the one before. `busy`: something other than the background moves. */
  due(gap: number, busy: boolean): boolean {
    this.learn(gap);
    this.lively = busy ? LINGER_MS : Math.max(0, this.lively - gap);
    // A refresh the page missed counts as well.
    this.since += Math.max(1, Math.round(gap / this.refresh));
    if (this.lively === 0 && this.since < this.every) return false;
    this.since = 0;
    return true;
  }

  /** After a break the first refresh is drawn. */
  wake(): void {
    this.since = this.every;
  }

  /** Late refreshes only make gaps longer, so the short ones tell the rate. */
  private learn(gap: number): void {
    if (gap < 2 || gap > 100) return;
    this.gaps.push(gap);
    if (this.gaps.length < WINDOW) return;
    this.refresh = this.gaps.sort((a, b) => a - b)[WINDOW / 4]!;
    this.gaps.length = 0;
    this.every = Math.max(1, Math.floor(1000 / this.refresh / ENOUGH_HZ + 0.05));
  }
}

const WARM_MS = 400;
/** A picture that takes this long is a slide show. */
const AWFUL_MS = 45;

/** Judges the time between pictures in rounds. Counts slow pictures too, so that one hiccup condemns nothing. */
export class Judge {
  private warm = WARM_MS;
  private n = 0;
  private sum = 0;
  private bad = 0;

  /** After a pause or a change the first pictures say nothing. */
  restart(): void {
    this.warm = WARM_MS;
    this.n = this.sum = this.bad = 0;
  }

  /** The verdict at the end of a round, null in between. A round lasts 50 pictures, or a second and a half if they are slow. */
  see(gap: number): { mean: number; awful: boolean } | null {
    if (gap > 4000) return null;
    if (this.warm > 0) {
      this.warm -= gap;
      return null;
    }
    this.n++;
    this.sum += gap;
    if (gap > AWFUL_MS) this.bad++;
    if (this.n < 50 && (this.sum < 1500 || this.n < 3)) return null;
    const verdict = { mean: this.sum / this.n, awful: this.bad * 2 > this.n };
    this.n = this.sum = this.bad = 0;
    return verdict;
  }
}
