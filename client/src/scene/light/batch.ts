import type { CellId, GameEvent, GameView, Owner, Piece, PieceType, Seat, TileId } from '@shared';
import { tintOf } from '../colors';
import { FIRST_CONTACT, ROLL_MS } from '../roll';
import { routeOf, Walk } from '../route';
import type { Pt } from '../shape';
import type { Beat } from '../types';
import type { Ground } from './ground';

const WEIGHT: Record<PieceType, number> = { P: 0.45, N: 0.7, B: 0.7, R: 0.95, Q: 1, K: 1.15 };
const GOLD = '#FFD071';
const PALE = '#FFF1D0';
const FIRE = '#FF7A2A';
const ICE = '#CDEEFF';

/** A piece on its way. `lift`: how high it hops, in cells. `blink`: it vanishes here and appears there. */
export interface Leg { from: number; to: number; walk: Walk; lift: number; blink: boolean; /** Comes down from above. */ fall?: true }
/** A piece that is no longer in the game, until it has left the picture as well. */
export interface Ghost { piece: Piece; x: number; z: number; at: number; dur: number; how: 'pop' | 'fall' | 'topple' | 'fade' | 'fly'; /** Where a prisoner is taken. */ to?: Pt }
/** What a piece looked like before something happened to it at `until`. */
export interface Before { until: number; type?: PieceType; owner?: Owner; frozen?: number; shield?: boolean; hp?: number }
export interface Effect {
  kind: 'ring' | 'spray' | 'shards' | 'burn' | 'card' | 'drop';
  at: number; dur: number; x: number; z: number;
  /** Reach in cells. */
  reach: number;
  color: string;
  cell?: CellId; tile?: TileId; seed?: number;
}
export interface Arrow { from: CellId; to: CellId; seat: Owner; at: number; until: number }

/** The short animations of one batch of events. Times are milliseconds from its start; when it is over, the view alone counts. */
export class Batch {
  readonly view: GameView;
  t = 0;
  dur = 0;
  readonly legs = new Map<number, Leg[]>();
  readonly ghosts: Ghost[] = [];
  readonly before = new Map<number, Before[]>();
  /** Pieces that are not there yet, and since when they are. */
  readonly appear = new Map<number, number>();
  /** Cells that still look whole, and until when. */
  readonly cracksAt = new Map<CellId, number>();
  readonly fallsAt = new Map<CellId, number>();
  readonly effects: Effect[] = [];
  readonly arrows: Arrow[] = [];
  /** From when a check shows, by seat. */
  readonly checksAt = new Map<Seat, number>();
  /** Attackers of a mated king stay marked until it is down. */
  readonly fallen: { seat: Seat; by: readonly number[]; cell: CellId; until: number }[] = [];
  readonly bombsUntil: { cell: CellId; until: number }[] = [];
  readonly bombsAt = new Map<number, number>();
  /** Zar: the throw in this batch, and when the dice from before are taken away. */
  dice: { seat: Seat; faces: readonly [PieceType, PieceType]; at: number; dur: number } | null = null;
  diceUntil = Infinity;
  readonly old: GameView;
  /** Since when the rim has been growling, -1 = it is not. */
  rumble = -1;
  potHit = -1;
  potBefore = -1;
  readonly cues: { at: number; run: () => void }[] = [];

  constructor(view: GameView, old: GameView) {
    this.view = view;
    this.old = old;
  }

  end(at: number): number {
    this.dur = Math.max(this.dur, at);
    return at;
  }

  /** Runs what is due. */
  advance(ms: number): void {
    this.t += ms;
    while (this.cues.length && this.cues[0]!.at <= this.t) this.cues.shift()!.run();
  }

  get over(): boolean {
    return this.t >= this.dur;
  }
}

export interface Scene {
  ground: Ground;
  calm: boolean;
  /** Where a piece is on the picture right now, in cells from the middle of the table. */
  placeOf(id: number): Pt | null;
  beat(b: Beat): void;
  /** Where a seat's prisoners go, and where its dice lie. */
  home?(seat: Seat): Pt | null;
  diceAt?(seat: Seat): readonly [Pt, Pt] | null;
}

