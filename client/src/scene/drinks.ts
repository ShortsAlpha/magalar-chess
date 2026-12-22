import {
  BufferAttribute, CircleGeometry, Color, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, Group, InstancedBufferAttribute,
  InstancedMesh, LatheGeometry, Matrix4, MeshStandardMaterial, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import type { BufferGeometry, Material } from 'three';
import type { DrinkKind } from '@shared';
import { FELT_Y } from './board';
import type { BoardModel } from './board';
import {
  coffeeMaterial, glassMaterial, lokumMaterial, porcelainMaterial, teaMaterial, teaSurfaceMaterial,
} from './materials';
import type { Inside, Uniforms } from './materials';
import { merge, tagged } from './pieces';
import { clearance, reachOf } from './shape';
import { PAINT_PLAIN, porcelainPainting } from './textures';
import { ease } from './timeline';

/** Inside of the slim-waisted glass: height, radius. */
const GLASS: Inside = [
  [0.05, 0.0], [0.055, 0.17], [0.1, 0.245], [0.2, 0.3], [0.32, 0.312], [0.46, 0.285], [0.62, 0.238], [0.74, 0.222], [0.86, 0.228],
  [1.0, 0.25], [1.16, 0.285], [1.32, 0.33],
];
/** The coffee cup, a tulip on a small foot, inside and outside. */
const CUP_IN: Inside = [[0.075, 0.0], [0.082, 0.11], [0.115, 0.19], [0.19, 0.262], [0.32, 0.309], [0.46, 0.332], [0.57, 0.352], [0.606, 0.362]];
const CUP_OUT: Inside = [
  [0.02, 0.0], [0.02, 0.15], [0.0, 0.165], [0.0, 0.19], [0.025, 0.198], [0.05, 0.203], [0.09, 0.245], [0.17, 0.297], [0.32, 0.342],
  [0.46, 0.362], [0.56, 0.376], [0.6, 0.386], [0.614, 0.381], [0.617, 0.372],
];
const TUMBLER_IN: Inside = [[0.05, 0.0], [0.055, 0.118], [0.09, 0.128], [0.58, 0.158]];
/** How far from the middle of the saucer the glass of water stands. */
const WATER_AT = 0.86;

/** What differs between the two drinks when they are poured, lifted and tilted. Heights count from the foot of the vessel. */
interface Vessel { lean: number; low: number; full: number; rim: number; mouth: number; pivot: number }
const VESSELS: Record<DrinkKind, Vessel> = {
  cay: { lean: 0.5, low: 0.07, full: 1.1, rim: 1.32, mouth: 0.33, pivot: 0.72 },
  kahve: { lean: 0.78, low: 0.115, full: 0.53, rim: 0.606, mouth: 0.362, pivot: 0.33 },
};
/** The foot of a vessel on its saucer. */
const REST = 0.054;

/** A sip: the vessel is back on its saucer at `down`, after that it only rocks a little. The bar at the bottom keeps the same times. */
const SIP = { lift: 340, tilt: 600, hold: 850, back: 1080, down: 1300, end: 1400 };
const TURN = { flip: 330, over: 760, down: 960, end: 1080, stagger: 130 };
const POUR_MS = 420;
const MAX_SEATS = 6;
const SIDES = { square: 4, tri: 3, cross: 4, penta: 5 } as const;
const LOKUM = ['#D9707F', '#A3C46C', '#E3B04B', '#D9707F', '#C98BB4', '#A3C46C'].map((c) => new Color(c));

const span = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));

/** `y`: height of the drink in the middle of its vessel. */
interface Pose { size: number; level: number; spilt: number; y: number }

