import { effect, signal } from '@preact/signals';
import type { CellId, DrinkKind, GameEvent, GameView, Seat } from '@shared';
import { playBeat } from '../audio';
import { offset } from '../net/clock';
import { me } from '../net/store';
import type { Insets, Recalled, Selection, TableScene } from '../scene/types';
import { distrust, graphics, lightTable, runsHeavy } from './graphics';

/**
 * Owns the table: in 3D, or seen from above and drawn flat for browsers without a graphics card. It is only on the
 * screen during a game; login, lobby and waiting room show a still picture, which costs nothing. Changing from one to
 * the other works in the middle of a game: the new table takes over when it has really drawn the position.
 */

export type Kind = 'full' | 'light';
interface Standing { kind: Kind; scene: TableScene; box: HTMLElement }

export const tableState = signal<'loading' | 'ready' | 'missing'>('loading');
/** Which one stands there now. */
export const tableKind = signal<Kind | null>(null);
export const camera = signal<'seat' | 'top'>('seat');

let root: HTMLElement | null = null;
let table: Standing | null = null;
/** Drawn behind the scenes until it can take over. */
let next: Standing | null = null;
/** What is being fetched or built. */
let pending: Kind | null = null;
let run = 0;

// What a table has to know that comes later than the others.
let wanted: { view: GameView; seat: Seat | null } | null = null;
let drinks: Record<Seat, DrinkKind> = {};
let faces: Record<Seat, string | null> = {};
let turned: Seat[] = [];
let insets: Insets | null = null;
let chosen: Selection | null = null;

let tapped: ((cell: CellId | null) => void) | null = null;
let hovered: ((cell: CellId | null) => void) | null = null;
let drinkTapped: (() => void) | null = null;
let beatSeen: ((e: GameEvent['e']) => void) | null = null;

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const flat = import.meta.env.DEV && new URLSearchParams(location.search).has('duz');
const wish = (): Kind => (lightTable.value && !flat ? 'light' : 'full');
const both = (act: (scene: TableScene) => void) => { for (const t of [table, next]) if (t) act(t.scene); };

/** Where the table will stand. A graphics card gets it ready once we are inside; the light one is there in no time. */
export function openTable(el: HTMLElement): void {
  root = el;
  offset.subscribe((ms) => both((s) => s.setServerOffset(ms)));
  calm.addEventListener('change', () => both((s) => s.setReducedMotion(calm.matches)));
  let first = true;
  effect(() => {
    const kind = wish();
    if (!me.value) return;
    if (wanted) return void put(kind);
    if (kind === 'light') return clear();
    // Not in the way of the screen that is just coming up.
    setTimeout(() => { if (wish() === 'full') void put('full'); }, first ? 1200 : 0);
    first = false;
  });
}

/** Without a game there is no need for the table that is no longer asked for. */
function clear(): void {
  run++;
  pending = null;
  for (const t of [table, next]) if (t) remove(t);
  table = next = null;
  tableKind.value = null;
  tableState.value = 'loading';
}

function remove(t: Standing): void {
  t.scene.dispose();
  t.box.remove();
}

const load = (kind: Kind): Promise<() => TableScene> =>
  flat ? import('./dev/flat-scene').then((m) => m.createScene)
    : kind === 'light' ? import('../scene/light').then((m) => m.createLightScene)
    : import('../scene').then((m) => () => m.createScene({ thrifty: graphics() === 'software' }));

