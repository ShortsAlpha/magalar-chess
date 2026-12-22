import type { CellId, GameEvent, GameView, Seat } from '@shared';

export interface Selection {
  /** The cell of the picked-up piece. */
  piece: CellId | null;
  moves: CellId[]; captures: CellId[]; picks: CellId[];
  plans: { from: CellId; to: CellId }[];
}

export interface Beat { e: GameEvent['e']; cell?: CellId; strength: number }

export interface Insets { top: number; right: number; bottom: number; left: number }

export interface SceneStats { fps: number; drawCalls: number; triangles: number; quality: number; pixelRatio: number }

export interface TableScene {
  mount(el: HTMLElement): void;
  dispose(): void;
  /** Attract scene behind login and lobby. */
  idle(): void;
  /** Build board and pieces at once, no animation. */
  load(view: GameView, mySeat: Seat | null): void;
  /** Queue animations; always ends exactly at `view`. */
  play(events: GameEvent[], view: GameView): void;
  select(sel: Selection | null): void;
  /** serverNow = Date.now() + offset */
  setServerOffset(ms: number): void;
  /** Also drops any orbit or zoom the player made. */
  setCamera(mode: 'seat' | 'top'): void;
  /** Tap on a cell or the piece on it; null for a tap beside the board. */
  onTap(cb: (cell: CellId | null) => void): void;
  onHover(cb: (cell: CellId | null) => void): void;
  /** Fires at the visual moment of an event, so sound matches. */
  onBeat(cb: (beat: Beat) => void): void;
  /** CSS pixels relative to the mounted element. */
  toScreen(cell: CellId): { x: number; y: number };
  setReducedMotion(on: boolean): void;

  /** CSS pixels covered by the HUD on each side; the board is fitted into what is left. */
  setInsets(insets: Insets): void;
  /** True while queued animations are still playing. */
  busy(): boolean;
  stats(): SceneStats;
}
