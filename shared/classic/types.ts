/** Klasik: shared types. The game record and the review are stored as JSON, so change them only together with REVIEW_VERSION. */

export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PromotionType = 'q' | 'r' | 'b' | 'n';
type FileName = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
type RankName = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8';
export type Square = `${FileName}${RankName}`;
/** Long algebraic as the engine writes it: e2e4, e7e8q, e1g1. */
export type Uci = string;

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ---- the game ----

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';
export type EndReason =
  | 'mate' | 'resign' | 'time' | 'abandoned'
  | 'stalemate' | 'threefold' | 'fifty' | 'material' | 'timeMaterial' | 'agreement'
  | 'unknown';

export interface GamePlayer {
  name: string;
  /** Id of the friend on our own rack; absent for bots and imported names. */
  id?: string;
  rating?: number;
  bot?: boolean;
}
/** Seconds. `null` on a game means unlimited or unknown. */
export interface TimeControl { base: number; increment: number }

export interface ClassicGame {
  id: string;
  source: 'friend' | 'bot' | 'import';
  /** The only copy of the moves. Comments and variations are welcome; the main line counts. */
  pgn: string;
  white: GamePlayer;
  black: GamePlayer;
  result: GameResult;
  reason: EndReason;
  /** ISO date or date-time; absent when a PGN does not say. */
  date?: string;
  timeControl?: TimeControl | null;
  /** Milliseconds left on the mover's clock after each half-move, null where unknown. */
  clocks?: (number | null)[];
}

// ---- the review ----

export type MoveClass =
  | 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book'
  | 'inaccuracy' | 'mistake' | 'miss' | 'blunder' | 'forced';

export const MOVE_CLASSES: readonly MoveClass[] = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder', 'forced',
];

/** Always from White's side. `mate: 3` = White mates in 3, `mate: -2` = Black mates in 2. */
export type Score = { cp: number; mate?: undefined } | { mate: number; cp?: undefined };
export interface EngineLine { score: Score; depth: number; pv: Uci[] }

/** What a mistake was about. Stored per move, so the personal report can count habits. */
export type Motif =
  | 'hanging' | 'ignored' | 'guard' | 'opened' | 'trade'
  | 'fork' | 'pin' | 'skewer' | 'discovered' | 'trapped' | 'overload'
  | 'mate' | 'backRank' | 'missedMate' | 'missedWin' | 'freeCapture'
  | 'promotion' | 'king' | 'stalemate' | 'perpetual' | 'position';

export interface PlyReview {
  uci: Uci;
  san: string;
  cls: MoveClass;
  /** Winning chance of the mover before and after, 0-100. */
  before: number;
  after: number;
  /** Winning chance given away compared with the best move. */
  loss: number;
  accuracy: number;
  motif?: Motif;
  /** Only for sacrifices: the capture that accepts it, and what follows. */
  taken?: EngineLine;
}

export type Phase = 'opening' | 'middlegame' | 'endgame';
export interface SideReview {
  accuracy: number;
  /** Always `null` since version 2: one game says too little about it. */
  strength: { low: number; high: number } | null;
  counts: Partial<Record<MoveClass, number>>;
  phases: Partial<Record<Phase, number>>;
}
export interface OpeningInfo { eco: string; name: string; /** Half-moves that were still in the table. */ plies: number }

/** 2: habits and classes by the stricter coach. 3: more reasons, and no blame for the engine's own first choice. Older ones are renewed from their own lines, see `renew`. */
export const REVIEW_VERSION = 4;
export interface Review {
  version: number;
  /** Which engine build made it, for the "Hakkında" line. */
  engine: string;
  madeAt: string;
  startFen: string;
  /** One entry per half-move. */
  plies: PlyReview[];
  /** One entry per position, so one more than `plies`. Empty where the game is over. */
  lines: EngineLine[][];
  opening: OpeningInfo | null;
  /** Half-move index at which the phase starts, `null` when it never did. */
  middlegame: number | null;
  endgame: number | null;
  white: SideReview;
  black: SideReview;
  /** The three to five turning points, as half-move indexes. */
  moments: number[];
}

/** What the archive stores and the personal report reads. */
export interface ReviewedGame { game: ClassicGame; review: Review }

// ---- the board ----

export type ArrowTone = 'best' | 'played' | 'threat' | 'user' | 'alt';
export type MarkTone = 'best' | 'played' | 'threat' | 'user';
export interface BoardMove { from: Square; to: Square; promotion?: PromotionType }
export interface BoardArrow { from: Square; to: Square; tone: ArrowTone; /** 0-1, thickness; 1 when absent. */ weight?: number }
export interface BoardMark { square: Square; tone: MarkTone }

export interface BoardProps {
  fen: string;
  orientation: Color;
  lastMove?: { from: Square; to: Square } | null;
  /** The king in check. */
  check?: Square | null;
  /** Origin -> targets, see `legalTargets`. Empty or absent = not movable. */
  legal?: Map<Square, Square[]>;
  onMove?(move: BoardMove): void;
  premove?: { from: Square; to: Square } | null;
  /** When given, pieces of `orientation` may be premoved while `legal` is empty. */
  onPremove?(move: { from: Square; to: Square } | null): void;
  arrows?: BoardArrow[];
  marks?: BoardMark[];
  /** Review symbol on the corner of a square. */
  badge?: { square: Square; cls: MoveClass } | null;
  coordinates?: boolean;
  animate?: boolean;
  /** Read out for screen readers; "Satranç tahtası" when absent. */
  label?: string;
}