/** Turns events into animations. Pieces and cells that events do not mention simply follow the view. */
export function plan(events: readonly GameEvent[], old: GameView, view: GameView, scene: Scene): Batch {
  const { ground, calm } = scene;
  const b = new Batch(view, old);
  const was = new Map(old.pieces.map((p) => [p.id, p]));
  const is = new Map(view.pieces.map((p) => [p.id, p]));
  const shown = (p: Piece | undefined) => p !== undefined && (p.cell !== null || p.flight !== null);
  const at = (c: CellId): Pt => [ground.x[c] ?? 0, ground.z[c] ?? 0];
  const free = new Map<number, number>();
  const impact = new Map<number, number>();
  const last = new Map<number, Pt>();
  const ghosts = new Set<number>();
  /** When the next thing happens. */
  let c = 0;
  let horde = old.phase === 'horde';

  const beat = (when: number, e: Beat['e'], strength: number, cell?: CellId) => {
    b.cues.push({ at: when, run: () => scene.beat(cell === undefined || cell < 0 ? { e, strength } : { e, cell, strength }) });
    b.end(when);
  };
  const effect = (e: Effect) => {
    if (calm && e.kind !== 'card' && e.kind !== 'burn') return;
    b.effects.push(e);
    b.end(e.at + e.dur);
  };
  const ring = (when: number, p: Pt, reach: number, color: string, dur = 380) =>
    effect({ kind: 'ring', at: when, dur, x: p[0], z: p[1], reach, color });
  const shards = (when: number, p: Pt, owner: Owner, reach = 1.1) =>
    effect({ kind: 'shards', at: when, dur: 420, x: p[0], z: p[1], reach, color: tintOf(owner).body, seed: p[0] * 7 + p[1] * 13 });
  const look = (id: number, before: Before) => {
    if (before.until > 0) b.before.set(id, [...(b.before.get(id) ?? []), before]);
    b.end(before.until);
  };
  const ready = (id: number) => Math.max(c, free.get(id) ?? 0);

  const go = (id: number, points: Pt[], start: number, lift: number, blink = false, fixed = 0): number => {
    const walk = new Walk(points);
    const dur = calm ? 130 : fixed || Math.min(400, 170 + walk.length * 26);
    const end = b.end(start + dur);
    b.legs.set(id, [...(b.legs.get(id) ?? []), { from: start, to: end, walk, lift: calm ? 0 : lift, blink }]);
    impact.set(id, end);
    free.set(id, end);
    last.set(id, points.at(-1)!);
    return end;
  };
  /** Takes a piece out of the picture. It can still be seen until `when`. */
  const gone = (id: number, when: number, how: Ghost['how'], dur = how === 'topple' ? 760 : how === 'fall' ? 420 : 170) => {
    const piece = was.get(id) ?? is.get(id);
    if (!piece || ghosts.has(id)) return;
    const start = scene.placeOf(id) ?? (piece.cell === null ? null : at(piece.cell));
    if (!start) return;
    ghosts.add(id);
    if (shown(is.get(id)) && !b.appear.has(id)) b.appear.set(id, when + dur);
    b.ghosts.push({ piece, x: start[0], z: start[1], at: when, dur: calm ? 90 : dur, how });
    b.end(when + (calm ? 90 : dur));
  };
  const spot = (id: number): Pt => {
    const p = is.get(id) ?? was.get(id);
    return last.get(id) ?? (p && p.cell !== null ? at(p.cell) : [0, 0]);
  };
  const typeOf = (id: number): PieceType => (is.get(id) ?? was.get(id))?.type ?? 'P';

  events.forEach((e, index) => {
    switch (e.e) {
      case 'move': {
        if (!was.has(e.piece) && !is.has(e.piece)) return;
        const start = ready(e.piece);
        const type = was.get(e.piece)?.type ?? typeOf(e.piece);
        const hop = e.how === 'hop';
        const end = go(e.piece, hop ? [at(e.from), at(e.to)] : routeOf(ground, type, e.from, e.to), start, hop ? 0.75 : 0.18);
        beat(end, 'move', WEIGHT[type], e.to);
        c = horde ? start + (calm ? 30 : 75) : end;
        return;
      }
      case 'castle': {
        beat(e.startAt === null ? c + 1 : c, 'castle', 1, e.to);
        if (e.startAt !== null) return;
        const start = Math.max(ready(e.king), ready(e.rook));
        const done = [
          was.has(e.king) || is.has(e.king) ? go(e.king, [at(e.from), at(e.to)], start, 0.1, false, 340) : start,
          was.has(e.rook) || is.has(e.rook) ? go(e.rook, [at(e.rookFrom), at(e.rookTo)], start + (calm ? 0 : 110), 1.5, false, 420) : start,
        ];
        c = Math.max(c, ...done);
        return;
      }
      case 'breaking':
        beat(c, 'breaking', 0.9);
        b.rumble = c;
        b.end(c + 1100);
        return;
      case 'launch':
        beat(c, 'launch', WEIGHT[typeOf(e.piece)], e.from);
        return;
      case 'land': {
        const from = scene.placeOf(e.piece);
        const to = at(e.cell);
        // Our clock may be a little behind the server's: cover what is left quickly.
        const end = from && Math.hypot(from[0] - to[0], from[1] - to[1]) > 0.05 ? go(e.piece, [from, to], c, 0, false, 70) : c;
        impact.set(e.piece, end);
        last.set(e.piece, to);
        beat(end, 'land', WEIGHT[typeOf(e.piece)], e.cell);
        ring(end, to, 0.75, PALE, 220);
        return;
      }
      case 'capture': {
        const when = e.by === null ? ready(e.piece) : impact.get(e.by) ?? c;
        const next = events[index + 1];
        const to = next?.e === 'prisoner' ? scene.home?.(next.seat) : null;
        if (to) {
          gone(e.piece, when, 'fly', 520);
          const ghost = b.ghosts.at(-1);
          if (ghost?.piece.id === e.piece) ghost.to = to;
        } else {
          gone(e.piece, when, 'pop');
          shards(when, at(e.cell), was.get(e.piece)?.owner ?? -1);
        }
        beat(when, 'capture', 0.6 + WEIGHT[typeOf(e.piece)] * 0.4, e.cell);
        c = Math.max(c, when);
        return;
      }
      case 'hit': {
        const when = e.by === null ? c : impact.get(e.by) ?? c;
        look(e.piece, { until: when, hp: was.get(e.piece)?.hp ?? e.hp + 1 });
        ring(when, spot(e.piece), 0.9, FIRE);
        beat(when, 'hit', 0.8);
        return;
      }
      case 'bounce': {
        if (!was.has(e.piece) && !is.has(e.piece)) return;
        const there = impact.has(e.piece) ? free.get(e.piece) ?? impact.get(e.piece)! : go(e.piece, [at(e.back), at(e.at)], ready(e.piece), 0.4);
        const hit = Math.max(there, impact.get(e.piece) ?? 0);
        ring(hit, at(e.at), 0.95, GOLD, 260);
        beat(hit, 'bounce', 0.8, e.at);
        c = Math.max(c, go(e.piece, [at(e.at), at(e.back)], hit, 0.8, false, 300));
        return;
      }
      case 'clash': {
        const when = Math.max(c, ...e.pieces.map((id) => impact.get(id) ?? 0));
        e.pieces.forEach((id) => {
          gone(id, when, 'pop');
          shards(when, at(e.cell), was.get(id)?.owner ?? -1, 1.5);
        });
        ring(when, at(e.cell), 1.7, PALE, 480);
        beat(when, 'clash', 1, e.cell);
        return;
      }
      case 'reveal': {
        beat(c, 'reveal', 1);
        const show = calm ? 200 : 520;
        for (const p of e.plans) {
          b.arrows.push({ from: p.from, to: p.to, seat: p.seat, at: c, until: c + show + (calm ? 60 : 300) });
          if (was.has(p.piece) || is.has(p.piece)) {
            const end = go(p.piece, [at(p.from), at(p.to)], c + show, p.castle === 'rook' ? 1.5 : p.castle === 'king' ? 0.1 : 0.6, false, 420);
            beat(end, 'move', WEIGHT[typeOf(p.piece)], p.to);
          }
        }
        c = b.end(c + show + (calm ? 130 : 420));
        return;
      }
      case 'promote': {
        const when = Math.max(c, impact.get(e.piece) ?? 0);
        look(e.piece, { until: when, type: was.get(e.piece)?.type ?? 'P' });
        ring(when, spot(e.piece), 1.2, GOLD, 520);
        beat(when, 'promote', 0.9);
        return;
      }
      case 'check':
        b.checksAt.set(e.seat, c);
        beat(c, 'check', 0.9, view.pieces.find((p) => p.type === 'K' && p.owner === e.seat)?.cell ?? undefined);
        return;
      case 'mate': {
        const king = was.get(e.king);
        const cell = king?.cell ?? null;
        const when = ready(e.king);
        gone(e.king, when, 'topple');
        const said = [...events.slice(0, index)].reverse().find((x) => x.e === 'check' && x.seat === e.seat);
        const by = said?.e === 'check' ? said.by : old.checks.find((x) => x.seat === e.seat)?.by ?? [];
        if (cell !== null) b.fallen.push({ seat: e.seat, by, cell, until: when + (calm ? 90 : 760) });
        beat(when, 'mate', 1, cell ?? undefined);
        c = when + (calm ? 120 : 620);
        return;
      }
      case 'eliminate':
        beat(c, 'eliminate', 1);
        return;
      case 'petrify': {
        const heart = b.fallen.at(-1)?.cell;
        const middle: Pt = heart === undefined ? [0, 0] : at(heart);
        for (const id of e.pieces) {
          const p = spot(id);
          const wait = calm ? 0 : Math.min(420, Math.hypot(p[0] - middle[0], p[1] - middle[1]) * 38);
          look(id, { until: c + wait, owner: was.get(id)?.owner ?? -1 });
        }
        if (heart !== undefined) ring(c, middle, 9, tintOf(-1).light, 460);
        beat(c, 'petrify', 1, heart);
        c += calm ? 40 : 300;
        return;
      }
      case 'crack':
        for (const cell of e.cells) b.cracksAt.set(cell, c);
        beat(c, 'crack', 0.8, e.cells[0]);
        b.end(c + 1);
        c += calm ? 0 : 120;
        return;
      case 'collapse': {
        const start = Math.max(c, ...e.pieces.map((id) => impact.get(id) ?? 0));
        e.cells.forEach((cell, i) => {
          const when = start + (calm ? 0 : Math.min(320, i * 14));
          b.fallsAt.set(cell, when);
          effect({ kind: 'drop', at: when, dur: 420, x: at(cell)[0], z: at(cell)[1], reach: 0.7, color: '', cell });
          b.end(when + 1);
        });
        for (const id of e.pieces) {
          const p = was.get(id) ?? is.get(id);
          gone(id, Math.max(impact.get(id) ?? 0, b.fallsAt.get(p?.cell ?? -1) ?? start), 'fall');
        }
        beat(start, 'collapse', 1, e.cells[0]);
        c = start + (calm ? 60 : 360);
        return;
      }
      case 'draw':
        beat(c, 'draw', 0.3);
        return;
      case 'tile': {
        const [x, z]: Pt = e.cells.length ? at(e.cells[0]!) : [0, 0];
        effect({ kind: 'card', at: c, dur: calm ? 420 : 760, x, z, reach: 1.7, color: '', tile: e.tile });
        beat(c, 'tile', 0.8, e.cells[0]);
        c += calm ? 200 : 460;
        return;
      }
      case 'freeze': case 'thaw':
        look(e.piece, { until: c, frozen: was.get(e.piece)?.frozen ?? 0 });
        ring(c, spot(e.piece), 0.95, ICE);
        beat(c, e.e, 0.6);
        return;
      case 'shield': {
        const when = Math.max(c, ...[...impact.values()].filter((x) => !e.on && x <= c + 1));
        look(e.piece, { until: when, shield: !e.on });
        ring(when, spot(e.piece), e.on ? 0.85 : 1.2, GOLD);
        beat(when, 'shield', 0.7);
        return;
      }
      case 'teleport': {
        if (!was.has(e.piece) && !is.has(e.piece)) return;
        const start = ready(e.piece);
        ring(start, at(e.from), 0.9, '#7FE3FF');
        c = go(e.piece, [at(e.from), at(e.to)], start, 0, true, 320);
        ring(c - (calm ? 0 : 140), at(e.to), 0.9, '#7FE3FF');
        beat(start, 'teleport', 0.8, e.from);
        return;
      }
      case 'swap': {
        const [p, q] = [was.get(e.a), was.get(e.b)];
        if (!p || !q || p.cell === null || q.cell === null) return;
        const start = Math.max(ready(e.a), ready(e.b));
        go(e.a, [at(p.cell), at(q.cell)], start, 0.9, false, 380);
        c = go(e.b, [at(q.cell), at(p.cell)], start, 0.4, false, 380);
        beat(start, 'swap', 0.6, p.cell);
        return;
      }
      case 'convert':
        look(e.piece, { until: c + (calm ? 0 : 140), owner: was.get(e.piece)?.owner ?? -1 });
        ring(c, spot(e.piece), 1.05, tintOf(e.to).light, 460);
        beat(c, 'convert', 0.7);
        return;
      case 'bomb':
        b.bombsAt.set(e.bomb.id, c);
        b.end(c + 1);
        beat(c, 'bomb', 0.8, e.bomb.cell);
        return;
      case 'dice': {
        const dur = calm ? 160 : ROLL_MS;
        b.dice = { seat: e.seat, faces: e.faces, at: c, dur };
        beat(c + (calm ? 0 : dur * FIRST_CONTACT), 'dice', 0.8);
        const end = b.end(c + dur);
        if (e.faces[0] === e.faces[1]) for (const p of scene.diceAt?.(e.seat) ?? []) effect({ kind: 'spray', at: end - 60, dur: 420, x: p[0], z: p[1], reach: 1.15, color: GOLD, seed: p[0] });
        c = end - (calm ? 60 : 220);
        return;
      }
      case 'prisoner':
        beat(c, 'prisoner', 0.6);
        return;
      case 'drop': {
        if (!is.has(e.piece)) return;
        b.appear.set(e.piece, c);
        const end = go(e.piece, [at(e.cell), at(e.cell)], c, 3.2, false, 340);
        b.legs.get(e.piece)!.at(-1)!.fall = true;
        ring(end, at(e.cell), 1.35, tintOf(e.seat).light, 380);
        beat(end, 'drop', 0.9, e.cell);
        c = end + (calm ? 20 : 60);
        return;
      }
      case 'explode': {
        // Powder is smaller and quicker than a bomb.
        const powder = view.config.mode === 'barut';
        for (const x of old.bombs) if (x.cell === e.cell) b.bombsUntil.push({ cell: x.cell, until: c });
        for (const cell of new Set([e.cell, ...e.cells])) {
          effect({ kind: 'burn', at: c, dur: calm ? 220 : powder ? 320 : 520, x: at(cell)[0], z: at(cell)[1], reach: 0.7, color: FIRE, cell });
        }
        ring(c, at(e.cell), powder ? 1.7 : 2.3, '#FFE2A0', powder ? 300 : 460);
        for (const id of e.pieces) {
          shards(c, spot(id), was.get(id)?.owner ?? -1, powder ? 1.25 : 1.6);
          gone(id, c, 'pop');
        }
        beat(c, 'explode', powder ? 0.75 : 1, e.cell);
        c = b.end(c + (calm ? 60 : powder ? 190 : 280));
        return;
      }
      case 'spawn':
        e.pieces.forEach((id, i) => {
          if (is.has(id)) b.appear.set(id, b.end(c + (calm ? 0 : Math.min(500, i * 45)) + 1) - 1);
          b.end((b.appear.get(id) ?? 0) + (calm ? 0 : 220));
        });
        beat(c, 'spawn', 0.5);
        return;
      case 'wave':
        beat(c, 'wave', 1);
        return;
      case 'pot': {
        const when = impact.get(e.by) ?? c;
        b.potHit = when;
        b.potBefore = old.potHp;
        gone(e.by, when, 'pop');
        shards(when, [0, 0], -2, 1.8);
        b.end(when + (calm ? 1 : 340));
        beat(when, 'pot', 0.8);
        return;
      }
      case 'hill':
        if (e.seat !== null) ring(c, [0, 0], 2.2, tintOf(e.seat).light, 460);
        beat(c, 'hill', 0.2);
        return;
      case 'phase':
        horde = e.phase === 'horde';
        beat(c, 'phase', 0.4);
        return;
      case 'turn': case 'round': case 'pass': case 'auto':
        if (e.e === 'turn' && old.dice) c = b.diceUntil = b.end(c + (calm ? 1 : 150));
        beat(c, e.e, 0.4);
        return;
      case 'end':
        for (const p of view.pieces) if (e.result.winners.includes(p.owner) && p.type === 'K' && p.cell !== null) ring(c, at(p.cell), 2, tintOf(p.owner).light, 700);
        beat(c, 'end', 1);
        return;
      default:
        // An event this client does not know: the view still wins.
        return;
    }
  });

  // Whatever else has left the board: a king whose player gave up, or an event that never arrived.
  for (const p of old.pieces) if (shown(p) && !shown(is.get(p.id))) gone(p.id, Math.max(c, impact.get(p.id) ?? 0), 'fade');
  b.cues.sort((x, y) => x.at - y.at);
  return b;
}
