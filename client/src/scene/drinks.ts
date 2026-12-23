import {
  BufferAttribute, CircleGeometry, Color, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, Group, InstancedBufferAttribute,
  InstancedMesh, LatheGeometry, Matrix4, MeshStandardMaterial, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import type { BufferGeometry, Material } from 'three';
import { FRUIT_AT, GLASS, Glasses, RECIPES } from './bar';
import type { Mixed, Vessel } from './bar';
import { FELT_Y } from './board';
import type { BoardModel } from './board';
import {
  coffeeMaterial, glassMaterials, lokumMaterial, porcelainMaterial, teaMaterial, teaSurfaceMaterial, twice,
} from './materials';
import type { Inside, Uniforms } from './materials';
import { merge, tagged } from './pieces';
import { besideDrink, reachOf, WATER_AT } from './shape';
import type { Faces, Pt } from './shape';
import { Copies, crumbs, plate, simitBite, tray } from './solids';
import { PAINT_PLAIN, porcelainPainting } from './textures';
import { ease } from './timeline';
import { SIMIT_BITES } from './types';
import type { Drink } from './types';

/** The coffee cup, a tulip on a small foot, inside and outside. */
const CUP_IN: Inside = [[0.075, 0.0], [0.082, 0.11], [0.115, 0.19], [0.19, 0.262], [0.32, 0.309], [0.46, 0.332], [0.57, 0.352], [0.606, 0.362]];
const CUP_OUT: Inside = [
  [0.02, 0.0], [0.02, 0.15], [0.0, 0.165], [0.0, 0.19], [0.025, 0.198], [0.05, 0.203], [0.09, 0.245], [0.17, 0.297], [0.32, 0.342],
  [0.46, 0.362], [0.56, 0.376], [0.6, 0.386], [0.614, 0.381], [0.617, 0.372],
];
const TUMBLER_IN: Inside = [[0.05, 0.0], [0.055, 0.118], [0.09, 0.128], [0.58, 0.158]];

/** The foot of a vessel on its saucer. */
const REST = 0.054;
const VESSELS: Record<Drink, Vessel> = {
  cay: { lean: 0.5, low: 0.07, full: 1.1, rim: 1.32, mouth: 0.33, pivot: 0.72, rest: REST, steam: 1, shine: 0.55 },
  kahve: { lean: 0.78, low: 0.115, full: 0.53, rim: 0.606, mouth: 0.362, pivot: 0.33, rest: REST, steam: 0.7, shine: 0.22 },
  oralet: RECIPES.oralet.vessel, ayran: RECIPES.ayran.vessel, gazoz: RECIPES.gazoz.vessel,
  kivi: RECIPES.kivi.vessel, muz: RECIPES.muz.vessel, salep: RECIPES.salep.vessel, limonata: RECIPES.limonata.vessel, su: RECIPES.su.vessel,
};
const MIXED = Object.keys(RECIPES) as Mixed[];

/** A sip: the vessel is back on its saucer at `down`, after that it only rocks a little. The bar at the bottom keeps the same times. */
const SIP = { lift: 340, tilt: 600, hold: 850, back: 1080, down: 1300, end: 1400 };
const TURN = { flip: 330, over: 760, down: 960, end: 1080, stagger: 130 };
const POUR_MS = 420;
const CLINK = { there: 650, back: 780, down: 1320, end: 1400 };
const TRAY = { slide: 950, set: 700 };
const BITE_MS = 260;
const MAX_SEATS = 6;
/** Behind the seats' own drinks come the ones a tray has brought them. */
const SLOTS = MAX_SEATS * 2;
/** On the tray everything is a little smaller, so that it fits beside the own drink. */
const GUEST_SIZE = 0.82;
const LOKUM = ['#D9707F', '#A3C46C', '#E3B04B', '#D9707F', '#C98BB4', '#A3C46C'].map((c) => new Color(c));

const span = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));

/** `y`: height of the drink in the middle of its vessel. */
interface Pose { size: number; level: number; spilt: number; y: number }

/** What everybody at the table drinks, their simit, and what a tray brings them. The level of a drink is the time left. */
export class Drinks {
  readonly group = new Group();
  readonly x = new Float32Array(SLOTS);
  readonly z = new Float32Array(SLOTS);
  readonly level = new Float32Array(SLOTS).fill(1);
  /** 1 = this seat is done drinking: the spoon lies across the glass, or water and lokum are gone. */
  readonly closed = new Float32Array(SLOTS);
  readonly wobble = new Float32Array(SLOTS);
  readonly glow = new Float32Array(SLOTS);
  count = 0;
  calm = false;
  /** Where two glasses have just met; whoever draws sparks takes them out. */
  readonly struck: Vector3[] = [];