/** What everybody at the table drinks: tea in the slim glass or Turkish coffee with water and lokum. The level is the time left. */
export class Drinks {
  readonly group = new Group();
  readonly x = new Float32Array(MAX_SEATS);
  readonly z = new Float32Array(MAX_SEATS);
  readonly level = new Float32Array(MAX_SEATS).fill(1);
  /** 1 = this seat is done drinking: the spoon lies across the glass, or water and lokum are gone. */
  readonly closed = new Float32Array(MAX_SEATS);
  readonly wobble = new Float32Array(MAX_SEATS);
  readonly glow = new Float32Array(MAX_SEATS);
  count = 0;
  calm = false;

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
  private readonly forTea: InstancedMesh[];
  private readonly forCoffee: InstancedMesh[];
  private readonly iTea: InstancedBufferAttribute;
  private readonly iTeaFlow: InstancedBufferAttribute;
  private readonly iCoffeeFlow: InstancedBufferAttribute;
  private readonly iCoffeeBrew: InstancedBufferAttribute;
  private readonly iCupBrew: InstancedBufferAttribute;
  private readonly iTint: InstancedBufferAttribute;

  private readonly angle = new Float32Array(MAX_SEATS);
  /** Where the water stands, as an angle around the saucer. */
  private readonly aside = new Float32Array(MAX_SEATS);
  private viewer = Math.PI / 2;
  private readonly kind: DrinkKind[] = new Array<DrinkKind>(MAX_SEATS).fill('cay');
  /** Starting times by the page's clock, 0 = nothing going on. */
  private readonly sipAt = new Float64Array(MAX_SEATS);
  private readonly turnAt = new Float64Array(MAX_SEATS);
  private readonly pouredAt = new Float64Array(MAX_SEATS);
  private readonly turned = new Uint8Array(MAX_SEATS);
  /** Just above each drink, wherever its vessel is right now. */
  private readonly mouth = Array.from({ length: MAX_SEATS }, () => new Vector3());

  constructor(uniforms: Uniforms) {
    const keep = <T extends { dispose(): void }>(x: T): T => {
      this.own.push(x);
      return x;
    };
    const inst = (g: BufferGeometry, m: Material, shadow = true) => {
      const mesh = new InstancedMesh(keep(g), m, MAX_SEATS);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      this.group.add(mesh);
      return mesh;
    };
    const attr = (mesh: InstancedMesh, name: string, size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(MAX_SEATS * size), size).setUsage(DynamicDrawUsage);
      mesh.geometry.setAttribute(name, a);
      return a;
    };
    const lathe = (p: Inside, sides: number) => new LatheGeometry(p.map(([y, r]) => new Vector2(r, y)), sides);
    const plain = (color: string, roughness: number, more: object = {}) => keep(new MeshStandardMaterial({ color, roughness, ...more }));
    const clear = keep(glassMaterial());

    this.saucer = inst(lathe([
      [0.02, 0], [0.02, 0.26], [0.0, 0.28], [0.01, 0.32], [0.075, 0.5], [0.12, 0.6], [0.13, 0.615], [0.14, 0.6], [0.095, 0.48],
      [0.045, 0.34], [0.05, 0.3], [0.05, 0],
    ], 40), plain('#F6EFE2', 0.22));
    this.stripe = inst(lathe([[0.106, 0.5], [0.124, 0.545], [0.128, 0.55]], 40), plain('#C2412A', 0.3), false);
    this.tea = inst(lathe(GLASS.map(([y, r]) => [y, Math.max(0, r - 0.012)] as const), 30), keep(teaMaterial(uniforms)), false);
    this.iTea = attr(this.tea, 'iTea', 4);
    this.teaTop = inst(new CircleGeometry(1, 30).rotateX(-Math.PI / 2), keep(teaSurfaceMaterial(GLASS)), false);
    this.iTeaFlow = attr(this.teaTop, 'iFlow', 4);
    this.glass = inst(lathe([
      [0, 0], [0, 0.2], [0.02, 0.215], [0.045, 0.2], ...GLASS.slice(2).map(([y, r]) => [y, r + 0.018] as const),
      [1.335, 0.342], [1.335, 0.328], ...GLASS.slice(2).reverse(),
    ], 36), clear, false);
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
    this.tumbler = inst(lathe([
      [0, 0], [0, 0.128], [0.02, 0.138], [0.09, 0.146], [0.58, 0.174], [0.592, 0.17], [0.592, 0.162], ...[...TUMBLER_IN].reverse(),
    ], 32), clear, false);
    this.glass.renderOrder = this.tumbler.renderOrder = 6;
    this.lokum = inst(lokumGeometry(), keep(lokumMaterial(uniforms)));
    this.iTint = attr(this.lokum, 'iTint', 3);

