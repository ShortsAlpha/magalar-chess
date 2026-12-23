import { Color } from 'three';
import type { CellId, GameEvent, GameView, Owner, Piece, PieceType, Seat } from '@shared';
import { COOP } from '@shared';
import type { Actor } from './actors';
import type { BoardModel } from './board';
import type { CameraRig } from './camera';
import type { Dice } from './dice';
import type { Drinks } from './drinks';
import type { Faces } from './faces';
import { blast, clearDice, dropPiece, rollDice, takePrisoner } from './feats';
import { Mark, nearestCell, Sprite } from './fx';
import type { Chips, Particles } from './fx';
import { routeOf, Walk } from './route';
import { paintOf } from './palette';
import type { OkeyTile, Teapot } from './props';
import { seedOf } from './roll';
import { ease } from './timeline';
import type { Track } from './timeline';
import type { Beat } from './types';

export interface BombActor { id: number; cell: CellId; y: number; scale: number }

/** A check as the table shows it. After mate it stays (`fallen`) until the king is down. */
export interface ShownCheck { seat: Seat; by: readonly number[]; until: number | null; fallen: CellId | null }

/** The parts of the scene that events act on. */
export interface Stage {
  board: BoardModel;
  actors: Map<number, Actor>;
  /** Pieces that are out of the game but still falling. */
  loose: Set<Actor>;
  bombs: Map<number, BombActor>;
  checks: ShownCheck[];
  chips: Chips;
  particles: Particles;
  tea: Drinks;
  faces: Faces;
  dice: Dice;
  pot: Teapot;
  tile: OkeyTile;
  rig: CameraRig;
  arrows: { from: CellId; to: CellId; color: Color; k: number; alpha: number }[];
  /** Reduced motion. */
  calm: boolean;
  realtime: boolean;
  mySeat: Seat | null;
  /** Speed of chips and particles, for slow motion. */
  pace: number;
  /** 0..1, the room darkens while a wave arrives. */
  omen: number;
  hillOwner: Owner | null;
  lastMove: { from: CellId; to: CellId; owner: Owner } | null;
  /** A mark on the board that fades by itself. */
  stamp(kind: number, cell: CellId, reach: number, color: Color, life: number, alpha?: number): void;
  flash(x: number, y: number, z: number, size: number, color: Color, life: number): void;
  beat(e: Beat['e'], cell: CellId | undefined, strength: number): void;
  /** The player's own king was just attacked. */
  alarm(): void;
  /** Puts a new piece on the table. */
  adopt(p: Piece, cell: CellId): Actor;
}

const DUST = new Color('#9C8161');
const SMOKE = new Color('#5C5148');
const SOOT = new Color('#1C1512');
const FIRE = new Color('#FFB347');
const EMBER = new Color('#FF5A14');
const GOLD = new Color('#FFD071');
const ICE = new Color('#BFEBFF');
const RED = new Color('#FF3B2E');
const PALE = new Color('#FFF0CF');
const STEAM = new Color('#E9E0D0');
const ROCK = new Color('#A7A49C');
/** Stands for the middle of the board, where on most shapes no cell has its centre. */
const CENTRE = -1;
/** Tilt of a king that lies on its side. */
const FLAT = 1.5;

/** Captured pieces burst this long before the attacker touches the ground, so the two never overlap. */
const CONTACT_MS = 45;

const WEIGHT: Record<PieceType, number> = { P: 0.45, N: 0.7, B: 0.7, R: 0.95, Q: 1, K: 1.15 };

interface HopOptions {
  /** Along the cells it passes instead of straight through the air. */
  slide?: boolean;
  height?: number;
  dur?: number;
  pre?: number;
  beat?: Beat['e'] | null;
}

/** Turns one batch of events into clips on a track. Positions in events win over what is on the table. */
export function compile(track: Track, s: Stage): void {
  new Script(track, s).run();
}

class Script {
  /** When the next event may start. */
  private c = 0;
  private readonly freeAt = new Map<number, number>();
  /** When a piece arrives, so that captures happen on contact whatever the order of the events. */
  private readonly impact = new Map<number, number>();
  private readonly origin = new Map<number, CellId>();
  /** Effects that wait for a later move of the piece that causes them. */
  private readonly waiting = new Map<number, GameEvent[]>();
  private readonly done = new Set<GameEvent>();
  private readonly track: Track;
  private readonly s: Stage;
  private readonly view: GameView;
  private horde = false;
  /** Where the last king fell; stone spreads from there. */
  private kingAt: CellId | null = null;

  constructor(track: Track, s: Stage) {
    this.track = track;
    this.s = s;
    this.view = track.view;
  }

  /** Takes checks off the table that the final view no longer has. */
  private lift(at: number): void {
    const { s, view } = this;
    const { events } = this.track;
    this.track.cue(at, () => {
      s.checks = s.checks.filter((c) => c.fallen !== null || (view.checks ?? []).some((x) => x.seat === c.seat)
        || events.some((e) => e.e === 'mate' && e.seat === c.seat));
    });
  }

  run(): void {
    this.track.events.forEach((e, i) => {
      if (!this.done.has(e)) this.play(e, i);
    });
    for (const list of this.waiting.values()) for (const e of list) this.effect(e, this.c);
    this.lift(this.c);
    this.track.seal();
  }

  // ---- helpers ----

  private actor(id: number): Actor | undefined {
    return this.s.actors.get(id);
  }

  /** `CENTRE` and unknown cells give the middle of the board. */
  private x(c: CellId): number { return this.s.board.x[c] ?? 0; }
  private z(c: CellId): number { return this.s.board.z[c] ?? 0; }
  private ready(a: Actor): number { return Math.max(this.c, this.freeAt.get(a.id) ?? 0); }

  /** Does a later event make `by` arrive at `cell`? Then the effect belongs to that arrival. */
  private arrivesLater(by: number, cell: CellId | null, from: number): boolean {
    return this.track.events.some((e, i) => i > from && (
      (e.e === 'move' && e.piece === by && (cell === null || e.to === cell))
      || (e.e === 'bounce' && e.piece === by && (cell === null || e.at === cell))));
  }

  private bouncerAt(cell: CellId, from: number): number | null {
    const e = this.track.events.find((x, i) => i > from && x.e === 'bounce' && x.at === cell);
    return e?.e === 'bounce' ? e.piece : null;
  }

  private defer(by: number, e: GameEvent): void {
    const list = this.waiting.get(by);
    if (list) list.push(e);
    else this.waiting.set(by, [e]);
  }

  private release(by: number, at: number): void {
    const list = this.waiting.get(by);
    if (!list) return;
    this.waiting.delete(by);
    for (const e of list) this.c = Math.max(this.c, this.effect(e, at));
  }

  private dust(x: number, z: number, amount: number, color = DUST): void {
    this.s.particles.burst(x, 0.05, z, {
      kind: Sprite.Smoke, count: 4 + amount * 5, color, life: 0.55, size: 0.12 + amount * 0.055, grow: 1.6, speed: 1.2 + amount * 0.8,
      up: 0.35, drag: 4, alpha: 0.42, spread: 0.3,
    });
  }

  private sparks(x: number, y: number, z: number, count: number, to = GOLD, speed = 2.4): void {
    this.s.particles.burst(x, y, z, {
      kind: Sprite.Spark, count, color: PALE, to, life: 0.85, size: 0.18, grow: -0.3, speed, up: speed * 1.05, gravity: 3.4, drag: 1.4,
      glow: 1, spread: 0.35,
    });
  }

  private embers(x: number, y: number, z: number, count: number): void {
    this.s.particles.burst(x, y, z, {
      kind: Sprite.Glow, count, color: FIRE, to: EMBER, life: 0.9, size: 0.08, grow: -0.5, speed: 2.2, up: 2.6, gravity: 3.5, drag: 1.4,
      glow: 1, spread: 0.3,
    });
  }

