// Development only: loads any table and fires every event with believable data. Not part of the build.
import '@fontsource/alfa-slab-one/latin.css';
import '@fontsource/alfa-slab-one/latin-ext.css';
import { blastOf, boardFor, cellToWorld, distance, legalMoves, MODES, neighbours, REALTIME, rookLines, TILE_IDS } from '@shared';
import type { Blast, CellId, GameEvent, GameView, ModeId, Owner, Piece, PieceType, TileId } from '@shared';
import { sampleView } from '@shared/fixtures';
import { createScene } from './index';
import type { Drink, GestureKind, Selection } from './types';

const stage = document.getElementById('stage')!;
const panel = document.getElementById('panel')!;
const scene = createScene();
scene.mount(stage);
const beats: string[] = [];
scene.onBeat((b) => { beats.push(b.e); if (beats.length > 400) beats.shift(); });

let view: GameView = sampleView('meydan', 6, Date.now());
let me = 0;
let nextId = 5000;
let powder: { rook: Piece; cell: CellId; blast: Blast | null } | null = null;

const at = (id: number) => view.pieces.find((p) => p.id === id)!;
const on = (cell: CellId) => view.pieces.find((p) => p.cell === cell);
const rnd = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const of = (owner: Owner, type?: PieceType) => view.pieces.filter((p) => p.owner === owner && p.cell !== null && (!type || p.type === type));
const free = (near = 0, far = 99) => view.board.cells
  .filter((c) => c.ring >= near && c.ring <= far && !on(c.id) && !view.holes.includes(c.id) && !view.potCells.includes(c.id))
  .map((c) => c.id);
const gone = (id: number) => { view.pieces = view.pieces.filter((p) => p.id !== id); };

function load(mode: ModeId, seats: number): void {
  view = sampleView(mode, seats, Date.now());
  view.checks ??= [];
  me = 0;
  scene.load(structuredClone(view), me);
}

function send(events: GameEvent[]): void {
  scene.play(structuredClone(events), structuredClone(view));
}

/** Puts a piece anywhere without telling anyone, to set a stage. */
function place(p: Piece, cell: CellId): Piece {
  const there = on(cell);
  if (there && there !== p) gone(there.id);
  p.cell = cell;
  return p;
}

function add(type: PieceType, owner: Owner, cell: CellId, hp = 1): Piece {
  const p: Piece = {
    id: nextId++, type, owner, cell, home: cell, moved: true, forward: 0, hp, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null,
  };
  view.pieces.push(p);
  return p;
}

function spread(): void {
  for (const s of view.seats) {
    for (const p of of(s.seat).slice(0, 7)) {
      const to = free(0, rimRing() - 1);
      if (Math.random() < 0.6) place(p, rnd(to));
    }
  }
  scene.load(structuredClone(view), me);
}

const rimRing = () => Math.max(...view.board.cells.map((c) => c.ring));

/** A cell in the middle, clear of the teapot. */
function centre(): CellId {
  const pot = view.potCells;
  const off = (c: CellId) => { const p = cellToWorld(view.board, c); return Math.hypot(p.x, p.z); };
  return view.board.cells.map((c) => c.id).filter((c) => !pot.includes(c) && !neighbours(view.board, c).some((n) => pot.includes(n)))
    .sort((a, b) => off(a) - off(b))[0]!;
}

/** Are two cells on one straight line? */
function lined(a: CellId, b: CellId): boolean {
  const way = (from: CellId, to: CellId) => {
    const p = cellToWorld(view.board, from);
    const q = cellToWorld(view.board, to);
    const l = Math.hypot(q.x - p.x, q.z - p.z);
    return [(q.x - p.x) / l, (q.z - p.z) / l] as const;
  };
  return neighbours(view.board, a).some((first) => {
    let from = a;
    let to: CellId | undefined = first;
    while (to !== undefined && to !== b) {
      const [x, z] = way(from, to);
      const here: CellId = to;
      const ahead = (n: CellId) => { const w = way(here, n); return w[0] * x + w[1] * z; };
      to = neighbours(view.board, here).filter((n) => ahead(n) > 0.6).sort((m, n) => ahead(n) - ahead(m))[0];
      from = here;
    }
    return to === b;
  });
}