  private readonly own: { dispose(): void }[] = [];
  private readonly saucer: InstancedMesh;
  private readonly stripe: InstancedMesh;
  private readonly glass: InstancedMesh;
  private readonly tea: InstancedMesh;
  private readonly teaTop: InstancedMesh;
  private readonly spoon: InstancedMesh;
  private readonly dish: InstancedMesh;
  private readonly cup: InstancedMesh;
  private readonly coffee: InstancedMesh;
  private readonly tumbler: InstancedMesh;
  private readonly water: InstancedMesh;
  private readonly lokum: InstancedMesh;
  private readonly mixed = new Map<Mixed, Glasses>();
  private readonly plates: Copies;
  private readonly bites: Copies;
  private readonly crumbs: Copies;
  private readonly trays: Copies;
  private readonly forTea: InstancedMesh[];
  private readonly forCoffee: InstancedMesh[];
  private readonly iTea: InstancedBufferAttribute;
  private readonly iTeaFlow: InstancedBufferAttribute;
  private readonly iCoffeeFlow: InstancedBufferAttribute;
  private readonly iCoffeeBrew: InstancedBufferAttribute;
  private readonly iCupBrew: InstancedBufferAttribute;
  private readonly iTint: InstancedBufferAttribute;

  private readonly angle = new Float32Array(SLOTS);
  /** Where the water stands, as an angle around the saucer. */
  private readonly aside = new Float32Array(MAX_SEATS);
  private viewer = Math.PI / 2;
  private frame: Pt[] = [];
  private readonly kind: Drink[] = new Array<Drink>(SLOTS).fill('cay');
  /** Places beside each drink where something else fits: the simit, a tray, whatever is thrown. */
  private readonly simitAt: Pt[] = [];
  private readonly trayAt: Pt[] = [];
  private readonly landAt: Pt[] = [];
  /** Bites left, -1 without a plate; and since when the last one is being taken. */
  private readonly left = new Int8Array(MAX_SEATS).fill(-1);
  private readonly bittenAt = new Float64Array(MAX_SEATS);
  /** A tray comes, stands there, and leaves again, with or without its glass. */
  private readonly guest: ({ since: number; leaving: number; taken: boolean } | null)[] = new Array<null>(MAX_SEATS).fill(null);
  private readonly raise = new Float32Array(SLOTS);
  private readonly clinkAt = new Float64Array(MAX_SEATS);
  private readonly meet = Array.from({ length: MAX_SEATS }, () => ({ angle: 0, radius: 1, side: 1, hit: false }));
  private spoons = 0;
  /** Starting times by the page's clock, 0 = nothing going on. */
  private readonly sipAt = new Float64Array(SLOTS);
  private readonly turnAt = new Float64Array(SLOTS);
  private readonly pouredAt = new Float64Array(SLOTS);
  private readonly turned = new Uint8Array(SLOTS);
  /** Just above each drink, wherever its vessel is right now. */
  private readonly mouth = Array.from({ length: SLOTS }, () => new Vector3());

  constructor(uniforms: Uniforms, props: Material) {
    const keep = <T extends { dispose(): void }>(x: T): T => {
      this.own.push(x);
      return x;
    };
    const inst = (g: BufferGeometry, m: Material | Material[], shadow = true) => {
      const mesh = new InstancedMesh(keep(g), m, SLOTS);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      this.group.add(mesh);
      return mesh;
    };
    const attr = (mesh: InstancedMesh, name: string, size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(SLOTS * size), size).setUsage(DynamicDrawUsage);
      mesh.geometry.setAttribute(name, a);
      return a;
    };
    const lathe = (p: Inside, sides: number) => new LatheGeometry(p.map(([y, r]) => new Vector2(r, y)), sides);
    const plain = (color: string, roughness: number, more: object = {}) => keep(new MeshStandardMaterial({ color, roughness, ...more }));
    const clear = glassMaterials().map(keep);

    this.saucer = inst(lathe([
      [0.02, 0], [0.02, 0.26], [0.0, 0.28], [0.01, 0.32], [0.075, 0.5], [0.12, 0.6], [0.13, 0.615], [0.14, 0.6], [0.095, 0.48],
      [0.045, 0.34], [0.05, 0.3], [0.05, 0],
    ], 40), plain('#F6EFE2', 0.22));
    this.stripe = inst(lathe([[0.106, 0.5], [0.124, 0.545], [0.128, 0.55]], 40), plain('#C2412A', 0.3), false);
    this.tea = inst(lathe(GLASS.map(([y, r]) => [y, Math.max(0, r - 0.012)] as const), 30), keep(teaMaterial(uniforms)), false);
    this.iTea = attr(this.tea, 'iTea', 4);
    this.teaTop = inst(new CircleGeometry(1, 30).rotateX(-Math.PI / 2), keep(teaSurfaceMaterial(GLASS)), false);
    this.iTeaFlow = attr(this.teaTop, 'iFlow', 4);
    this.glass = inst(twice(lathe([
      [0, 0], [0, 0.2], [0.02, 0.215], [0.045, 0.2], ...GLASS.slice(2).map(([y, r]) => [y, r + 0.018] as const),
      [1.335, 0.342], [1.335, 0.328], ...GLASS.slice(2).reverse(),
    ], 36)), clear, false);
    this.spoon = inst(spoonGeometry(), plain('#E8DCC4', 0.2, { metalness: 0.95, envMapIntensity: 1.7 }));