  // ---- movement ----

  /** One hop with wind-up, arc and squash. Returns the moment of impact. */
  private hop(a: Actor, from: CellId, to: CellId, at: number, opts: HopOptions = {}): number {
    const { s, track } = this;
    const x1 = this.x(to); const z1 = this.z(to);
    const walk = new Walk(opts.slide ? routeOf(s.board, a.type, from, to) : [[this.x(from), this.z(from)], [x1, z1]]);
    const dist = walk.length;
    const weight = WEIGHT[a.type] * (a.maxHp > 1 ? 1.9 : 1);
    const beat = opts.beat === undefined ? 'move' : opts.beat;
    a.cell = to;
    if (s.calm) {
      const end = track.add(at, 170, (k) => {
        walk.at(ease.inOut(k));
        a.x = walk.x; a.z = walk.z; a.y = 0;
        if (k === 1 && beat) s.beat(beat, to, weight);
      }, a);
      this.freeAt.set(a.id, end);
      this.impact.set(a.id, end);
      return end;
    }
    const pre = opts.pre ?? 80;
    const dur = opts.dur ?? Math.min(560, 270 + dist * 38);
    const height = opts.height ?? 0.5 + dist * 0.09;
    track.add(at, pre, (k) => {
      a.x = this.x(from); a.z = this.z(from);
      a.sy = 1 - 0.17 * ease.out(k); a.sx = 1 + 0.09 * ease.out(k);
      if (k === 1) s.board.hit(from, 0.4 + weight * 0.5);
    }, a);
    const lean = Math.min(0.3, 0.08 + dist * 0.03);
    track.add(at + pre, dur, (k) => {
      walk.at(k * 0.45 + ease.inOut(k) * 0.55);
      a.x = walk.x; a.z = walk.z;
      // Falls faster than it rises: that is where the weight comes from.
      a.y = height * (k < 0.56 ? ease.out(k / 0.56) : 1 - ((k - 0.56) / 0.44) ** 2.3);
      a.sy = 0.84 + 0.16 * Math.min(1, k * 6) + 0.1 * Math.sin(k * Math.PI);
      a.sx = 1 / Math.sqrt(a.sy);
      a.axisX = walk.dz; a.axisZ = -walk.dx;
      a.tilt = lean * Math.sin(k * Math.PI * 2) * (1 - k * 0.4);
      if (k < 1) return;
      a.tilt = a.y = 0;
      s.board.hit(to, 1 + weight * 1.3);
      this.dust(x1, z1, weight);
      if (weight > 1.5) s.rig.shake(0.5);
      if (beat) s.beat(beat, to, weight);
    }, a);
    const end = at + pre + dur;
    this.squash(a, end, 0.22 + 0.1 * Math.min(1.2, weight));
    this.freeAt.set(a.id, end + 60);
    this.impact.set(a.id, end);
    return end;
  }

  private squash(a: Actor, at: number, depth: number): void {
    this.track.add(at, 300, (k) => {
      const w = depth * Math.exp(-4.6 * k) * Math.cos(k * 13) * (1 - k);
      a.sy = 1 - w;
      a.sx = 1 + w * 0.55;
      a.y = 0;
    }, a);
  }

  // ---- destruction ----

  private drop(a: Actor): void {
    if (this.s.actors.get(a.id) === a) this.s.actors.delete(a.id);
    this.s.loose.delete(a);
  }

  /** Takes the piece off the table as a burst of splinters. */
  private shatter(a: Actor, at: number, power: number, dx = 0, dz = 0): void {
    a.cell = -1;
    this.track.add(at, 0, () => {
      this.burst(a, power, dx, dz);
      this.drop(a);
    }, a);
  }

  private burst(a: Actor, power: number, dx: number, dz: number): void {
    const { s } = this;
    const w = WEIGHT[a.type] * (a.maxHp > 1 ? 1.8 : 1);
    const n = 16 + w * 26 * power;
    const stone = a.stone >= 1;
    const body = stone ? [ROCK.r * 0.6, ROCK.g * 0.6, ROCK.b * 0.6] : a.body;
    const ember = stone ? 0 : a.accent[3]!;
    s.chips.burst(a.x, a.y + 0.05, a.z, a.height * 0.8, n, body, ember * 0.35, 2.3 + power * 1.3, dx, dz, 0.075 + w * 0.025);
    s.chips.burst(a.x, a.y + a.height * 0.6, a.z, 0.3, n * 0.3, stone ? body : a.accent, ember, 2.6 + power * 1.3, dx, dz, 0.06);
    s.particles.burst(a.x, a.y + 0.3, a.z, {
      kind: Sprite.Smoke, count: 9 * power, color: stone ? ROCK : DUST, life: 0.8, size: 0.26, grow: 1.5, speed: 1.8, up: 0.9, drag: 3.5,
      alpha: 0.42, spread: 0.3,
    });
    if (ember) this.embers(a.x, a.y + 0.4, a.z, 14 * power);
    else if (!stone) this.sparks(a.x, a.y + 0.5, a.z, 5 * power, GOLD, 3.2);
  }

  /** Mate: the king sways, keels over where it stands in slow motion, and breaks on the wood. */
  private topple(a: Actor, cell: CellId, at: number, dx: number, dz: number): number {
    const { s, track } = this;
    a.cell = -1;
    track.cue(at, () => {
      if (s.actors.get(a.id) === a) s.actors.delete(a.id);
      s.loose.add(a);
    });
    if (s.calm) {
      track.add(at, 420, (k) => { a.tilt = 0; a.sx = a.sy = 1 - 0.999 * ease.in(k); if (k === 1) this.drop(a); }, a);
      return at + 420;
    }
    const drama = !s.realtime;
    const sway = drama ? 420 : 240;
    const fall = drama ? 760 : 430;
    const lie = drama ? 380 : 160;
    const x0 = this.x(cell); const z0 = this.z(cell);
    const l = Math.hypot(dx, dz) || 1;
    const nx = dx / l; const nz = dz / l;
    const foot = 0.34 * a.scale;
    track.cue(at, () => {
      s.flash(x0, 0.9, z0, 2.4, RED, 300);
      s.rig.shake(drama ? 0.4 : 0.2);
      s.stamp(Mark.Shock, cell, 2.6, RED, 620, 1);
    });
    // Tips over the edge of its foot, so the foot stays on the board.
    const lean = (tilt: number) => {
      const c = Math.cos(tilt); const q = Math.sin(tilt);
      a.x = x0 + nx * foot * (1 - c); a.z = z0 + nz * foot * (1 - c);
      a.y = foot * Math.max(0, q);
      a.axisX = nz; a.axisZ = -nx; a.pivot = 0; a.tilt = tilt;
      a.sx = a.sy = 1;
    };
    track.add(at, sway, (k) => { lean(Math.max(0, Math.sin(k * Math.PI * 2.5)) * 0.16 * k); a.flash = 0.5 * (1 - k); }, a);
    const down = at + sway;
    track.add(down, fall, (k) => {
      lean(0.16 + (FLAT - 0.16) * k ** 2.6);
      if (drama) s.pace = k === 1 ? 1 : 0.5;
      if (k < 1) return;
      const head = nearestCell(s.board, x0 + nx * 1.4, z0 + nz * 1.4);
      s.board.hit(cell, 2.2);
      if (head >= 0) s.board.hit(head, 2.8);
      s.rig.shake(0.55);
      this.dust(x0 + nx * 1.3, z0 + nz * 1.3, 1.6);
      this.dust(x0 + nx * 0.6, z0 + nz * 0.6, 1);
      s.beat('mate', cell, 1);
    }, a);
    const rest = down + fall;
    track.add(rest, lie, (k) => { lean(FLAT - Math.abs(Math.sin(k * Math.PI * 2)) * 0.13 * (1 - k)); }, a);
    // Leaning in would push the near row off the screen just when its player wants to move.
    if (drama && (s.mySeat === null || this.view.turn !== s.mySeat)) {
      track.add(at, sway + fall + lie + 420, (k) => {
        const p = k < 0.18 ? ease.out(k / 0.18) : k > 0.76 ? 1 - ease.inOut((k - 0.76) / 0.24) : 1;
        s.rig.push(x0 + nx * 0.5, z0 + nz * 0.5, k === 1 ? 0 : p);
      });
    }
    track.add(rest + lie, 0, () => {
      a.x = x0 + nx * 0.9; a.z = z0 + nz * 0.9; a.y = 0;
      this.burst(a, 1.3, nx * 0.6, nz * 0.6);
      this.drop(a);
    }, a);
    return rest + lie;
  }

