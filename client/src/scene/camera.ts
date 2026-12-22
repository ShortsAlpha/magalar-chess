import { PerspectiveCamera, Vector3 } from 'three';
import type { Pt } from './shape';
import type { Insets } from './types';

const DEG = Math.PI / 180;
const FOV = 28;
export type Shot = 'seat' | 'top' | 'idle';

interface Pose { az: number; el: number; dist: number; x: number; z: number; y: number }

/** Keeps the whole board inside the free part of the screen and adds the player's own orbit, zoom and pan. */
export class CameraRig {
  readonly camera = new PerspectiveCamera(FOV, 1, 1, 160);
  shot: Shot = 'seat';
  seatAngle = Math.PI / 2;
  calm = false;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  width = 1;
  height = 1;

  zoom = 1;
  private orbitAz = 0;
  private orbitEl = 0;
  private panX = 0;
  private panZ = 0;

  private readonly goal: Pose = { az: Math.PI / 2, el: 1, dist: 30, x: 0, z: 0, y: 0 };
  private readonly now: Pose = { ...this.goal };
  private readonly fit: Pose = { ...this.goal };
  /** The fit of the seat view, also while the view is another. */
  private readonly seat: Pose = { ...this.goal };
  private outline: Pt[] = [];
  private frame: Pt[] = [];
  private reach = 8;
  /** Room above the far edge, so that a king on the last row keeps its crown. */
  private lift = 1.5;
  private shakeAmount = 0;
  /** How far the shake moves the picture right now. Pointers and labels ignore it. */
  private readonly tremor = new Vector3();
  private pushX = 0;
  private pushZ = 0;
  private pushK = 0;
  private time = 0;
  /** Height below which the ground of the fitted shape lies; used when panning. */
  private moving = true;

  setBoard(outline: Pt[], frame: Pt[], pieceSize: number): void {
    this.lift = 1.5 * pieceSize;
    this.outline = outline;
    this.frame = frame;
    this.reach = Math.max(...outline.map((p) => Math.hypot(p[0], p[1])));
    this.refit();
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.camera.aspect = this.width / this.height;
    this.refit();
  }

  setInsets(i: Insets): void {
    this.insets = { ...i };
    this.refit();
  }

  /** Back to the plain seat (or top, or idle) view. */
  setShot(shot: Shot): void {
    this.shot = shot;
    this.resetUser();
    this.refit();
  }

  resetUser(): void {
    this.zoom = 1;
    this.orbitAz = this.orbitEl = this.panX = this.panZ = 0;
    this.moving = true;
  }

  snap(): void {
    this.aim();
    Object.assign(this.now, this.goal);
    this.pushK = this.shakeAmount = 0;
    this.apply();
    this.moving = true;
  }

  private free(): { w: number; h: number; cx: number; cy: number } {
    const { width, height, insets: i } = this;
    const pad = this.shot === 'idle' ? 0 : Math.min(18, width * 0.022);
    const w = Math.max(80, width - i.left - i.right - pad * 2);
    const h = Math.max(80, height - i.top - i.bottom - pad * 2);
    return { w, h, cx: i.left + pad + w / 2, cy: i.top + pad + h / 2 };
  }

  refit(): void {
    this.moving = true;
    const { width, height } = this;
    const f = this.free();
    if (this.shot === 'idle') {
      this.camera.clearViewOffset();
      Object.assign(this.fit, { az: this.seatAngle, el: 20 * DEG, dist: width / height < 0.8 ? 25 : 19.5, x: 0, z: 0, y: 1.9 });
      this.camera.updateProjectionMatrix();
      return;
    }
    this.camera.setViewOffset(width, height, Math.round(width / 2 - f.cx), Math.round(height / 2 - f.cy), width, height);
    const top = this.shot === 'top';
    Object.assign(this.fit, this.solve(f, top));
    Object.assign(this.seat, top ? this.solve(f, false) : this.fit);
    this.camera.updateProjectionMatrix();
  }

