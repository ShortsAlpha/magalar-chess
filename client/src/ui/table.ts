import { signal } from '@preact/signals';
import type { CellId, DrinkKind, GameEvent, GameView, Seat } from '@shared';
import { playBeat } from '../audio';
import { offset } from '../net/clock';
import type { Insets, Selection, TableScene } from '../scene/types';

/** The drinks on the table (section 10). */
interface Drinks {
  setDrinks?(drinks: Record<Seat, DrinkKind>): void;
  sip?(seat: Seat): void;
  turnCups?(seats: Seat[]): void;
  onDrinkTap?(cb: () => void): void;
}

/** Owns the one 3D table that stays behind every screen. */

export const tableState = signal<'loading' | 'ready' | 'missing'>('loading');
export const camera = signal<'seat' | 'top'>('seat');
let scene: (TableScene & Drinks) | null = null;
let tapped: ((cell: CellId | null) => void) | null = null;
/** What the scene should show once it has loaded. */
let wanted: { view: GameView; seat: Seat | null } | null = null;
let drinks: Record<Seat, DrinkKind> = {};
let drinkTapped: (() => void) | null = null;

const calm = matchMedia('(prefers-reduced-motion: reduce)');

function hasWebGL(): boolean {
  try {
    const probe = document.createElement('canvas').getContext('webgl2');
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!probe;
  } catch { return false; }
}

export async function openTable(el: HTMLElement): Promise<void> {
  try {
    const flat = import.meta.env.DEV && new URLSearchParams(location.search).has('duz');
    if (!flat && !hasWebGL()) { tableState.value = 'missing'; return; }
    const { createScene } = flat ? await import('./dev/flat-scene') : await import('../scene');
    const made = createScene();
    made.mount(el);
    scene = made;
  } catch (e) {
    console.error(e);
    tableState.value = 'missing';
    return;
  }
  scene.setReducedMotion(calm.matches);
  calm.addEventListener('change', () => scene?.setReducedMotion(calm.matches));
  offset.subscribe((ms) => scene?.setServerOffset(ms));
  scene.onTap((cell) => tapped?.(cell));
  scene.onBeat((beat) => { playBeat(beat.e, beat.strength); beatSeen?.(beat.e); });
  scene.onDrinkTap?.(() => drinkTapped?.());
  scene.setDrinks?.(drinks);
  tableState.value = 'ready';
  if (wanted) scene.load(wanted.view, wanted.seat);
  else scene.idle();
  scene.setCamera(camera.value);
}

let beatSeen: ((e: GameEvent['e']) => void) | null = null;
export const onBeatSeen = (cb: typeof beatSeen) => { beatSeen = cb; };
export const onTableTap = (cb: typeof tapped) => { tapped = cb; };

export function showIdle(): void {
  wanted = null;
  scene?.idle();
}
export function showGame(view: GameView, seat: Seat | null): void {
  wanted = { view, seat };
  scene?.load(view, seat);
}
export function playEvents(events: GameEvent[], view: GameView): void {
  if (wanted) wanted.view = view;
  scene?.play(events, view);
}
export function setDrinks(next: Record<Seat, DrinkKind>): void {
  drinks = next;
  scene?.setDrinks?.(next);
}
export const showSip = (seat: Seat) => scene?.sip?.(seat);
export const turnCups = (seats: Seat[]) => scene?.turnCups?.(seats);
export const onDrinkTap = (cb: typeof drinkTapped) => { drinkTapped = cb; };
export const showSelection = (sel: Selection | null) => scene?.select(sel);
export const cellOnScreen = (cell: CellId) => scene?.toScreen(cell) ?? null;
export function setCamera(mode: 'seat' | 'top'): void {
  camera.value = mode;
  scene?.setCamera(mode);
}
export const tableBusy = () => scene?.busy() ?? false;
export function setInsets(area: Insets): void {
  scene?.setInsets(area);
}