  // ---- effects that happen at an impact ----

  private effect(e: GameEvent, at: number): number {
    if (e.e === 'capture') return this.capture(e, at);
    if (e.e === 'hit') return this.hurt(e.piece, e.hp, at);
    if (e.e === 'shield') return this.shield(e.piece, e.on, at);
    return at;
  }

  private capture(e: Extract<GameEvent, { e: 'capture' }>, at: number): number {
    const { s, track } = this;
    const a = this.actor(e.piece);
    const strength = Math.min(1, 0.35 + e.points / 12);
    const ring = a ? paintOf(a.owner).light : PALE;
    track.cue(at, () => {
      s.beat('capture', e.cell, strength);
      if (!s.calm) s.stamp(Mark.Shock, e.cell, 1.1 + strength, ring, 380, 0.8);
    });
    if (!a) return at;
    a.cell = e.cell;
    let dx = 0;
    let dz = 0;
    const from = e.by === null ? undefined : this.origin.get(e.by);
    if (from !== undefined && from !== e.cell) {
      dx = this.x(e.cell) - this.x(from);
      dz = this.z(e.cell) - this.z(from);
      const l = Math.hypot(dx, dz) || 1;
      dx = (dx / l) * 2.2;
      dz = (dz / l) * 2.2;
    }
    const next = track.events[track.events.indexOf(e) + 1];
    if (next?.e === 'prisoner') takePrisoner(s, track, a, at, next.seat, () => this.drop(a));
    else this.shatter(a, at, 1, dx, dz);
    return at + 40;
  }

  private hurt(id: number, hp: number, at: number): number {
    const { s, track } = this;
    const a = this.actor(id);
    if (!a) return at;
    track.cue(at, () => {
      a.hp = hp;
      s.beat('hit', a.cell < 0 ? undefined : a.cell, 0.8);
      s.chips.burst(a.x, 0.6, a.z, 0.9, 26, a.body, 0.6, 3.4);
      if (!s.calm) this.embers(a.x, 0.9, a.z, 22);
      s.rig.shake(0.35);
    });
    track.add(at, 420, (k) => {
      a.flash = 0.8 * (1 - k) ** 2;
      a.axisX = 1; a.axisZ = 0.4;
      a.tilt = s.calm ? 0 : Math.sin(k * 22) * 0.12 * (1 - k);
    }, a);
    return at + 120;
  }

  private shield(id: number, on: boolean, at: number): number {
    const { s, track } = this;
    const a = this.actor(id);
    if (!a) return at;
    const { cell } = a;
    if (on) {
      track.cue(at, () => {
        s.beat('shield', cell, 0.6);
        s.stamp(Mark.Shock, cell, 1.3, GOLD, 420, 0.7);
      });
      track.add(at, 460, (k) => {
        a.shield = k === 1 ? 1 : Math.max(0, ease.outBack(k));
        a.shieldFlash = (1 - k) * 0.8;
      }, a);
      return at + 260;
    }
    track.cue(at, () => {
      s.beat('shield', cell, 0.9);
      this.sparks(a.x, 0.7, a.z, 22, GOLD, 3.6);
      s.stamp(Mark.Shock, cell, 1.7, GOLD, 380, 1);
    });
    track.add(at, 340, (k) => {
      a.shield = 1 - k;
      a.shieldFlash = Math.sin(Math.min(1, k * 1.6) * Math.PI);
    }, a);
    return at + 80;
  }

  // ---- events ----

  private play(e: GameEvent, i: number): void {
    const { s, track } = this;
    switch (e.e) {
      case 'move': return this.move(e.piece, e.from, e.to, e.how);
      case 'castle': return this.castle(e);
      case 'launch': return this.launch(e);
      case 'land': return this.land(e.piece, e.cell);
      case 'capture': case 'hit': {
        const cell = e.e === 'capture' ? e.cell : this.actor(e.piece)?.cell ?? null;
        const at = e.by === null ? undefined : this.impact.get(e.by);
        if (e.by !== null && at === undefined && this.arrivesLater(e.by, cell, i)) return this.defer(e.by, e);
        const early = at !== undefined && !s.calm && !s.realtime ? CONTACT_MS : 0;
        this.c = Math.max(this.c, this.effect(e, (at ?? this.c) - early));
        return;
      }
      case 'shield': {
        const target = this.actor(e.piece);
        const bouncer = !e.on && target ? this.bouncerAt(target.cell, i) : null;
        if (bouncer !== null) return this.defer(bouncer, e);
        this.c = Math.max(this.c, this.effect(e, this.c));
        return;
      }
      case 'bounce': return this.bounce(e.piece, e.at, e.back);
      case 'reveal': return this.reveal(e, i);
      case 'clash': return this.clash(e.cell, e.pieces, this.c);
      case 'promote': return this.promote(e.piece, e.to);
      case 'check': return this.check(e);
      case 'mate': return this.mate(e.seat, e.king);
      case 'eliminate':
        this.giveUp(e.seat);
        track.cue(this.c, () => s.beat('eliminate', undefined, 1));
        track.add(this.c, 900, (k) => { s.tea.closed[e.seat] = ease.inOut(k); });
        return;
      case 'petrify': return this.petrify(e.pieces);
      case 'breaking': return this.rumble();
      case 'crack': return this.crack(e.cells);
      case 'collapse': return this.collapse(e.cells, e.pieces);
      case 'tile': return this.tile(e.seat, e.tile, e.cells);
      case 'freeze': case 'thaw': return this.frost(e.piece, e.e === 'freeze');
      case 'teleport': return this.teleport(e.piece, e.from, e.to);
      case 'swap': return this.swap(e.a, e.b);
      case 'convert': return this.convert(e.piece, e.to);
      case 'bomb': return this.bomb(e.bomb.id, e.bomb.cell);
      case 'explode': {
        if (this.view.config.mode !== 'barut') return this.explode(e.cell, e.pieces);
        const victims = e.pieces.flatMap((id) => this.actor(id) ?? []);
        this.c = blast(s, track, this.c, e.cell, e.cells, victims, (a, at, power, dx, dz) => this.shatter(a, at, power, dx, dz));
        return;
      }
      case 'dice':
        this.c = rollDice(s, track, this.c, e, seedOf(this.view.round, e.seat));
        return;
      case 'prisoner':
        track.cue(this.c, () => s.beat('prisoner', undefined, 0.6));
        return;
      case 'drop': {
        const p = this.view.pieces.find((x) => x.id === e.piece);
        if (!p) return;
        const a = s.adopt(p, e.cell);
        track.cue(this.c, () => { s.lastMove = { from: e.cell, to: e.cell, owner: e.seat }; });
        this.c = dropPiece(s, track, a, e.cell, this.c);
        this.impact.set(e.piece, this.c);
        return;
      }
      case 'spawn': return this.spawn(e.pieces, i);
      case 'wave':
        track.cue(this.c, () => s.beat('wave', undefined, 1));
        track.add(this.c, s.calm ? 200 : 900, (k) => { s.omen = Math.sin(k * Math.PI); });
        this.c += s.calm ? 60 : 380;
        return;
      case 'pot': return this.pot(e.hp, e.by);
      case 'hill':
        track.cue(this.c, () => {
          s.hillOwner = e.seat;
          s.beat('hill', undefined, 0.2);
          if (e.seat === null || s.calm) return;
          s.stamp(Mark.Shock, CENTRE, 2.1, paintOf(e.seat).light, 620, 0.45);
        });
        return;
      case 'draw':
        track.cue(this.c, () => {
          s.beat('draw', undefined, 0.3);
          if (e.seat < s.tea.count) this.sparks(s.tea.x[e.seat]!, s.tea.height(e.seat) + 0.3, s.tea.z[e.seat]!, 7, GOLD, 0.9);
        });
        return;
      case 'phase':
        this.horde = e.phase === 'horde';
        track.cue(this.c, () => s.beat('phase', undefined, 0.4));
        return;
      case 'turn': case 'round': case 'pass': case 'auto':
        if (e.e === 'turn') this.c = clearDice(s, track, this.c);
        track.cue(this.c, () => s.beat(e.e, undefined, 0.4));
        return;
      case 'end': return this.finale(e.result.winners);
      default: {
        // An event this client does not know: the final view still wins.
        const unknown: never = e;
        void unknown;
      }
    }
  }