async function put(kind: Kind): Promise<void> {
  if (!root || pending === kind || (!pending && table?.kind === kind)) return;
  const mine = ++run;
  if (next) { remove(next); next = null; }
  pending = null;
  // Changed back before the other one had taken over.
  if (table?.kind === kind) return;

  pending = kind;
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  let made: Standing;
  try {
    const create = await load(kind);
    if (mine !== run) return;
    root.append(box);
    made = { kind, scene: create(), box };
    made.scene.mount(box);
  } catch (e) {
    box.remove();
    if (mine !== run) return;
    console.error(e);
    pending = null;
    if (kind === 'full' && !lightTable.peek()) distrust();
    else if (!table) tableState.value = 'missing';
    return;
  }
  const { scene } = made;
  const active = () => table?.scene === scene;
  scene.setReducedMotion(calm.matches);
  scene.setServerOffset(offset.peek());
  scene.onTap((cell) => { if (active()) tapped?.(cell); });
  scene.onHover((cell) => { if (active()) hovered?.(cell); });
  scene.onBeat((beat) => { if (active()) { playBeat(beat.e, beat.strength); beatSeen?.(beat.e); } });
  scene.onDrinkTap?.(() => { if (active()) drinkTapped?.(); });
  scene.onSlow?.(() => { if (active()) runsHeavy(); });
  scene.setDrinks?.(drinks);
  scene.setFaces?.(faces);
  if (insets) scene.setInsets(insets);

  if (!wanted) {
    scene.idle();
    scene.rest?.(true);
    takeOver(made);
    return;
  }
  scene.load(wanted.view, wanted.seat);
  scene.setCamera(camera.peek());
  if (chosen) scene.select(chosen);
  if (turned.length) scene.turnCups?.(turned);
  if (!table) { takeOver(made); return; }
  next = made;
  await drawn(scene, () => mine === run);
  if (mine === run && next === made) takeOver(made);
}

/** The new table comes to the front; the old one stays below until the new one has faded in. */
function takeOver(made: Standing): void {
  const old = table;
  table = made;
  next = pending = null;
  made.box.style.pointerEvents = '';
  tableKind.value = made.kind;
  tableState.value = 'ready';
  if (!old) return;
  old.box.style.pointerEvents = 'none';
  setTimeout(() => remove(old), 450);
}

/** Resolves when the scene shows its first picture. A hidden page draws nothing, so then it waits. */
async function drawn(scene: TableScene, alive: () => boolean): Promise<void> {
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  await pause(60);
  for (let ms = 0; alive() && !(scene.drawn?.() ?? true) && ms < 30_000; ms += document.hidden ? 0 : 60) await pause(60);
}

export const onBeatSeen = (cb: typeof beatSeen) => { beatSeen = cb; };
export const onTableTap = (cb: typeof tapped) => { tapped = cb; };
/** The cell under the mouse; a finger never hovers. */
export const onTableHover = (cb: typeof hovered) => { hovered = cb; };

export function showIdle(): void {
  if (!wanted) return;
  wanted = null;
  chosen = null;
  turned = [];
  if (next) takeOver(next);
  table?.scene.rest?.(true);
}
export function showGame(view: GameView, seat: Seat | null): void {
  wanted = { view, seat };
  if (view.phase !== 'over') turned = [];
  if (!table) { void put(wish()); return; }
  both((s) => { s.rest?.(false); s.load(view, seat); });
}
export function playEvents(events: GameEvent[], view: GameView): void {
  if (wanted) wanted.view = view;
  table?.scene.play(events, view);
  // Not on the screen yet: only the position counts, so that it is right the moment it takes over.
  if (wanted) next?.scene.load(view, wanted.seat);
}
export function setDrinks(all: Record<Seat, DrinkKind>): void {
  drinks = all;
  both((s) => s.setDrinks?.(all));
}
/** The small round pictures beside the drinks: addresses of images. */
export function setFaces(all: Record<Seat, string | null>): void {
  faces = all;
  both((s) => s.setFaces?.(all));
}
export const showSip = (seat: Seat) => table?.scene.sip?.(seat);
export function turnCups(seats: Seat[]): void {
  turned = seats;
  both((s) => s.turnCups?.(seats));
}
export const onDrinkTap = (cb: typeof drinkTapped) => { drinkTapped = cb; };
/** "What did I miss?": the moves as arrows that fade by themselves. */
export const recall = (moves: readonly Recalled[]) => table?.scene.recall?.(moves);
/** These pieces lift for a moment. */
export const nudge = (pieces: readonly number[]) => table?.scene.nudge?.(pieces);
export function showSelection(sel: Selection | null): void {
  chosen = sel;
  both((s) => s.select(sel));
}
export const cellOnScreen = (cell: CellId) => table?.scene.toScreen(cell) ?? null;
export function setCamera(mode: 'seat' | 'top'): void {
  camera.value = mode;
  both((s) => s.setCamera(mode));
}
/** For what only comes by for a moment, such as a gesture or a toast. */
export const sceneNow = (): TableScene | null => table?.scene ?? null;
export const tableBusy = () => table?.scene.busy() ?? false;
export function setInsets(area: Insets): void {
  insets = area;
  both((s) => s.setInsets(area));
}
