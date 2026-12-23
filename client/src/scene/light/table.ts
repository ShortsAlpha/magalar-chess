import { COOP, MODES, REALTIME, SECRET, TILES } from '@shared';
import type { CellId, GameEvent, GameView, Owner, Piece, PieceType, Seat } from '@shared';
import { Antics, CLAP_MS, isThrown, poseOf } from '../antics';
import type { Act } from '../antics';
import { BRASS, IVORY, tintOf } from '../colors';
import { idleView } from '../idle';
import { listen } from '../input';
import { Reminder } from '../reminder';
import { diceSpots, poseOfDie, seedOf, throwOf } from '../roll';
import type { DicePlaces } from '../roll';
import { routeOf } from '../route';
import { Portraits } from '../portraits';
import { besideDrink, drinkSpots, faceSpots, reachOf } from '../shape';
import type { Beside, Eye, Faces, Pt } from '../shape';
import { ease } from '../timeline';
import type { Beat, Drink, GestureKind, Insets, Recalled, SceneStats, Selection, TableScene } from '../types';
import { plan } from './batch';
import type { Batch, Effect, Ghost, Scene } from './batch';
import { boxOf, CRACKED, Floor, Ground, HOLE, Look, meet, path, WHOLE, WOODS } from './ground';
import type { Box, Ctx } from './ground';
import { drawDie } from './die';
import { drawPot, shard, TOKEN_REACH, Tokens } from './sprites';
import { drawDrink, drawFrame, drawSimit, drawThing, drawTray } from './things';

const TAU = Math.PI * 2;
const FONT = '"Alfa Slab One", Georgia, serif';
/** Rings and countdowns move on in steps, all of them together: a picture costs about the same for one as for thirty. */
const TICK_MS = 125;
const COOL_STEPS = 40;
const LEVEL_STEPS = 24;
/** A check beats this long, then it stays lit without moving. */
const PULSE_MS = 3000;
const SIP = { lift: 340, tilt: 600, hold: 850, back: 1080, down: 1300, end: 1400 };
const TURN_MS = 520;
const CLINK = { there: 650, back: 780, down: 1320, end: 1400 };
const TRAY_MS = 900;
const HIT_MS = 1300;
/** What a drink covers, as circles from its place upwards in the picture. */
const GLASS_SEEN = [{ behind: -0.4, r: 0.6 }, { behind: 0, r: 0.52 }, { behind: 0.45, r: 0.5 }] as const;
/** More pixels than this look no better and only cost time. */
const MOST_PIXELS = 4.2e6;
/** Radius of a piece in cells. Large, because on a phone a cell is about 20 pixels wide. */
const TOKEN = 0.45;

const HILL = '#FFC24D';
const MOVE = '#FFE3A0';
const CAPTURE = '#F2302A';
const PICK = '#7FE3FF';
const ALARM = '#F0201C';

/** One thing in the picture. It is painted again when `sig` changes; `box` says where it can be seen. */
interface Item { id: string; sig: string; box: Box; draw: (g: Ctx) => void }

/** A piece as it looks at this moment. */
export interface Sprite {
  id: number; type: PieceType; owner: Owner; x: number; z: number;
  lift: number; size: number; alpha: number; turn: number;
  /** Share of the cooldown that is left. */
  cool: number;
  frozen: boolean; shield: boolean; hp: number; boss: boolean; moving: boolean;
}

/**
 * The table for computers that have to draw it without a graphics card: seen from straight above, on one canvas. Every
 * picture is a list of things; only the places where the list differs from the one before are painted again, and when
 * nothing changes nothing runs.
 */
export class LightTable implements TableScene, Scene {
  ground!: Ground;
  calm = false;

  private readonly g: Ctx;
  private readonly canvas: HTMLCanvasElement;
  private root: HTMLElement | null = null;
  private siren: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private unlisten: (() => void) | null = null;

  /** The newest state, and the one in the picture; they differ while batches wait. */
  private view: GameView | null = null;
  private shown: GameView | null = null;
  private attract = false;
  private mySeat: Seat | null = null;
  private realtime = false;
  /** Waiting batches in turn-based modes. */
  private readonly waiting: { events: GameEvent[]; view: GameView }[] = [];
  private batches: Batch[] = [];
  private sel: Selection | null = null;
  private hovered = -1;
  private lastMove: { from: CellId; to: CellId; owner: Owner } | null = null;
  private hill: Seat | null = null;
  private readonly reminder = new Reminder();
  private readonly checkSince = new Map<Seat, number>();
  private readonly burning = new Map<Seat, number>();

  private drinks: Partial<Record<Seat, Drink>> = {};
  private simits: Partial<Record<Seat, number>> = {};
  /** What trays have brought: they come, stand there, and leave with or without their glass. */
  private readonly guests = new Map<Seat, { drink: Drink; since: number; leaving: number; taken: boolean }>();
  private readonly clinks = new Map<Seat, { since: number; angle: number; radius: number; side: number; hit: boolean }>();
  private readonly antics = new Antics();
  /** Short effects that belong to no batch: where something lands, where glasses meet. */
  private sparks: { id: number; e: Effect; since: number }[] = [];
  private sparkCount = 0;
  private beside: Beside[] = [];
  private faces: Faces = { r: [], at: [] };
  private dice: DicePlaces | null = null;
  private readonly portraits = new Portraits(() => this.draw());
  /** Since when each picture has had tomato on it. */
  private readonly hits = new Map<Seat, number>();
  private readonly sipAt = new Map<Seat, number>();
  private readonly turnAt = new Map<Seat, number>();
  private readonly turned = new Set<Seat>();
  private spots: Pt[] = [];

  private floor: Floor | null = null;
  private look = new Look(Math.PI / 2, 20, 0, 0);
  private tokens = new Tokens(10);
  private state = new Uint8Array(0);
  private items = new Map<string, Item>();
  private width = 1;
  private height = 1;
  private ratio = 1;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  /** 1 fits the whole board; dragging moves the board by `pan` CSS pixels. */
  private zoom = 1;
  private panX = 0;
  private panY = 0;

  private offset = 0;
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sharpen: ReturnType<typeof setTimeout> | undefined;
  private last = 0;
  private resting = false;
  private disposed = false;
  private pictures = 0;
  private fps = 0;

  private readonly tapCbs: ((c: CellId | null) => void)[] = [];
  private readonly hoverCbs: ((c: CellId | null) => void)[] = [];
  private readonly beatCbs: ((b: Beat) => void)[] = [];
  private readonly drinkCbs: (() => void)[] = [];

  constructor() {
    this.g = document.createElement('canvas').getContext('2d', { alpha: false })!;
    this.canvas = this.g.canvas;
    this.canvas.style.cssText = 'position:absolute;left:0;top:0;display:block;transform-origin:0 0;outline:none';
    void document.fonts?.load(`400 40px ${FONT}`, '0123456789ĞİŞ').then(() => this.repaint()).catch(() => undefined);
  }

  // ---- lifecycle ----