  private move(id: number, from: CellId, to: CellId, how: 'slide' | 'hop'): void {
    const a = this.actor(id);
    if (!a) return;
    const at = this.ready(a);
    const { owner } = a;
    this.origin.set(id, from);
    this.track.cue(at, () => { this.s.lastMove = { from, to, owner }; });
    const dist = Math.hypot(this.x(to) - this.x(from), this.z(to) - this.z(from));
    const hit = this.hop(a, from, to, at, how === 'hop' ? { height: 1.35 + dist * 0.08 } : { slide: true });
    // The horde comes as a swarm, players one after the other.
    const swarm = this.horde || owner === -2;
    this.c = Math.max(this.c, swarm ? at + (this.s.calm ? 40 : 95) : hit + 40);
    this.lift(hit);
    this.release(id, hit - (this.s.calm ? 0 : CONTACT_MS));
  }

  /** King and rook in one move: the king steps aside, the rook jumps over it. */
  private castle(e: Extract<GameEvent, { e: 'castle' }>): void {
    const { s, track } = this;
    const king = this.actor(e.king);
    const rook = this.actor(e.rook);
    const { startAt, arriveAt } = e;
    if (startAt !== null && arriveAt !== null) {
      for (const [a, from, to, castle] of [[king, e.from, e.to, 'king'], [rook, e.rookFrom, e.rookTo, 'rook']] as const) {
        if (!a) continue;
        a.cell = -1;
        a.origin = from;
        a.flight = { from, to, startAt, arriveAt, castle };
        track.cue(this.c, () => {
          s.board.hit(from, 1);
          this.dust(this.x(from), this.z(from), 0.5);
        });
      }
      track.cue(this.c, () => s.beat('castle', e.to, 1));
      return;
    }
    const at = Math.max(this.c, king ? this.ready(king) : 0, rook ? this.ready(rook) : 0);
    track.cue(at, () => { s.lastMove = { from: e.from, to: e.to, owner: e.seat }; });
    let hit = at;
    if (king) {
      this.origin.set(e.king, e.from);
      hit = this.hop(king, e.from, e.to, at, { height: 0.32, dur: 440, beat: null });
    }
    if (rook) {
      this.origin.set(e.rook, e.rookFrom);
      hit = Math.max(hit, this.hop(rook, e.rookFrom, e.rookTo, at + (s.calm ? 0 : 150), { height: 2.35, dur: 520, beat: null }));
    }
    track.cue(hit, () => s.beat('castle', e.to, 1));
    this.c = Math.max(this.c, hit + 40);
    this.lift(hit);
  }

  /** The rim is about to break up: the table growls and dust runs out of the joints. */
  private rumble(): void {
    const { s, track } = this;
    const { cells } = s.board.board;
    const outer = Math.max(...cells.filter((c) => s.board.present[c.id]).map((c) => c.ring));
    const rim = cells.filter((c) => c.ring === outer && s.board.present[c.id]);
    track.cue(this.c, () => {
      s.beat('breaking', undefined, 0.9);
      if (!s.calm) s.rig.shake(0.5);
      rim.forEach((c, i) => {
        if (!s.calm) s.board.hit(c.id, 0.9);
        if (i % 3 === 0) this.dust(this.x(c.id), this.z(c.id), 0.7);
      });
    });
    track.cue(this.c + 420, () => { if (!s.calm) s.rig.shake(0.35); });
  }

  private launch(e: Extract<GameEvent, { e: 'launch' }>): void {
    const { s, track } = this;
    const a = this.actor(e.piece);
    if (!a) return;
    a.cell = -1;
    a.origin = e.from;
    a.flight = { from: e.from, to: e.to, startAt: e.startAt, arriveAt: e.arriveAt };
    track.cue(this.c, () => {
      s.beat('launch', e.from, WEIGHT[a.type]);
      s.board.hit(e.from, 1);
      this.dust(this.x(e.from), this.z(e.from), 0.5);
    });
  }

  private land(id: number, cell: CellId): void {
    const { s, track } = this;
    const a = this.actor(id);
    if (!a) return;
    const x0 = a.x; const y0 = a.y; const z0 = a.z;
    const x1 = this.x(cell); const z1 = this.z(cell);
    if (a.origin >= 0) this.origin.set(id, a.origin);
    a.flight = null;
    a.cell = cell;
    const at = this.c;
    // Our clock may be a little behind the server: cover what is left quickly.
    const rest = Math.hypot(x1 - x0, y0, z1 - z0) > 0.05 ? 80 : 0;
    const w = WEIGHT[a.type];
    track.add(at, rest, (k) => {
      a.x = x0 + (x1 - x0) * k; a.z = z0 + (z1 - z0) * k; a.y = y0 * (1 - k * k);
      a.tilt = 0;
      if (k < 1) return;
      s.board.hit(cell, 1 + w * 1.3);
      s.beat('land', cell, w);
      this.dust(x1, z1, w);
    }, a);
    if (!s.calm) this.squash(a, at + rest, 0.3);
    this.impact.set(id, at + rest);
    this.freeAt.set(id, at + rest);
    this.release(id, at + rest);
  }

  private bounce(id: number, target: CellId, back: CellId): void {
    const a = this.actor(id);
    if (!a) return;
    const { s, track } = this;
    const there = a.cell === target && this.impact.has(id);
    this.origin.set(id, back);
    const hit = there ? this.impact.get(id)! : this.hop(a, back, target, this.ready(a), { height: 0.9 });
    track.cue(hit, () => {
      s.beat('bounce', target, 0.8);
      s.flash(this.x(target), 0.8, this.z(target), 1.8, GOLD, 220);
    });
    this.release(id, hit);
    this.c = Math.max(this.c, this.hop(a, target, back, hit + 30, { height: 1.5, dur: 480, pre: 20, beat: null }));
  }

  private check(e: Extract<GameEvent, { e: 'check' }>): void {
    const { s, track } = this;
    const { seat } = e;
    const king = this.view.pieces.find((p) => p.owner === seat && p.type === 'K');
    const a = king && this.actor(king.id);
    const mine = seat === s.mySeat;
    track.cue(this.c, () => {
      s.beat('check', a && a.cell >= 0 ? a.cell : undefined, mine ? 1 : 0.6);
      // A newer view may have moved the deadline back already.
      const known = s.checks.find((c) => c.seat === seat && c.fallen === null)?.until ?? null;
      const until = e.until === null || known === null ? e.until : Math.max(e.until, known);
      s.checks = s.checks.filter((c) => c.seat !== seat || c.fallen !== null);
      s.checks.push({ seat, by: e.by, until, fallen: null });
      if (a && a.cell >= 0) s.stamp(Mark.Shock, a.cell, mine ? 3 : 1.7, RED, 620, 1);
      if (mine) s.alarm();
    });
    if (!a || s.calm) return;
    const start = this.ready(a);
    track.add(start, 520, (k) => {
      a.axisX = 0.3; a.axisZ = 1; a.pivot = 0;
      a.tilt = Math.sin(k * 24) * 0.11 * (1 - k);
    }, a);
    this.freeAt.set(a.id, start + 520);
  }