    this.forTea = [this.saucer, this.stripe, this.tea, this.teaTop, this.glass, this.spoon];
    this.forCoffee = [this.dish, this.cup, this.coffee, this.water, this.tumbler, this.lokum];
  }

  /** Beside each seat: in the notch between two arms, along the edge of the hexagon, else next to the side. */
  place(board: BoardModel, angles: readonly number[], upright: boolean, viewer: number): void {
    const { frame, tableRadius } = board;
    this.viewer = viewer;
    angles.forEach((a, i) => {
      const { kind, size } = board.board;
      if (kind !== 'hex' && !board.board.cut) {
        // Along the next side, near the own corner. A phone held upright only has room in front of the own side.
        const side = upright ? a : a - (2 * Math.PI) / SIDES[kind];
        const out = reachOf(frame, side) + 0.95;
        const near = size * Math.tan(Math.PI / SIDES[kind]) * (upright ? -0.6 : 0.35);
        this.x[i] = Math.cos(side) * out - Math.sin(side) * near;
        this.z[i] = Math.sin(side) * out + Math.cos(side) * near;
      } else if (kind !== 'hex') {
        const notch = a - Math.PI / SIDES[kind];
        let r = reachOf(frame, notch);
        while (r < tableRadius - 0.75 && clearance(frame, Math.cos(notch) * r, Math.sin(notch) * r) < 0.85) r += 0.05;
        this.x[i] = Math.cos(notch) * r;
        this.z[i] = Math.sin(notch) * r;
      } else {
        const r = size + 1.28;
        const b = a - Math.PI / 3;
        const n = a - Math.PI / 6;
        const t = 0.19;
        this.x[i] = (Math.cos(a) * (1 - t) + Math.cos(b) * t) * r + Math.cos(n) * 0.8;
        this.z[i] = (Math.sin(a) * (1 - t) + Math.sin(b) * t) * r + Math.sin(n) * 0.8;
      }
      this.angle[i] = a;

      // The water goes where there is room, rather beside the cup than in front of it or behind.
      let best = -Infinity;
      for (let k = 0; k < 24; k++) {
        const to = (k / 24) * Math.PI * 2;
        const wx = this.x[i]! + Math.cos(to) * WATER_AT;
        const wz = this.z[i]! + Math.sin(to) * WATER_AT;
        const room = Math.min(clearance(frame, wx, wz), tableRadius - 0.05 - Math.hypot(wx, wz), 0.3);
        const score = room * 4 - Math.abs(Math.cos(to - viewer)) * 0.35;
        if (score > best) {
          best = score;
          this.aside[i] = to;
        }
      }
    });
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
    this.upright();
  }

  upright(): void {
    this.turnAt.fill(0);
    this.turned.fill(0);
  }

  kindOf(seat: number): DrinkKind {
    return this.kind[seat] ?? 'cay';
  }

  /** `fresh`: brought to the table while people watch. */
  serve(seat: number, kind: DrinkKind, fresh: boolean): void {
    if (seat >= MAX_SEATS || this.kind[seat] === kind) return;
    this.kind[seat] = kind;
    this.sipAt[seat] = this.turnAt[seat] = this.turned[seat] = 0;
    this.pouredAt[seat] = fresh && !this.calm ? performance.now() : 0;
  }

  sip(seat: number): void {
    if (seat >= this.count || this.sipAt[seat] || this.turnAt[seat] || this.turned[seat]) return;
    this.sipAt[seat] = performance.now();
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
    for (let i = 0; i < this.count; i++) if (this.sipAt[i] || this.turnAt[i] || this.pouredAt[i]) return true;
    return false;
  }

  /** Where the steam starts. */
  steamAt(seat: number): Vector3 {
    return this.mouth[seat]!;
  }

  /** Whether the drink steams; a cup that is upside down does not. */
  warm(seat: number): boolean {
    return !this.turned[seat] && !this.turnAt[seat];
  }

  /** Top of whatever stands there, for sparks and for tapping. */
  height(seat: number): number {
    return FELT_Y + REST + (this.kindOf(seat) === 'kahve' ? 0.62 : 1.33);
  }

  /** So that both sets reach the graphics card with the first picture, whoever drinks what. */
  rehearse(): void {
    for (const m of [...this.forTea, ...this.forCoffee]) {
      m.count = Math.max(1, m.count);
      m.visible = true;
    }
  }

  update(time: number): void {
    let teas = 0;
    let coffees = 0;
    for (let i = 0; i < this.count; i++) {
      const v = VESSELS[this.kind[i]!];
      const pose = this.pose(i, v, time);
      if (this.kind[i] === 'cay') this.writeTea(i, teas++, pose);
      else this.writeCoffee(i, coffees++, pose);
    }
    for (const [list, n] of [[this.forTea, teas], [this.forCoffee, coffees]] as const) {
      for (const m of list) {
        m.count = n;
        m.visible = n > 0;
        if (n) m.instanceMatrix.needsUpdate = true;
      }
    }
    if (teas) this.iTea.needsUpdate = this.iTeaFlow.needsUpdate = true;
    if (coffees) this.iCoffeeFlow.needsUpdate = this.iCoffeeBrew.needsUpdate = this.iCupBrew.needsUpdate = this.iTint.needsUpdate = true;
  }

  /** Works out where a vessel is: `BODY` becomes its matrix, `SLOPE` how level its content lies in it. */
  private pose(i: number, v: Vessel, now: number): Pose {
    const pose: Pose = { size: 1, level: this.level[i]!, spilt: this.turned[i]!, y: 0 };
    let up = 0;
    let out = 0;
    let tilt = 0;
    let flip: number = this.turned[i]!;

    AXIS.set(Math.sin(now * 0.021), 0, Math.cos(now * 0.017)).normalize();
    TURNED.setFromAxisAngle(AXIS, this.wobble[i]! * 0.09 * Math.sin(now * 0.035));

    if (this.pouredAt[i]) {
      const k = Math.max(0, (now - this.pouredAt[i]!) / POUR_MS);
      if (k >= 1) this.pouredAt[i] = 0;
      else {
        pose.size = Math.max(0.01, ease.outBack(k));
        pose.level *= k;
      }
    }
    if (this.sipAt[i]) {
      const t = now - this.sipAt[i]!;
      if (t >= SIP.end) this.sipAt[i] = 0;
      else if (this.calm) up = 0.3 * Math.sin(span(t, 0, SIP.down) * Math.PI) ** 2;
      else {
        const lift = ease.inOut(span(t, 0, SIP.lift + 60)) * (1 - span(t, SIP.back - 60, SIP.down) ** 1.7);
        const rock = span(t, SIP.down, SIP.end);
        up = 0.68 * lift + Math.sin(rock * Math.PI) * 0.022;
        out = 0.62 * lift;
        // As far as it takes for the drink to reach the lip, but it should still look like a glass from the owner's side.
        const y = v.low + (v.full - v.low) * pose.level;
        const need = Math.min(v.lean, Math.atan((v.rim - y) / v.mouth) + 0.05);
        tilt = need * ease.inOut(span(t, SIP.lift - 60, SIP.tilt)) * (1 - ease.inOut(span(t, SIP.hold, SIP.back + 50)))
          + 0.05 * Math.sin(span(t, SIP.tilt, SIP.hold) * Math.PI)
          + 0.035 * Math.sin(rock * Math.PI * 2) * (1 - rock);
      }
    }
    if (this.turnAt[i]) {
      const t = now - this.turnAt[i]!;
      if (t >= TURN.end) {
        this.turnAt[i] = 0;
        this.turned[i] = flip = pose.spilt = 1;
      } else if (t > 0) {
        up = 0.62 * ease.inOut(span(t, 0, TURN.flip)) * (1 - span(t, TURN.over - 60, TURN.down) ** 1.8)
          + Math.sin(span(t, TURN.down, TURN.end) * Math.PI) * 0.035;
        flip = ease.inOut(span(t, TURN.flip - 90, TURN.over));
        pose.level *= 1 - span(t, 0, TURN.flip);
        pose.spilt = span(t, TURN.down - 20, TURN.end);
      }
    }

    const ox = Math.cos(this.angle[i]!);
    const oz = Math.sin(this.angle[i]!);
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
    P.set(this.x[i]! + ox * out - PIVOT.x, FELT_Y + REST + up + pivot - PIVOT.y, this.z[i]! + oz * out - PIVOT.z);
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

    // The spoon rests on the saucer; when the player is out it lies across the rim.
    const k = this.closed[i]!;
    const yaw = -this.angle[i]! + 0.5;
    const out = 0.44 * (1 - k);
    P.set(this.x[i]! + Math.cos(yaw) * out, FELT_Y + 0.12 + k * 1.3 + Math.sin(k * Math.PI) * 0.6, this.z[i]! - Math.sin(yaw) * out);
    Q.setFromAxisAngle(Y, yaw + Math.PI / 2 + k * 0.6);
    this.spoon.setMatrixAt(n, M.compose(P, Q, S.setScalar(pose.size)));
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
      this.coffee.setMatrixAt(n, M.compose(P.set(x, FELT_Y + 0.062, z), Q.identity(), S.set(wide, 1, wide)));
      this.iCoffeeFlow.setXYZW(n, 0, 0, 0.45, 0);
      this.iCoffeeBrew.setXY(n, 0.1, seed);
    } else {
      this.surface(this.coffee, this.iCoffeeFlow, n, pose.y, 0.004);
      this.iCoffeeBrew.setXY(n, pose.level, seed);
    }
    this.standing(this.dish, n, i, pose.size, yaw);

    const left = Math.max(0.001, pose.size * (1 - this.closed[i]!));
    const to = this.aside[i]!;
    P.set(x + Math.cos(to) * WATER_AT, FELT_Y + 0.004, z + Math.sin(to) * WATER_AT);
    this.tumbler.setMatrixAt(n, M.compose(P, Q.identity(), S.setScalar(pose.size)));
    this.water.setMatrixAt(n, M.compose(P, Q, S.set(pose.size, left, pose.size)));
    // The lokum sits on the slope of the saucer, between the water and the viewer.
    const at = to + (Math.sin(this.viewer - to) > 0 ? 1 : -1) * 1.15;
    P.set(x + Math.cos(at) * 0.5, FELT_Y + 0.141, z + Math.sin(at) * 0.5);
    Q.setFromAxisAngle(AXIS.set(-Math.sin(at), 0, Math.cos(at)), 0.2).multiply(LEAN.setFromAxisAngle(Y, 0.5 - at));
    this.lokum.setMatrixAt(n, M.compose(P, Q, S.setScalar(left)));
    LOKUM[i]!.toArray(this.iTint.array, n * 3);
  }

  /** The surface of the drink inside `BODY`. */
  private surface(mesh: InstancedMesh, flow: InstancedBufferAttribute, n: number, y: number, gap: number): void {
    flow.setXYZW(n, SLOPE.x, SLOPE.y, y, gap);
    mesh.setMatrixAt(n, SPUN.copy(BODY).multiply(M.makeTranslation(0, y, 0)));
  }

  private standing(mesh: InstancedMesh, n: number, i: number, size: number, yaw: number): void {
    P.set(this.x[i]!, FELT_Y + 0.004, this.z[i]!);
    mesh.setMatrixAt(n, M.compose(P, Q.setFromAxisAngle(Y, yaw), S.setScalar(size)));
  }

  dispose(): void {
    for (const m of [...this.forTea, ...this.forCoffee]) m.dispose();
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