function anyMove(capture: boolean): { p: Piece; to: CellId; victim?: Piece } | null {
  const options = view.pieces.filter((p) => p.owner >= 0).flatMap((p) => legalMoves(view, p.id, Date.now()).map((to) => ({ p, to, victim: on(to) })))
    .filter((m) => Boolean(m.victim) === capture);
  return options.length ? rnd(options) as { p: Piece; to: CellId; victim?: Piece } : null;
}

const next = (): GameEvent[] => {
  if (view.turn === null) return [];
  do view.turn = (view.turn + 1) % view.seats.length; while (!view.seats[view.turn]!.alive);
  view.deadline = Date.now() + view.config.turnMs;
  view.seats.forEach((s) => { s.deadline = s.seat === view.turn ? view.deadline : null; });
  return [{ e: 'turn', seat: view.turn, deadline: view.deadline }];
};

const demo = {
  move() {
    const m = anyMove(false);
    if (!m) return;
    const from = m.p.cell!;
    m.p.cell = m.to;
    send([{ e: 'move', piece: m.p.id, from, to: m.to, how: m.p.type === 'N' ? 'hop' : 'slide' }, ...next()]);
  },
  capture(victimType: PieceType = 'Q', killer: PieceType = 'N') {
    const c = centre();
    const to = neighbours(view.board, c)[2]!;
    const from = rnd(view.board.cells.filter((x) => distance(view.board, x.id, to) === 3 && !on(x.id)).map((x) => x.id));
    const a = place(of(0, killer)[0] ?? add(killer, 0, from), from);
    const v = place(of(1, victimType)[0] ?? add(victimType, 1, to), to);
    scene.load(structuredClone(view), me);
    gone(v.id);
    a.cell = to;
    send([
      { e: 'capture', piece: v.id, by: a.id, seat: 0, cell: to, points: 9 },
      { e: 'move', piece: a.id, from, to, how: 'hop' }, ...next(),
    ]);
  },
  /** King and rook of `seat` on their back rank, as far as they still stand there. */
  castle(seat = 0, long = false) {
    const king = of(seat, 'K')[0];
    const rook = of(seat, 'R')[long ? 0 : 1];
    if (!king || !rook) return;
    const way = (rookLines(view.board, king.cell!).find((line) => line.includes(rook.cell!)) ?? []).slice(0, 2);
    if (way.length < 2) return;
    for (const c of rookLines(view.board, king.cell!).find((line) => line.includes(rook.cell!))!) {
      if (c === rook.cell) break;
      const p = on(c);
      if (p) gone(p.id);
    }
    scene.load(structuredClone(view), me);
    const [from, rookFrom] = [king.cell!, rook.cell!];
    const [rookTo, to] = way as [CellId, CellId];
    const live = MODES[view.config.mode].tempo === 'realtime';
    const [startAt, arriveAt] = live ? [Date.now(), Date.now() + REALTIME.flightMs] : [null, null];
    const settle = () => {
      Object.assign(king, { cell: to, flight: null });
      Object.assign(rook, { cell: rookTo, flight: null });
    };
    if (live) {
      Object.assign(king, { cell: null, flight: { from, to, startAt, arriveAt, castle: 'king' } });
      Object.assign(rook, { cell: null, flight: { from: rookFrom, to: rookTo, startAt, arriveAt, castle: 'rook' } });
      setTimeout(() => {
        settle();
        send([{ e: 'land', piece: king.id, cell: to }, { e: 'land', piece: rook.id, cell: rookTo }]);
      }, REALTIME.flightMs + 30);
    } else settle();
    send([{ e: 'castle', seat, king: king.id, from, to, rook: rook.id, rookFrom, rookTo, startAt, arriveAt }]);
  },
  /** Load Zar for this one. */
  dice(seat = 0, faces: [PieceType, PieceType] = [rnd(['K', 'Q', 'R', 'B', 'N', 'P'] as const), rnd(['K', 'Q', 'R', 'B', 'N', 'P'] as const)]) {
    view.turn = seat;
    view.dice = faces;
    send([{ e: 'turn', seat, deadline: Date.now() + view.config.turnMs }, { e: 'dice', seat, faces }]);
  },
  double() { demo.dice(0, ['N', 'N']); },
  /** `seat` takes a piece of its neighbour prisoner. */
  prisoner(seat = 0) {
    const by = of(seat, 'Q')[0] ?? of(seat)[0]!;
    const target = of((seat + 1) % view.seats.length, 'N')[0]!;
    const [from, cell] = [by.cell!, target.cell!];
    gone(target.id);
    by.cell = cell;
    send([{ e: 'move', piece: by.id, from, to: cell, how: 'slide' }, { e: 'capture', piece: target.id, by: by.id, seat, cell, points: 3 },
      { e: 'prisoner', seat, type: 'N', from: target.owner }]);
  },
  drop(seat = 0) {
    const p = add('N', seat, rnd(free(1, 4)));
    send([{ e: 'drop', seat, piece: p.id, type: 'N', cell: p.cell! }]);
  },
  /** A rook of `seat` stands before a crowd; `powder` lets it take. Load Barut for this one. */
  crowd(seat = 0) {
    const cell = rnd(free(1, 3));
    const other = (seat + 1) % view.seats.length;
    add('N', other, cell);
    const around = neighbours(view.board, cell).filter((c) => !on(c));
    around.slice(0, 3).forEach((c, i) => add((['B', 'R', 'P'] as const)[i]!, i === 1 ? seat : other, c));
    const line = rookLines(view.board, cell).map((l) => l.filter((c) => !on(c))).sort((a, b) => b.length - a.length)[0]!;
    const rook = add('R', seat, line[Math.min(line.length - 1, 3)]!);
    scene.load(structuredClone(view), me);
    const blast = blastOf(view, rook.id, cell);
    scene.select({ piece: rook.cell, moves: [], captures: [cell], picks: [], plans: [], blast });
    powder = { rook, cell, blast };
  },
  powder() {
    if (!powder?.blast) return;
    const { rook, cell, blast } = powder;
    const target = on(cell)!;
    const pieces = blast.pieces.filter((id) => id !== target.id);
    const from = rook.cell!;
    for (const id of blast.pieces) gone(id);
    scene.select(null);
    send([{ e: 'move', piece: rook.id, from, to: cell, how: 'slide' }, { e: 'capture', piece: target.id, by: rook.id, seat: rook.owner, cell, points: 3 },
      { e: 'explode', cell, cells: blast.cells, pieces }]);
    powder = null;
  },
  castleLong() { demo.castle(0, true); },
  breaking() { send([{ e: 'breaking', at: view.round + 1 }]); },
  /** Puts a rook, a knight and the king of `seat` in the open and gives check. */
  check(seat = 0) {
    const c = centre();
    const king = place(of(seat, 'K')[0] ?? add('K', seat, c), c);
    const foe = (seat + 1) % view.seats.length;
    const far = view.board.cells.find((x) => distance(view.board, x.id, c) === 4 && lined(x.id, c) && !on(x.id))?.id ?? free(2)[0]!;
    const near = view.board.cells.filter((x) => distance(view.board, x.id, c) === 2 && !lined(x.id, c) && !on(x.id));
    const rook = place(of(foe, 'R')[0] ?? add('R', foe, far), far);
    const by = [rook];
    if (near[1]) by.push(place(of(foe, 'N')[0] ?? add('N', foe, near[1].id), near[1].id));
    const until = MODES[view.config.mode].tempo === 'realtime' ? Date.now() + REALTIME.checkMs : null;
    view.checks = view.checks.filter((x) => x.seat !== seat);
    scene.load(structuredClone(view), me);
    view.checks.push({ seat, by: by.map((x) => x.id), until });
    send([{ e: 'check', seat, by: by.map((x) => x.id), until }]);
    return king;
  },
  checkOther() { demo.check(2 % view.seats.length); },
  mate(seat = 1) {
    const king = demo.check(seat);
    const home = king.home;
    const taht = view.config.mode === 'taht';
    view.checks = view.checks.filter((x) => x.seat !== seat);
    const events: GameEvent[] = [{ e: 'mate', seat, king: king.id, by: (seat + 1) % view.seats.length }];
    if (taht) {
      king.cell = on(home) ? free(3)[0]! : home;
      events.push({ e: 'spawn', pieces: [king.id] });
    } else {
      gone(king.id);
      const rest = of(seat);
      for (const p of rest) p.owner = -1;
      view.seats[seat]!.alive = false;
      events.push({ e: 'eliminate', seat, by: (seat + 1) % view.seats.length }, { e: 'petrify', pieces: rest.map((p) => p.id) }, ...next());
    }
    send(events);
  },
  bounceOffKing() {
    const to = centre();
    const from = view.board.cells.find((x) => distance(view.board, x.id, to) === 3 && !on(x.id))!.id;
    place(of(1, 'K')[0] ?? add('K', 1, to), to);
    const a = place(of(0, 'N')[0] ?? add('N', 0, from), from);
    scene.load(structuredClone(view), me);
    send([{ e: 'reveal', plans: [{ seat: 0, piece: a.id, from, to }] }, { e: 'bounce', piece: a.id, at: to, back: from }]);
  },
  promote() {
    const p = of(0, 'P')[0];
    if (!p) return;
    place(p, free(0, 2)[0]!);
    scene.load(structuredClone(view), me);
    p.type = 'Q';
    send([{ e: 'promote', piece: p.id, to: 'Q' }]);
  },
  crack() {
    const ring = Math.max(...view.board.cells.filter((c) => !view.holes.includes(c.id)).map((c) => c.ring));
    view.cracked = view.board.cells.filter((c) => c.ring === ring).map((c) => c.id);
    send([{ e: 'round', n: 3 }, { e: 'crack', cells: view.cracked }]);
  },
  collapse() {
    if (!view.cracked.length) demo.crack();
    const cells = view.cracked;
    const pieces = view.pieces.filter((p) => p.cell !== null && cells.includes(p.cell)).map((p) => p.id);
    pieces.forEach(gone);
    view.holes = [...view.holes, ...cells];
    const ring = Math.max(...view.board.cells.filter((c) => !view.holes.includes(c.id)).map((c) => c.ring));
    view.cracked = view.board.cells.filter((c) => c.ring === ring).map((c) => c.id);
    send([{ e: 'collapse', cells, pieces }, { e: 'crack', cells: view.cracked }]);
  },
  bomb() {
    const cell = rnd(free(0, 3));
    const bomb = { id: nextId++, cell, seat: 0, turnsLeft: view.seats.length };
    view.bombs.push(bomb);
    send([{ e: 'tile', seat: 0, tile: 'bomba', cells: [cell] }, { e: 'bomb', bomb }]);
  },
  explode() {
    if (!view.bombs.length) {
      const cell = centre();
      const there = on(cell);
      if (there) gone(there.id);
      neighbours(view.board, cell).slice(0, 4).forEach((c, i) => { if (!on(c)) add(rnd(['N', 'R', 'P', 'B']), i, c); });
      view.bombs.push({ id: nextId++, cell, seat: 0, turnsLeft: 1 });
      scene.load(structuredClone(view), me);
    }
    const b = view.bombs.shift()!;
    const cells = [b.cell, ...neighbours(view.board, b.cell)];
    const pieces = view.pieces.filter((p) => p.cell !== null && cells.includes(p.cell)).map((p) => p.id);
    pieces.forEach(gone);
    send([{ e: 'explode', cell: b.cell, cells, pieces }]);
  },
  tile(tile: TileId = rnd(TILE_IDS)) { send([{ e: 'tile', seat: rnd(view.seats).seat, tile, cells: [centre()] }]); },
  freeze() {
    const p = rnd(of(rnd(view.seats).seat));
    if (!p) return;
    p.frozen = p.frozen ? 0 : 2;
    send([p.frozen ? { e: 'freeze', piece: p.id } : { e: 'thaw', piece: p.id }]);
  },
  shield() {
    const p = rnd(of(0));
    if (!p) return;
    p.shield = !p.shield;
    send([{ e: 'shield', piece: p.id, on: p.shield }]);
  },
  bounce() {
    const to = centre();
    const from = view.board.cells.find((x) => distance(view.board, x.id, to) === 2 && !on(x.id))!.id;
    const a = place(of(0, 'B')[0] ?? add('B', 0, from), from);
    const v = place(of(2 % view.seats.length, 'R')[0] ?? add('R', 1, to), to);
    v.shield = true;
    scene.load(structuredClone(view), me);
    v.shield = false;
    send([{ e: 'shield', piece: v.id, on: false }, { e: 'bounce', piece: a.id, at: to, back: from }, ...next()]);
  },
  teleport() {
    const p = rnd(of(0));
    if (!p) return;
    const from = p.cell!;
    p.cell = rnd(free());
    send([{ e: 'tile', seat: 0, tile: 'isinlan', cells: [from, p.cell] }, { e: 'teleport', piece: p.id, from, to: p.cell }]);
  },
  swap() {
    const [a, b] = [rnd(of(0, 'P')), rnd(of(0).filter((p) => p.type !== 'P'))];
    if (!a || !b) return;
    [a.cell, b.cell] = [b.cell, a.cell];
    send([{ e: 'swap', a: a.id, b: b.id }]);
  },
  convert() {
    const p = rnd(of(1));
    if (!p) return;
    p.owner = 0;
    send([{ e: 'convert', piece: p.id, to: 0 }]);
  },
  draw() { send([{ e: 'draw', seat: 0 }]); },
  reveal() {
    const c = centre();
    const ends = neighbours(view.board, c);
    const cast: Piece[] = [];
    view.seats.forEach((s, i) => {
      const spot = view.board.cells.filter((x) => distance(view.board, x.id, c) === 3 && !on(x.id))[i * 3];
      if (spot) cast.push(place(of(s.seat, i % 2 ? 'N' : 'R')[0] ?? add('N', s.seat, spot.id), spot.id));
    });
    scene.load(structuredClone(view), me);
    const plans = cast.map((p, i) => ({ seat: p.owner as number, piece: p.id, from: p.cell!, to: i < 3 ? c : ends[i % ends.length]! }));
    const crash = cast.slice(0, 3).map((p) => p.id);
    crash.forEach(gone);
    const moves: GameEvent[] = cast.slice(3).map((p) => {
      const plan = plans.find((x) => x.piece === p.id)!;
      p.cell = plan.to;
      return { e: 'move', piece: p.id, from: plan.from, to: plan.to, how: 'slide' };
    });
    send([{ e: 'reveal', plans }, ...moves, { e: 'clash', cell: c, pieces: crash }, { e: 'round', n: 2 }]);
  },
  launch(capture = false) {
    const m = anyMove(capture) ?? anyMove(false);
    if (!m || m.p.flight) return;
    const from = m.p.cell!;
    const startAt = Date.now();
    m.p.cell = null;
    m.p.flight = { from, to: m.to, startAt, arriveAt: startAt + REALTIME.flightMs };
    send([{ e: 'launch', piece: m.p.id, from, to: m.to, startAt, arriveAt: startAt + REALTIME.flightMs }]);
    setTimeout(() => {
      const p = view.pieces.find((x) => x.id === m.p.id);
      if (!p?.flight) return;
      const events: GameEvent[] = [{ e: 'land', piece: p.id, cell: m.to }];
      const hit = on(m.to);
      if (hit) {
        gone(hit.id);
        events.push({ e: 'capture', piece: hit.id, by: p.id, seat: p.owner as number, cell: m.to, points: 3 });
      }
      p.cell = m.to;
      p.flight = null;
      p.readyAt = Date.now() + REALTIME.cooldownMs;
      send(events);
    }, REALTIME.flightMs + 40);
  },
  hill() { send([{ e: 'hill', seat: rnd(view.seats).seat, points: 1 }]); },
  wave() {
    view.wave++;
    const rim = free(rimRing(), rimRing());
    if (rim.length < 10) return;
    const ids = (['P', 'P', 'P', 'N', 'B', 'R', 'P', 'P'] as const).map((t) => add(t, -2, rim.splice(Math.floor(Math.random() * rim.length), 1)[0]!).id);
    if (view.wave % 4 === 0) ids.push(add('Q', -2, rim[0]!, 3).id);
    send([{ e: 'wave', n: view.wave }, { e: 'spawn', pieces: ids }]);
  },
  boss() {
    const p = add('Q', -2, free(rimRing() - 1)[4]!, 3);
    send([{ e: 'wave', n: 4 }, { e: 'spawn', pieces: [p.id] }]);
  },
  hit() {
    const p = view.pieces.find((x) => x.hp > 1);
    if (!p) return demo.boss();
    p.hp--;
    send([{ e: 'hit', piece: p.id, by: null, hp: p.hp }]);
  },
  horde() {
    const events: GameEvent[] = [{ e: 'phase', phase: 'horde', deadline: null }];
    for (const p of of(-2)) {
      const from = p.cell!;
      const mid = view.potCells[0]!;
      const to = neighbours(view.board, from).filter((c) => !on(c) && c !== mid).sort((a, b) => distance(view.board, a, mid) - distance(view.board, b, mid))[0];
      if (to === undefined) continue;
      p.cell = to;
      events.push({ e: 'move', piece: p.id, from, to, how: 'slide' });
    }
    events.push({ e: 'phase', phase: 'players', deadline: Date.now() + 12_000 });
    send(events);
  },
  pot() {
    const from = neighbours(view.board, view.potCells[0]!)[3]!;
    const p = on(from) ?? add('N', -2, from);
    p.owner = -2;
    scene.load(structuredClone(view), me);
    gone(p.id);
    view.potHp = Math.max(0, view.potHp - 2);
    send([{ e: 'pot', hp: view.potHp, by: p.id }]);
  },
  end() {
    send([{ e: 'end', result: { placements: [{ seat: 0, place: 1, score: 9 }], winners: [0], tea: [1], coop: null, reason: 'last' } }]);
  },
  misc() {
    send([{ e: 'phase', phase: 'play', deadline: null }, { e: 'pass', seat: 1, why: 'timeout' }, { e: 'auto', seat: 1, on: true }, { e: 'round', n: 2 }]);
  },
};

