import type { PieceType, Seat } from '@shared';
import { clearance, reachOf } from './shape';
import type { Eye, Faces, Pt } from './shape';

/*
 * How two dice roll over the felt. Both tables follow these paths and only draw them in their own way. The faces are
 * known before the throw, so everything is worked out backwards from how the dice lie in the end.
 */

/** Lengths of an edge in cells. */
const SIZES = [1.05, 0.92, 0.8, 0.7] as const;
export const ROLL_MS = 1050;
/** The second die leaves the hand a little later. */
const LATER = 0.12;
/** Room around the middle of a lying die. */
const roomOf = (size: number) => size * 0.71 + 0.04;

export interface Throw {
  seat: Seat;
  faces: readonly [PieceType, PieceType];
  from: Pt;
  to: readonly [Pt, Pt];
  /** Corners of the way for each die, so that they go around the board and never over it, one beside the other. */
  via: readonly [readonly Pt[], readonly Pt[]];
  viewer: number;
  seed: number;
  size: number;
}

/** `m`: where the die's own x, y and z axes point, three numbers each. */
export interface DiePose { x: number; y: number; z: number; m: number[]; lift: number }

/** Which side of the die shows which piece, and which way is right and up on it, all in the die's own axes. */
export const SIDES: readonly { type: PieceType; n: readonly number[]; u: readonly number[]; v: readonly number[] }[] = [
  { type: 'K', n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { type: 'P', n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { type: 'Q', n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { type: 'N', n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { type: 'R', n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { type: 'B', n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];

/** The same throw looks the same for everybody, and while it lies there. */
export const seedOf = (round: number, seat: Seat): number => round * 7 + seat + 1;

const noise = (seed: number, i: number) => {
  const v = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** The die lying still with `type` on top, readable for the viewer but not quite straight. */
function lying(type: PieceType, viewer: number, skew: number): number[] {
  const side = SIDES.find((s) => s.type === type)!;
  const a = viewer + skew;
  // Away from the viewer is up on the picture; to the right of that is right.
  const up = [-Math.cos(a), 0, -Math.sin(a)];
  const right = [Math.sin(a), 0, -Math.cos(a)];
  const m: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    for (let j = 0; j < 3; j++) m.push(side.u[axis]! * right[j]! + side.v[axis]! * up[j]! + side.n[axis]! * [0, 1, 0][j]!);
  }
  return m;
}

/** Turns all three axes around a horizontal one. */
function turned(m: readonly number[], ax: number, az: number, angle: number): number[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const out: number[] = [];
  for (let i = 0; i < 9; i += 3) {
    const [x, y, z] = [m[i]!, m[i + 1]!, m[i + 2]!];
    const d = (ax * x + az * z) * (1 - c);
    out.push(x * c - az * y * s + ax * d, y * c + (az * x - ax * z) * s, z * c + ax * y * s + az * d);
  }
  return out;
}

/** Ways of the bounces: share of the time, share of the way, height. */
const BOUNCES = [[0.36, 0.56, 1.15], [0.24, 0.25, 0.5], [0.15, 0.11, 0.16]] as const;
/** The contacts with the felt, as shares of the time: the sound belongs to the first one. */
export const FIRST_CONTACT = BOUNCES[0][0];

/** `k` runs from 0 to 1 over the whole throw, for `die` 0 and 1. */
export function poseOfDie(t: Throw, die: 0 | 1, k: number): DiePose {
  const own = Math.min(1, Math.max(0, (k - die * LATER) / (1 - LATER)));
  const rest = lying(t.faces[die], t.viewer, (noise(t.seed, die) - 0.5) * 0.7);
  const way = [t.from, ...t.via[die], t.to[die]];
  let time = own;
  let gone = 0;
  let up = 0;
  let share = 0;
  for (const [dur, far, high] of BOUNCES) {
    if (time < dur) {
      const h = time / dur;
      share = gone + far * h;
      up = high * 4 * h * (1 - h);
      time = -1;
      break;
    }
    time -= dur;
    gone += far;
  }
  if (time >= 0) {
    // The rest it rolls out, slower and slower.
    const h = Math.min(1, time / (1 - BOUNCES.reduce((sum, [dur]) => sum + dur, 0)));
    share = gone + (1 - gone) * (1 - (1 - h) ** 2);
  }
  // Out of the hand it comes from above.
  if (own < BOUNCES[0][0]) up += 0.5 * (1 - own / BOUNCES[0][0]);

  const lengths = way.slice(1).map((p, i) => Math.hypot(p[0] - way[i]![0], p[1] - way[i]![1]));
  const total = lengths.reduce((a, b) => a + b, 0) || 1;
  let left = share * total;
  let i = 0;
  while (i < lengths.length - 1 && left > lengths[i]!) left -= lengths[i++]!;
  const [a, b] = [way[i]!, way[i + 1]!];
  const f = lengths[i]! > 0 ? Math.min(1, left / lengths[i]!) : 1;
  const last = [way.at(-2)!, way.at(-1)!] as const;
  // It tumbles around the axis across its last stretch, by as much as a wheel of its size would.
  const l = Math.hypot(last[1][0] - last[0][0], last[1][1] - last[0][1]) || 1;
  const skew = (noise(t.seed, die + 4) - 0.5) * 0.6;
  const heading = Math.atan2((last[1][1] - last[0][1]) / l, (last[1][0] - last[0][0]) / l) + skew;
  // Whole quarter turns, so that it lies flat again wherever it slows down.
  const turns = Math.max(3, Math.round(total / (t.size * 0.97)));
  const m = turned(rest, Math.sin(heading), -Math.cos(heading), (1 - share) * turns * (Math.PI / 2));
  // However it stands, its lowest corner is on the felt.
  const support = (t.size / 2) * (Math.abs(m[1]!) + Math.abs(m[4]!) + Math.abs(m[7]!));
  return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, y: support + up, m, lift: up };
}

/** Where each seat's dice come to lie, and how large they are. */
export interface DicePlaces { size: number; at: (readonly [Pt, Pt])[] }

/** Next to the seat's place where the viewer sees them, on felt that nothing else needs. */
export function diceSpots(
  frame: Pt[], tableRadius: number, angles: readonly number[], glasses: readonly Pt[], faces: Faces, others: readonly { at: Pt; r: number }[], eye: Eye,
): DicePlaces {
  const [vx, vz] = [Math.cos(eye.angle), Math.sin(eye.angle)];
  const flat = ([x, z]: Pt): Pt => [x * vz - z * vx, (x * vx + z * vz) / eye.slant];
  const seen = glasses.map(flat);
  const pictures = faces.at.map(flat);
  let best: DicePlaces | null = null;
  let most = -Infinity;
  for (const size of SIZES) {
    const room = roomOf(size);
    let far = 0;
    const free: { at: Pt; angle: number; spare: number }[] = [];
    for (let k = 0; k < 96; k++) {
      const angle = (k / 96) * Math.PI * 2;
      for (let r = reachOf(frame, angle) + room; r < tableRadius - room + 0.05; r += 0.2) {
        const at: Pt = [Math.cos(angle) * r, Math.sin(angle) * r];
        if (clearance(frame, ...at) < room || eye.inside(...at) < room * 0.8) continue;
        const [u, w] = flat(at);
        if (seen.some((g) => eye.glass.some((c) => Math.hypot(u - g[0], w - g[1] + c.behind) < c.r + room * 0.9))) continue;
        if (pictures.some((p, i) => Math.hypot(u - p[0], w - p[1]) < faces.r[i]! + room * 0.95)) continue;
        free.push({ at, angle, spare: Math.min(0, ...others.map((o) => Math.hypot(at[0] - o.at[0], at[1] - o.at[1]) - o.r - room)) });
      }
    }
    const at = angles.map((a): readonly [Pt, Pt] | null => {
      const list = free.map((c) => {
        const turn = Math.abs(c.angle - a) % (Math.PI * 2);
        return { at: c.at, cost: Math.min(turn, Math.PI * 2 - turn) * tableRadius - c.spare * 2 };
      }).sort((x, y) => x.cost - y.cost);
      for (const first of list) {
        const second = list.find((c) => {
          const d = Math.hypot(c.at[0] - first.at[0], c.at[1] - first.at[1]);
          return d > room * 2 && d < room * 2 + 0.75;
        });
        if (!second) continue;
        far += first.cost / angles.length;
        return [first.at, second.at];
      }
      return null;
    });
    // Near to whoever throws is worth more than large.
    const score = size * 9 - far;
    if (score <= most || !at.every((x) => x !== null)) continue;
    most = score;
    best = { size, at };
  }
  if (best) return best;
  // No room anywhere that can be seen: in front of the own place.
  const size = SIZES.at(-1)!;
  const r = tableRadius - roomOf(size) - 0.1;
  const on = (a: number): Pt => [Math.cos(a) * r, Math.sin(a) * r];
  return { size, at: angles.map((a) => [on(a - 0.07), on(a + 0.07)] as const) };
}

/** A throw from the seat's place along the felt, around the board. */
export function throwOf(
  seat: Seat, faces: Throw['faces'], angle: number, places: DicePlaces, frame: Pt[], tableRadius: number, viewer: number, seed: number,
): Throw {
  const { size } = places;
  let to = places.at[seat]!;
  const middle: Pt = [(to[0][0] + to[1][0]) / 2, (to[0][1] + to[1][1]) / 2];
  const goal = Math.atan2(middle[1], middle[0]);
  let turn = goal - angle;
  turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
  // Lands beside its own place already? Then it needs a run-up.
  const least = 3.4 / tableRadius;
  const start = Math.abs(turn) < least ? goal - (Math.sign(turn) || 1) * least : angle;
  const along = goal - start - Math.round((goal - start) / (Math.PI * 2)) * Math.PI * 2;
  const on = (a: number, share: number): Pt => {
    const near = reachOf(frame, a) + roomOf(size) * 1.3;
    const r = Math.max(near, near + (tableRadius - 0.35 - near) * share);
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const steps = Math.max(1, Math.ceil(Math.abs(along) / 0.16));
  const via = (share: number) => Array.from({ length: steps - 1 }, (_, i) => on(start + (along * (i + 1)) / steps, share));
  // The first one goes further, so that the second does not run into it.
  const reach = (p: Pt) => {
    const a = Math.atan2(p[1], p[0]) - start;
    return (a - Math.round(a / (Math.PI * 2)) * Math.PI * 2) * (Math.sign(along) || 1);
  };
  if (reach(to[0]) < reach(to[1])) to = [to[1], to[0]];
  return { seat, faces, from: on(start, 0.9), to, via: [via(0.85), via(0.2)], viewer, seed, size };
}
