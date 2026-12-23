import {
  CanvasTexture, CircleGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, LinearMipmapLinearFilter, Matrix4,
  Quaternion, SRGBColorSpace, Vector3,
} from 'three';
import type { Camera, Material } from 'three';
import type { Seat } from '@shared';
import { FELT_Y } from './board';
import { faceMaterial } from './materials';
import type { Uniforms } from './materials';
import { paintOf } from './palette';
import { Portraits } from './portraits';
import type { Faces as Places, Pt } from './shape';
import { Copies, portraitFrame } from './solids';

const MAX_SEATS = 6;
/** A tomato on the glass is gone after this. */
const HIT_MS = 1300;
/** Share of the frame's radius that the picture fills. */
const OPENING = 0.875;
/** The wooden frame of the board and its inlays end below this. */
const FRAME_TOP = 0.1;

/** The players' pictures in round brass frames beside their drinks. They face the camera from wherever it looks. */
export class Faces {
  readonly group = new Group();
  readonly portraits: Portraits;
  count = 0;
  r: number[] = [];
  private raised: boolean[] = [];
  /** The middle of what each picture covers on the felt. */
  at: Pt[] = [];
  /** Middle of each picture. */
  readonly middle = Array.from({ length: MAX_SEATS }, () => new Vector3());
  private readonly frames: Copies;
  private readonly pictures: InstancedMesh;
  private readonly iFace: InstancedBufferAttribute;
  private readonly sheet: CanvasTexture;
  private readonly material: Material;
  private readonly hitAt = new Float64Array(MAX_SEATS).fill(-Infinity);

  constructor(uniforms: Uniforms, props: Material, changed: () => void) {
    this.portraits = new Portraits(() => {
      this.sheet.needsUpdate = true;
      changed();
    });
    this.sheet = new CanvasTexture(this.portraits.sheet);
    this.sheet.colorSpace = SRGBColorSpace;
    this.sheet.minFilter = LinearMipmapLinearFilter;
    this.sheet.generateMipmaps = true;
    this.sheet.anisotropy = 4;
    this.frames = new Copies(portraitFrame, props, MAX_SEATS, false);
    this.frames.mesh.receiveShadow = false;
    const disc = new CircleGeometry(OPENING + 0.02, 48);
    this.iFace = new InstancedBufferAttribute(new Float32Array(MAX_SEATS * 4), 4).setUsage(DynamicDrawUsage);
    disc.setAttribute('iFace', this.iFace);
    this.material = faceMaterial(uniforms, this.sheet);
    this.pictures = new InstancedMesh(disc, this.material, MAX_SEATS);
    this.pictures.instanceMatrix.setUsage(DynamicDrawUsage);
    this.pictures.frustumCulled = false;
    this.pictures.visible = false;
    this.group.add(this.frames.mesh, this.pictures);
  }

  set(faces: Partial<Record<Seat, string | null>>): void {
    this.portraits.set(faces);
  }

  place(places: Places): void {
    this.r = places.r;
    this.at = places.at;
    this.raised = places.raised ?? [];
    this.count = places.at.length;
  }

  carve(): boolean {
    return this.frames.carve();
  }

  rehearse(): void {
    this.frames.rehearse();
    this.pictures.count = Math.max(1, this.pictures.count);
    this.pictures.visible = true;
  }

  hit(seat: Seat): void {
    if (seat < this.count) this.hitAt[seat] = performance.now();
  }

  clear(): void {
    this.hitAt.fill(-Infinity);
  }

  /** Something on a picture changes by itself. */
  get moving(): boolean {
    const now = performance.now();
    return this.hitAt.some((t) => now - t < HIT_MS + 100);
  }

  /** `glow`: how strongly the frame shines because it is this seat's turn; `out`: 1 = this seat is out. */
  update(camera: Camera, shown: boolean, glow: (seat: Seat) => number, out: (seat: Seat) => number): void {
    const now = performance.now();
    const n = shown ? this.count : 0;
    this.frames.begin();
    // Upright towards the viewer; the lower edge touches the felt.
    const rise = UP.set(0, 1, 0).applyQuaternion(camera.quaternion).y;
    for (let i = 0; i < n; i++) {
      const [x, z] = this.at[i]!;
      const r = this.r[i]!;
      const y = (this.raised[i] ? FRAME_TOP : FELT_Y) + r * Math.max(0, rise) + 0.05;
      const p = this.middle[i]!.set(x, FELT_Y, z);
      // Along the line of sight, so that it covers the same place from everywhere.
      TO.subVectors(camera.position, p);
      p.addScaledVector(TO, (y - FELT_Y) / TO.y);
      M.compose(p, Q.copy(camera.quaternion), S.setScalar(r));
      const on = glow(i);
      const gone = out(i);
      TINT.setScalar(1 - 0.55 * gone).lerp(SHINE.copy(paintOf(i).light).multiplyScalar(1.5).addScalar(0.5), on * 0.75);
      this.frames.push(M, TINT);
      this.pictures.setMatrixAt(i, M);
      const k = (now - this.hitAt[i]!) / HIT_MS;
      this.iFace.setXYZW(i, i, gone, on, k < 1 ? Math.min(1, (1 - k) * 2.2) : 0);
    }
    this.frames.end();
    this.pictures.count = n;
    this.pictures.visible = n > 0;
    if (n) this.pictures.instanceMatrix.needsUpdate = this.iFace.needsUpdate = true;
  }

  dispose(): void {
    this.portraits.dispose();
    this.frames.dispose();
    this.sheet.dispose();
    this.material.dispose();
    this.pictures.geometry.dispose();
    this.pictures.dispose();
    this.group.removeFromParent();
  }
}

const M = new Matrix4();
const Q = new Quaternion();
const S = new Vector3();
const TO = new Vector3();
const UP = new Vector3();
const TINT = new Color();
const SHINE = new Color();