  /** The pose from which the whole board just fits into the free part of the picture. */
  private solve(f: { w: number; h: number }, top: boolean): Pose {
    const { height } = this;
    const tall = Math.min(1, Math.max(0, (1.25 - f.w / f.h) / 0.6));
    const el = top ? 90 * DEG : (52 + 11 * tall) * DEG;
    const az = this.seatAngle;
    const hh = Math.tan((FOV * DEG) / 2) * (f.h / height);
    const hw = Math.tan((FOV * DEG) / 2) * (f.w / height);
    const vx = Math.cos(az);
    const vz = Math.sin(az);
    const ce = Math.cos(el);
    const se = Math.sin(el);
    const lift = top ? 0 : this.lift;
    let shift = 0;
    let dist = 30;
    const span = { lo: 0, hi: 0, side: 0 };
    const measure = (d: number, s: number) => {
      span.lo = 9; span.hi = -9; span.side = 0;
      // Cells decide the width (phones need every pixel), the frame decides the height.
      for (const [px, pz] of this.outline) {
        const toward = px * vx + pz * vz + s;
        const depth = d - toward * ce;
        span.side = Math.max(span.side, (Math.abs(px * vz - pz * vx) + 0.12) / depth);
        const up = d - toward * ce - lift * se;
        span.hi = Math.max(span.hi, (-toward * se + lift * ce) / up);
      }
      for (const [px, pz] of this.frame) {
        const toward = px * vx + pz * vz + s;
        const depth = d - toward * ce;
        span.lo = Math.min(span.lo, (-toward * se) / depth);
        span.hi = Math.max(span.hi, (-toward * se) / depth);
      }
    };
    for (let round = 0; round < 7; round++) {
      let lo = 6;
      let hi = 130;
      for (let i = 0; i < 16; i++) {
        dist = (lo + hi) / 2;
        measure(dist, shift);
        if (span.side > hw || (span.hi - span.lo) / 2 > hh) lo = dist;
        else hi = dist;
      }
      dist = hi;
      measure(dist, shift);
      shift += (((span.hi + span.lo) / 2) * dist) / se;
    }
    return { az, el, dist, x: -vx * shift, z: -vz * shift, y: 0 };
  }

  /** The angle at which the seat view looks down at the table. */
  get seatTilt(): number {
    return this.seat.el;
  }

  /** How far inside the free part of the seat view a point of the table lies, in cells. */
  inside(x: number, z: number): number {
    const { seat, height } = this;
    const f = this.free();
    const t = Math.tan((FOV * DEG) / 2) / height;
    const [vx, vz] = [Math.cos(seat.az), Math.sin(seat.az)];
    const toward = (x - seat.x) * vx + (z - seat.z) * vz;
    const side = (x - seat.x) * vz - (z - seat.z) * vx;
    const depth = seat.dist - toward * Math.cos(seat.el);
    return Math.min(t * f.w * depth - Math.abs(side), t * f.h * depth - Math.abs(toward) * Math.sin(seat.el));
  }

  /** Drag by CSS pixels. */
  orbit(dx: number, dy: number): void {
    if (this.shot === 'idle') return;
    this.orbitAz = clamp(this.orbitAz + dx * 0.0045, -0.62, 0.62);
    if (this.shot === 'seat') this.orbitEl = clamp(this.orbitEl + dy * 0.0038, 32 * DEG - this.fit.el, 84 * DEG - this.fit.el);
    this.moving = true;
  }

  zoomBy(factor: number, x: number, y: number): void {
    if (this.shot === 'idle') return;
    const before = this.zoom;
    this.zoom = clamp(this.zoom * factor, 0.32, 1.18);
    const g = this.ground(x, y);
    if (g) {
      const k = 1 - this.zoom / before;
      this.panX += (g.x - this.now.x) * k;
      this.panZ += (g.z - this.now.z) * k;
    }
    this.limitPan();
    this.moving = true;
  }

  pan(x0: number, y0: number, x1: number, y1: number): void {
    const a = this.ground(x0, y0);
    if (!a) return;
    const ax = a.x;
    const az = a.z;
    const b = this.ground(x1, y1);
    if (!b) return;
    this.panX += ax - b.x;
    this.panZ += az - b.z;
    this.limitPan();
    this.moving = true;
  }

  private limitPan(): void {
    const max = this.reach * Math.max(0, 1.02 - this.zoom);
    const l = Math.hypot(this.panX, this.panZ);
    if (l > max) {
      this.panX *= max / l;
      this.panZ *= max / l;
    }
  }

  /** Point on the board plane under a screen position. */
  ground(x: number, y: number): Vector3 | null {
    this.ray(x, y, RO, RD);
    if (RD.y > -0.01) return null;
    return HIT.copy(RD).multiplyScalar(-RO.y / RD.y).add(RO);
  }

