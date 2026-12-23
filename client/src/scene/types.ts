import type { Blast, CellId, DrinkKind, GameEvent, GameView, Owner, Seat } from '@shared';

export interface Selection {
  /** The cell of the picked-up piece. */
  piece: CellId | null;
  moves: CellId[]; captures: CellId[]; picks: CellId[];
  plans: { from: CellId; to: CellId }[];
  /** Castlings of the king in hand: `to` is among `moves` and wants a sign of its own, `rook` is the own rook that means the same. */
  castles?: { to: CellId; rook: CellId }[];
  /** Barut: what the capture in question would blow up, see `blastOf`. Its cells glow, the pieces that would go are marked. */
  blast?: Blast | null;
}

export interface Beat { e: GameEvent['e']; cell?: CellId; strength: number }

export interface Insets { top: number; right: number; bottom: number; left: number }

/** Somebody's last move, for "what did I miss?". */
export interface Recalled { seat: Owner; from: CellId; to: CellId; captured: boolean }

/** Everything that can stand at a place. */
export type Drink = DrinkKind;
/** Thrown at somebody: slipper, rose, tomato, sugar cube, evil eye bead, paper plane. For the whole table: okey tile, applause, hat. */
export type ThrownKind = 'terlik' | 'gul' | 'domates' | 'seker' | 'nazarlik' | 'ucak';
export type GestureKind = ThrownKind | 'tas' | 'alkis' | 'sapka';
/** Bites in a whole simit. */
export { SIMIT_BITES } from '@shared';

export interface SceneStats { fps: number; drawCalls: number; triangles: number; quality: number; pixelRatio: number }

export interface SceneOptions {
  /** Without a graphics card: few pixels, no shadows, and a new picture only when something moves. */
  thrifty?: boolean;
}

export interface TableScene {
  mount(el: HTMLElement): void;
  dispose(): void;
  /** A set table without a game, for pictures and for getting everything ready. */
  idle(): void;
  /** Off the screen: hidden, and draws nothing at all until it is called back. */
  rest?(on: boolean): void;
  /** Whether the first picture is on the screen. Without it: right after `load`. */
  drawn?(): boolean;
  /** Once, when even the lowest quality stays too slow for a good while. Only a hint: the scene goes on as it is. */
  onSlow?(cb: () => void): void;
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

  // The start of my turn (section 11). Optional, as below.
  /** Shows moves as arrows in the colours of their seats; they fade by themselves after about 3 s. An empty list ends it at once. */
  recall?(moves: readonly Recalled[]): void;
  /** These pieces lift for a moment: they can move now. By piece id. */
  nudge?(pieces: readonly number[]): void;

  // Drinks. Optional, because the flat stand-in for UI work has none.
  /** Who drinks what; seats that are not named drink tea. */
  setDrinks?(drinks: Partial<Record<Seat, Drink>>): void;
  /** A sip of 1.4 s; the glass or cup is back on its saucer after 1.3 s. */
  sip?(seat: Seat): void;
  /** At the end of a game: coffee cups go upside down onto their saucers. */
  turnCups?(seats: Seat[]): void;
  /** What is left of each seat's simit, in bites; seats that are not named have none. 0 leaves the plate with its crumbs. */
  setSimit?(left: Partial<Record<Seat, number>>): void;
  /**
   * A tray brings a drink to somebody and stays beside their own. It leaves with the glass when `setDrinks` gives them
   * that drink, or with `null`.
   */
  serveOrder?(to: Seat, drink: Drink | null): void;
  /** Two glasses meet above the frame of the board and return: 1.4 s, together after 0.65 s. Instead of two sips. */
  clink?(a: Seat, b: Seat): void;
  /** `to` only counts for what is thrown at somebody. Lands after about 0.9 s and goes away by itself. */
  gesture?(kind: GestureKind, from: Seat, to: Seat | null): void;
  /**
   * Whose picture stands beside each drink: the address of a square image, or null (also for seats that are not named)
   * for the seat's symbol on its colour. May change at any time; a picture that is still loading shows the symbol.
   */
  setFaces?(faces: Partial<Record<Seat, string | null>>): void;
  /** Tap on the player's own drink. Cells of the board win where both could be meant. */
  onDrinkTap?(cb: () => void): void;

  /** CSS pixels covered by the HUD on each side; the board is fitted into what is left. */
  setInsets(insets: Insets): void;
  /** True while queued animations are still playing. */
  busy(): boolean;
  stats(): SceneStats;
}