  /** A seat that resigns lays its king down; after mate or a fall it is gone already. */
  private giveUp(seat: Seat): void {
    if (this.view.pieces.some((p) => p.type === 'K' && p.owner === seat)) return;
    for (const a of this.s.actors.values()) {
      if (a.type !== 'K' || a.owner !== seat || a.cell < 0) continue;
      const { cell } = a;
      this.kingAt = cell;
      this.c = Math.max(this.c, this.topple(a, cell, this.ready(a), this.x(cell) * 0.2 + 0.3, this.z(cell) * 0.2 + 0.3));
      return;
    }
  }

  /** The king goes down where it stands while the lines of its attackers keep burning. */
  private mate(seat: Seat, id: number): void {
    const { s, track } = this;
    const a = this.actor(id);
    if (!a) return;
    const at = this.ready(a);
    const cell = a.cell >= 0 ? a.cell : nearestCell(s.board, a.x, a.z);
    const last = s.checks.find((c) => c.seat === seat);
    const said = track.events.findLast((x) => x.e === 'check' && x.seat === seat);
    const held: ShownCheck = { seat, by: said?.e === 'check' ? said.by : last?.by ?? [], until: null, fallen: cell };
    // Falls away from whoever gives mate.
    let dx = 0;
    let dz = 0;
    for (const x of held.by) {
      const from = this.actor(x);
      if (!from || from.cell < 0) continue;
      dx += this.x(cell) - this.x(from.cell);
      dz += this.z(cell) - this.z(from.cell);
    }
    if (Math.hypot(dx, dz) < 0.1) { dx = 0.8; dz = 0.6; }
    this.kingAt = cell;
    track.cue(at, () => {
      s.checks = s.checks.filter((c) => c.seat !== seat);
      s.checks.push(held);
    });
    const end = this.topple(a, cell, at, dx, dz);
    track.cue(end, () => { s.checks = s.checks.filter((c) => c !== held); });
    this.c = Math.max(this.c, end);
  }

  // ---- Gizli Hamle ----

  private reveal(e: Extract<GameEvent, { e: 'reveal' }>, index: number): void {
    const { s, track } = this;
    const { events } = track;
    const { calm } = s;
    const t0 = this.c;
    const show = calm ? 250 : 520;
    const lift = calm ? 60 : 420;
    const hang = calm ? 60 : 300;
    const dash = calm ? 200 : 620;
    const up = t0 + show;
    const go = up + lift + hang;
    const hit = go + dash;

    const clashes = events.filter((x) => x.e === 'clash');
    const crashed = new Map<number, CellId>();
    for (const c of clashes) {
      this.done.add(c);
      for (const p of c.pieces) crashed.set(p, c.cell);
    }
    track.cue(t0, () => {
      s.beat('reveal', undefined, 1);
      s.arrows.length = 0;
      for (const p of e.plans) s.arrows.push({ from: p.from, to: p.to, color: paintOf(p.seat).light, k: 0, alpha: 1 });
    });
    track.add(t0, show, (k) => { for (const a of s.arrows) a.k = ease.inOut(k); });
    track.add(go, dash * 0.6, (k) => {
      for (const a of s.arrows) a.alpha = 1 - k;
      if (k === 1) s.arrows.length = 0;
    });

    for (const plan of e.plans) {
      const a = this.actor(plan.piece);
      if (!a) continue;
      const move = events.find((x, i) => i > index && x.e === 'move' && x.piece === plan.piece && x.to === plan.to);
      if (move) this.done.add(move);
      const clash = crashed.get(plan.piece);
      const goal = clash ?? plan.to;
      const x0 = this.x(plan.from); const z0 = this.z(plan.from);
      const x1 = this.x(goal); const z1 = this.z(goal);
      const l = Math.hypot(x1 - x0, z1 - z0) || 1;
      // In a castling the rook goes over its king.
      const high = calm ? 0 : 1.15 + (plan.piece % 3) * 0.08 + (plan.castle === 'rook' ? 1.1 : plan.castle === 'king' ? -0.35 : 0);
      this.origin.set(plan.piece, plan.from);
      if (!calm) {
        track.add(up - 90, 90, (k) => { a.sy = 1 - 0.18 * k; a.sx = 1 + 0.1 * k; }, a);
        track.add(up, lift, (k) => {
          a.x = x0; a.z = z0;
          a.y = high * ease.outBack(k);
          a.sy = k === 1 ? 1 : 0.82 + 0.18 * Math.min(1, k * 4) + 0.12 * Math.sin(k * Math.PI);
          a.sx = 1 / Math.sqrt(a.sy);
        }, a);
        track.add(up + lift, hang, (k) => {
          a.y = high + Math.sin(k * Math.PI) * 0.07;
          a.axisX = (z1 - z0) / l; a.axisZ = -(x1 - x0) / l;
          a.tilt = -0.2 * ease.inOut(k);
        }, a);
      }
      // Clashing pieces meet shoulder to shoulder in the air above the cell.
      const floor = clash !== undefined && !calm ? 0.55 : 0;
      const stop = clash !== undefined ? 0.3 / l : 0;
      track.add(go, dash, (k) => {
        const t = k * k * (1.6 - 0.6 * k) * (1 - stop * k);
        a.x = x0 + (x1 - x0) * t; a.z = z0 + (z1 - z0) * t;
        a.y = calm ? 0 : high + 0.45 * Math.sin(k * Math.PI) + (floor - high) * k ** 4;
        a.tilt = calm || k === 1 ? 0 : 0.34 * Math.sin(k * Math.PI) - 0.2 * (1 - k);
      }, a);
      this.impact.set(plan.piece, hit);
      if (clash !== undefined) {
        a.cell = clash;
        continue;
      }
      const cell = plan.to;
      a.cell = cell;
      this.freeAt.set(plan.piece, hit + 60);
      if (!calm) this.squash(a, hit, 0.3);
      track.cue(hit, () => {
        s.board.hit(cell, 2);
        this.dust(this.x(cell), this.z(cell), 0.9);
        s.beat('move', cell, WEIGHT[a.type]);
      });
    }
    if (!calm) {
      track.add(hit - 40, 420, (k) => { s.pace = k === 1 ? 1 : 0.35 + 0.65 * k; });
      track.cue(hit, () => s.rig.shake(clashes.length ? 0.6 : 0.25));
    }
    this.c = hit;
    for (const c of clashes) this.clash(c.cell, c.pieces, hit);
    for (const plan of e.plans) this.release(plan.piece, hit);
    this.c = Math.max(this.c, hit + (calm ? 60 : 260));
  }

  private clash(cell: CellId, pieces: number[], at: number): void {
    const { s, track } = this;
    track.cue(at, () => {
      const x = this.x(cell);
      const z = this.z(cell);
      s.beat('clash', cell, 1);
      s.stamp(Mark.Shock, cell, 2.6, PALE, 560, 1);
      if (s.calm) return;
      s.flash(x, 0.8, z, 3.4, PALE, 320);
      s.board.wave(cell, 3, 2.4);
      s.particles.burst(x, 0.8, z, {
        kind: Sprite.Spark, count: 26, color: PALE, to: FIRE, life: 0.55, size: 0.3, grow: -0.4, speed: 6, up: 3, gravity: 6, drag: 1.6, glow: 1,
      });
    });
    for (const id of pieces) {
      const a = this.actor(id);
      if (!a) continue;
      const from = this.origin.get(id);
      const dx = from === undefined ? 0 : this.x(from) - this.x(cell);
      const dz = from === undefined ? 0 : this.z(from) - this.z(cell);
      const l = Math.hypot(dx, dz) || 1;
      this.shatter(a, at, 1.25, (dx / l) * 1.6, (dz / l) * 1.6);
    }
    this.c = Math.max(this.c, at + (s.calm ? 60 : 320));
  }

