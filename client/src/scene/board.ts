import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, ExtrudeGeometry, Group, InstancedBufferAttribute, InstancedMesh,
  LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, Quaternion, Shape, ShapeGeometry, Vector2, Vector3,
} from 'three';
import type { IUniform, Material } from 'three';
import { around, cellToWorld, neighbours } from '@shared';
import type { Board, CellId } from '@shared';
import { cellMaterial, feltMaterial, woodMaterial } from './materials';
import type { Uniforms } from './materials';
import { BRASS, SHADES } from './palette';
import { blunt, MAX_CORNERS, offset, rimOf, Shapes } from './shape';
import type { Pt } from './shape';
import { rng } from './textures';

/** Felt lies this far below the playing surface. */
export const FELT_Y = -0.3;
const CELL_DEPTH = 0.32;

const shapeOf = (outer: Pt[], hole?: Pt[]) => {
  // ExtrudeGeometry works in xy; we rotate it flat afterwards, so z becomes -y.
  const s = new Shape(outer.map(([x, z]) => new Vector2(x, -z)));
  if (hole) s.holes.push(new Path(hole.map(([x, z]) => new Vector2(x, -z))));
  return s;
};

/** A narrow strip between two loops of equally many points, its top at `top`, with flat bevels. */
function strip(outer: Pt[], inner: Pt[], bottom: number, top: number, bevel: number): BufferGeometry {
  const pos: number[] = [];
  const rings: [Pt[], number][] = [
    [outer, bottom], [outer, top - bevel], [offset(outer, -bevel), top], [offset(inner, bevel), top], [inner, top - bevel], [inner, bottom],
  ];
  for (let r = 0; r + 1 < rings.length; r++) {
    const [a, ya] = rings[r]!;
    const [b, yb] = rings[r + 1]!;
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      const [p, q, s, t] = [[a[i]![0], ya, a[i]![1]], [a[j]![0], ya, a[j]![1]], [b[i]![0], yb, b[i]![1]], [b[j]![0], yb, b[j]![1]]] as const;
      pos.push(...p, ...s, ...q, ...q, ...s, ...t);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.computeVertexNormals();
  return g;
}

/** A slab between two loops, its top at `top`. */
function slab(outer: Pt[], hole: Pt[], bottom: number, top: number, bevel: number): BufferGeometry {
  const g = new ExtrudeGeometry(shapeOf(outer, hole), {
    depth: top - bottom - bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bottom, 0);
  return g;
}

/**
 * One cell body for every shape: a vertex only knows which corner it belongs to and how far it is set in, and the
 * shader takes the corner itself from the instance. So a board of any shape is one draw call.
 */
function cellGeometry(sides: number): BufferGeometry {
  const lip = 0.011;
  const bevel = 0.022;
  const pos: number[] = [];
  const nor: number[] = [];
  const spot: number[] = [];
  type V = [corner: number, inset: number, y: number];
  /** `out` and `up` make the normal; `edge` says which way is out. */
  const tri = (vs: [V, V, V], edge: number, out: number, up: number) => {
    for (const [corner, inset, y] of vs) {
      pos.push(0, y, 0);
      nor.push(0, up, out);
      spot.push(corner, inset, edge);
    }
  };
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const top = (k: number): V => [k, lip + bevel, 0];
    const rim = (k: number): V => [k, lip, -bevel];
    const low = (k: number): V => [k, lip + 0.03, -CELL_DEPTH];
    tri([[-1, 0, 0], top(j), top(i)], i, 0, 1);
    tri([top(i), top(j), rim(j)], i, 0.7, 0.71);
    tri([top(i), rim(j), rim(i)], i, 0.7, 0.71);
    tri([rim(i), rim(j), low(j)], i, 1, 0);
    tri([rim(i), low(j), low(i)], i, 1, 0);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('aSpot', new BufferAttribute(new Float32Array(spot), 3));
  return g;
}

/** Never drawn: keeps the programs for four- and six-sided cells at hand, whichever board comes next. */
export function cellSpares(uniforms: Uniforms): { group: Group; dispose(): void } {
  const group = new Group();
  const meshes = [4, 6].map((sides) => new InstancedMesh(cellGeometry(sides), cellMaterial(uniforms, sides), 1));
  for (const m of meshes) m.receiveShadow = true;
  group.visible = false;
  group.add(...meshes);
  return {
    group,
    dispose: () => {
      for (const m of meshes) {
        m.geometry.dispose();
        m.material.dispose();
        m.dispose();
      }
    },
  };
}

/** Everything that stays put, plus the cells, which are separate bodies and can shake, crack and fall. */
export class BoardModel {
  readonly group = new Group();
  readonly board: Board;
  readonly outline: Pt[];
  readonly frame: Pt[];
  readonly tableRadius: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly near: (readonly CellId[])[];
  /** Everything within one step, the cell itself left out: what a bomb takes with it. */
  readonly around: (readonly CellId[])[];
  readonly shapes: Shapes;
  /** Size of the pieces on this board, 1 on the hexagon. Goes by the narrow cells, and is the same for all pieces. */
  readonly pieceSize: number;

  /** 1 while the cell is on the board. */
  readonly present: Uint8Array;
  readonly crack: Float32Array;
  readonly heat: Float32Array;
  /** Pose set by animations: drop, tilt. */
  readonly drop: Float32Array;
  readonly tiltX: Float32Array;
  readonly tiltZ: Float32Array;
  readonly jitter: Float32Array;
  /** Realtime modes: cells under animation are left alone when the view is reconciled. */
  readonly held: Uint8Array;

  private readonly bounce: Float32Array;
  private readonly speed: Float32Array;
  private readonly delay: Float32Array;
  private readonly push: Float32Array;
  private readonly seed: Float32Array;
  private readonly cells: InstancedMesh;
  private readonly iCell: InstancedBufferAttribute;
  private readonly seams: InstancedMesh | null;
  /** Per seam: the two cells it lies between. */
  private readonly seamCells: [number, number][] = [];
  private readonly seamPose: Matrix4[] = [];
  private readonly owned: (BufferGeometry | Material)[] = [];
  private springs = false;
  private dirty = true;

  constructor(board: Board, uniforms: Uniforms) {
    this.board = board;
    const n = board.cells.length;
    const f = () => new Float32Array(n);
    this.x = f(); this.z = f(); this.crack = f(); this.heat = f(); this.drop = f(); this.tiltX = f(); this.tiltZ = f();
    this.jitter = f(); this.bounce = f(); this.speed = f(); this.delay = f(); this.push = f(); this.seed = f();
    this.present = new Uint8Array(n).fill(1);
    this.held = new Uint8Array(n);
    this.near = board.cells.map((c) => neighbours(board, c.id));
    this.around = board.cells.map((c) => around(board, c.id));
    this.shapes = new Shapes(board);
    const widths = [...this.shapes.inner].sort((a, b) => a - b);
    this.pieceSize = Math.min(1, (widths[0]! - 0.02) / 0.4, (widths[Math.floor(n * 0.12)]! - 0.01) / 0.44);

    const rand = rng(board.size * 31 + n);
    const tint = new Float32Array(n * 3);
    const c = new Color();
    this.iCell = new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage);
    for (const cell of board.cells) {
      const w = cellToWorld(board, cell.id);
      this.x[cell.id] = w.x;
      this.z[cell.id] = w.z;
      this.seed[cell.id] = rand();
      const jitter = (rand() - 0.5) * 0.05;
      c.copy(SHADES[cell.shade]!).offsetHSL((rand() - 0.5) * 0.012, 0, jitter);
      c.toArray(tint, cell.id * 3);
      this.iCell.setXYZW(cell.id, 0, this.seed[cell.id]!, cell.shade === 0 ? 0.12 : cell.shade === 1 ? 1 : 0.7, 0);
    }

    const geo = this.own(cellGeometry(this.shapes.sides));
    geo.setAttribute('iTint', new InstancedBufferAttribute(tint, 3));
    geo.setAttribute('iCell', this.iCell);
    // Six corners in three vec4: a shader cannot take an array.
    for (let k = 0; k < MAX_CORNERS / 2; k++) {
      const part = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) part.set(this.shapes.corners.subarray((i * MAX_CORNERS + k * 2) * 2, (i * MAX_CORNERS + k * 2) * 2 + 4), i * 4);
      geo.setAttribute(`iP${k}`, new InstancedBufferAttribute(part, 4));
    }
    this.cells = new InstancedMesh(geo, this.own(cellMaterial(uniforms, this.shapes.sides)), n);
    this.cells.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cells.frustumCulled = false;
    this.cells.receiveShadow = true;
    this.cells.castShadow = false;
    this.group.add(this.cells);

    this.outline = rimOf(board);
    this.frame = board.kind === 'hex'
      ? Array.from({ length: 6 }, (_, i) => {
        const a = Math.PI / 2 + (i * Math.PI) / 3;
        const r = board.size + 1.28;
        return [Math.cos(a) * r, Math.sin(a) * r] as Pt;
      })
      : blunt(this.outline, 0.5, 0.6);
    this.tableRadius = Math.max(...this.frame.map((p) => Math.hypot(p[0], p[1]))) + (board.kind === 'hex' ? 1.9 : 1.5);

    this.buildTable(uniforms);
    this.seams = this.buildSeams();
    this.update(0, false);
  }

  private own<T extends BufferGeometry | Material>(x: T): T {
    this.owned.push(x);
    return x;
  }

  /** With an odd number of arms two equal shades meet at the seams: a brass inlay there makes one ornament of them. */
  private buildSeams(): InstancedMesh | null {
    const { board, shapes } = this;
    const { corners, sides } = shapes;
    for (const c of board.cells) {
      for (const o of this.near[c.id]!) {
        if (o < c.id || board.cells[o]!.shade !== c.shade) continue;
        // The shared edge is the one that faces the other cell.
        for (let i = 0; i < sides; i++) {
          const p = (c.id * MAX_CORNERS + i) * 2;
          const q = (c.id * MAX_CORNERS + ((i + 1) % sides)) * 2;
          const x0 = this.x[c.id]! + corners[p]!; const z0 = this.z[c.id]! + corners[p + 1]!;
          const x1 = this.x[c.id]! + corners[q]!; const z1 = this.z[c.id]! + corners[q + 1]!;
          const mx = (x0 + x1) / 2;
          const mz = (z0 + z1) / 2;
          if (Math.abs(shapes.distance(o, mx - this.x[o]!, mz - this.z[o]!)) > 0.01) continue;
          Q.setFromAxisAngle(V.set(0, 1, 0), -Math.atan2(z1 - z0, x1 - x0));
          this.seamPose.push(new Matrix4().compose(P.set(mx, 0, mz), Q, V.set(Math.hypot(x1 - x0, z1 - z0) + 0.03, 1, 1)));
          this.seamCells.push([c.id, o]);
          break;
        }
      }
    }
    if (!this.seamPose.length) return null;
    // Rougher than the frame's brass, so that a thin line keeps its colour under the lamp.
    const metal = this.own(new MeshStandardMaterial({ color: BRASS, metalness: 0.6, roughness: 0.5, emissive: BRASS, emissiveIntensity: 0.1 }));
    const mesh = new InstancedMesh(this.own(new BoxGeometry(1, 0.05, 0.068).translate(0, -0.011, 0)), metal, this.seamPose.length);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private buildTable(uniforms: Uniforms): void {
    const { outline, frame, tableRadius: R } = this;
    const add = (g: BufferGeometry, m: Material, cast: boolean) => {
      const mesh = new Mesh(this.own(g), m);
      mesh.receiveShadow = true;
      mesh.castShadow = cast;
      this.group.add(mesh);
      return mesh;
    };
    const inner = offset(outline, 0.075);
    const wood = this.own(woodMaterial(uniforms, '#4A2614', false));
    const brass = this.own(new MeshStandardMaterial({ color: BRASS, metalness: 0.85, roughness: 0.3, envMapIntensity: 1.5 }));
    add(slab(offset(frame, 0.02), inner, FELT_Y - 0.05, 0.03, 0.03), wood, true);
    add(strip(inner, offset(outline, 0.012), -0.2, 0.034, 0.012), brass, false);
    add(strip(offset(frame, -0.13), offset(frame, -0.18), 0, 0.036, 0.008), brass, false);
    add(strip(offset(frame, 0.075), offset(frame, 0.01), FELT_Y - 0.05, -0.05, 0.02), brass, false);

    // The pit below the cells: walls that fade into the dark.
    const depth = 5;
    const pos: number[] = [];
    const col: number[] = [];
    const wall = offset(outline, 0.012);
    wall.forEach((p, i) => {
      const q = wall[(i + 1) % wall.length]!;
      const v = [[p, -0.16, 1], [q, -0.16, 1], [q, -depth, 0], [p, -0.16, 1], [q, -depth, 0], [p, -depth, 0]] as const;
      for (const [pt, y, k] of v) {
        pos.push(pt[0], y, pt[1]);
        col.push(0.05 * k, 0.026 * k, 0.014 * k);
      }
    });
    const walls = new BufferGeometry();
    walls.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    walls.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    const dark = this.own(new MeshBasicMaterial({ vertexColors: true, side: 2 }));
    this.group.add(new Mesh(this.own(walls), dark));
    const floor = new ShapeGeometry(shapeOf(wall));
    floor.rotateX(-Math.PI / 2);
    floor.translate(0, -depth, 0);
    this.group.add(new Mesh(this.own(floor), this.own(new MeshBasicMaterial({ color: '#010101' }))));

    const radius: IUniform = { value: R };
    const circle: Pt[] = Array.from({ length: 96 }, (_, i) => {
      const a = (i / 96) * Math.PI * 2;
      return [Math.cos(a) * R, Math.sin(a) * R];
    });
    const felt = new ShapeGeometry(shapeOf(circle, offset(frame, 0.03)));
    felt.rotateX(-Math.PI / 2);
    felt.translate(0, FELT_Y, 0);
    add(felt, this.own(feltMaterial(uniforms, radius)), false);

    const rim = [
      [R - 0.02, -0.7], [R - 0.02, 0.0], [R + 0.03, 0.08], [R + 0.14, 0.13], [R + 0.5, 0.15], [R + 0.72, 0.09], [R + 0.82, -0.06],
      [R + 0.8, -0.24], [R + 0.66, -0.4], [R + 0.4, -0.52], [R + 0.3, -0.9],
    ].reverse().map(([r, y]) => new Vector2(r, y! - 0.12));
    add(new LatheGeometry(rim, 128), this.own(woodMaterial(uniforms, '#5B3018', true)), true);
    const bead = [[R - 0.03, 0.02], [R + 0.02, 0.055], [R + 0.07, 0.05], [R + 0.09, 0.0]].reverse().map(([r, y]) => new Vector2(r, y! - 0.13));
    add(new LatheGeometry(bead, 128), brass, false);
  }

  /** Knocks a cell down; the push ripples out to its neighbours. */
  hit(cell: CellId, strength: number): void {
    if (!this.near[cell]) return;
    this.push[cell] = Math.max(this.push[cell]!, strength);
    this.delay[cell] = 0.0001;
    for (const n of this.near[cell]!) {
      if (this.push[n]! >= strength * 0.4) continue;
      this.push[n] = strength * 0.4;
      this.delay[n] = 45;
    }
    this.springs = true;
  }

  /** Shock wave across the board from a cell. */
  wave(cell: CellId, strength: number, reach: number): void {
    if (!this.near[cell]) return;
    const { x, z } = this;
    for (let i = 0; i < x.length; i++) {
      const d = Math.hypot(x[i]! - x[cell]!, z[i]! - z[cell]!);
      if (d > reach) continue;
      this.push[i] = strength * (1 - d / (reach + 0.5));
      this.delay[i] = 1 + d * 42;
    }
    this.springs = true;
  }

  touch(): void {
    this.dirty = true;
  }

  /** Radius of the largest circle around the middle of the table that stays inside a group of cells there. */
  roomAt(group: readonly CellId[]): number {
    const { edges, sides } = this.shapes;
    let room = Infinity;
    for (const c of group) {
      for (let i = 0; i < sides; i++) {
        const e = (c * MAX_CORNERS + i) * 8;
        const d = edges[e + 2]! + this.x[c]! * edges[e]! + this.z[c]! * edges[e + 1]!;
        // Edges that meet in the middle lie between two cells of the group.
        if (d > 0.05) room = Math.min(room, d);
      }
    }
    return Number.isFinite(room) ? room : 0;
  }

  height(cell: CellId): number {
    return this.bounce[cell]!;
  }

  get moving(): boolean {
    return this.springs;
  }

  /** Exactly what the view says. `skipHeld` leaves cells alone that an animation still owns. */
  settle(holes: CellId[], cracked: CellId[], skipHeld: boolean): void {
    for (let i = 0; i < this.present.length; i++) {
      if (skipHeld && this.held[i]) continue;
      this.held[i] = 0;
      this.present[i] = 1;
      this.crack[i] = 0;
      this.heat[i] = 0;
      this.drop[i] = this.tiltX[i] = this.tiltZ[i] = this.jitter[i] = 0;
    }
    for (const c of cracked) if (!this.held[c]) this.rest(c);
    for (const c of holes) if (!this.held[c]) this.present[c] = 0;
    this.dirty = true;
  }

  /** The loose pose of a cracked cell. */
  rest(cell: CellId): void {
    const s = this.seed[cell]!;
    this.crack[cell] = 1;
    this.drop[cell] = 0.035 + s * 0.03;
    this.tiltX[cell] = (s - 0.5) * 0.09;
    this.tiltZ[cell] = (((s * 7.7) % 1) - 0.5) * 0.09;
  }

  stopSprings(): void {
    this.bounce.fill(0);
    this.speed.fill(0);
    this.push.fill(0);
    this.springs = false;
    this.dirty = true;
  }

  /** Steps the springs and writes the instances. Returns true when a cell moved. */
  update(dt: number, calm: boolean): boolean {
    if (this.springs) {
      let alive = false;
      const steps = Math.max(1, Math.ceil(dt / 8));
      const h = dt / steps / 1000;
      for (let i = 0; i < this.bounce.length; i++) {
        if (this.push[i]! > 0) {
          this.delay[i]! -= dt;
          if (this.delay[i]! <= 0) {
            if (!calm) this.speed[i]! -= this.push[i]!;
            this.push[i] = 0;
          }
          alive = true;
        }
        if (this.bounce[i] === 0 && this.speed[i] === 0) continue;
        for (let k = 0; k < steps; k++) {
          this.speed[i]! += (-520 * this.bounce[i]! - 17 * this.speed[i]!) * h;
          this.bounce[i]! += this.speed[i]! * h;
        }
        if (Math.abs(this.bounce[i]!) < 0.0006 && Math.abs(this.speed[i]!) < 0.012) this.bounce[i] = this.speed[i] = 0;
        else alive = true;
      }
      this.springs = alive;
      this.dirty = true;
    }
    if (!this.dirty) return false;
    this.dirty = false;
    const a = this.cells.instanceMatrix.array as Float32Array;
    const cell = this.iCell.array as Float32Array;
    for (let i = 0; i < this.x.length; i++) {
      if (!this.present[i]) {
        a.fill(0, i * 16, i * 16 + 16);
        continue;
      }
      const j = this.jitter[i]!;
      const jx = j ? (Math.random() - 0.5) * j : 0;
      const jz = j ? (Math.random() - 0.5) * j : 0;
      P.set(this.x[i]! + jx, this.bounce[i]! - this.drop[i]!, this.z[i]! + jz);
      V.set(this.tiltX[i]! + jz, 0, this.tiltZ[i]! + jx);
      const angle = V.length();
      if (angle > 1e-5) Q.setFromAxisAngle(V.multiplyScalar(1 / angle), angle);
      else Q.identity();
      M.compose(P, Q, ONE).toArray(a, i * 16);
      cell[i * 4] = this.crack[i]!;
      cell[i * 4 + 3] = this.heat[i]!;
    }
    if (this.seams) {
      const s = this.seams.instanceMatrix.array as Float32Array;
      this.seamCells.forEach(([p, q], i) => {
        const whole = this.present[p] && this.present[q] && this.drop[p]! < 0.02 && this.drop[q]! < 0.02;
        if (!whole) {
          s.fill(0, i * 16, i * 16 + 16);
          return;
        }
        this.seamPose[i]!.toArray(s, i * 16);
        s[i * 16 + 13] = Math.max(this.bounce[p]!, this.bounce[q]!);
      });
      this.seams.instanceMatrix.needsUpdate = true;
    }
    this.cells.instanceMatrix.needsUpdate = true;
    this.iCell.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.cells.dispose();
    this.seams?.dispose();
    for (const o of this.owned) o.dispose();
    this.group.removeFromParent();
  }
}

const M = new Matrix4();
const P = new Vector3();
const Q = new Quaternion();
const V = new Vector3();
const ONE = new Vector3(1, 1, 1);