    const porcelain = keep(porcelainMaterial(uniforms, keep(porcelainPainting())));
    this.dish = inst(dishGeometry(), porcelain);
    attr(this.dish, 'iBrew', 2);
    this.cup = inst(cupGeometry(), porcelain);
    this.iCupBrew = attr(this.cup, 'iBrew', 2);
    this.coffee = inst(new CircleGeometry(1, 48).rotateX(-Math.PI / 2), keep(coffeeMaterial(uniforms, CUP_IN)), false);
    this.coffee.receiveShadow = true;
    this.iCoffeeFlow = attr(this.coffee, 'iFlow', 4);
    this.iCoffeeBrew = attr(this.coffee, 'iBrew', 2);
    this.water = inst(lathe([...TUMBLER_IN.slice(0, 3), [0.4, 0.146], [0.402, 0.138], [0.396, 0]], 28), plain('#BFDADB', 0.03, {
      transparent: true, opacity: 0.34, depthWrite: false, envMapIntensity: 1.6,
    }), false);
    this.water.renderOrder = 5;
    this.tumbler = inst(twice(lathe([
      [0, 0], [0, 0.128], [0.02, 0.138], [0.09, 0.146], [0.58, 0.174], [0.592, 0.17], [0.592, 0.162], ...[...TUMBLER_IN].reverse(),
    ], 32)), clear, false);
    this.glass.renderOrder = this.tumbler.renderOrder = 6;
    this.lokum = inst(lokumGeometry(), keep(lokumMaterial(uniforms)));
    this.iTint = attr(this.lokum, 'iTint', 3);