  /** A ray through a screen position, as if the camera did not shake: people aim at where things rest. */
  ray(x: number, y: number, origin: Vector3, dir: Vector3): void {
    this.camera.updateMatrixWorld();
    dir.set((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, 0.5).unproject(this.camera);
    origin.setFromMatrixPosition(this.camera.matrixWorld);
    dir.sub(origin).normalize();
    origin.sub(this.tremor);
  }

  project(x: number, y: number, z: number): { x: number; y: number } {
    this.camera.updateMatrixWorld();
    HIT.set(x, y, z).add(this.tremor).project(this.camera);
    return { x: ((HIT.x + 1) / 2) * this.width, y: ((1 - HIT.y) / 2) * this.height };
  }

  shake(amount: number): void {
    if (!this.calm) this.shakeAmount = Math.min(1, Math.max(this.shakeAmount, amount));
  }

  /** Leans in towards a point; `k` 0..1 is set by an animation. */
  push(x: number, z: number, k: number): void {
    if (this.calm) return;
    this.pushX = x;
    this.pushZ = z;
    this.pushK = k;
    this.moving = true;
  }

  private aim(): void {
    const { goal, fit } = this;
    goal.az = fit.az + this.orbitAz;
    goal.el = fit.el + this.orbitEl;
    goal.dist = fit.dist * this.zoom;
    goal.x = fit.x + this.panX;
    goal.z = fit.z + this.panZ;
    goal.y = fit.y;
    if (this.shot === 'idle' && !this.calm) {
      goal.az += Math.sin(this.time * 0.05) * 0.3;
      goal.el += Math.sin(this.time * 0.037 + 1) * 0.035;
    }
  }

  /** Returns true while the camera goes somewhere. The slow drift behind the login is not that: it never ends. */
  update(dt: number): boolean {
    this.time += dt / 1000;
    this.aim();
    const { now, goal } = this;
    const k = this.calm ? 1 : 1 - Math.exp(-dt / 130);
    let turn = goal.az - now.az;
    turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
    const far = Math.abs(turn) + Math.abs(goal.el - now.el) + Math.abs(goal.dist - now.dist) * 0.05
      + Math.abs(goal.x - now.x) + Math.abs(goal.z - now.z);
    now.az += turn * k;
    now.el += (goal.el - now.el) * k;
    now.dist += (goal.dist - now.dist) * k;
    now.x += (goal.x - now.x) * k;
    now.y += (goal.y - now.y) * k;
    now.z += (goal.z - now.z) * k;
    this.shakeAmount = Math.max(0, this.shakeAmount - dt / 420);
    if (this.shot === 'idle') {
      this.apply();
      return false;
    }
    const still = far < 0.0005 && this.shakeAmount === 0 && this.pushK === 0;
    if (still && !this.moving) return false;
    this.moving = !still;
    this.apply();
    return true;
  }

  private apply(): void {
    const { now, camera } = this;
    const p = this.pushK;
    const x = now.x + (this.pushX - now.x) * p * 0.45;
    const z = now.z + (this.pushZ - now.z) * p * 0.45;
    const dist = now.dist * (1 - 0.3 * p);
    const el = now.el - (this.shot === 'top' ? 0 : 0.13 * p);
    const s = this.shakeAmount * this.shakeAmount;
    const t = this.time * 1000;
    const sx = Math.sin(t * 0.071) * s * 0.35;
    const sy = Math.sin(t * 0.093 + 1) * s * 0.3;
    const cx = Math.cos(now.az);
    const cz = Math.sin(now.az);
    camera.up.set(-Math.sin(el) * cx, Math.cos(el), -Math.sin(el) * cz);
    this.tremor.set(cz * sx, sy, -cx * sx);
    T.set(x, now.y, z).add(this.tremor);
    camera.position.set(T.x + Math.cos(el) * cx * dist, T.y + Math.sin(el) * dist, T.z + Math.cos(el) * cz * dist);
    camera.lookAt(T);
    camera.updateMatrixWorld();
  }

  /** World units one CSS pixel covers at the board's centre. */
  unitsPerPixel(): number {
    return (2 * Math.tan((FOV * DEG) / 2) * this.now.dist) / this.height;
  }

  /** Current angle of the viewer around the table. */
  get azimuth(): number {
    return this.now.az;
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const RO = new Vector3();
const RD = new Vector3();
const HIT = new Vector3();
const T = new Vector3();
