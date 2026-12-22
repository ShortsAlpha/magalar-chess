import type { Seat } from '@shared';
import { ease } from './timeline';
import type { GestureKind } from './types';

/*
 * When things fly, land and go again. Both tables follow these times and only draw them in their own way.
 */

interface Life {
  /** Until it lands, comes down or is up. */
  fly: number;
  /** Until it leaves. */
  stay: number;
  /** While it leaves. */
  leave: number;
  /** After landing something still moves for this long. */
  settle: number;
}
export const LIFE: Record<GestureKind, Life> = {
  terlik: { fly: 820, stay: 1500, leave: 260, settle: 520 },
  gul: { fly: 960, stay: 5200, leave: 420, settle: 700 },
  domates: { fly: 820, stay: 2600, leave: 1300, settle: 0 },
  seker: { fly: 900, stay: 0, leave: 0, settle: 0 },
  nazarlik: { fly: 900, stay: 9000, leave: 500, settle: 3200 },
  ucak: { fly: 1350, stay: 3000, leave: 420, settle: 420 },
  tas: { fly: 210, stay: 2100, leave: 260, settle: 160 },
  alkis: { fly: 180, stay: 1250, leave: 220, settle: 1250 },
  sapka: { fly: 380, stay: 720, leave: 420, settle: 720 },
};
/** Without big movements things simply appear, stay a moment and go. */
const CALM = { in: 160, stay: 1500, out: 200 };
const MOST = 8;

/** One clap takes this long. */
export const CLAP_MS = 165;

export interface Act { id: number; kind: GestureKind; from: Seat; to: Seat | null; since: number; seed: number; landed: boolean; claps?: number }

export interface ActPose {
  /** 0 at the thrower, 1 at the target. */
  way: number;
  /** Height above where it lands, in cells. */
  up: number;
  /** Turns around its own axis while it flies, in radians. */
  spin: number;
  /** Leans to the side, in radians: a rocking rose, a swinging bead, a raised hat. */
  lean: number;
  size: number;
  alpha: number;
  /** How far the hands are apart, 0 to 1. */
  open: number;
  /** Sideways off the straight way, in cells. */
  drift: number;
  /** Time since landing, below 0 in the air. */
  since: number;
}

export const isThrown = (kind: GestureKind): boolean => kind !== 'tas' && kind !== 'alkis' && kind !== 'sapka';

const total = (kind: GestureKind, calm: boolean) => (calm
  ? CALM.in + CALM.stay + CALM.out : LIFE[kind].fly + LIFE[kind].stay + LIFE[kind].leave);

export class Antics {
  readonly acts: Act[] = [];
  private count = 0;

  add(kind: GestureKind, from: Seat, to: Seat | null): void {
    if (isThrown(kind) && to === null) return;
    if (this.acts.length >= MOST) this.acts.shift();
    this.acts.push({ id: this.count++, kind, from, to: isThrown(kind) ? to : null, since: performance.now(), seed: Math.random(), landed: false });
  }

  clear(): void {
    this.acts.length = 0;
  }

  /** Forgets what is over. Returns the acts that have landed since the last call. */
  step(now: number, calm: boolean): Act[] {
    const down: Act[] = [];
    for (let i = this.acts.length - 1; i >= 0; i--) {
      const act = this.acts[i]!;
      const t = now - act.since;
      if (!act.landed && t >= (calm ? CALM.in : LIFE[act.kind].fly)) {
        act.landed = true;
        if (t < total(act.kind, calm) + 500) down.push(act);
      }
      if (t >= total(act.kind, calm)) this.acts.splice(i, 1);
    }
    return down;
  }

  /** Does anything move right now? What has come to rest costs nothing. */
  moving(now: number, calm: boolean): boolean {
    return this.acts.some((act) => this.rest(act, now, calm) === 0);
  }

  /** How long the picture stays as it is; null without anything on the table. */
  wait(now: number, calm: boolean): number | null {
    let wait: number | null = null;
    for (const act of this.acts) {
      const rest = this.rest(act, now, calm);
      wait = wait === null ? rest : Math.min(wait, rest);
    }
    return wait;
  }

  private rest(act: Act, now: number, calm: boolean): number {
    const t = now - act.since;
    const { fly, stay, settle } = LIFE[act.kind];
    if (calm) return t > CALM.in && t < CALM.in + CALM.stay ? CALM.in + CALM.stay - t : 0;
    return t > fly + settle && t < fly + stay ? fly + stay - t : 0;
  }
}