    this.forTea = [this.saucer, this.stripe, this.tea, this.teaTop, this.glass];
    this.forCoffee = [this.dish, this.cup, this.coffee, this.water, this.tumbler, this.lokum];
    for (const kind of MIXED) {
      const glasses = new Glasses(kind, uniforms, props, clear, SLOTS);
      this.mixed.set(kind, glasses);
      this.group.add(...glasses.meshes);
    }
    const copies = (g: () => BufferGeometry, n: number, shadow = true) => {
      const c = new Copies(g, props, n, shadow);
      this.group.add(c.mesh);
      return c;
    };
    this.plates = copies(plate, MAX_SEATS);
    this.bites = copies(() => simitBite(1 / SIMIT_BITES), MAX_SEATS * SIMIT_BITES);
    this.crumbs = copies(crumbs, MAX_SEATS, false);
    this.trays = copies(tray, MAX_SEATS);
  }

  place(board: BoardModel, angles: readonly number[], spots: readonly Pt[], viewer: number, faces: Faces): void {
    const { frame, tableRadius } = board;
    this.viewer = viewer;
    angles.forEach((a, i) => {
      [this.x[i], this.z[i]] = spots[i]!;
      this.angle[i] = a;
      const beside = besideDrink(frame, tableRadius, spots, i, viewer, faces);
      this.aside[i] = Math.atan2(beside.water[1] - this.z[i]!, beside.water[0] - this.x[i]!);
      this.simitAt[i] = beside.simit;
      this.trayAt[i] = beside.tray;
      this.landAt[i] = beside.land;
      [this.x[i + MAX_SEATS], this.z[i + MAX_SEATS]] = this.trayAt[i]!;
      this.angle[i + MAX_SEATS] = a;
    });
    this.frame = frame;
    this.count = angles.length;
  }

  /** Full glasses, nobody out, nothing going on. */
  fill(): void {
    this.level.fill(1);
    this.closed.fill(0);
    this.wobble.fill(0);
    this.glow.fill(0);
    this.sipAt.fill(0);
    this.pouredAt.fill(0);
    this.clinkAt.fill(0);
    this.bittenAt.fill(0);
    this.upright();
    // A tray that stands there stays; one on its way has arrived, one that was leaving has left.
    this.guest.forEach((g, i) => {
      if (!g) return;
      if (g.leaving) this.guest[i] = null;
      else g.since = -1e6;
    });
  }

  upright(): void {
    this.turnAt.fill(0);
    this.turned.fill(0);
  }

  kindOf(seat: number): Drink {
    return this.kind[seat] ?? 'cay';
  }

  /** `fresh`: brought to the table while people watch. */
  serve(seat: number, kind: Drink, fresh: boolean): void {
    if (seat >= MAX_SEATS || this.kind[seat] === kind) return;
    const g = this.guest[seat];
    if (g && !g.leaving && this.kind[seat + MAX_SEATS] === kind) this.order(seat, null, true);
    this.kind[seat] = kind;
    this.sipAt[seat] = this.turnAt[seat] = this.turned[seat] = 0;
    this.pouredAt[seat] = fresh && !this.calm ? performance.now() : 0;
  }

  sip(seat: number): void {
    if (seat >= this.count || this.sipAt[seat] || this.clinkAt[seat] || this.turnAt[seat] || this.turned[seat]) return;
    this.sipAt[seat] = performance.now();
  }

  /** Both glasses go up and meet above the frame of the board. */
  clink(a: number, b: number): void {
    if (a === b || a >= this.count || b >= this.count) return;
    if (this.calm) {
      this.sip(a);
      this.sip(b);
      return;
    }
    const at = (i: number) => Math.atan2(this.z[i]!, this.x[i]!);
    let gap = at(b) - at(a);
    gap -= Math.round(gap / (Math.PI * 2)) * Math.PI * 2;
    const now = performance.now();
    // Above the frame of the board: that is always in the picture, and the board itself stays free.
    const angle = at(a) + gap / 2;
    const radius = reachOf(this.frame, angle);
    for (const [i, side] of [[a, Math.sign(gap) || 1], [b, -Math.sign(gap) || -1]] as const) {
      if (this.turned[i] || this.turnAt[i]) continue;
      this.sipAt[i] = 0;
      this.clinkAt[i] = now;
      this.meet[i] = { angle, radius, side, hit: i === b };
    }
  }

  /** A tray brings a drink; `null` sends it away again. `taken`: its glass stays. */
  order(seat: number, drink: Drink | null, taken = false): void {
    if (seat >= MAX_SEATS) return;
    const now = performance.now();
    const g = this.guest[seat] ?? null;
    if (drink) {
      this.kind[seat + MAX_SEATS] = drink;
      this.level[seat + MAX_SEATS] = 1;
      this.guest[seat] = { since: this.calm ? -1e6 : now, leaving: 0, taken: false };
    } else if (g && !g.leaving) {
      if (this.calm) this.guest[seat] = null;
      else {
        g.leaving = Math.max(now, g.since + TRAY.slide);
        g.taken = taken;
      }
    }
  }

  simit(seat: number, left: number): void {
    if (seat >= MAX_SEATS || this.left[seat] === left) return;
    if (!this.calm && left >= 0 && left < this.left[seat]!) this.bittenAt[seat] = performance.now();
    this.left[seat] = left;
  }

  /** What else may stand on the felt: plates and trays. */
  others(): { at: Pt; r: number }[] {
    return [...this.simitAt.slice(0, this.count).map((at) => ({ at, r: 0.47 })), ...this.trayAt.slice(0, this.count).map((at) => ({ at, r: 0.58 }))];
  }

  /** Where something thrown at a seat comes down. */
  landing(seat: number): Pt {
    return this.landAt[seat] ?? [this.x[seat] ?? 0, this.z[seat] ?? 0];
  }

  /** Coffee cups go over onto their saucers, one after the other. */
  turn(seats: readonly number[]): void {
    const now = performance.now();
    let n = 0;
    for (const seat of seats) {
      if (seat >= this.count || this.kind[seat] !== 'kahve' || this.turned[seat] || this.turnAt[seat]) continue;
      if (this.calm) this.turned[seat] = 1;
      else this.turnAt[seat] = Math.max(now + n++ * TURN.stagger, this.sipAt[seat] ? this.sipAt[seat]! + SIP.end : 0);
    }
  }

  get moving(): boolean {
    const now = performance.now();
    for (let i = 0; i < this.count; i++) {
      if (this.sipAt[i] || this.turnAt[i] || this.pouredAt[i] || this.clinkAt[i] || this.bittenAt[i]) return true;
      const g = this.guest[i];
      if (g && (g.leaving || now < g.since + TRAY.slide + 60)) return true;
    }
    return false;
  }

  /** Where the steam starts. */
  steamAt(seat: number): Vector3 {
    return this.mouth[seat]!;
  }

  /** How strongly the drink steams; a cup that is upside down does not. */
  steam(seat: number): number {
    return this.turned[seat] || this.turnAt[seat] ? 0 : VESSELS[this.kindOf(seat)].steam;
  }

  shine(seat: number): number {
    return VESSELS[this.kindOf(seat)].shine;
  }

  /** Top of whatever stands there, for sparks and for tapping. */
  height(seat: number): number {
    const v = VESSELS[this.kindOf(seat)];
    return FELT_Y + v.rest + v.rim;
  }

  /** Builds one more of the small shapes; false when all are there. */
  carve(): boolean {
    return [...this.mixed.values(), this.plates, this.bites, this.crumbs, this.trays].some((x) => x.carve());
  }

  /** So that everything reaches the graphics card with the first picture, whoever drinks what. */
  rehearse(): void {
    for (const g of this.mixed.values()) g.rehearse();
    for (const c of [this.plates, this.bites, this.crumbs, this.trays]) c.rehearse();
    for (const m of [...this.forTea, this.spoon, ...this.forCoffee]) {
      m.count = Math.max(1, m.count);
      m.visible = true;
    }
  }

  update(time: number): void {
    let teas = 0;
    let coffees = 0;
    this.spoons = 0;
    for (const g of this.mixed.values()) g.begin();
    for (const c of [this.plates, this.bites, this.crumbs, this.trays]) c.begin();
    for (let slot = 0; slot < MAX_SEATS + this.count; slot++) {
      if (slot >= this.count && slot < MAX_SEATS) continue;
      if (slot >= MAX_SEATS && !this.bring(slot - MAX_SEATS, time)) continue;
      const kind = this.kind[slot]!;
      const pose = this.pose(slot, VESSELS[kind], time);
      if (kind === 'cay') this.writeTea(slot, teas++, pose);
      else if (kind === 'kahve') this.writeCoffee(slot, coffees++, pose);
      else this.writeMixed(slot, this.mixed.get(kind)!, pose);
      if (slot < this.count) this.writeSimit(slot, time);
    }
    for (const g of this.mixed.values()) g.end();
    for (const c of [this.plates, this.bites, this.crumbs, this.trays]) c.end();
    for (const [list, n] of [[this.forTea, teas], [[this.spoon], this.spoons], [this.forCoffee, coffees]] as const) {
      for (const m of list) {
        m.count = n;
        m.visible = n > 0;
        if (n) m.instanceMatrix.needsUpdate = true;
      }
    }
    if (teas) this.iTea.needsUpdate = this.iTeaFlow.needsUpdate = true;
    if (coffees) this.iCoffeeFlow.needsUpdate = this.iCoffeeBrew.needsUpdate = this.iCupBrew.needsUpdate = this.iTint.needsUpdate = true;
  }

  /** Moves a tray over the rim and along the felt. Returns whether a glass stands on it. */
  private bring(seat: number, now: number): boolean {
    const g = this.guest[seat];
    if (!g || seat >= this.count) return false;
    const gone = g.leaving ? span(now, g.leaving, g.leaving + TRAY.slide) : 0;
    if (gone >= 1) {
      this.guest[seat] = null;
      return false;
    }
    const k = Math.min(ease.out(span(now, g.since, g.since + TRAY.slide)), 1 - ease.in(gone));
    const [x, z] = this.trayAt[seat]!;
    const l = Math.hypot(x, z) || 1;
    const out = (1 - k) * 2.6;
    const slot = seat + MAX_SEATS;
    this.x[slot] = x + (x / l) * out;
    this.z[slot] = z + (z / l) * out;
    // Over the rim it is held up, then it glides.
    const up = 0.62 * ease.inOut(span(out, 0.35, 1.3));
    this.raise[slot] = 0.022 * GUEST_SIZE + up;
    P.set(this.x[slot]!, FELT_Y + 0.004 + up, this.z[slot]!);
    this.trays.push(M.compose(P, Q.setFromAxisAngle(Y, seat), S.setScalar(GUEST_SIZE)));
    return !(g.taken && now > g.leaving);
  }

  private writeSimit(seat: number, now: number): void {
    const left = this.left[seat]!;
    if (left < 0) return;
    const [x, z] = this.simitAt[seat]!;
    P.set(x, FELT_Y + 0.004, z);
    const turn = seat * 1.3;
    this.plates.push(M.compose(P, Q.setFromAxisAngle(Y, turn), S.setScalar(1)));
    if (left < SIMIT_BITES) this.crumbs.push(M);
    const taking = this.bittenAt[seat] ? (now - this.bittenAt[seat]!) / BITE_MS : 1;
    if (taking >= 1) this.bittenAt[seat] = 0;
    for (let i = 0; i < left + (taking < 1 ? 1 : 0); i++) {
      const going = i === left ? taking : 0;
      P.set(x, FELT_Y + 0.036 + going * 0.5, z);
      this.bites.push(M.compose(P, Q.setFromAxisAngle(Y, turn - (i / SIMIT_BITES) * Math.PI * 2), S.setScalar(Math.max(0.01, 1 - going * going))));
    }
  }

  /** Works out where a vessel is: `BODY` becomes its matrix, `SLOPE` how level its content lies in it. */
  private pose(i: number, v: Vessel, now: number): Pose {
    const pose: Pose = { size: i < MAX_SEATS ? 1 : GUEST_SIZE, level: this.level[i]!, spilt: this.turned[i]!, y: 0 };
    let up = this.raise[i]!;
    let [bx, bz] = [this.x[i]!, this.z[i]!];
    let ox = Math.cos(this.angle[i]!);
    let oz = Math.sin(this.angle[i]!);
    let tilt = 0;
    let flip: number = this.turned[i]!;

    AXIS.set(Math.sin(now * 0.021), 0, Math.cos(now * 0.017)).normalize();
    TURNED.setFromAxisAngle(AXIS, this.wobble[i]! * 0.09 * Math.sin(now * 0.035));

    if (this.pouredAt[i]) {
      const k = Math.max(0, (now - this.pouredAt[i]!) / POUR_MS);
      if (k >= 1) this.pouredAt[i] = 0;
      else {
        pose.size *= Math.max(0.01, ease.outBack(k));
        pose.level *= k;
      }
    }
    if (this.sipAt[i]) {
      const t = now - this.sipAt[i]!;
      if (t >= SIP.end) this.sipAt[i] = 0;
      else if (this.calm) up += 0.3 * Math.sin(span(t, 0, SIP.down) * Math.PI) ** 2;
      else {
        const lift = ease.inOut(span(t, 0, SIP.lift + 60)) * (1 - span(t, SIP.back - 60, SIP.down) ** 1.7);
        const rock = span(t, SIP.down, SIP.end);
        up += 0.68 * lift + Math.sin(rock * Math.PI) * 0.022;
        bx += ox * 0.62 * lift;
        bz += oz * 0.62 * lift;
        // As far as it takes for the drink to reach the lip, but it should still look like a glass from the owner's side.
        const y = v.low + (v.full - v.low) * pose.level;
        const need = Math.min(v.lean, Math.atan((v.rim - y) / v.mouth) + 0.05);
        tilt = need * ease.inOut(span(t, SIP.lift - 60, SIP.tilt)) * (1 - ease.inOut(span(t, SIP.hold, SIP.back + 50)))
          + 0.05 * Math.sin(span(t, SIP.tilt, SIP.hold) * Math.PI)
          + 0.035 * Math.sin(rock * Math.PI * 2) * (1 - rock);
      }
    }
    if (this.clinkAt[i]) {
      const t = now - this.clinkAt[i]!;
      const m = this.meet[i]!;
      if (t >= CLINK.there && m.hit) {
        m.hit = false;
        this.struck.push(new Vector3(Math.cos(m.angle) * m.radius, FELT_Y + 0.8 + v.rim, Math.sin(m.angle) * m.radius));
      }
      if (t >= CLINK.end) this.clinkAt[i] = 0;
      else {
        const there = span(t, 0, CLINK.there);
        const k = Math.min(there * there * (2.6 - 1.6 * there), 1 - ease.inOut(span(t, CLINK.back, CLINK.down)));
        // Along the edge of the table: an arc from its place to the meeting point, a hand's width beside the other glass.
        const a0 = Math.atan2(bz, bx);
        let turn = m.angle - a0;
        turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
        const beside = (v.mouth + 0.03) / m.radius;
        const a = a0 + (turn - m.side * beside) * k;
        const far = Math.hypot(bx, bz) * (1 - k) + m.radius * k;
        [bx, bz] = [Math.cos(a) * far, Math.sin(a) * far];
        up += 0.78 * Math.sin(Math.min(1, k * 1.15) * Math.PI * 0.5) + Math.sin(span(t, CLINK.down, CLINK.end) * Math.PI) * 0.022;
        // Leans towards the other one as they touch.
        [ox, oz] = [-Math.sin(a) * m.side, Math.cos(a) * m.side];
        tilt = 0.34 * span(t, CLINK.there - 190, CLINK.there) * (1 - span(t, CLINK.back - 60, CLINK.back + 260));
      }
    }
    if (this.turnAt[i]) {
      const t = now - this.turnAt[i]!;
      if (t >= TURN.end) {
        this.turnAt[i] = 0;
        this.turned[i] = flip = pose.spilt = 1;
      } else if (t > 0) {
        up += 0.62 * ease.inOut(span(t, 0, TURN.flip)) * (1 - span(t, TURN.over - 60, TURN.down) ** 1.8)
          + Math.sin(span(t, TURN.down, TURN.end) * Math.PI) * 0.035;
        flip = ease.inOut(span(t, TURN.flip - 90, TURN.over));
        pose.level *= 1 - span(t, 0, TURN.flip);
        pose.spilt = span(t, TURN.down - 20, TURN.end);
      }
    }

    // Leans the opening towards the owner. A cup goes over sideways.
    TURNED.multiply(LEAN.setFromAxisAngle(AXIS.set(oz, 0, -ox), tilt));
    if (flip) TURNED.multiply(LEAN.setFromAxisAngle(AXIS.set(ox, 0, oz), flip * Math.PI));
    LEVEL.set(0, 1, 0).applyQuaternion(LEAN.copy(TURNED).invert());
    // Grounds stick to the bottom of a cup that goes over.
    if (flip) SLOPE.set(0, 0);
    else SLOPE.set(-LEVEL.x / Math.max(0.2, LEVEL.y), -LEVEL.z / Math.max(0.2, LEVEL.y));

    // Half the height of the cup, so that upside down it stands exactly on its lip.
    const pivot = flip ? 0.3085 : v.pivot;
    PIVOT.set(0, pivot, 0).applyQuaternion(TURNED);
    P.set(bx - PIVOT.x, FELT_Y + v.rest * pose.size + up + pivot - PIVOT.y, bz - PIVOT.z);
    BODY.compose(P, TURNED, S.setScalar(pose.size));
    // Never above the lip on the low side.
    pose.y = Math.min(v.low + (v.full - v.low) * pose.level, v.rim - 0.01 - Math.tan(Math.max(0, tilt)) * v.mouth);
    this.mouth[i]!.set(0, pose.y + 0.35, 0).applyMatrix4(BODY);
    return pose;
  }

  private writeTea(i: number, n: number, pose: Pose): void {
    this.glass.setMatrixAt(n, BODY);
    this.tea.setMatrixAt(n, BODY);
    this.iTea.setXYZW(n, pose.y, this.glow[i]!, SLOPE.x, SLOPE.y);
    this.surface(this.teaTop, this.iTeaFlow, n, pose.y, 0.013);
    this.standing(this.saucer, n, i, pose.size, 0);
    this.standing(this.stripe, n, i, pose.size, 0);

    this.lay(i, pose, VESSELS.cay);
  }

  /** The spoon rests on the saucer; when the player is out it lies across the rim. */
  private lay(i: number, pose: Pose, v: Vessel): void {
    const k = this.closed[i]!;
    const yaw = -this.angle[i]! + 0.5;
    const out = 0.44 * (1 - k) * pose.size;
    P.set(
      this.x[i]! + Math.cos(yaw) * out, FELT_Y + this.raise[i]! + (0.12 + k * (v.rim - 0.02) + Math.sin(k * Math.PI) * 0.6) * pose.size, this.z[i]! - Math.sin(yaw) * out,
    );
    Q.setFromAxisAngle(Y, yaw + Math.PI / 2 + k * 0.6);
    this.spoon.setMatrixAt(this.spoons++, M.compose(P, Q, S.setScalar(pose.size)));
  }

  private writeMixed(i: number, glasses: Glasses, pose: Pose): void {
    const kind = this.kind[i] as Mixed;
    // Handles, straws and slices show themselves to the owner's right.
    let yaw = Math.PI / 2 - this.angle[i]! - 0.35;
    if (RECIPES[kind].spoon) {
      // The fruit tells what it is, so it lies where the viewer sees it, on the side without the spoon.
      const spoon = this.angle[i]! - 0.5 - this.viewer;
      yaw = FRUIT_AT - this.viewer - (Math.sin(spoon) > 0 ? -1.35 : 1.35);
    }
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    SPUN.copy(BODY).multiply(M.makeRotationY(yaw));
    P.set(this.x[i]!, FELT_Y + 0.004 + this.raise[i]!, this.z[i]!);
    M.compose(P, Q.setFromAxisAngle(Y, yaw), S.setScalar(pose.size));
    glasses.push(SPUN, M, pose.level, pose.y, SLOPE.x * c - SLOPE.y * s, SLOPE.x * s + SLOPE.y * c, i * 0.37 + 0.11);
    // Where no spoon belongs to it, only whoever is out has one, as the sign for it.
    if (RECIPES[kind].spoon || this.closed[i]! > 0) this.lay(i, pose, VESSELS[kind]);
  }

  private writeCoffee(i: number, n: number, pose: Pose): void {
    const seed = i * 0.37 + 0.11;
    const [x, z] = [this.x[i]!, this.z[i]!];
    // The handle points to the owner's right.
    const yaw = Math.PI / 2 - this.angle[i]! - 0.35;
    this.cup.setMatrixAt(n, SPUN.copy(BODY).multiply(M.makeRotationY(yaw)));
    this.iCupBrew.setXY(n, pose.level, seed);
    if (pose.spilt) {
      // What was left runs out from under the lip; the disc is as wide as the cup is at half its height.
      const wide = (0.36 + 0.055 * pose.spilt) / 0.33;
      this.coffee.setMatrixAt(n, M.compose(P.set(x, FELT_Y + 0.062 + this.raise[i]!, z), Q.identity(), S.set(wide, 1, wide)));
      this.iCoffeeFlow.setXYZW(n, 0, 0, 0.45, 0);
      this.iCoffeeBrew.setXY(n, 0.1, seed);
    } else {
      this.surface(this.coffee, this.iCoffeeFlow, n, pose.y, 0.004);
      this.iCoffeeBrew.setXY(n, pose.level, seed);
    }
    this.standing(this.dish, n, i, pose.size, yaw);

    const { size } = pose;
    const left = Math.max(0.001, size * (1 - this.closed[i]!));
    // On the tray there is only room for the cup.
    const alone = i >= MAX_SEATS ? 0.001 : 1;
    const to = this.aside[i % MAX_SEATS]!;
    P.set(x + Math.cos(to) * WATER_AT, FELT_Y + 0.004, z + Math.sin(to) * WATER_AT);
    this.tumbler.setMatrixAt(n, M.compose(P, Q.identity(), S.setScalar(size * alone)));
    this.water.setMatrixAt(n, M.compose(P, Q, S.set(size * alone, left * alone, size * alone)));
    // The lokum sits on the slope of the saucer, between the water and the viewer.
    const at = to + (Math.sin(this.viewer - to) > 0 ? 1 : -1) * 1.15;
    P.set(x + Math.cos(at) * 0.5 * size, FELT_Y + this.raise[i]! + 0.141 * size, z + Math.sin(at) * 0.5 * size);
    Q.setFromAxisAngle(AXIS.set(-Math.sin(at), 0, Math.cos(at)), 0.2).multiply(LEAN.setFromAxisAngle(Y, 0.5 - at));
    this.lokum.setMatrixAt(n, M.compose(P, Q, S.setScalar(left)));
    LOKUM[i % LOKUM.length]!.toArray(this.iTint.array, n * 3);
  }

  /** The surface of the drink inside `BODY`. */
  private surface(mesh: InstancedMesh, flow: InstancedBufferAttribute, n: number, y: number, gap: number): void {
    flow.setXYZW(n, SLOPE.x, SLOPE.y, y, gap);
    mesh.setMatrixAt(n, SPUN.copy(BODY).multiply(M.makeTranslation(0, y, 0)));
  }

  private standing(mesh: InstancedMesh, n: number, i: number, size: number, yaw: number): void {
    P.set(this.x[i]!, FELT_Y + 0.004 + this.raise[i]!, this.z[i]!);
    mesh.setMatrixAt(n, M.compose(P, Q.setFromAxisAngle(Y, yaw), S.setScalar(size)));
  }

  dispose(): void {
    for (const m of [...this.forTea, this.spoon, ...this.forCoffee]) m.dispose();
    for (const g of this.mixed.values()) g.dispose();
    for (const c of [this.plates, this.bites, this.crumbs, this.trays]) c.dispose();
    for (const x of this.own) x.dispose();
    this.group.removeFromParent();
  }
}

