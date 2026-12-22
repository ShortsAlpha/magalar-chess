import { Color, Group, Matrix4, Quaternion, Vector3 } from 'three';
import type { BufferGeometry, Material } from 'three';
import type { Seat } from '@shared';
import { Antics, CLAP_MS, poseOf } from './antics';
import type { Act, ActPose } from './antics';
import { FELT_Y } from './board';
import { bead, cap, Copies, hand, okey, paperPlane, rose, slipper, sugarCube, tomato } from './solids';
import type { Pt } from './shape';
import type { GestureKind } from './types';

/** What a seat is for things that come from it or fly to it. */
export interface ThrowPlace {
  angle: number;
  /** Where thrown things come down, on the felt beside the drink. */
  x: number; z: number;
  /** The opening of its glass, for sugar. */
  mouth: Vector3;
  tint: Color;
  own: readonly [x: number, z: number];
  /** The middle of its picture, for tomatoes, and the felt in front of it. */
  face: Vector3 | null; foot: Pt;
}
export interface Hit { kind: GestureKind; seat: Seat; x: number; y: number; z: number }

const SHAPES: Record<GestureKind, () => BufferGeometry> = {
  terlik: slipper, gul: rose, domates: tomato, seker: sugarCube, nazarlik: bead, ucak: paperPlane, tas: okey, alkis: hand, sapka: cap,
};
const SIZE: Record<GestureKind, number> = {
  terlik: 1.15, gul: 1.15, domates: 1.05, seker: 1, nazarlik: 1.0, ucak: 1.25, tas: 1.1, alkis: 1.0, sapka: 1.2,
};

/** Things that fly across the table and what people do at their place, in three dimensions. */
export class Thrown {
  readonly group = new Group();
  private readonly antics = new Antics();
  private readonly copies = {} as Record<GestureKind, Copies>;
  private readonly splats: { act: Act; x: number; z: number; alpha: number }[] = [];
  private busy = false;

  constructor(props: Material) {
    for (const kind of Object.keys(SHAPES) as GestureKind[]) {
      const c = new Copies(SHAPES[kind], props, kind === 'alkis' ? 16 : 8);
      this.copies[kind] = c;
      this.group.add(c.mesh);
    }
  }

  add(kind: GestureKind, from: Seat, to: Seat | null): void {
    this.antics.add(kind, from, to);
  }

  clear(): void {
    this.antics.clear();
    this.splats.length = 0;
    // What lay still on the table has to go from the picture as well.
    this.busy = true;
  }

  /** Also true for one more picture after the last thing has gone. */
  moving(calm: boolean): boolean {
    return this.busy || this.antics.moving(performance.now(), calm);
  }

  carve(): boolean {
    return Object.values(this.copies).some((c) => c.carve());
  }

  rehearse(): void {
    for (const c of Object.values(this.copies)) c.rehearse();
    // The next update clears the table again.
    this.busy = true;
  }

  /** Puts everything where it is now. Returns what has just landed. */
  update(place: (seat: Seat) => ThrowPlace, calm: boolean, viewer: number): Hit[] {
    const now = performance.now();
    const count = this.antics.acts.length;
    const hits: Hit[] = this.antics.step(now, calm).map((act) => {
      const [x, y, z] = this.target(act, place);
      return { kind: act.kind, seat: act.to ?? act.from, x, y, z };
    });
    this.splats.length = 0;
    const { acts } = this.antics;
    if (!count && !this.busy) return hits;
    for (const c of Object.values(this.copies)) c.begin();
    for (const act of acts) {
      const pose = poseOf(act, now, calm);
      if (act.kind === 'alkis' && !calm && pose.since > 0 && pose.alpha === 1) {
        // Every clap sparkles a little.
        const n = Math.floor(pose.since / CLAP_MS + 0.5);
        if (n > (act.claps ?? 0)) {
          act.claps = n;
          const [x, y, z] = this.target(act, place);
          hits.push({ kind: 'alkis', seat: act.from, x, y: y + pose.up, z });
        }
      }
      this.write(act, pose, place, viewer, calm);
    }
    for (const c of Object.values(this.copies)) c.end();
    this.busy = acts.length > 0 && this.antics.moving(now, calm);
    return hits;
  }

  private target(act: Act, place: (seat: Seat) => ThrowPlace): [x: number, y: number, z: number] {
    const p = place(act.to ?? act.from);
    if (act.kind === 'domates' && p.face) return [p.face.x, p.face.y - 0.2, p.face.z];
    return act.kind === 'seker' ? [p.mouth.x, p.mouth.y - 0.3, p.mouth.z] : [p.x, FELT_Y, p.z];
  }