  // ---- changes of a piece ----

  private promote(id: number, to: PieceType): void {
    const { s, track } = this;
    const a = this.actor(id);
    if (!a) return;
    const at = this.ready(a);
    const half = s.calm ? 60 : 260;
    const { cell } = a;
    track.add(at, half, (k) => {
      if (!s.calm) {
        a.y = 0.7 * ease.out(k); a.spin = ease.in(k) * Math.PI * 2;
        a.sx = 1 - 0.75 * ease.in(k); a.sy = 1 + 0.35 * k;
      }
      if (k === 1) a.type = to;
    }, a);
    track.cue(at + half, () => {
      s.beat('promote', cell, 0.9);
      if (s.calm) return;
      s.flash(a.x, 1.1, a.z, 2.8, GOLD, 420);
      this.sparks(a.x, 0.9, a.z, 26);
    });
    if (!s.calm) {
      track.add(at + half, 380, (k) => {
        a.spin = k === 1 ? 0 : (ease.out(k) - 1) * Math.PI * 2;
        a.sx = 0.25 + 0.75 * ease.outBack(k); a.sy = 1.35 - 0.35 * ease.outBack(k);
        a.y = 0.7 * (1 - ease.bounce(k));
        if (k === 1) s.board.hit(cell, 2.2);
      }, a);
    }
    this.freeAt.set(id, at + half + (s.calm ? 0 : 380));
    this.c = Math.max(this.c, at + half + (s.calm ? 20 : 260));
  }

  private petrify(ids: number[]): void {
    const { s, track } = this;
    const list = ids.map((id) => this.actor(id)).filter((a) => a !== undefined && a.cell >= 0) as Actor[];
    if (!list.length) return;
    // Spreads from where the king stood; without one, from the piece nearest the rim.
    const heart = this.kingAt
      ?? list.reduce((m, a) => (Math.hypot(this.x(a.cell), this.z(a.cell)) > Math.hypot(this.x(m), this.z(m)) ? a.cell : m), list[0]!.cell);
    const at = this.c;
    track.cue(at, () => {
      s.beat('petrify', heart, 1);
      if (!s.calm) s.stamp(Mark.Shock, heart, 4.5, ROCK, 900, 0.8);
    });
    let end = at;
    for (const a of list) {
      const { cell } = a;
      const d = Math.hypot(this.x(cell) - this.x(heart), this.z(cell) - this.z(heart));
      const start = Math.max(at + (s.calm ? 0 : d * 95), this.freeAt.get(a.id) ?? 0);
      const dur = s.calm ? 200 : 520;
      track.add(start, dur, (k) => {
        a.stone = Math.max(0.001, k);
        a.axisX = 1; a.axisZ = 0;
        a.tilt = s.calm ? 0 : Math.sin(k * 40) * 0.035 * (1 - k);
        if (k < 1) return;
        a.tilt = 0;
        a.owner = -1;
        if (s.calm) return;
        s.board.hit(cell, 0.9);
        this.dust(a.x, a.z, 0.2, ROCK);
      }, a);
      this.freeAt.set(a.id, start + dur);
      end = Math.max(end, start + dur);
    }
    this.c = Math.max(this.c, end - 200);
  }

  private frost(id: number, on: boolean): void {
    const { s, track } = this;
    const a = this.actor(id);
    if (!a) return;
    const at = this.c;
    const { cell } = a;
    track.cue(at, () => {
      s.beat(on ? 'freeze' : 'thaw', cell, 0.6);
      if (s.calm) return;
      if (on) s.stamp(Mark.Shock, cell, 1.5, ICE, 480, 0.9);
      else s.chips.burst(a.x, 0.1, a.z, 0.4, 14, [0.5, 0.8, 0.95], 0, 2.2, 0, 0, 0.06);
      this.sparks(a.x, 0.5, a.z, 14, ICE, 1.3);
    });
    track.add(at, on ? 520 : 320, (k) => {
      a.frost = k === 1 ? (on ? 1 : 0) : on ? ease.outBack(k) : 1 - k;
    }, a);
    this.c = at + (on ? 320 : 120);
  }

  private teleport(id: number, from: CellId, to: CellId): void {
    const { s, track } = this;
    const a = this.actor(id);
    if (!a) return;
    const at = this.ready(a);
    const half = s.calm ? 90 : 300;
    const glow = paintOf(a.owner).light;
    const swirl = (c: CellId, up: number, strength: number) => {
      s.beat('teleport', c, strength);
      if (s.calm) return;
      s.flash(this.x(c), 0.6, this.z(c), 2.4, glow, 360);
      s.stamp(Mark.Shock, c, 1.4, glow, 420, 0.9);
      s.particles.burst(this.x(c), 0.2, this.z(c), {
        kind: Sprite.Glow, count: 26, color: PALE, to: glow, life: 0.7, size: 0.09, grow: -0.5, speed: 0.8, up, drag: 1.2, glow: 1, spread: 0.45,
      });
    };
    track.cue(at, () => swirl(from, 4.5, 0.7));
    track.add(at, half, (k) => {
      const e = ease.in(k);
      a.sx = Math.max(0.002, 1 - e); a.sy = 1 + e * 0.9; a.spin = s.calm ? 0 : e * 5;
      if (k < 1) return;
      a.x = this.x(to); a.z = this.z(to);
      swirl(to, 3, 0.9);
    }, a);
    track.add(at + half, half, (k) => {
      a.sx = k === 1 ? 1 : Math.max(0.002, ease.outBack(k)); a.sy = 1.9 - 0.9 * ease.out(k);
      a.spin = s.calm ? 0 : (1 - ease.out(k)) * -5;
      if (k === 1) s.board.hit(to, 1.4);
    }, a);
    a.cell = to;
    this.origin.set(id, from);
    this.impact.set(id, at + half * 2);
    this.freeAt.set(id, at + half * 2);
    this.c = Math.max(this.c, at + half * 2);
  }

  private swap(p: number, q: number): void {
    const a = this.actor(p);
    const b = this.actor(q);
    if (!a || !b) return;
    const at = Math.max(this.ready(a), this.ready(b));
    const ca = a.cell;
    const cb = b.cell;
    this.track.cue(at, () => this.s.beat('swap', ca, 0.6));
    this.hop(a, ca, cb, at, { height: 1.9, dur: 520 });
    this.c = Math.max(this.c, this.hop(b, cb, ca, at, { height: 1, dur: 520, beat: null }) + 40);
  }

  private convert(id: number, to: Owner): void {
    const { s, track } = this;
    const a = this.actor(id);
    if (!a) return;
    const at = this.ready(a);
    const { cell, owner: from } = a;
    const dur = s.calm ? 160 : 620;
    track.add(at, dur, (k) => {
      a.mix(from, to, ease.inOut(k));
      if (!s.calm) { a.spin = ease.inOut(k) * Math.PI * 2; a.y = Math.sin(k * Math.PI) * 0.45; }
      if (k < 1) return;
      a.paint(to);
      a.spin = a.y = 0;
      s.board.hit(cell, 1.4);
    }, a);
    track.cue(at + dur * 0.4, () => {
      s.beat('convert', cell, 0.7);
      s.stamp(Mark.Shock, cell, 1.5, paintOf(to).light, 480, 0.9);
      if (!s.calm) this.sparks(a.x, 0.5, a.z, 18, paintOf(to).light, 1.8);
    });
    this.freeAt.set(id, at + dur);
    this.c = Math.max(this.c, at + dur * 0.7);
  }