/** Lies along x, bowl at +x. */
function spoonGeometry(): BufferGeometry {
  const bowl = new SphereGeometry(0.1, 14, 8).scale(1.45, 0.28, 0.9).translate(0.36, 0.02, 0);
  const stem = new CylinderGeometry(0.016, 0.022, 0.66, 8).rotateZ(Math.PI / 2).translate(-0.06, 0.02, 0);
  const end = new SphereGeometry(0.036, 10, 6).scale(1.5, 0.5, 1).translate(-0.4, 0.02, 0);
  return merge([tagged(bowl, 0), tagged(stem, 0), tagged(end, 0)]);
}

/** Turns a profile and lays the painting around it `repeats` times; `v` says which line of it goes to which point. */
function painted(p: Inside, sides: number, repeats: number, v: (point: number) => number, inner = false): BufferGeometry {
  const g = new LatheGeometry(p.map(([y, r]) => new Vector2(r, y)), sides);
  const uv = g.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * repeats, v(i % p.length));
  g.setAttribute('aInner', new BufferAttribute(new Float32Array(uv.count).fill(inner ? 1 : 0), 1));
  return g;
}

function cupGeometry(): BufferGeometry {
  // The painting starts at the lip and hangs down the outside.
  const outside = painted(CUP_OUT, 48, 8, (i) => (i > 11 ? 0.999 : 0.52 + 0.479 * Math.max(0, (CUP_OUT[i]![0] - 0.05) / 0.55)));
  const inside = painted([...CUP_IN, [0.617, 0.372] as const].reverse(), 48, 1, () => PAINT_PLAIN, true);
  const ear = new TorusGeometry(0.125, 0.026, 10, 22, Math.PI * 1.19).rotateZ(-Math.PI * 0.68).scale(1, 1.12, 0.8).translate(0.35, 0.335, 0);
  const uv = ear.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, PAINT_PLAIN);
  ear.setAttribute('aInner', new BufferAttribute(new Float32Array(uv.count), 1));
  return merge([outside, inside, ear]);
}