  private write(act: Act, pose: ActPose, place: (seat: Seat) => ThrowPlace, viewer: number, calm: boolean): void {
    const { kind } = act;
    const from = place(act.from);
    const [tx, ty, tz] = this.target(act, place);
    if (kind === 'domates' && pose.since >= 0) {
      const [x, z] = place(act.to ?? act.from).foot;
      this.splats.push({ act, x, z, alpha: pose.alpha });
      return;
    }
    if (kind === 'seker' && pose.since >= 0 && !calm) return;
    const [fx, fz] = act.to === null ? [tx, tz] : from.own;
    const dx = tx - fx;
    const dz = tz - fz;
    const l = Math.hypot(dx, dz) || 1;
    const y0 = act.to === null ? ty : 0.7;
    P.set(
      fx + dx * pose.way - (dz / l) * pose.drift, y0 + (ty - y0) * pose.way + pose.up + 0.004, fz + dz * pose.way + (dx / l) * pose.drift,
    );
    const heading = -Math.atan2(dz, dx);
    const size = Math.max(0.001, SIZE[kind] * pose.size);
    switch (kind) {
      case 'terlik':
        // Tumbles over its toe and lies flat in the end.
        Q.setFromAxisAngle(Y, heading + pose.spin * 0.35 + act.seed);
        if (pose.since < 0) Q.multiply(R.setFromAxisAngle(Z, pose.spin * 1.2));
        else if (pose.up > 0) Q.multiply(R.setFromAxisAngle(X, pose.up * 1.6));
        break;
      case 'gul':
        Q.setFromAxisAngle(Y, heading + 0.6 + pose.spin).multiply(R.setFromAxisAngle(X, pose.lean));
        if (pose.since < 0) Q.multiply(R.setFromAxisAngle(Z, pose.spin * 0.7));
        break;
      case 'domates': case 'seker':
        Q.setFromAxisAngle(AXIS.set(dz / l, 0.3, -dx / l).normalize(), -pose.spin);
        break;
      case 'nazarlik':
        // Hangs in the air on its string and shows its eye to whoever looks.
        P.y += 0.98;
        Q.setFromAxisAngle(Y, Math.PI / 2 - viewer + pose.spin).multiply(R.setFromAxisAngle(Z, pose.lean)).multiply(R.setFromAxisAngle(X, -0.45));
        break;
      case 'ucak':
        Q.setFromAxisAngle(Y, heading - pose.lean * 0.5).multiply(R.setFromAxisAngle(X, pose.lean))
          .multiply(R.setFromAxisAngle(Z, pose.since < 0 ? 0.12 - 0.3 * pose.way : 0));
        break;
      case 'tas':
        Q.setFromAxisAngle(Y, Math.PI / 2 - viewer + (act.seed - 0.5) * 0.5).multiply(R.setFromAxisAngle(X, pose.lean));
        break;
      case 'alkis': {
        const c = this.copies.alkis;
        const wide = 0.05 + pose.open * 0.3;
        for (const s of [1, -1]) {
          AXIS.set(-Math.sin(viewer), 0, Math.cos(viewer));
          M.compose(
            V.copy(P).addScaledVector(AXIS, s * wide),
            Q.setFromAxisAngle(Y, -viewer + (s > 0 ? Math.PI : 0)).multiply(R.setFromAxisAngle(X, 0.12 + pose.open * 0.45)),
            S.set(size, size, size),
          );
          c.push(M, from.tint);
        }
        return;
      }
      case 'sapka': {
        // Bows towards the middle of the table.
        const bow = -Math.atan2(-tz, -tx);
        Q.setFromAxisAngle(Y, bow).multiply(R.setFromAxisAngle(Z, -pose.lean * 0.9));
        break;
      }
    }
    this.copies[kind].push(M.compose(P, Q, S.setScalar(size)));
  }

  /** What lies flat on the felt. */
  stains(put: (x: number, z: number, size: number, alpha: number, seed: number) => void): void {
    for (const s of this.splats) put(s.x, s.z, 0.72, s.alpha, s.act.seed);
  }

  dispose(): void {
    for (const c of Object.values(this.copies)) c.dispose();
    this.group.removeFromParent();
  }
}

const M = new Matrix4();
const P = new Vector3();
const V = new Vector3();
const S = new Vector3();
const AXIS = new Vector3();
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const Q = new Quaternion();
const R = new Quaternion();