  // ---- the board gives way ----

  private crack(cells: CellId[]): void {
    const { s, track } = this;
    const { board, calm } = s;
    const at = this.c;
    const sweep = calm ? 0 : Math.min(700, cells.length * 14);
    track.cue(at, () => s.beat('crack', cells[0], 0.8));
    cells.forEach((c, i) => {
      board.held[c] = 1;
      const start = at + (sweep * i) / Math.max(1, cells.length) + (calm ? 0 : Math.random() * 90);
      track.add(start, calm ? 160 : 460, (k) => {
        board.rest(c);
        board.crack[c] = ease.outCubic(k);
        board.drop[c]! *= ease.out(k);
        board.jitter[c] = calm ? 0 : 0.05 * (1 - k);
        if (k === 1) board.held[c] = 0;
        board.touch();
      });
      if (!calm && i % 2 === 0) track.cue(start + 40, () => this.dust(this.x(c), this.z(c), 0.05));
    });
    this.c = at + (calm ? 160 : 260);
  }

  private collapse(cells: CellId[], pieces: number[]): void {
    const { s, track } = this;
    const { board, calm } = s;
    const at = this.c;
    const riders = new Map<CellId, Actor>();
    for (const id of pieces) {
      const a = this.actor(id);
      if (!a) continue;
      if (a.type === 'K') this.kingAt = a.cell;
      if (a.cell >= 0) riders.set(a.cell, a);
      else this.shatter(a, at, 0.6);
      a.cell = -1;
    }
    if (calm) {
      track.cue(at, () => s.beat('collapse', cells[0], 1));
      for (const c of cells) {
        board.held[c] = 1;
        track.add(at, 220, (k) => {
          board.drop[c] = k * 0.8;
          if (k === 1) board.held[c] = board.present[c] = 0;
          board.touch();
        });
      }
      for (const a of riders.values()) {
        track.add(at, 220, (k) => {
          a.y = -k * 0.8;
          a.sx = a.sy = 1 - k * 0.999;
          if (k === 1) this.drop(a);
        }, a);
      }
      this.c = at + 220;
      return;
    }
    const rumble = 420;
    const spread = Math.min(720, 160 + cells.length * 12);
    track.cue(at, () => { s.beat('collapse', cells[0], 0.5); s.rig.shake(0.35); });
    track.cue(at + rumble, () => { s.beat('collapse', cells[0], 1); s.rig.shake(0.7); });
    for (const c of cells) {
      board.held[c] = 1;
      const go = at + rumble + Math.random() * spread;
      const tx = (Math.random() - 0.5) * 2.6;
      const tz = (Math.random() - 0.5) * 2.6;
      const lean = Math.hypot(tx, tz) || 1;
      const rider = riders.get(c) ?? null;
      let x0 = 0;
      let z0 = 0;
      let d0 = 0;
      track.add(at, go - at, (k) => {
        board.crack[c] = 1; board.jitter[c] = 0.03 + 0.09 * k; board.heat[c] = 0.25 * k;
        board.touch();
        if (rider) { rider.axisX = 1; rider.axisZ = 0.5; rider.tilt = Math.sin(k * 60) * 0.05 * k; }
        if (k < 1) return;
        x0 = board.tiltX[c]!; z0 = board.tiltZ[c]!; d0 = board.drop[c]!;
        board.jitter[c] = board.heat[c] = 0;
      }, rider);
      track.add(go, 780, (k) => {
        board.drop[c] = d0 + 6.2 * k * k;
        board.tiltX[c] = x0 + tx * k; board.tiltZ[c] = z0 + tz * k;
        if (k === 1) board.held[c] = board.present[c] = 0;
        board.touch();
        if (!rider) return;
        // The piece hangs a moment, then goes after its cell.
        const t = Math.max(0, k * 1.08 - 0.08);
        rider.y = -6.2 * t * t;
        rider.axisX = tx / lean; rider.axisZ = tz / lean; rider.tilt = lean * 0.8 * k; rider.pivot = 0.4 * k;
        if (k === 1) this.drop(rider);
      }, rider);
      track.cue(go, () => s.particles.burst(this.x(c), -0.1, this.z(c), {
        kind: Sprite.Smoke, count: 3, color: DUST, life: 0.9, size: 0.3, grow: 1.4, speed: 0.8, up: 0.9, drag: 2.2, alpha: 0.4, spread: 0.5,
      }));
    }
    this.c = at + rumble + spread + 420;
  }

  // ---- power tiles ----

  /** The okey tile rises at the player's side, shows its face and dives into its target. */
  private tile(seat: number, tile: Parameters<OkeyTile['show']>[0], cells: CellId[]): void {
    const { s, track } = this;
    const at = this.c;
    track.cue(at, () => s.beat('tile', cells[0], 0.8));
    const angle = this.view.seats[seat]?.angle ?? s.rig.seatAngle;
    const x0 = Math.cos(angle) * (s.board.tableRadius - 1.4);
    const z0 = Math.sin(angle) * (s.board.tableRadius - 1.4);
    const goal = cells[0];
    const x1 = goal === undefined ? x0 * 0.45 : this.x(goal);
    const z1 = goal === undefined ? z0 * 0.45 : this.z(goal);
    const g = s.tile.group;
    const face = Math.PI / 2 - s.rig.seatAngle;
    const fly = (t: number, y: number, size: number, turn: number) => {
      g.position.set(x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t);
      g.rotation.set(s.rig.shot === 'top' ? -1.5 : -0.85, face + turn, 0, 'YXZ');
      g.scale.setScalar(size);
    };
    track.add(at, s.calm ? 1 : 420, (k) => {
      if (!g.visible) s.tile.show(tile);
      const e = ease.outCubic(k);
      fly(0.62 * e, 0.4 + 2.7 * ease.outBack(k), 0.3 + 1.15 * e, (1 - e) * Math.PI * 2.2);
    });
    track.add(at + 780, s.calm ? 1 : 230, (k) => {
      const e = ease.in(k);
      fly(0.62 + 0.38 * e, 3.1 * (1 - e) + 0.3, 1.45 * (1 - e * 0.85), 0);
      if (k < 1) return;
      g.visible = false;
      if (s.calm) return;
      s.flash(x1, 0.5, z1, 2, GOLD, 260);
      this.sparks(x1, 0.4, z1, 14, GOLD, 2.6);
    });
    this.c = at + (s.calm ? 790 : 990);
  }

  private bomb(id: number, cell: CellId): void {
    const { s, track } = this;
    const at = this.c;
    const b: BombActor = { id, cell, y: 3, scale: 0.001 };
    track.add(at, s.calm ? 60 : 460, (k) => {
      if (!s.bombs.has(id)) s.bombs.set(id, b);
      b.scale = Math.min(1, k * 5);
      b.y = s.calm ? 0 : 2.6 * (1 - ease.bounce(k));
    });
    track.cue(at + (s.calm ? 60 : 253), () => {
      s.beat('bomb', cell, 0.8);
      s.board.hit(cell, 2.4);
    });
    this.c = at + (s.calm ? 60 : 420);
  }

