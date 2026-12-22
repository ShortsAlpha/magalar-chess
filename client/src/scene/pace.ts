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

/** A sharp picture that the processor draws may take about this long. */
const SHARP_MS = 500;

/**
 * Without a graphics card every pixel is worked out by the processor. While things move the picture is coarse, so that
 * it keeps up; what stands still is looked at closely and gets as many pixels as this processor manages in good time.
 */
export class Detail {
  sharp = false;
  private enough: number;
  /** The very first picture is a sharp one. */
  private still = LINGER_MS;

  constructor(private readonly least: number, private readonly most: number) {
    this.enough = most;
  }

  get pixels(): number { return this.sharp ? this.enough : this.least; }

  /** Call at every refresh with the time since the one before. Returns whether the picture needs another size now. */
  see(gap: number, moving: boolean): boolean {
    this.still = moving ? 0 : this.still + gap;
    const sharp = this.still >= LINGER_MS;
    if (sharp === this.sharp) return false;
    this.sharp = sharp;
    return true;
  }

  /** How long a sharp picture took. The next one gets more or fewer pixels. */
  took(ms: number): void {
    this.enough = Math.min(this.most, Math.max(this.least, (this.enough * SHARP_MS) / Math.max(1, ms)));
  }
}

/** Never fewer pixels than this for each one of the page, nor less than half of what the screen can show: below that it looks broken. */
export const leastRatio = (screen: number): number => Math.min(screen, Math.max(1, screen / 2));

/** Longer than this between two pictures is no slow table but a covered window, a busy computer or a hiccup. */
const HICCUP_MS = 250;
/** After looking away or a long break nothing counts for a while; after a change of quality only a moment. */
const BACK_MS = 3000;
const CHANGE_MS = 600;
const SLOW_MS = 22;
const AWFUL_MS = 45;
/** How long it has to run well before the next better quality gets a try, and how long at most after failed tries. */
const TRY_MS = 20_000;
const TRY_MAX_MS = 300_000;
/** The same after a fall to the lowest quality: mostly it was a busy moment, and nobody should look at that picture for a minute. */
const SOON_MS = 5000;
/** Only this much bad time at the lowest quality is worth a question. */
const HEAVY_ROUNDS = 3;
const HEAVY_MS = 10_000;

/**
 * Chooses the quality from the time between pictures. Better one step too late than one too many: browsers hold
 * back pictures for many reasons that have nothing to do with the table, and the player must not pay for them.
 * 0 is the best level. It never gives the table up, it only says when it is worth asking the player.
 */
export class Governor {
  level: number;
  private warm = CHANGE_MS;
  private n = 0;
  private sum = 0;
  private slowRounds = 0;
  private goodMs = 0;
  private heavyRounds = 0;
  private heavyMs = 0;
  /** What a picture took before the last step down. */
  private before = 0;
  /** Stepping down did not help, as on a 30 Hz screen. */
  private pointless = false;
  private trying = false;
  private tryAfter = TRY_MS;
  private asked = false;

  constructor(private readonly best: number, private readonly last: number) {
    this.level = best;
  }

  /** After a break the pictures say nothing for a while, and bad rounds from before do not count on. */
  pause(ms = BACK_MS): void {
    this.warm = ms;
    this.n = this.sum = this.slowRounds = this.heavyRounds = this.heavyMs = 0;
  }

  /** One picture. `watched`: the page is visible and has the focus. Returns a new level, or that it stays too heavy. */
  see(gap: number, watched: boolean): number | 'heavy' | null {
    if (!watched || gap > HICCUP_MS * 4) {
      this.pause();
      return null;
    }
    if (gap > HICCUP_MS) {
      this.n = this.sum = 0;
      return null;
    }
    if (this.warm > 0) {
      this.warm -= gap;
      return null;
    }
    this.n++;
    this.sum += gap;
    if (this.n < 50 && this.sum < 1500) return null;
    const { n, sum } = this;
    this.n = this.sum = 0;
    return this.round(sum / n, sum);
  }

  private round(mean: number, ms: number): number | 'heavy' | null {
    const awful = mean > AWFUL_MS;
    if (mean <= SLOW_MS) {
      this.slowRounds = this.heavyRounds = this.heavyMs = this.before = 0;
      this.pointless = false;
      this.goodMs += ms;
      if (this.trying && this.goodMs > TRY_MS / 2) {
        this.trying = false;
        this.tryAfter = TRY_MS;
      }
      if (this.level === this.best || this.goodMs < this.tryAfter) return null;
      this.trying = true;
      return this.go(this.level - 1);
    }

    this.goodMs = 0;
    this.slowRounds++;
    if (this.trying) {
      this.trying = false;
      this.tryAfter = Math.min(this.tryAfter * 2, TRY_MAX_MS);
      return this.go(this.level + 1);
    }
    if (this.before && !awful && mean > this.before * 0.88) {
      this.pointless = true;
      return this.go(this.level - 1);
    }
    this.before = 0;
    if (awful && this.level === this.last) {
      this.heavyRounds++;
      this.heavyMs += ms;
      if (this.asked || this.heavyRounds < HEAVY_ROUNDS || this.heavyMs < HEAVY_MS) return null;
      this.asked = true;
      return 'heavy';
    }
    this.heavyRounds = this.heavyMs = 0;
    if (this.level === this.last || (this.pointless && !awful) || this.slowRounds < 2) return null;
    this.before = awful ? 0 : mean;
    if (awful) this.tryAfter = SOON_MS;
    return this.go(awful ? this.last : this.level + 1);
  }

  private go(level: number): number {
    this.level = level;
    this.slowRounds = this.goodMs = 0;
    this.warm = CHANGE_MS;
    if (!this.before || this.pointless) this.before = 0;
    return level;
  }
}
