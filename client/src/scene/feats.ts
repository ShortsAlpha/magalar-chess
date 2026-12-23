import { Color } from 'three';
import type { CellId, GameEvent, Seat } from '@shared';
import type { Actor } from './actors';
import type { Stage } from './director';
import { Mark, Sprite } from './fx';
import { paintOf } from './palette';
import { FIRST_CONTACT, ROLL_MS } from './roll';
import { ease } from './timeline';
import type { Track } from './timeline';

/*
 * What only Zar, Esir and Barut have. Each function puts its clips on the track and returns when the next event may start.
 */

const PALE = new Color('#FFF0CF');
const GOLD = new Color('#FFD071');
const FIRE = new Color('#FFB347');
const EMBER = new Color('#FF5A14');
const SOOT = new Color('#2A2320');
const SMOKE = new Color('#8A8078');

/** The dice leave the hand, tumble over the felt and lie there with the right faces up. */
export function rollDice(s: Stage, track: Track, at: number, { seat, faces }: Extract<GameEvent, { e: 'dice' }>, seed: number): number {
  const dur = s.calm ? 160 : ROLL_MS;
  track.cue(at, () => s.dice.start(seat, faces, seed));
  track.add(at, dur, (k) => {
    if (!s.calm) return s.dice.at(k);
    s.dice.at(1);
    s.dice.fade(Math.max(0.01, ease.out(k)));
  });
  track.cue(at + (s.calm ? 0 : dur * FIRST_CONTACT), () => s.beat('dice', undefined, 0.8));
  const end = at + dur;
  if (faces[0] === faces[1] && !s.calm) {
    track.cue(end - 60, () => {
      for (const die of [0, 1] as const) {
        const p = s.dice.spot(die);
        s.flash(p.x, p.y + 0.2, p.z, 1.25, EMBER, 380);
        s.particles.burst(p.x, p.y + 0.4, p.z, {
          kind: Sprite.Spark, count: 10, color: PALE, to: GOLD, life: 0.9, size: 0.18, grow: -0.3, speed: 1.7, up: 2.2, gravity: 3, drag: 1.4, glow: 1, spread: 0.35,
        });
      }
    });
  }
  return end - (s.calm ? 60 : 220);
}

/** The seat before has moved: its dice are picked up before anybody throws again. */
export function clearDice(s: Stage, track: Track, at: number): number {
  return s.dice.faces ? track.add(at, s.calm ? 60 : 150, (k) => s.dice.fade(1 - ease.in(k))) : at;
}

/** The captured piece is not broken: it flies to the place of its captor. */
export function takePrisoner(s: Stage, track: Track, a: Actor, at: number, seat: Seat, gone: () => void): void {
  let [x0, z0] = [a.x, a.z];
  const [x1, z1] = s.faces.at[seat] ?? [0, 0];
  const l = Math.hypot(x1 - x0, z1 - z0) || 1;
  track.cue(at, () => { [x0, z0] = [a.x, a.z]; });
  const dur = s.calm ? 150 : Math.min(760, 420 + l * 26);
  a.cell = -1;
  track.add(at, dur, (k) => {
    if (s.calm) a.sx = a.sy = Math.max(0.01, 1 - k);
    else {
      const e = ease.inOut(k);
      a.x = x0 + (x1 - x0) * e;
      a.z = z0 + (z1 - z0) * e;
      a.y = (2.1 + l * 0.12) * 4 * k * (1 - k) + 0.3 * k;
      a.axisX = (z1 - z0) / l;
      a.axisZ = -(x1 - x0) / l;
      a.tilt = k * Math.PI * 2;
      a.sx = a.sy = 1 - 0.55 * ease.in(k);
    }
    if (k < 1) return;
    gone();
    if (s.calm) return;
    const { light } = paintOf(seat);
    s.flash(x1, 0.4, z1, 1.6, light, 320);
    s.particles.burst(x1, 0.4, z1, {
      kind: Sprite.Glow, count: 12, color: PALE, to: light, life: 0.5, size: 0.1, grow: -0.4, speed: 1.6, up: 1.4, gravity: 2, drag: 1.6, glow: 0.8, spread: 0.3,
    });
  }, a);
}