  private explode(cell: CellId, pieces: number[]): void {
    const { s, track } = this;
    const at = this.c;
    const x = this.x(cell);
    const z = this.z(cell);
    const swell = s.calm ? 40 : 260;
    const hit = at + swell;
    track.add(at, swell, (k) => {
      for (const b of s.bombs.values()) if (b.cell === cell) b.scale = 1 + 0.4 * k * (0.7 + 0.3 * Math.sin(k * 30));
    });
    track.cue(hit, () => {
      for (const b of s.bombs.values()) if (b.cell === cell) s.bombs.delete(b.id);
      s.beat('explode', cell, 1);
      s.stamp(Mark.Scorch, cell, 1.5, SOOT, 5200, 1);
      s.stamp(Mark.Shock, cell, 3.6, FIRE, 620, 1);
      if (s.calm) return;
      s.flash(x, 0.7, z, 7, FIRE, 420);
      s.flash(x, 0.7, z, 3.4, PALE, 260);
      s.rig.shake(1);
      s.board.wave(cell, 9, 4.2);
      s.particles.burst(x, 0.4, z, {
        kind: Sprite.Glow, count: 20, color: PALE, to: EMBER, life: 0.5, size: 0.75, grow: 0.9, speed: 3.6, up: 2.4, drag: 4, glow: 0.9,
        alpha: 0.9, spread: 0.4,
      });
      s.particles.burst(x, 0.5, z, {
        kind: Sprite.Smoke, count: 24, color: SMOKE, to: SOOT, life: 1.5, size: 0.6, grow: 1.7, speed: 2.2, up: 2.4, drag: 2.4, alpha: 0.75,
        spread: 0.6,
      });
      this.embers(x, 0.5, z, 46);
      s.chips.burst(x, 0.05, z, 0.3, 30, [0.24, 0.12, 0.06], 0.7, 5.4, 0, 0, 0.08);
    });
    for (const id of pieces) {
      const a = this.actor(id);
      if (!a) continue;
      const own = a.cell >= 0 ? a.cell : cell;
      const dx = this.x(own) - x;
      const dz = this.z(own) - z;
      const l = Math.hypot(dx, dz) || 1;
      this.shatter(a, hit + Math.min(90, l * 40), 1.3, (dx / l) * 3.6, (dz / l) * 3.6);
    }
    this.c = hit + (s.calm ? 60 : 520);
  }

  // ---- arrivals ----

  private spawn(ids: number[], index: number): void {
    const { s, track } = this;
    const at = this.c;
    let n = 0;
    let end = at;
    for (const id of ids) {
      const p = this.view.pieces.find((x) => x.id === id);
      if (!p) continue;
      // The view shows where it ends up; if it moves in this same batch it starts elsewhere.
      let cell = p.cell ?? p.flight?.from ?? -1;
      const next = track.events.find((x, i) => i > index && (x.e === 'move' || x.e === 'launch' || x.e === 'teleport') && x.piece === id);
      if (next && 'from' in next) cell = next.from;
      if (cell < 0) continue;
      const a = s.adopt(p, cell);
      a.visible = false;
      const horde = p.owner === -2;
      const boss = p.hp > 1;
      const start = at + (s.calm ? 0 : n++ * (horde ? 55 : 80));
      const dur = s.calm ? 160 : boss ? 900 : horde ? 560 : 460;
      const x = this.x(cell);
      const z = this.z(cell);
      track.add(start, dur, (k) => {
        a.visible = true;
        a.x = x; a.z = z;
        if (s.calm) {
          a.sx = a.sy = Math.max(0.01, k);
        } else if (horde) {
          // Claws its way up through the board.
          a.y = -a.height * 1.05 * (1 - ease.outBack(k));
          a.sx = 0.75 + 0.25 * ease.out(k); a.sy = 1.15 - 0.15 * ease.out(k);
          a.axisX = 1; a.axisZ = 0.3; a.tilt = Math.sin(k * 26) * 0.09 * (1 - k);
        } else {
          a.y = 3 * (1 - ease.bounce(k));
          a.sx = Math.min(1, 0.4 + k * 2); a.sy = 1.2 - 0.2 * Math.min(1, k * 1.8);
        }
        if (k === 1) a.upright();
      }, a);
      track.cue(start + (horde ? 40 : dur * 0.55), () => {
        s.beat('spawn', cell, boss ? 1 : 0.4);
        s.board.hit(cell, boss ? 5 : 1.8);
        s.stamp(Mark.Shock, cell, boss ? 2.8 : 1.3, horde ? EMBER : paintOf(p.owner).light, 500, 0.8);
        if (boss) { s.rig.shake(0.7); s.board.wave(cell, 4, 3); }
        if (!horde || s.calm) return;
        this.embers(x, 0.1, z, boss ? 40 : 12);
        s.particles.burst(x, 0.05, z, {
          kind: Sprite.Smoke, count: boss ? 16 : 5, color: SOOT, life: 1, size: 0.32, grow: 1.5, speed: 1, up: 1.3, drag: 2, alpha: 0.6,
          spread: 0.4,
        });
      });
      this.freeAt.set(id, start + dur);
      end = Math.max(end, start + dur);
    }
    this.c = Math.max(this.c, Math.min(end, at + 900));
  }

  private pot(hp: number, by: number): void {
    const { s, track } = this;
    const a = this.actor(by);
    const cells = this.view.potCells;
    const pot = cells.length > 1 ? CENTRE : cells[0] ?? CENTRE;
    const under = cells[0] ?? 0;
    const max = this.view.potMaxHp || COOP.potHp;
    let hit = this.c;
    if (a) {
      const at = this.ready(a);
      hit = this.hop(a, a.cell < 0 ? pot : a.cell, pot, at, { height: 1.2, dur: 330, beat: null }) - (s.calm ? 0 : 60);
      this.shatter(a, hit, 1);
      this.c = at + (s.calm ? 60 : 210);
    }
    track.cue(hit, () => {
      s.beat('pot', under, hp > 0 ? 0.4 + 0.5 * (1 - hp / max) : 1);
      s.pot.shake = s.pot.hurt = 1;
      s.pot.damage = 1 - hp / max;
      s.rig.shake(0.45);
      s.stamp(Mark.Shock, pot, 2.2, EMBER, 480, 1);
      if (hp <= 0) s.pot.group.visible = false;
      if (s.calm) return;
      s.board.wave(under, 3.2, 2.2);
      s.particles.burst(0, 1.3, 0, {
        kind: Sprite.Smoke, count: 14, color: STEAM, life: 1.1, size: 0.3, grow: 2, speed: 1.5, up: 2.2, drag: 2, alpha: 0.4, spread: 0.4,
      });
      if (hp > 0) return;
      s.flash(0, 0.9, 0, 6.5, FIRE, 600);
      s.rig.shake(1);
      s.board.wave(under, 8, 6);
      s.chips.burst(0, 0.1, 0, 1.2, 90, [0.72, 0.4, 0.07], 0, 5.2, 0, 0, 0.13);
      s.chips.burst(0, 0.1, 0, 0.8, 70, [0.35, 0.05, 0.01], 0.15, 4, 0, 0, 0.07);
      s.particles.burst(0, 0.7, 0, {
        kind: Sprite.Smoke, count: 40, color: STEAM, life: 1.9, size: 0.65, grow: 2, speed: 2.8, up: 2.6, drag: 1.8, alpha: 0.5, spread: 0.7,
      });
    });
    this.c = Math.max(this.c, hit + (hp > 0 ? 60 : s.calm ? 100 : 1300));
  }

  private finale(winners: number[]): void {
    const { s, track } = this;
    const at = this.c + (s.calm ? 0 : 250);
    track.cue(at, () => s.beat('end', undefined, 1));
    if (s.calm) return;
    let n = 0;
    for (const a of s.actors.values()) {
      if (!winners.includes(a.owner) || a.cell < 0) continue;
      const { cell } = a;
      const start = Math.max(at + (n++ % 12) * 60, this.freeAt.get(a.id) ?? 0);
      this.hop(a, cell, cell, start, { height: a.type === 'K' ? 1.5 : 0.8, dur: 460, beat: null });
      const glow = paintOf(a.owner).light;
      if (a.type === 'K' || n < 8) track.cue(start + 300, () => this.sparks(this.x(cell), 1.3, this.z(cell), 18, glow, 2.6));
    }
    this.c = at + 600;
  }
}