function dishGeometry(): BufferGeometry {
  const profile: Inside = [
    [0.02, 0], [0.02, 0.24], [0.0, 0.26], [0.008, 0.3], [0.05, 0.47], [0.098, 0.6], [0.108, 0.615], [0.115, 0.606], [0.085, 0.53],
    [0.058, 0.44], [0.05, 0.4], [0.05, 0.25], [0.046, 0.23], [0.05, 0.21], [0.05, 0],
  ];
  // The rim is at the top of the lower half of the painting; the underside and the well stay plain.
  return painted(profile, 56, 12, (i) => (i < 6 ? PAINT_PLAIN : 0.02 + 0.455 * Math.min(1, Math.max(0, (profile[i]![1] - 0.36) / 0.25))));
}

function lokumGeometry(): BufferGeometry {
  const h = 0.062;
  const s = new Shape().moveTo(-h, -h).lineTo(h, -h).lineTo(h, h).lineTo(-h, h).lineTo(-h, -h);
  return new ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 4 })
    .rotateX(-Math.PI / 2).translate(0, -0.04, 0);
}

const M = new Matrix4();
const BODY = new Matrix4();
const SPUN = new Matrix4();
const P = new Vector3();
const S = new Vector3();
const AXIS = new Vector3();
const PIVOT = new Vector3();
const LEVEL = new Vector3();
const SLOPE = new Vector2();
const Y = new Vector3(0, 1, 0);
const Q = new Quaternion();
const LEAN = new Quaternion();
const TURNED = new Quaternion();