  mount(el: HTMLElement): void {
    this.unmount();
    this.root = el;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    this.siren = document.createElement('div');
    this.siren.style.cssText = `position:absolute;inset:0;pointer-events:none;border:clamp(4px,.5vw,7px) solid ${ALARM};opacity:.75;display:none`;
    el.append(this.canvas, this.siren);
    const table = this;
    this.unlisten = listen(this.canvas, {
      get zoom() { return 1 / table.zoom; },
      pan: (x0, y0, x1, y1) => this.drag(x1 - x0, y1 - y0),
      orbit: () => undefined,
      zoomBy: (factor, x, y) => this.zoomBy(1 / factor, x, y),
    }, {
      tap: (x, y, touch) => this.tap(x, y, touch),
      hover: (x, y) => this.hover(this.pick(x, y, false), this.onMyDrink(x, y, false)),
      leave: () => this.hover(null, false),
      moved: () => undefined,
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(el);
    document.addEventListener('visibilitychange', this.visibility);
    if (!this.view) this.idle();
    this.resize();
  }

  private unmount(): void {
    this.sleep();
    this.unlisten?.();
    this.observer?.disconnect();
    document.removeEventListener('visibilitychange', this.visibility);
    this.canvas.remove();
    this.siren?.remove();
    this.unlisten = this.observer = this.root = this.siren = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.unmount();
    this.disposed = true;
    clearTimeout(this.sharpen);
    this.batches = [];
    this.waiting.length = 0;
    this.items.clear();
    this.floor = null;
    this.portraits.dispose();
    this.canvas.width = this.canvas.height = 1;
    this.tapCbs.length = this.hoverCbs.length = this.beatCbs.length = this.drinkCbs.length = 0;
  }

  rest(on: boolean): void {
    if (this.resting === on) return;
    this.resting = on;
    this.canvas.style.visibility = on ? 'hidden' : '';
    if (on) {
      this.sleep();
      this.jump();
      if (this.siren) this.siren.style.display = 'none';
    } else this.repaint();
  }

  private readonly visibility = (): void => {
    if (document.hidden) {
      this.sleep();
      // Whatever was playing is old news when somebody looks again.
      this.jump();
    } else this.draw();
  };

  private resize(): void {
    if (!this.root) return;
    const w = Math.max(1, this.root.clientWidth);
    const h = Math.max(1, this.root.clientHeight);
    const ratio = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MOST_PIXELS / (w * h))));
    if (this.floor && w === this.width && h === this.height && ratio === this.ratio) return;
    this.width = w;
    this.height = h;
    this.ratio = ratio;
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.layout();
  }

  // ---- contract ----

  idle(): void {
    this.attract = true;
    this.mySeat = null;
    this.sel = null;
    this.show(idleView());
  }

  load(view: GameView, mySeat: Seat | null): void {
    this.attract = false;
    if (mySeat !== this.mySeat) this.zoom = 1;
    this.mySeat = mySeat;
    this.show(view);
  }

  private show(view: GameView): void {
    const old = this.view;
    this.view = view;
    this.realtime = MODES[view.config.mode].tempo === 'realtime';
    this.lastMove = null;
    this.hill = null;
    this.checkSince.clear();
    this.burning.clear();
    this.sipAt.clear();
    this.jump();
    if (!old || !this.ground || !sameBoard(old, view)) {
      this.ground = new Ground(view.board);
      this.state = new Uint8Array(view.board.cells.length);
      this.zoom = 1;
    }
    this.layout();
  }

  play(events: GameEvent[], view: GameView): void {
    if (this.attract || !this.view || !sameBoard(this.view, view)) {
      this.load(view, this.mySeat);
      return;
    }
    const old = this.view;
    this.view = view;
    if (this.asleep) {
      this.jump();
      return;
    }
    if (this.realtime) {
      const batch = plan(events, old, view, this);
      this.shown = view;
      this.batches.push(batch);
    } else {
      this.waiting.push({ events, view });
      if (!this.batches.length) this.next();
    }
    this.run();
  }

  select(sel: Selection | null): void {
    this.sel = sel;
    // Whoever picks up a piece has seen enough.
    if (sel?.piece != null) this.reminder.recall([]);
    this.draw();
  }

  recall(moves: readonly Recalled[]): void {
    this.reminder.recall(this.asleep ? [] : moves);
    this.draw();
  }

  nudge(pieces: readonly number[]): void {
    if (this.asleep) return;
    this.reminder.nudge(pieces);
    this.run();
  }

  setServerOffset(ms: number): void {
    this.offset = ms;
    this.draw();
  }

  setCamera(): void {
    this.zoom = 1;
    this.panX = this.panY = 0;
    if (this.view) this.layout();
  }

  onTap(cb: (cell: CellId | null) => void): void { this.tapCbs.push(cb); }
  onHover(cb: (cell: CellId | null) => void): void { this.hoverCbs.push(cb); }
  onBeat(cb: (beat: Beat) => void): void { this.beatCbs.push(cb); }
  onDrinkTap(cb: () => void): void { this.drinkCbs.push(cb); }

  toScreen(cell: CellId): { x: number; y: number } {
    if (!this.ground) return { x: 0, y: 0 };
    const [x, y] = this.fit().at(this.ground.x[cell] ?? 0, this.ground.z[cell] ?? 0);
    return { x: x / this.ratio, y: y / this.ratio };
  }

  setReducedMotion(on: boolean): void {
    this.calm = on;
    this.draw();
  }

  setInsets(insets: Insets): void {
    const i = this.insets;
    if (i.top === insets.top && i.right === insets.right && i.bottom === insets.bottom && i.left === insets.left) return;
    this.insets = { ...insets };
    if (this.view && !this.attract) this.layout();
  }

  busy(): boolean {
    return this.batches.length > 0 || this.waiting.length > 0;
  }

  stats(): SceneStats {
    return { fps: Math.round(this.fps), drawCalls: this.items.size, triangles: 0, quality: 0, pixelRatio: this.ratio };
  }

  setDrinks(drinks: Partial<Record<Seat, Drink>>): void {
    this.guests.forEach((guest, seat) => {
      if (!guest.leaving && drinks[seat] === guest.drink && this.drinks[seat] !== guest.drink) this.send(seat, true);
    });
    for (const seat of this.turned) if (drinks[seat] !== this.drinks[seat]) this.turned.delete(seat);
    this.drinks = { ...drinks };
    this.draw();
  }

  setFaces(faces: Partial<Record<Seat, string | null>>): void {
    this.portraits.set(faces);
  }

  setSimit(left: Partial<Record<Seat, number>>): void {
    this.simits = { ...left };
    this.draw();
  }

  serveOrder(to: Seat, drink: Drink | null): void {
    if (drink) this.guests.set(to, { drink, since: this.calm || this.asleep ? -1e6 : performance.now(), leaving: 0, taken: false });
    else this.send(to, false);
    this.run();
  }

  private send(seat: Seat, taken: boolean): void {
    const guest = this.guests.get(seat);
    if (!guest || guest.leaving) return;
    if (this.calm || this.asleep) this.guests.delete(seat);
    else {
      guest.leaving = Math.max(performance.now(), guest.since + TRAY_MS);
      guest.taken = taken;
    }
  }

  clink(a: Seat, b: Seat): void {
    if (a === b || this.attract || this.asleep || !this.spots[a] || !this.spots[b]) return;
    if (this.calm) {
      this.sip(a);
      this.sip(b);
      return;
    }
    const at = (seat: Seat) => Math.atan2(this.spots[seat]![1], this.spots[seat]![0]);
    let gap = at(b) - at(a);
    gap -= Math.round(gap / TAU) * TAU;
    const angle = at(a) + gap / 2;
    const radius = reachOf(this.ground.frame, angle);
    const since = performance.now();
    for (const [seat, side] of [[a, Math.sign(gap) || 1], [b, -Math.sign(gap) || -1]] as const) {
      if (this.turned.has(seat)) continue;
      this.sipAt.delete(seat);
      this.clinks.set(seat, { since, angle, radius, side, hit: seat === b });
    }
    this.run();
  }

  gesture(kind: GestureKind, from: Seat, to: Seat | null): void {
    if (this.attract || this.asleep) return;
    this.antics.add(kind, from, to);
    this.run();
  }

  sip(seat: Seat): void {
    if (this.attract || this.asleep || this.sipAt.has(seat) || this.clinks.has(seat) || this.turned.has(seat)) return;
    this.sipAt.set(seat, performance.now());
    this.run();
  }

  turnCups(seats: Seat[]): void {
    seats.filter((s) => this.drinks[s] === 'kahve' && !this.turned.has(s)).forEach((s, i) => {
      this.turned.add(s);
      if (!this.calm && !this.asleep) this.turnAt.set(s, performance.now() + i * 120);
    });
    this.run();
  }

  // ---- state ----

  private now(): number {
    return Date.now() + this.offset;
  }

  home(seat: Seat): Pt | null {
    return this.faces.at[seat] ?? null;
  }

  diceAt(seat: Seat): readonly [Pt, Pt] | null {
    return this.dice?.at[seat] ?? null;
  }

  beat(b: Beat): void {
    for (const cb of this.beatCbs) cb(b);
  }

  /** Drops every animation; the picture is the view. */
  private jump(): void {
    this.batches = [];
    this.waiting.length = 0;
    this.shown = this.view;
    this.turnAt.clear();
    this.sipAt.clear();
    this.reminder.clear();
    this.antics.clear();
    this.clinks.clear();
    this.hits.clear();
    this.sparks = [];
    this.guests.forEach((guest, seat) => {
      if (guest.leaving) this.guests.delete(seat);
      else guest.since = -1e6;
    });
  }

  private next(): void {
    const head = this.waiting.shift();
    if (!head) return;
    const batch = plan(head.events, this.shown!, head.view, this);
    this.note(head.events, head.view);
    this.shown = head.view;
    this.batches = [batch];
  }

  /** What stays visible after the animation: the last move. */
  private note(events: readonly GameEvent[], view: GameView): void {
    for (const e of events) {
      if (e.e === 'drop') this.lastMove = { from: e.cell, to: e.cell, owner: e.seat };
      if (e.e === 'castle') this.lastMove = { from: e.from, to: e.to, owner: e.seat };
      if (e.e === 'move') this.lastMove = { from: e.from, to: e.to, owner: view.pieces.find((p) => p.id === e.piece)?.owner ?? -1 };
    }
  }

  private advance(ms: number): void {
    if (this.realtime) {
      for (const b of this.batches) b.advance(ms);
      this.batches = this.batches.filter((b) => !b.over);
      return;
    }
    let left = ms;
    while (this.batches.length && left > 0) {
      const b = this.batches[0]!;
      // Batches behind this one are caught up with; a long one alone is shortened a little.
      const behind = this.waiting.length;
      const speed = Math.max(b.dur / 2600, behind ? Math.max(1.7, (b.dur - b.t + behind * 420) / 520) : 1);
      const need = (b.dur - b.t) / speed;
      b.advance(Math.min(left, need + 0.01) * speed);
      left -= need;
      if (!b.over) break;
      this.batches = [];
      this.next();
    }
  }

  // ---- clock ----

  private get asleep(): boolean {
    return this.resting || document.hidden || !this.root;
  }

  private sleep(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    this.raf = 0;
    this.timer = undefined;
  }

  /** Something moves: a picture at every refresh until it is over. */
  private run(): void {
    if (this.raf || this.asleep || !this.floor) return;
    clearTimeout(this.timer);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (t: number): void => {
    this.raf = 0;
    if (this.asleep) return;
    const gap = Math.max(0, t - this.last);
    this.last = Math.max(this.last, t);
    if (gap > 1500 && this.batches.length) this.jump();
    else this.advance(gap);
    if (gap > 0) this.fps += (1000 / gap - this.fps) * 0.1;
    this.draw();
  };

  private moving(): boolean {
    const clock = performance.now();
    if (this.clinks.size || this.sparks.length || this.hits.size || this.antics.moving(clock, this.calm)) return true;
    for (const guest of this.guests.values()) if (guest.leaving || clock < guest.since + TRAY_MS) return true;
    return this.batches.length > 0 || this.sipAt.size > 0 || this.turnAt.size > 0 || this.reminder.lifting || this.reminder.fading
      || (this.shown?.pieces.some((p) => p.flight !== null) ?? false);
  }

  /** The picture as it should be now, and after it the wait for the next change, if there will be one. */
  private draw(): void {
    if (this.asleep || !this.floor || !this.shown) return;
    this.paint();
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.moving()) {
      if (!this.raf) this.raf = requestAnimationFrame(this.frame);
      return;
    }
    const wait = this.pause();
    if (wait !== null) this.timer = setTimeout(() => this.draw(), wait);
  }

  /** How long the picture stays right by itself. Null: until something happens. */
  private pause(): number | null {
    const view = this.shown!;
    const now = this.now();
    const steps = view.checks.some((c) => c.until !== null) || view.pieces.some((p) => p.readyAt > now)
      || (!this.calm && [...this.checkSince.values()].some((since) => performance.now() - since < PULSE_MS));
    const { rest } = this.reminder;
    const things = this.antics.wait(performance.now(), this.calm);
    let wait = Math.min(steps ? TICK_MS - (now % TICK_MS) : Infinity, rest === null ? Infinity : rest + 5, things === null ? Infinity : things + 5);
    for (const s of view.seats) {
      if (!s.alive) continue;
      const [left, total] = this.time(view, s.deadline);
      if (left <= 0 || left > total * 2) continue;
      const step = total / LEVEL_STEPS;
      wait = Math.min(wait, (left % step) + 5);
    }
    return Number.isFinite(wait) ? Math.max(60, wait) : null;
  }

  /** What is left of a seat's time, and all of it. */
  private time(view: GameView, deadline: number | null): [left: number, total: number] {
    const { tempo } = MODES[view.config.mode];
    if (deadline !== null) return [deadline - this.now(), tempo === 'secret' ? SECRET.planMs : tempo === 'coop' ? COOP.playerMs : view.config.turnMs];
    if (view.endsAt !== null) return [view.endsAt - this.now(), Math.max(1, view.endsAt - view.startedAt)];
    return [0, 1];
  }

  // ---- layout ----

  /** Where the board belongs for the present window, zoom and drag, in canvas pixels. */
  /** The part of the picture that nothing covers, in CSS pixels. */
  private get free(): Box {
    const { insets: i, width, height } = this;
    const pad = Math.min(14, width * 0.018);
    return [i.left + pad / 2, i.top + pad / 2, width - i.right - pad / 2, height - i.bottom - pad / 2];
  }

  private fit(zoom = this.zoom): Look {
    const { ground, width, height, attract } = this;
    const i = attract ? { top: 0, right: 0, bottom: 0, left: 0 } : this.insets;
    const pad = Math.min(14, width * 0.018);
    const w = Math.max(60, width - i.left - i.right - pad * 2);
    const h = Math.max(60, height - i.top - i.bottom - pad * 2);
    const view = this.view!;
    const angle = attract ? Math.PI / 2 + 0.35 : view.seats[this.mySeat ?? 0]?.angle ?? Math.PI / 2;
    const flat = new Look(angle, 1, 0, 0);
    // Cells decide the width, because phones need every pixel; the frame decides the height.
    const wide = boxOfPoints(ground.outline.map(([x, z]) => flat.at(x, z)));
    const tall = boxOfPoints(ground.frame.map(([x, z]) => flat.at(x, z)));
    let unit = Math.min(w / (wide[2] - wide[0] + 0.24), h / (tall[3] - tall[1] + 0.16));
    let x = i.left + pad + w / 2 - ((wide[0] + wide[2]) / 2) * unit;
    let y = i.top + pad + h / 2 - ((tall[1] + tall[3]) / 2) * unit;
    if (attract) {
      unit *= 1.12;
      [x, y] = [width / 2, height * 0.52];
    }
    // Zoomed in, the board can be dragged as far as its rim.
    const midX = i.left + pad + w / 2;
    const midY = i.top + pad + h / 2;
    const reachX = Math.max(0, ((wide[2] - wide[0]) * unit * zoom - w) / 2 + unit);
    const reachY = Math.max(0, ((tall[3] - tall[1]) * unit * zoom - h) / 2 + unit);
    const panX = zoom > 1.001 ? Math.min(reachX, Math.max(-reachX, this.panX)) : 0;
    const panY = zoom > 1.001 ? Math.min(reachY, Math.max(-reachY, this.panY)) : 0;
    if (zoom === this.zoom) [this.panX, this.panY] = [panX, panY];
    const k = zoom * this.ratio;
    return new Look(angle, unit * k, (midX + panX) * this.ratio + (x - midX) * k, (midY + panY) * this.ratio + (y - midY) * k);
  }

  private layout(): void {
    if (!this.root || !this.view) return;
    clearTimeout(this.sharpen);
    this.sharpen = undefined;
    this.look = this.fit();
    const { ground, view, look } = this;
    const angles = view.seats.map((s) => s.angle);
    this.spots = drinkSpots(ground.board, ground.frame, ground.radius, angles, this.height > this.width);
    const viewer = this.attract ? Math.PI / 2 : angles[this.mySeat ?? 0] ?? Math.PI / 2;
    const free = this.free;
    // Where the table is larger than the picture, only what can be seen without dragging counts.
    const still = this.zoom > 1.001 ? this.fit(1) : look;
    const eye: Eye = {
      angle: viewer, slant: 1, glass: GLASS_SEEN, inside: (x, z) => {
        const [px, py] = still.at(x, z);
        return Math.min(px / this.ratio - free[0], free[2] - px / this.ratio, py / this.ratio - free[1], free[3] - py / this.ratio) / (still.unit / this.ratio);
      },
    };
    this.faces = this.attract ? { r: [], at: [] } : faceSpots(ground.frame, ground.outline, ground.radius, this.spots, eye);
    this.beside = this.spots.map((_, i) => besideDrink(ground.frame, ground.radius, this.spots, i, viewer, this.faces));
    const others = this.beside.flatMap((b) => [{ at: b.simit, r: 0.47 }, { at: b.tray, r: 0.58 }]);
    this.dice = view.config.mode === 'zar' ? diceSpots(ground.frame, ground.radius, angles, this.spots, this.faces, others, eye) : null;
    const r = TOKEN * ground.pieceSize * look.unit;
    if (Math.abs(this.tokens.radius - r) > 0.01) this.tokens = new Tokens(r);
    this.cells();
    this.floor = new Floor(ground, look, this.canvas.width, this.canvas.height, this.state);
    this.canvas.style.transform = '';
    this.repaint();
  }

  private repaint(): void {
    this.items.clear();
    this.whole = true;
    this.draw();
  }

  /** While fingers move the picture is only shifted and stretched; it is drawn sharp when they pause. */
  private reframe(): void {
    const to = this.fit();
    const { look } = this;
    const k = to.unit / look.unit;
    this.canvas.style.transform = `translate(${(to.x - look.x * k) / this.ratio}px,${(to.y - look.y * k) / this.ratio}px) scale(${k})`;
    clearTimeout(this.sharpen);
    this.sharpen = setTimeout(() => this.layout(), 140);
  }

  private zoomBy(factor: number, x: number, y: number): void {
    if (this.attract || !this.view) return;
    const before = this.fit();
    const [wx, wz] = before.back(x * this.ratio, y * this.ratio);
    this.zoom = Math.min(4.5, Math.max(1, this.zoom * factor));
    const after = this.fit().at(wx, wz);
    this.panX += x - after[0] / this.ratio;
    this.panY += y - after[1] / this.ratio;
    this.reframe();
  }

  private drag(dx: number, dy: number): void {
    if (this.attract || !this.view) return;
    this.panX += dx;
    this.panY += dy;
    this.reframe();
  }

  // ---- hands ----

  private tap(x: number, y: number, touch: boolean): void {
    if (this.attract || this.asleep) return;
    const cell = this.pick(x, y, touch);
    if (cell === null && this.onMyDrink(x, y, touch)) for (const cb of this.drinkCbs) cb();
    else for (const cb of this.tapCbs) cb(cell);
  }

  /** The newest state counts, not the one still being played. */
  private pick(x: number, y: number, touch: boolean): CellId | null {
    if (this.attract || !this.view) return null;
    const look = this.fit();
    const [wx, wz] = look.back(x * this.ratio, y * this.ratio);
    const { holes } = this.view;
    const c = this.ground.cellAt(wx, wz);
    if (c >= 0 && !holes.includes(c)) return c;
    const near = this.ground.near(wx, wz, ((touch ? 9 : 2) * this.ratio) / look.unit, (id) => !holes.includes(id));
    return near < 0 ? null : near;
  }

  private onMyDrink(x: number, y: number, touch: boolean): boolean {
    const spot = this.mySeat === null || this.attract ? undefined : this.spots[this.mySeat];
    if (!spot) return false;
    const look = this.fit();
    const [px, py] = look.at(...spot);
    const [w, h] = [(look.unit / this.ratio) * 0.62, (look.unit / this.ratio) * 0.95];
    const slack = touch ? Math.max(4, 24 - w) : 3;
    return Math.abs(x - px / this.ratio) < w + slack && Math.abs(y - py / this.ratio) < h + slack;
  }

  private hover(cell: CellId | null, drink: boolean): void {
    this.canvas.style.cursor = cell !== null || drink ? 'pointer' : '';
    if ((cell ?? -1) === this.hovered) return;
    this.hovered = cell ?? -1;
    for (const cb of this.hoverCbs) cb(cell);
    this.draw();
  }

  // ---- what is where ----

  placeOf(id: number): Pt | null {
    const p = this.shown?.pieces.find((x) => x.id === id);
    if (!p) return null;
    const at = this.route(id);
    if (at) return [at.x, at.z];
    if (p.flight) return this.flight(p.flight).at;
    return p.cell === null ? null : [this.ground.x[p.cell]!, this.ground.z[p.cell]!];
  }

  /** On its way in one of the running batches? The newest one knows best. */
  private route(id: number, own?: Batch): { x: number; z: number; lift: number; size: number } | null {
    for (let i = this.batches.length - 1; i >= 0; i--) {
      const b = this.batches[i]!;
      if (own && b !== own) continue;
      const legs = b.legs.get(id);
      if (!legs) continue;
      const leg = legs.find((l) => b.t < l.to);
      if (!leg) return own ? { x: legs.at(-1)!.walk.x, z: legs.at(-1)!.walk.z, lift: 0, size: 1 } : null;
      const k = Math.min(1, Math.max(0, (b.t - leg.from) / (leg.to - leg.from)));
      if (leg.blink) {
        leg.walk.at(k < 0.5 ? 0 : 1);
        return { x: leg.walk.x, z: leg.walk.z, lift: 0, size: Math.max(0.02, Math.abs(1 - 2 * k)) };
      }
      leg.walk.at(ease.inOut(k));
      return { x: leg.walk.x, z: leg.walk.z, lift: leg.lift * (leg.fall ? 1 - k * k : 4 * k * (1 - k)), size: 1 };
    }
    return null;
  }

  private flight(f: NonNullable<Piece['flight']>): { at: Pt; lift: number } {
    const k = Math.min(1, Math.max(0, (this.now() - f.startAt) / Math.max(1, f.arriveAt - f.startAt)));
    const { x, z } = this.ground;
    return { at: [x[f.from]! + (x[f.to]! - x[f.from]!) * k, z[f.from]! + (z[f.to]! - z[f.from]!) * k], lift: this.calm ? 0 : (f.castle === 'rook' ? 1.6 : f.castle === 'king' ? 0.25 : 1) * 4 * k * (1 - k) };
  }

  /** All pieces in the picture right now. When nothing is animated this is exactly the view. */
  sprites(): Sprite[] {
    const { shown, batches, ground } = this;
    if (!shown) return [];
    const out: Sprite[] = [];
    const now = this.now();
    const make = (p: Piece, x: number, z: number, moving: boolean): Sprite => {
      const s: Sprite = {
        id: p.id, type: p.type, owner: p.owner, x, z, lift: 0, size: 1, alpha: 1, turn: 0, moving, cool: 0,
        frozen: p.frozen > 0, shield: p.shield, hp: p.hp, boss: p.owner === -2 && (p.hp > 1 || p.type === 'Q'),
      };
      for (const b of batches) {
        const old = b.before.get(p.id)?.find((k) => b.t < k.until);
        if (!old) continue;
        if (old.type) s.type = old.type;
        if (old.owner !== undefined) s.owner = old.owner;
        if (old.frozen !== undefined) s.frozen = old.frozen > 0;
        if (old.shield !== undefined) s.shield = old.shield;
        if (old.hp !== undefined) s.hp = old.hp;
      }
      return s;
    };
    for (const p of shown.pieces) {
      if (p.cell === null && !p.flight) continue;
      let hidden = false;
      let size = 1;
      for (const b of batches) {
        const from = b.appear.get(p.id);
        if (from === undefined) continue;
        if (b.t < from) hidden = true;
        else size = Math.min(1, 0.2 + ease.outBack(Math.min(1, (b.t - from) / 200)) * 0.8);
      }
      if (hidden) continue;
      const way = this.route(p.id);
      const air = !way && p.flight ? this.flight(p.flight) : null;
      const s = make(p, way?.x ?? air?.at[0] ?? ground.x[p.cell!]!, way?.z ?? air?.at[1] ?? ground.z[p.cell!]!, way !== null || air !== null);
      s.lift = way?.lift ?? air?.lift ?? 0;
      s.size = size * (way?.size ?? 1);
      if (!way) s.lift += this.reminder.lift(p.id) * (this.calm ? 0.25 : 0.75);
      if (p.cell !== null && p.readyAt > now) s.cool = Math.ceil(Math.min(1, (p.readyAt - now) / REALTIME.cooldownMs) * COOL_STEPS) / COOL_STEPS;
      out.push(s);
    }
    for (const b of batches) for (const g of b.ghosts) this.ghost(b, g, make, out);
    // What moves lies above what stands.
    return out.sort((a, b) => Number(a.moving) - Number(b.moving));
  }

  private ghost(b: Batch, g: Ghost, make: (p: Piece, x: number, z: number, moving: boolean) => Sprite, out: Sprite[]): void {
    const k = (b.t - g.at) / g.dur;
    if (k >= 1) return;
    const way = this.route(g.piece.id, b);
    const s = make(g.piece, way?.x ?? g.x, way?.z ?? g.z, way !== null);
    s.id = -g.piece.id - 1;
    s.lift = way?.lift ?? 0;
    if (k > 0) {
      if (g.how === 'fly' && g.to) {
        const e = ease.inOut(k);
        s.x = g.x + (g.to[0] - g.x) * e;
        s.z = g.z + (g.to[1] - g.z) * e;
        s.moving = true;
        s.lift = this.calm ? 0 : 2 * 4 * k * (1 - k);
        s.size = 1 - 0.5 * k * k;
        s.turn = this.calm ? 0 : k * TAU;
        s.alpha = Math.min(1, (1 - k) * 5);
      } else if (g.how === 'pop') {
        s.size = 1 + 0.25 * k;
        s.alpha = 1 - k;
      } else if (g.how === 'fall') {
        s.size = 1 - 0.75 * k * k;
        s.alpha = 1 - k * k;
        s.turn = k * k * 1.4;
      } else if (g.how === 'topple') {
        const fall = Math.max(0, (k - 0.35) / 0.4);
        s.turn = k < 0.35 ? Math.sin(k * 36) * 0.16 : Math.min(1, fall * fall) * 1.7;
        s.alpha = k < 0.78 ? 1 : 1 - (k - 0.78) / 0.22;
      } else s.alpha = 1 - k;
    }
    out.push(s);
  }

  /** Brings the floor up to date. Returns the boxes that were painted again. */
  private cells(): Box[] {
    const { shown, state, batches } = this;
    const fresh = new Uint8Array(state.length);
    for (const c of shown!.cracked) if (!batches.some((b) => b.t < (b.cracksAt.get(c) ?? 0))) fresh[c] = CRACKED;
    for (const c of shown!.holes) {
      const later = batches.some((b) => b.t < (b.fallsAt.get(c) ?? 0));
      // Before a cell falls it was cracked, except where a tile has knocked it out.
      fresh[c] = later ? (state[c] === WHOLE ? WHOLE : CRACKED) : HOLE;
    }
    const changed: Box[] = [];
    for (let c = 0; c < state.length; c++) {
      if (fresh[c] === state[c]) continue;
      state[c] = fresh[c]!;
      if (this.floor) changed.push(this.floor.boxes[c]!);
    }
    for (const box of changed) this.floor!.paint(box);
    return changed;
  }

  // ---- picture ----

  private whole = true;

  private paint(): void {
    const floor = this.floor!;
    const { g, canvas } = this;
    const dirty: Box[] = this.cells();
    const list = this.list();
    const items = new Map<string, Item>();
    for (const item of list) {
      items.set(item.id, item);
      const old = this.items.get(item.id);
      if (old && old.sig === item.sig) continue;
      if (old) dirty.push(old.box);
      dirty.push(item.box);
    }
    this.items.forEach((old, id) => { if (!items.has(id)) dirty.push(old.box); });
    this.items = items;
    const all: Box = [0, 0, canvas.width, canvas.height];
    const boxes = this.whole ? [all] : joined(dirty, all);
    this.whole = false;
    if (boxes.length) this.pictures++;
    for (const box of boxes) {
      const [x, y, w, h] = [box[0], box[1], box[2] - box[0], box[3] - box[1]];
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.drawImage(floor.canvas, x, y, w, h, x, y, w, h);
      for (const item of list) {
        if (!meet(item.box, box)) continue;
        g.save();
        item.draw(g);
        g.restore();
      }
      g.restore();
    }
  }

  /** Everything above the floor, from bottom to top. */
  private list(): Item[] {
    const view = this.shown!;
    const floor = this.floor!;
    const { ground, look, sel, batches, state } = this;
    const u = look.unit;
    const out: Item[] = [];
    const px = (x: number, z: number) => look.at(x, z);
    const around = ([x, y]: Pt, r: number): Box => [Math.floor(x - r), Math.floor(y - r), Math.ceil(x + r), Math.ceil(y + r)];
    const cell = (id: string, c: CellId, sig: string, draw: (g: Ctx, shape: Path2D, at: Pt) => void) => {
      if (!floor.cells[c] || state[c] === HOLE) return;
      out.push({ id: `${id}${c}`, sig, box: floor.boxes[c]!, draw: (g) => draw(g, floor.cells[c]!, floor.centres[c]!) });
    };
    const wash = (id: string, c: CellId, color: string, fill: number, line: number, width = 0.09) =>
      cell(id, c, `${color}${fill}${line}${width}`, (g, shape) => {
        g.fillStyle = g.strokeStyle = color;
        g.globalAlpha = fill;
        g.fill(shape);
        if (!line) return;
        g.clip(shape);
        g.globalAlpha = line;
        g.lineWidth = u * width * 2;
        g.stroke(shape);
      });

    // Before the rim breaks up its edge glows, in a few steps.
    const growl = batches.find((b) => b.rumble >= 0 && b.t >= b.rumble);
    if (growl) {
      const alpha = Math.round(Math.abs(Math.sin(((growl.t - growl.rumble) / 1100) * Math.PI * 2)) * 4) / 4;
      const loop = ground.outline.map(([x, z]) => px(x, z));
      if (alpha > 0) out.push({ id: 'rumble', sig: `${alpha}`, box: boxOf(loop, u * 0.5), draw: (g) => {
        g.globalAlpha = alpha;
        g.lineJoin = 'round';
        g.lineWidth = u * 0.34;
        g.strokeStyle = '#FF7A2A';
        g.stroke(path(loop));
      } });
    }

    // The seat whose turn it is glows on the felt.
    if (view.turn !== null && !this.attract) {
      const seat = view.seats[view.turn];
      if (seat) {
        const r = u * 1.15;
        const at = px(Math.cos(seat.angle) * (ground.radius - 0.75), Math.sin(seat.angle) * (ground.radius - 0.75));
        const { light } = tintOf(seat.seat);
        out.push({ id: 'turn', sig: `${view.turn}`, box: around(at, r), draw: (g) => {
          const glow = g.createRadialGradient(at[0], at[1], 0, at[0], at[1], r);
          glow.addColorStop(0, light);
          glow.addColorStop(0.25, `${light}B0`);
          glow.addColorStop(1, `${light}00`);
          g.fillStyle = glow;
          g.fillRect(at[0] - r, at[1] - r, r * 2, r * 2);
        } });
      }
    }

    const held = this.hill === null ? HILL : tintOf(this.hill).light;
    for (const c of view.hill) wash('hill', c, held, 0.26, 0.85, 0.06);
    if (this.lastMove && !this.realtime) {
      const { from, to, owner } = this.lastMove;
      wash('from', from, tintOf(owner).light, 0.3, 0);
      wash('to', to, tintOf(owner).light, 0.42, 0);
    }
    const bombs = [
      ...view.bombs.filter((x) => !batches.some((b) => b.t < (b.bombsAt.get(x.id) ?? 0))).map((x) => ({ cell: x.cell, turns: x.turnsLeft })),
      ...batches.flatMap((b) => b.bombsUntil.filter((x) => b.t < x.until).map((x) => ({ cell: x.cell, turns: 0 }))),
    ];
    for (const b of bombs) for (const c of [b.cell, ...ground.around(b.cell)]) wash(`danger${b.cell}-`, c, '#FF5A2A', 0.2, 0.7, 0.05);

    if (sel) {
      if (sel.piece !== null) wash('sel', sel.piece, BRASS, 0.5, 1, 0.1);
      for (const c of sel.moves) {
        cell('move', c, '', (g, _, [x, y]) => {
          g.beginPath();
          g.arc(x, y, u * 0.17, 0, TAU);
          g.fillStyle = MOVE;
          g.fill();
          g.lineWidth = Math.max(1.5, u * 0.05);
          g.strokeStyle = '#2A1208';
          g.stroke();
        });
      }
      for (const c of sel.captures) wash('take', c, CAPTURE, 0.42, 1, 0.12);
      for (const c of sel.picks) wash('pick', c, PICK, 0.36, 1, 0.1);
      for (const c of sel.blast?.cells ?? []) wash('blast', c, '#FF5A2A', 0.34, 0.95, 0.08);
    }
    if (this.hovered >= 0) wash('hover', this.hovered, IVORY, 0.12, 0.8, 0.05);

    const pieces = this.sprites();
    this.checks(out, view, pieces, wash);

    for (const p of view.pieces) {
      if (!p.flight) continue;
      const { light } = tintOf(p.owner);
      cell(`land${p.id}-`, p.flight.to, light, (g, shape) => {
        g.clip(shape);
        g.strokeStyle = light;
        g.lineWidth = u * 0.16;
        g.setLineDash([u * 0.16, u * 0.1]);
        g.stroke(shape);
      });
    }

    const effects = (below: boolean) => batches.forEach((b, n) => b.effects.forEach((e, i) => {
      if (b.t < e.at || b.t >= e.at + e.dur || (e.kind === 'drop' || e.kind === 'burn') !== below) return;
      out.push(this.effect(`fx${b.view.round}-${n}-${i}`, e, (b.t - e.at) / e.dur));
    }));
    effects(true);
    for (const s of pieces) out.push(this.token(s, px(s.x, s.z)));
    // A piece hides most of its cell, so what is said about it goes around it.
    if (sel) {
      const halos: [CellId, string][] = [...sel.captures.map((c): [CellId, string] => [c, CAPTURE]), ...sel.picks.map((c): [CellId, string] => [c, PICK])];
      if (sel.piece !== null) halos.push([sel.piece, MOVE]);
      const blown = sel.blast ? view.pieces.filter((p) => p.cell !== null && p.cell !== sel.piece && sel.blast!.pieces.includes(p.id)) : [];
      const colors = new Map([...halos, ...blown.map((p): [CellId, string] => [p.cell!, '#FF7A2A'])]);
      for (const [c, color] of colors) if (view.pieces.some((p) => p.cell === c)) out.push(this.halo(c, color));
    }
    for (const b of bombs) out.push(this.bomb(b.cell, b.turns));
    if (view.potMaxHp > 0 && view.config.mode === 'caydanlik') this.pot(out, view);

    const plans = sel && !batches.some((b) => b.arrows.length) ? sel.plans.map((p) => ({ ...p, seat: this.mySeat ?? 0 })) : [];
    const arrows = [...plans, ...batches.flatMap((b) => b.arrows.filter((a) => b.t >= a.at && b.t < a.until))];
    for (const a of arrows) out.push(this.arrow(a.from, a.to, tintOf(a.seat).light));
    const { moves, alpha } = this.reminder.arrows();
    for (const m of moves) out.push(this.arrow(m.from, m.to, tintOf(m.seat).light, Math.ceil(alpha * 12) / 12, m.captured));

    this.drinkItems(out, view);
    this.diceItems(out, view);
    effects(false);
    return out;
  }

  private token(s: Sprite, [x, y]: Pt): Item {
    const u = this.look.unit;
    const boss = s.boss ? 1.12 : 1;
    const r = this.tokens.radius * s.size * boss * (1 + s.lift * 0.16);
    const up = s.lift * u * 0.2;
    // At rest the picture lies on whole pixels and stays sharp.
    const sharp = !s.moving && !s.turn && up === 0 && Math.abs(r - this.tokens.radius) < 0.01;
    const pic = this.tokens.get(s.type, s.owner, s.frozen, s.cool > 0);
    const half = r * TOKEN_REACH;
    const reach = Math.ceil(Math.max(half, s.shield || s.cool > 0 ? r * 1.32 : 0) + 2);
    const pips = s.boss ? s.hp : 0;
    return {
      id: `p${s.id}`,
      // What moves lies on top, so coming to rest changes the picture too.
      sig: [x.toFixed(2), y.toFixed(2), r.toFixed(2), up.toFixed(2), s.moving, sharp, s.type, s.owner, s.alpha.toFixed(2), s.turn.toFixed(2), s.cool, s.frozen, s.shield, pips].join(),
      box: [Math.floor(x - reach), Math.floor(y - reach - up - (pips ? r * 0.3 : 0)), Math.ceil(x + reach), Math.ceil(y + reach)],
      draw: (g) => {
        g.globalAlpha = Math.max(0, s.alpha);
        if (up > 0.5) {
          g.fillStyle = 'rgba(12,4,0,0.28)';
          g.beginPath();
          g.ellipse(x, y + r * 0.1, r * 0.9, r * 0.86, 0, 0, TAU);
          g.fill();
        }
        g.translate(x, y - up);
        if (s.turn) g.rotate(s.turn);
        if (sharp) g.drawImage(pic, Math.round(x - pic.width / 2) - x, Math.round(y - pic.height / 2) - y);
        else g.drawImage(pic, -half, -half, half * 2, half * 2);
        if (s.cool > 0) {
          g.lineWidth = r * 0.2;
          g.strokeStyle = 'rgba(16,8,4,0.75)';
          g.beginPath();
          g.arc(0, 0, r * 1.1, 0, TAU);
          g.stroke();
          g.strokeStyle = tintOf(s.owner).light;
          g.lineWidth = r * 0.14;
          g.beginPath();
          // Fills up until the piece is ready again.
          g.arc(0, 0, r * 1.1, -Math.PI / 2, -Math.PI / 2 + (1 - s.cool) * TAU);
          g.stroke();
        }
        if (s.shield) {
          g.strokeStyle = '#FFE08A';
          g.lineWidth = r * 0.13;
          g.beginPath();
          for (let i = 0; i <= 6; i++) g.lineTo(Math.sin((i / 6) * TAU) * r * 1.2, -Math.cos((i / 6) * TAU) * r * 1.2);
          g.closePath();
          g.stroke();
          g.fillStyle = 'rgba(255,214,110,0.2)';
          g.fill();
        }
        for (let i = 0; i < pips; i++) {
          g.beginPath();
          g.arc((i - (pips - 1) / 2) * r * 0.5, -r * 1.12, r * 0.18, 0, TAU);
          g.fillStyle = '#FF7A2A';
          g.fill();
          g.lineWidth = 1.5;
          g.strokeStyle = '#1D0B05';
          g.stroke();
        }
      },
    };
  }

  /** Kings under attack: cell, attackers, the way between them, and in realtime the seconds left. */
  private checks(out: Item[], view: GameView, pieces: Sprite[], wash: (id: string, c: CellId, color: string, fill: number, line: number, width?: number) => void): void {
    const { ground, look, batches } = this;
    const u = look.unit;
    const clock = performance.now();
    const list: { seat: Seat; by: readonly number[]; cell: CellId | null; until: number | null; down: boolean }[] = [];
    for (const b of batches) for (const f of b.fallen) if (b.t < f.until) list.push({ ...f, until: null, down: true });
    for (const c of view.checks) {
      if (batches.some((b) => b.t < (b.checksAt.get(c.seat) ?? 0)) || list.some((x) => x.seat === c.seat)) continue;
      const king = view.pieces.find((p) => p.type === 'K' && p.owner === c.seat);
      list.push({ seat: c.seat, by: c.by, cell: king?.cell ?? null, until: c.until, down: false });
    }
    let own = false;
    for (const c of list) {
      if (!this.checkSince.has(c.seat)) this.checkSince.set(c.seat, clock);
      const mine = c.seat === this.mySeat;
      own ||= mine;
      if (c.cell === null) continue;
      const strong = mine || c.down;
      const beats = !this.calm && clock - this.checkSince.get(c.seat)! < PULSE_MS;
      const bright = beats && Math.floor(this.now() / (TICK_MS * 2)) % 2 === 1;
      wash('king', c.cell, ALARM, bright ? 0.95 : strong ? 0.75 : 0.55, 1, strong ? 0.13 : 0.08);
      const king: Pt = [ground.x[c.cell]!, ground.z[c.cell]!];
      for (const id of c.by) {
        const a = pieces.find((s) => s.id === id);
        const from = view.pieces.find((p) => p.id === id)?.cell ?? null;
        if (!a || from === null) continue;
        wash(`foe${c.seat}-`, from, ALARM, 0.3, 1, 0.08);
        const way = routeOf(ground, a.type, from, c.cell);
        way[0] = [a.x, a.z];
        way[way.length - 1] = king;
        out.push(this.trail(`trail${c.seat}-${id}`, way.map(([x, z]) => look.at(x, z)), strong));
      }
      if (c.until === null) continue;
      const left = Math.max(0, c.until - this.now());
      // While a rescuer is in the air the deadline moves back; the ring fills up again step by step.
      const before = this.burning.get(c.seat) ?? c.until;
      const until = c.until <= before || this.calm ? c.until : before + (c.until - before) * 0.5;
      this.burning.set(c.seat, c.until - until < 60 ? c.until : until);
      const share = Math.ceil(Math.min(1, Math.max(0, until - this.now()) / REALTIME.checkMs) * 64) / 64;
      const digit = Math.min(9, Math.ceil(left / 1000));
      const at = look.at(...king);
      const r = u * (mine ? 0.78 : 0.68) * Math.max(0.8, ground.pieceSize);
      const color = left < 2500 ? '#FF5A2A' : '#FFC247';
      const box: Box = [Math.floor(at[0] - r * 1.2), Math.floor(at[1] - r * 1.95), Math.ceil(at[0] + r * 1.2), Math.ceil(at[1] + r * 1.2)];
      // Above the pieces, so it goes in at the end.
      this.late.push({ id: `fuse${c.seat}`, sig: `${share}${digit}${color}${at}`, box, draw: (g) => {
        g.lineWidth = r * 0.22;
        g.strokeStyle = 'rgba(16,6,2,0.8)';
        g.beginPath();
        g.arc(at[0], at[1], r, 0, TAU);
        g.stroke();
        g.lineWidth = r * 0.14;
        g.strokeStyle = color;
        g.beginPath();
        g.arc(at[0], at[1], r, -Math.PI / 2, -Math.PI / 2 + share * TAU);
        g.stroke();
        this.number(g, String(digit), at[0], at[1] - r * 1.42, r * 0.42, '#FFE7C8', '#7A0F0A');
      } });
    }
    for (const seat of this.checkSince.keys()) if (!list.some((c) => c.seat === seat)) this.checkSince.delete(seat);
    for (const seat of this.burning.keys()) if (!view.checks.some((c) => c.seat === seat)) this.burning.delete(seat);
    if (this.siren) this.siren.style.display = own && !this.attract ? 'block' : 'none';
  }

  private late: Item[] = [];

  /** A round badge with a number in it. */
  private number(g: Ctx, text: string, x: number, y: number, r: number, ink: string, back: string): void {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fillStyle = back;
    g.fill();
    g.lineWidth = Math.max(1, r * 0.14);
    g.strokeStyle = ink;
    g.stroke();
    g.font = `400 ${r * 1.35}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = ink;
    g.fillText(text, x, y + r * 0.08);
  }

  private trail(id: string, way: Pt[], strong: boolean): Item {
    const u = this.look.unit;
    return { id, sig: `${way.map((p) => p.map((v) => v.toFixed(2))).join()}${strong}`, box: boxOf(way, u * 0.3), draw: (g) => {
      const line = () => {
        g.beginPath();
        way.forEach((p, i) => { if (i) g.lineTo(...p); else g.moveTo(...p); });
        g.stroke();
      };
      g.lineJoin = 'round';
      g.globalAlpha = strong ? 1 : 0.8;
      g.strokeStyle = 'rgba(24,4,2,0.75)';
      g.lineWidth = u * 0.34;
      line();
      g.strokeStyle = ALARM;
      g.lineWidth = u * 0.24;
      line();
      // Arrowheads towards the king.
      g.strokeStyle = '#FFE2D2';
      g.lineWidth = Math.max(1.5, u * 0.07);
      for (let i = 1; i < way.length; i++) {
        const [p, q] = [way[i - 1]!, way[i]!];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const [dx, dy] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
        for (let d = u * 0.35; d < l - u * 0.2; d += u * 0.42) {
          const [x, y] = [p[0] + dx * d, p[1] + dy * d];
          g.beginPath();
          g.moveTo(x - (dx + dy) * u * 0.09, y - (dy - dx) * u * 0.09);
          g.lineTo(x, y);
          g.lineTo(x - (dx - dy) * u * 0.09, y - (dy + dx) * u * 0.09);
          g.stroke();
        }
      }
    } };
  }

  private halo(cell: CellId, color: string): Item {
    const u = this.look.unit;
    const [x, y] = this.floor!.centres[cell] ?? [0, 0];
    const r = this.tokens.radius * 1.06;
    const reach = r + u * 0.1;
    return { id: `halo${cell}`, sig: color, box: [Math.floor(x - reach), Math.floor(y - reach), Math.ceil(x + reach), Math.ceil(y + reach)], draw: (g) => {
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.lineWidth = Math.max(4, u * 0.17);
      g.strokeStyle = 'rgba(22,6,2,0.85)';
      g.stroke();
      g.lineWidth = Math.max(2.5, u * 0.11);
      g.strokeStyle = color;
      g.stroke();
    } };
  }

  /** `captured`: with a small cross where the piece fell. */
  private arrow(from: CellId, to: CellId, color: string, alpha = 1, captured = false): Item {
    const u = this.look.unit;
    const { centres } = this.floor!;
    const [p, q]: [Pt, Pt] = [centres[from] ?? [0, 0], centres[to] ?? [0, 0]];
    return { id: `arrow${from}-${to}-${color}`, sig: `${p}${q}${alpha}${captured}`, box: boxOf([p, q], u * 0.75), draw: (g) => {
      g.globalAlpha = alpha;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const [dx, dy] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
      const tip: Pt = [q[0] - dx * u * 0.1, q[1] - dy * u * 0.1];
      const neck: Pt = [tip[0] - dx * u * 0.42, tip[1] - dy * u * 0.42];
      const shape = new Path2D();
      const side = (at: Pt, w: number, s: number): Pt => [at[0] - dy * w * s * u, at[1] + dx * w * s * u];
      const points = [side(p, 0.07, 1), side(neck, 0.07, 1), side(neck, 0.23, 1), tip, side(neck, 0.23, -1), side(neck, 0.07, -1), side(p, 0.07, -1)];
      points.forEach((k, i) => { if (i) shape.lineTo(...k); else shape.moveTo(...k); });
      shape.closePath();
      g.lineJoin = 'round';
      g.lineWidth = Math.max(2, u * 0.09);
      g.strokeStyle = 'rgba(20,8,2,0.85)';
      g.stroke(shape);
      g.fillStyle = color;
      g.fill(shape);
      if (!captured) return;
      const [x, y] = [q[0] + u * 0.36, q[1] - u * 0.36];
      const r = u * 0.24;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fillStyle = '#7A0F0A';
      g.fill();
      g.lineWidth = Math.max(1.5, u * 0.05);
      g.strokeStyle = color;
      g.stroke();
      g.strokeStyle = '#FFE7C8';
      g.lineCap = 'round';
      g.lineWidth = Math.max(1.5, u * 0.07);
      g.beginPath();
      for (const s of [1, -1]) {
        g.moveTo(x - r * 0.42, y - r * 0.42 * s);
        g.lineTo(x + r * 0.42, y + r * 0.42 * s);
      }
      g.stroke();
    } };
  }

  private bomb(cell: CellId, turns: number): Item {
    const u = this.look.unit;
    const [x, y] = this.floor!.centres[cell] ?? [0, 0];
    const r = u * 0.34 * this.ground.pieceSize;
    return { id: `bomb${cell}`, sig: `${turns}${x},${y}`, box: [Math.floor(x - r * 1.5), Math.floor(y - r * 2), Math.ceil(x + r * 1.9), Math.ceil(y + r * 1.5)], draw: (g) => {
      g.strokeStyle = '#E3C48A';
      g.lineWidth = r * 0.16;
      g.beginPath();
      g.moveTo(x + r * 0.5, y - r * 0.75);
      g.quadraticCurveTo(x + r * 0.9, y - r * 1.5, x + r * 1.35, y - r * 1.15);
      g.stroke();
      g.fillStyle = '#FF7A2A';
      g.beginPath();
      g.arc(x + r * 1.38, y - r * 1.15, r * 0.24, 0, TAU);
      g.fill();
      const body = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      body.addColorStop(0, '#6B6F78');
      body.addColorStop(0.5, '#23262D');
      body.addColorStop(1, '#0C0D10');
      g.fillStyle = body;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
      if (turns > 0) this.number(g, String(turns), x, y, r * 0.62, '#FFE7C8', '#8A1A0C');
    } };
  }

  private pot(out: Item[], view: GameView): void {
    const { ground, look } = this;
    const hit = this.batches.find((b) => b.potHit >= 0);
    const hp = hit && hit.t < hit.potHit ? hit.potBefore : view.potHp;
    const [x, y] = look.at(0, 0);
    const r = look.unit * ground.room(view.potCells) * 0.86;
    const shake = hit && hit.t > hit.potHit && hit.t < hit.potHit + 320 ? Math.sin(hit.t * 0.09) * r * 0.12 * (1 - (hit.t - hit.potHit) / 320) : 0;
    if (hp <= 0 && !hit) return;
    const reach = r * 1.75;
    out.push({ id: 'pot', sig: `${hp}${shake.toFixed(1)}`, box: [Math.floor(x - reach), Math.floor(y - reach), Math.ceil(x + reach), Math.ceil(y + reach)], draw: (g) => {
      // One stroke of the ring for every hit it can still take.
      g.lineWidth = r * 0.16;
      for (let i = 0; i < view.potMaxHp; i++) {
        g.beginPath();
        g.arc(x, y, r * 1.22, -Math.PI / 2 + ((i + 0.12) / view.potMaxHp) * TAU, -Math.PI / 2 + ((i + 0.88) / view.potMaxHp) * TAU);
        g.strokeStyle = i < hp ? (hp <= view.potMaxHp * 0.3 ? '#FF5A2A' : '#FFD071') : 'rgba(20,8,2,0.7)';
        g.stroke();
      }
      g.translate(x + shake, y);
      drawPot(g, r, 1 - hp / view.potMaxHp);
    } });
  }

  private drinkItems(out: Item[], view: GameView): void {
    const { look, spots } = this;
    const clock = performance.now();
    const { unit } = look;
    /** A picture around a point on the table; `k` is the size of one of its units. */
    const put = (id: string, sig: string, at: Pt, reach: number, k: number, draw: (g: Ctx) => void) => {
      const [x, y] = look.at(...at);
      const r = reach * k;
      out.push({ id, sig: `${sig}${x.toFixed(1)},${y.toFixed(1)}`, box: [Math.floor(x - r), Math.floor(y - r), Math.ceil(x + r), Math.ceil(y + r)], draw: (g) => {
        g.translate(x, y);
        g.scale(k, k);
        draw(g);
      } });
    };
    const top: (() => void)[] = [];
    this.faces.at.forEach((at, i) => {
      const s = view.seats[i];
      if (!s) return;
      const on = view.turn === i;
      const k = (clock - (this.hits.get(i) ?? -Infinity)) / HIT_MS;
      if (k >= 1) this.hits.delete(i);
      const juice = k < 1 ? Math.min(1, (1 - k) * 2.2) : 0;
      put(`face${i}`, [this.portraits.version[i], s.alive, on, juice.toFixed(2)].join(), at, 1.75, unit * this.faces.r[i]!, (g) => {
        drawFrame(g, (r) => this.portraits.draw(g, i, r), { out: !s.alive, glow: on ? tintOf(i).light : null, juice });
      });
    });
    spots.forEach((spot, i) => {
      const s = view.seats[i];
      if (!s) return;
      const left = this.attract ? undefined : this.simits[i];
      if (left !== undefined) put(`simit${i}`, `${left}`, this.beside[i]!.simit, 0.56, unit, (g) => drawSimit(g, left));
      // What stands lower in the picture is in front.
      const [, ownY] = look.at(...spot);
      const [, trayY] = look.at(...this.beside[i]!.tray);
      if (trayY <= ownY) this.guestItems(put, i, clock);
      else top.push(() => this.guestItems(put, i, clock));

      const k = (unit * 1.6) / 56;
      const kind: Drink = this.attract ? (['cay', 'kahve', 'oralet', 'cay', 'kahve', 'limonata'] as const)[i] ?? 'cay' : this.drinks[i] ?? 'cay';
      let lift = 0;
      let tilt = 0;
      const part = (t: number, from: number, to: number) => ease.inOut(Math.min(1, Math.max(0, (t - from) / (to - from))));
      const since = this.sipAt.get(i);
      if (since !== undefined) {
        const t = clock - since;
        if (t >= SIP.end) this.sipAt.delete(i);
        else {
          lift = 10 * part(t, 0, SIP.lift) * (1 - part(t, SIP.back - 60, SIP.down)) + Math.sin(Math.max(0, (t - SIP.down) / (SIP.end - SIP.down)) * Math.PI) * 0.8;
          // The owner sits on the outer side.
          const [ox] = look.at(Math.cos(s.angle), Math.sin(s.angle));
          if (!this.calm) tilt = 0.4 * part(t, SIP.lift - 60, SIP.tilt) * (1 - part(t, SIP.hold, SIP.back)) * (ox < look.x - unit * 0.3 ? -1 : 1);
        }
      }
      let turned = this.turned.has(i) ? 1 : 0;
      const start = this.turnAt.get(i);
      if (start !== undefined) {
        turned = Math.min(1, Math.max(0, (clock - start) / TURN_MS));
        lift += Math.sin(turned * Math.PI) * 9;
        if (turned >= 1) this.turnAt.delete(i);
      }
      const [time, total] = this.time(view, s.deadline);
      const level = time > 0 ? Math.min(1, Math.ceil((time / total) * LEVEL_STEPS) / LEVEL_STEPS) : s.deadline !== null ? 0 : 1;
      const drink = { kind, level, out: !s.alive, turned, lift, tilt };
      const sig = [kind, level, s.alive, lift.toFixed(1), tilt.toFixed(2), turned.toFixed(2)].join();
      const stand = (g: Ctx, only?: 'under' | 'vessel') => {
        g.translate(-20, -28);
        drawDrink(g, drink, only);
      };
      const clink = this.clinks.get(i);
      if (!clink) {
        put(`drink${i}`, sig, spot, 58, k, (g) => stand(g));
        return;
      }
      const t = clock - clink.since;
      if (t >= CLINK.there && clink.hit) {
        clink.hit = false;
        this.spark('spray', [Math.cos(clink.angle) * clink.radius, Math.sin(clink.angle) * clink.radius], 0.8, '#FFF1D0', 300);
      }
      if (t >= CLINK.end) this.clinks.delete(i);
      const go = Math.min(1, t / CLINK.there);
      const way = Math.min(go * go * (2.6 - 1.6 * go), 1 - part(t, CLINK.back, CLINK.down));
      const a0 = Math.atan2(spot[1], spot[0]);
      let turn = clink.angle - a0;
      turn -= Math.round(turn / TAU) * TAU;
      const a = a0 + (turn - clink.side * (0.36 / clink.radius)) * way;
      const far = Math.hypot(...spot) * (1 - way) + clink.radius * way;
      const at: Pt = [Math.cos(a) * far, Math.sin(a) * far];
      const [x0] = look.at(...at);
      const [x1] = look.at(Math.cos(clink.angle) * clink.radius, Math.sin(clink.angle) * clink.radius);
      drink.tilt = 0.3 * part(t, CLINK.there - 190, CLINK.there) * (1 - part(t, CLINK.back - 60, CLINK.back + 260)) * (x1 >= x0 ? 1 : -1);
      drink.lift = 5 * way;
      put(`stand${i}`, `${kind}`, spot, 44, k, (g) => stand(g, 'under'));
      top.push(() => put(`drink${i}`, `${sig}${t.toFixed(0)}`, at, 58, k, (g) => stand(g, 'vessel')));
    });
    for (const add of top) add();
    this.thrownItems(put, view, clock);
    out.push(...this.late.splice(0));
  }

  /** Zar: the dice as they lie, or on their way, or those of the seat before until they are taken. */
  private diceItems(out: Item[], view: GameView): void {
    const { look, ground, dice } = this;
    if (!dice || this.attract) return;
    const batch = this.batches.at(-1);
    let faces = view.dice ?? null;
    let { turn, round } = view;
    let k = 1;
    let size = 1;
    if (batch?.dice && batch.t >= batch.dice.at) {
      k = Math.min(1, (batch.t - batch.dice.at) / batch.dice.dur);
      if (this.calm) [size, k] = [k, 1];
    } else if (batch && batch.t < batch.diceUntil && batch.old.dice) {
      ({ turn, round } = batch.old);
      faces = batch.old.dice;
      size = Math.min(1, (batch.diceUntil - batch.t) / 150);
    } else if (batch?.dice) return;
    if (!faces || turn === null || !dice.at[turn] || size <= 0) return;
    const angles = view.seats.map((s) => s.angle);
    const viewer = angles[this.mySeat ?? 0] ?? Math.PI / 2;
    const roll = throwOf(turn, faces, angles[turn]!, dice, ground.frame, ground.radius, viewer, seedOf(round, turn));
    for (const die of [0, 1] as const) {
      const pose = poseOfDie(roll, die, k);
      const [x, y] = look.at(pose.x, pose.z);
      const edge = dice.size * size;
      const r = (edge * 1.25 + pose.lift * 0.5) * look.unit + 2;
      out.push({
        id: `die${die}`, sig: [x.toFixed(1), y.toFixed(1), k.toFixed(3), size.toFixed(2), faces[die], turn, round, look.unit.toFixed(2)].join(),
        box: [Math.floor(x - r), Math.floor(y - r), Math.ceil(x + r), Math.ceil(y + r)], draw: (g) => drawDie(g, look, pose, edge),
      });
    }
  }

  private guestItems(put: Put, seat: Seat, clock: number): void {
    const guest = this.guests.get(seat);
    if (!guest || this.attract) return;
    const gone = guest.leaving ? Math.min(1, Math.max(0, (clock - guest.leaving) / TRAY_MS)) : 0;
    if (gone >= 1) {
      this.guests.delete(seat);
      return;
    }
    const k = Math.min(ease.out(Math.min(1, (clock - guest.since) / TRAY_MS)), 1 - ease.in(gone));
    const [x, z] = this.beside[seat]!.tray;
    const l = Math.hypot(x, z) || 1;
    const out = (1 - k) * 2.6;
    const full = !(guest.taken && clock > guest.leaving);
    const { unit } = this.look;
    put(`tray${seat}`, `${guest.drink}${full}`, [x + (x / l) * out, z + (z / l) * out], 1.45, unit, (g) => {
      g.save();
      g.scale(0.86, 0.86);
      drawTray(g);
      g.restore();
      if (!full) return;
      const s = 1.3 / 56;
      g.scale(s, s);
      g.translate(-20, -42);
      drawDrink(g, { kind: guest.drink, level: 1, out: false, turned: 0, lift: 0, tilt: 0 });
    });
  }

  private spark(kind: Effect['kind'], [x, z]: Pt, reach: number, color: string, dur: number): void {
    if (this.calm) return;
    this.sparks.push({ id: this.sparkCount++, e: { kind, at: 0, dur, x, z, reach, color, seed: x * 7 + z }, since: performance.now() });
  }

  /** What people throw at each other and do at their place. */
  private thrownItems(put: Put, view: GameView, clock: number): void {
    const { look, ground } = this;
    const { unit } = look;
    const target = (act: Act): Pt => {
      const seat = act.to ?? act.from;
      if (act.kind === 'seker') return this.spots[seat] ?? [0, 0];
      return (act.kind === 'domates' ? this.faces.at[seat] : undefined) ?? this.beside[seat]?.land ?? [0, 0];
    };
    for (const act of this.antics.step(clock, this.calm)) {
      const at = target(act);
      if (act.kind === 'terlik') this.spark('spray', at, 0.95, '#FFF1D0', 280);
      else if (act.kind === 'domates') {
        if (this.faces.at[act.to!]) this.hits.set(act.to!, clock);
        this.spark('shards', at, 1.2, '#C4200F', 420);
      }
      else if (act.kind === 'seker') this.spark('spray', at, 0.5, '#FFFDF6', 320);
      else if (act.kind === 'gul') this.spark('shards', at, 0.7, '#DB3349', 520);
      else if (act.kind === 'tas') {
        this.spark('ring', at, 1.7, '#FFE2A0', 340);
        this.jolt();
      }
    }
    for (const act of this.antics.acts) {
      const pose = poseOf(act, clock, this.calm);
      if (act.kind === 'seker' && pose.since >= 0 && !this.calm) continue;
      // It bursts on the picture.
      if (act.kind === 'domates' && pose.since >= 0 && this.faces.at[act.to!]) continue;
      const [tx, tz] = target(act);
      const a = view.seats[act.from]?.angle ?? 0;
      const [fx, fz] = isThrown(act.kind) ? [Math.cos(a) * (ground.radius - 0.5), Math.sin(a) * (ground.radius - 0.5)] : [tx, tz];
      const [dx, dz] = [tx - fx, tz - fz];
      const l = Math.hypot(dx, dz) || 1;
      const at: Pt = [fx + dx * pose.way - (dz / l) * pose.drift, fz + dz * pose.way + (dx / l) * pose.drift];
      const [x0, y0] = look.at(fx, fz);
      const [x1, y1] = look.at(tx, tz);
      const turn = isThrown(act.kind) ? Math.atan2(y1 - y0, x1 - x0) : 0;
      // Higher means nearer to the eye: larger, and further from its shadow.
      const size = pose.size * (1 + pose.up * 0.16);
      const flat = act.kind === 'domates' && pose.since >= 0;
      const claps = act.kind === 'alkis' ? Math.floor(Math.max(0, pose.since) / CLAP_MS + 0.5) : 0;
      if (claps > (act.claps ?? 0) && pose.alpha === 1) this.spark('spray', at, 0.72, '#FFE2A0', 150);
      act.claps = claps;
      const values = [pose.up, pose.spin, pose.lean, size, pose.alpha, pose.open].map((v) => v.toFixed(3)).join();
      put(`act${act.id}`, `${values}${flat}`, at, 1.05 + pose.up * 0.75, unit, (g) => {
        g.globalAlpha = Math.max(0, pose.alpha);
        if (pose.up > 0.04 && act.kind !== 'nazarlik') {
          g.fillStyle = 'rgba(0,10,6,0.3)';
          g.beginPath();
          g.ellipse(0, 0.06, 0.32 * pose.size, 0.24 * pose.size, 0, 0, TAU);
          g.fill();
        }
        g.translate(0, -pose.up * 0.42);
        g.scale(size, size);
        drawThing(g, act.kind, pose, turn, tintOf(act.from).body, act.seed);
      });
    }
    this.sparks = this.sparks.filter((s) => clock - s.since < s.e.dur);
    this.sparks.forEach((s) => this.late.push(this.effect(`spark${s.id}`, s.e, (clock - s.since) / s.e.dur)));
  }

  /** The whole table jumps once when a tile is slammed down. */
  private jolt(): void {
    if (this.calm) return;
    this.canvas.style.top = '4px';
    setTimeout(() => { this.canvas.style.top = '0'; }, 70);
  }

  private effect(id: string, e: Effect, k: number): Item {
    const { look, floor } = this;
    const u = look.unit;
    const [x, y] = look.at(e.x, e.z);
    const r = Math.ceil(((e.cell === undefined ? e.reach : this.ground.shapes.outer[e.cell] ?? 1) + 0.35) * u);
    const box: Box = [Math.floor(x - r), Math.floor(y - r), Math.ceil(x + r), Math.ceil(y + r)];
    const draw = (g: Ctx): void => {
      if (e.kind === 'ring') {
        g.globalAlpha = (1 - k) * 0.95;
        g.strokeStyle = e.color;
        g.lineWidth = Math.max(1.5, u * 0.14 * (1 - k * 0.7));
        g.beginPath();
        g.arc(x, y, u * (0.3 + (e.reach - 0.3) * ease.out(k)), 0, TAU);
        g.stroke();
      } else if (e.kind === 'spray') {
        // Short strokes that fly outwards and leave the middle free.
        g.globalAlpha = 1 - k * k;
        g.strokeStyle = e.color;
        g.lineCap = 'round';
        g.lineWidth = Math.max(1.5, u * 0.07 * (1 - k * 0.5));
        g.beginPath();
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU + (e.seed ?? 0);
          const far = u * e.reach * (0.55 + 0.45 * ease.out(k));
          g.moveTo(x + Math.cos(a) * far * 0.8, y + Math.sin(a) * far * 0.8);
          g.lineTo(x + Math.cos(a) * far, y + Math.sin(a) * far);
        }
        g.stroke();
      } else if (e.kind === 'shards') {
        g.globalAlpha = 1 - k * k;
        for (let i = 0; i < 9; i++) {
          const a = i * 2.399 + (e.seed ?? 0);
          const far = u * e.reach * (0.45 + ((i * 0.37) % 0.55)) * ease.out(k);
          shard(g, x + Math.cos(a) * far, y + Math.sin(a) * far, u * (0.2 - 0.1 * k) * (0.7 + ((i * 0.53) % 0.6)), a + k * 5, i % 3 ? e.color : '#F7DFB0');
        }
      } else if (e.kind === 'burn') {
        const shape = floor!.cells[e.cell!];
        if (!shape) return;
        g.globalAlpha = 0.85 * (1 - k);
        g.fillStyle = k < 0.3 ? '#FFE2A0' : e.color;
        g.fill(shape);
      } else if (e.kind === 'drop') {
        // The fallen cell gets smaller as it goes down.
        const s = 1 - 0.7 * k * k;
        g.globalAlpha = 1 - k * k;
        g.translate(x, y);
        g.rotate(k * k * 0.7);
        g.scale(s, s);
        g.translate(-x, -y);
        g.fillStyle = WOODS[this.ground.board.cells[e.cell!]?.shade ?? 0];
        const shape = floor!.cells[e.cell!];
        if (shape) g.fill(shape);
      } else {
        const inOut = Math.min(1, k / 0.18, (1 - k) / 0.2);
        const [w, h] = [u * 2.3, u * 1.5];
        g.globalAlpha = Math.max(0, inOut);
        g.translate(x, y - u * 0.2 * ease.out(Math.min(1, k / 0.18)));
        g.fillStyle = 'rgba(10,4,0,0.4)';
        g.fillRect(-w / 2 + u * 0.06, -h / 2 + u * 0.1, w, h);
        g.fillStyle = '#F3E9D2';
        g.fillRect(-w / 2, -h / 2, w, h);
        g.strokeStyle = '#B99A62';
        g.lineWidth = Math.max(1, u * 0.05);
        g.strokeRect(-w / 2 + u * 0.08, -h / 2 + u * 0.08, w - u * 0.16, h - u * 0.16);
        const name = TILES[e.tile!].name.toLocaleUpperCase('tr');
        g.fillStyle = '#B51F2E';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        let size = u * 0.62;
        g.font = `400 ${size}px ${FONT}`;
        size *= Math.min(1, (w * 0.82) / g.measureText(name).width);
        g.font = `400 ${size}px ${FONT}`;
        g.fillText(name, 0, u * 0.04);
      }
    };
    return { id, sig: k.toFixed(3), box: e.kind === 'card' ? boxOf([[x, y]], u * 1.7) : box, draw };
  }
}

type Put = (id: string, sig: string, at: Pt, reach: number, k: number, draw: (g: Ctx) => void) => void;

const boxOfPoints = (points: readonly Pt[]): Box => [
  Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1])),
];

/** Fewer boxes that cover the same places: overlapping ones become one, unless that would paint much more. */
function joined(boxes: readonly Box[], all: Box): Box[] {
  const out: Box[] = [];
  const area = (b: Box) => (b[2] - b[0]) * (b[3] - b[1]);
  for (const raw of boxes) {
    let b: Box = [Math.max(all[0], raw[0]), Math.max(all[1], raw[1]), Math.min(all[2], raw[2]), Math.min(all[3], raw[3])];
    if (b[0] >= b[2] || b[1] >= b[3]) continue;
    for (let i = 0; i < out.length; i++) {
      const o = out[i]!;
      if (!meet(o, b)) continue;
      const both: Box = [Math.min(o[0], b[0]), Math.min(o[1], b[1]), Math.max(o[2], b[2]), Math.max(o[3], b[3])];
      if (area(both) > (area(o) + area(b)) * 1.25) continue;
      b = both;
      out.splice(i, 1);
      i = -1;
    }
    out.push(b);
  }
  return out;
}

const sameBoard = (a: GameView, b: GameView) =>
  a.board.kind === b.board.kind && a.board.size === b.board.size && a.config.mode === b.config.mode && a.seats.length === b.seats.length
  && a.seats.every((s, i) => s.angle === b.seats[i]!.angle);