/** A prisoner comes back: from above onto its cell, in the colour of its new owner. */
export function dropPiece(s: Stage, track: Track, a: Actor, cell: CellId, at: number): number {
  a.visible = false;
  const dur = s.calm ? 170 : 430;
  const { light } = paintOf(a.owner);
  track.add(at, dur, (k) => {
    a.visible = true;
    if (s.calm) a.sx = a.sy = Math.max(0.01, k);
    else {
      a.y = 5.2 * (1 - k * k);
      a.sy = 1 + 0.14 * k;
      a.sx = (1 / Math.sqrt(a.sy)) * Math.min(1, 0.3 + k * 2.4);
    }
    if (k < 1) return;
    a.y = 0;
    a.sx = a.sy = 1;
    s.beat('drop', cell, 0.9);
    s.stamp(Mark.Shock, cell, 1.6, light, 460, 0.9);
    if (s.calm) return;
    s.board.hit(cell, 3.4);
    s.board.wave(cell, 1.6, 2.4);
    s.flash(a.x, 0.4, a.z, 2, light, 300);
    s.particles.burst(a.x, 0.05, a.z, {
      kind: Sprite.Smoke, count: 9, color: SMOKE, life: 0.6, size: 0.18, grow: 1.6, speed: 2, up: 0.4, drag: 4, alpha: 0.45, spread: 0.3,
    });
  }, a);
  if (!s.calm) {
    track.add(at + dur, 190, (k) => {
      const dent = 0.3 * Math.sin(k * Math.PI) * (1 - k * 0.5);
      a.sy = 1 - dent;
      a.sx = 1 + dent * 0.5;
    }, a);
  }
  return at + dur + (s.calm ? 20 : 70);
}

/** Powder under a capture: smaller and quicker than a bomb. `victims` go with `shatter`, which gets the way they fly. */
export function blast(
  s: Stage, track: Track, at: number, cell: CellId, cells: readonly CellId[], victims: readonly Actor[], shatter: (a: Actor, at: number, power: number, dx: number, dz: number) => void,
): number {
  const x = s.board.x[cell] ?? 0;
  const z = s.board.z[cell] ?? 0;
  track.cue(at, () => {
    s.beat('explode', cell, 0.75);
    s.stamp(Mark.Scorch, cell, 0.95, SOOT, 2600, 0.9);
    s.stamp(Mark.Shock, cell, 2.1, FIRE, 380, 0.95);
    if (s.calm) return;
    s.flash(x, 0.5, z, 4.2, FIRE, 260);
    s.flash(x, 0.5, z, 2, PALE, 170);
    s.rig.shake(0.55);
    s.board.wave(cell, 4, 3.4);
    for (const c of cells) if (c !== cell) s.board.hit(c, 1.6);
    s.particles.burst(x, 0.35, z, {
      kind: Sprite.Glow, count: 12, color: PALE, to: EMBER, life: 0.34, size: 0.5, grow: 0.8, speed: 3.2, up: 1.7, drag: 4.5, glow: 0.9, alpha: 0.9, spread: 0.3,
    });
    s.particles.burst(x, 0.35, z, {
      kind: Sprite.Smoke, count: 12, color: SMOKE, to: SOOT, life: 0.85, size: 0.42, grow: 1.5, speed: 1.9, up: 1.7, drag: 2.8, alpha: 0.6, spread: 0.45,
    });
    s.particles.burst(x, 0.3, z, {
      kind: Sprite.Glow, count: 22, color: FIRE, to: EMBER, life: 0.7, size: 0.075, grow: -0.5, speed: 2.4, up: 2.3, gravity: 4, drag: 1.4, glow: 1, spread: 0.3,
    });
  });
  for (const a of victims) {
    const dx = (s.board.x[a.cell] ?? x) - x;
    const dz = (s.board.z[a.cell] ?? z) - z;
    const l = Math.hypot(dx, dz) || 1;
    shatter(a, at + Math.min(60, l * 40), 0.9, (dx / l) * 2.8, (dz / l) * 2.8);
  }
  return at + (s.calm ? 50 : 260);
}