function selectSome(): void {
  const p = rnd(of(0).filter((x) => legalMoves(view, x.id, Date.now()).length));
  if (!p) return;
  const all = legalMoves(view, p.id, Date.now());
  scene.select({ piece: p.cell, moves: all.filter((c) => !on(c)), captures: all.filter((c) => on(c)), picks: [], plans: [] });
}

scene.onTap((cell) => {
  const p = cell === null ? undefined : on(cell);
  if (!p) return scene.select(null);
  const all = legalMoves(view, p.id, Date.now());
  scene.select({ piece: cell, moves: all.filter((c) => !on(c)), captures: all.filter((c) => on(c)), picks: [], plans: [] });
});

const button = (label: string, run: () => void) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = run;
  panel.append(b);
};
button('idle', () => scene.idle());
for (const id of Object.keys(MODES) as ModeId[]) {
  for (const n of [2, 3, 4, 5, 6]) button(`${id} ${n} ${boardFor(id, n).kind}`, () => load(id, n));
}
panel.append(document.createElement('hr'));
for (const [name, run] of Object.entries(demo)) button(name, () => (run as () => void)());
for (const drink of ['cay', 'kahve', 'oralet', 'kivi', 'muz', 'ayran', 'gazoz', 'salep', 'limonata', 'su'] as Drink[]) button(drink, () => scene.setDrinks?.({ 0: drink, 2: drink }));
for (const kind of ['terlik', 'gul', 'domates', 'seker', 'nazarlik', 'ucak', 'tas', 'alkis', 'sapka'] as GestureKind[]) button(kind, () => scene.gesture?.(kind, 1, 0));
let bites = 6;
button('simit', () => scene.setSimit?.({ 0: bites = bites > 0 ? bites - 1 : 6 }));
button('order', () => scene.serveOrder?.(0, 'gazoz'));
button('order off', () => scene.serveOrder?.(0, null));
button('sip', () => scene.sip?.(0));
button('clink', () => scene.clink?.(0, 1));
button('spread', spread);
button('select', selectSome);
button('unselect', () => scene.select(null));
button('seat', () => scene.setCamera('seat'));
button('top', () => scene.setCamera('top'));
let calm = false;
button('calm', () => scene.setReducedMotion(calm = !calm));
const info = document.createElement('div');
info.id = 'info';
panel.append(info);
setInterval(() => { info.textContent = JSON.stringify(scene.stats(), null, 1); }, 500);

const play = {
  scene, demo, load, spread, selectSome, beats, at, add, place, on, of, free, centre, gone, send,
  get view() { return view; }, set view(v: GameView) { view = v; },
  show: () => scene.load(structuredClone(view), me),
  seat: (s: number) => { me = s; scene.load(structuredClone(view), s); },
  select: (s: Selection | null) => scene.select(s),
};
export type Playground = typeof play;
(window as unknown as { play: Playground }).play = play;
load('meydan', 6);