const bounce = (t: number, from: number, to: number, high: number) => {
  const k = (t - from) / (to - from);
  return k > 0 && k < 1 ? high * 4 * k * (1 - k) : 0;
};

export function poseOf(act: Act, now: number, calm: boolean): ActPose {
  const t = now - act.since;
  const life = LIFE[act.kind];
  const pose: ActPose = { way: 1, up: 0, spin: 0, lean: 0, size: 1, alpha: 1, open: 0.25, drift: 0, since: t - (calm ? CALM.in : life.fly) };
  if (calm) {
    const k = Math.min(1, t / CALM.in, (CALM.in + CALM.stay + CALM.out - t) / CALM.out);
    pose.size = Math.max(0, 0.4 + 0.6 * k);
    pose.alpha = Math.max(0, k);
    if (act.kind === 'sapka' || act.kind === 'alkis') pose.up = 0.5;
    if (act.kind === 'nazarlik') pose.up = 0;
    return pose;
  }
  const k = Math.min(1, t / life.fly);
  const s = pose.since;
  const out = Math.min(1, Math.max(0, (s - life.stay) / Math.max(1, life.leave)));
  switch (act.kind) {
    case 'terlik':
      pose.way = k;
      pose.up = 4 * k * (1 - k) * 2.7 + bounce(s, 0, 300, 0.62) + bounce(s, 300, 460, 0.16);
      pose.spin = k * Math.PI * 5 + (s > 0 ? Math.min(1, s / 460) * Math.PI : 0);
      break;
    case 'gul':
      pose.way = ease.inOut(k);
      pose.up = 4 * k * (1 - k) * 2.2;
      pose.spin = (1 - k) * -2.6;
      pose.lean = s > 0 ? Math.sin(s * 0.016) * 0.2 * Math.max(0, 1 - s / life.settle) : Math.sin(k * 7) * 0.3;
      break;
    case 'domates':
      pose.way = k;
      pose.up = 4 * k * (1 - k) * 2.5;
      pose.spin = k * 9;
      pose.alpha = 1 - out;
      return pose;
    case 'seker':
      // Goes high, so that it falls into the glass from above.
      pose.way = Math.min(1, k * 1.12);
      pose.up = 4 * k * (1 - k) * 3.1;
      pose.spin = k * 8;
      break;
    case 'nazarlik':
      pose.way = ease.inOut(k);
      pose.up = 4 * k * (1 - k) * 1.5;
      pose.spin = (1 - k) * 7;
      pose.lean = s > 0 ? Math.sin(s * 0.0055) * 0.5 * Math.max(0, 1 - s / life.settle) ** 1.5 : 0.5 * Math.sin(k * 5);
      break;
    case 'ucak':
      pose.way = 0.94 * (k * 0.35 + ease.out(k) * 0.65) + (s > 0 ? 0.06 * ease.out(Math.min(1, s / life.settle)) : 0);
      pose.up = 1.9 * Math.min(1, k * 5) * (1 - k) ** 0.8 + 0.22 * Math.sin(k * 11) * (1 - k);
      pose.drift = Math.sin(k * Math.PI * 2) * 0.55 * (act.seed < 0.5 ? 1 : -1);
      pose.lean = Math.cos(k * Math.PI * 2) * 0.42 * (1 - k) * (act.seed < 0.5 ? 1 : -1);
      break;
    case 'tas':
      pose.up = 2.3 * (1 - k * k * k) + bounce(s, 0, 160, 0.12);
      pose.lean = (1 - k) * 0.5;
      break;
    case 'alkis':
      pose.up = 0.22 * ease.out(k);
      pose.size = ease.outBack(k);
      pose.open = s > 0 && s < life.stay ? Math.abs(Math.cos((s / CLAP_MS) * Math.PI)) : 1;
      break;
    case 'sapka': {
      const down = ease.inOut(out);
      pose.up = 0.72 * ease.out(k) * (1 - down);
      pose.size = Math.min(1, k * 2.4) * (1 - Math.max(0, out - 0.6) / 0.4);
      pose.lean = 0.95 * Math.sin(Math.min(1, Math.max(0, (t - life.fly * 0.5) / (life.stay + life.fly * 0.5))) * Math.PI);
      return pose;
    }
  }
  if (out > 0) {
    pose.size *= 1 - ease.in(out);
    pose.alpha = 1 - out;
  }
  return pose;
}
