import type { FaceId } from '../cast';
import type { DrinkKind } from '../types';
import type { Color, ClassicGame, EndReason, GamePlayer, GameResult, Review, ReviewedGame, TimeControl, Uci } from './types';

/**
 * Klasik over the wire: the live game (WebSocket `/api/ws/klasik/KODU`) and the archive (HTTP `/api/klasik/…`).
 * Creating a game and the list of open ones go over the lobby socket, see LobbyClientMsg.
 */

/** What a game can be played with: minutes per player, no increments. */
export const TIMES = {
  '5+0': { base: 300, increment: 0 },
  '10+0': { base: 600, increment: 0 },
  '20+0': { base: 1200, increment: 0 },
  '30+0': { base: 1800, increment: 0 },
  '60+0': { base: 3600, increment: 0 },
  unlimited: null,
} as const satisfies Record<string, TimeControl | null>;
export type TimeId = keyof typeof TIMES;
export const TIME_LABELS: Record<TimeId, string> = {
  '5+0': '5 dk', '10+0': '10 dk', '20+0': '20 dk', '30+0': '30 dk', '60+0': '1 saat', unlimited: 'Süresiz',
};
export const FRIEND_TIMES: readonly TimeId[] = ['5+0', '10+0', '20+0', '30+0', '60+0', 'unlimited'];
/** The archive takes no other clock from a bot game. */
export const BOT_TIMES: readonly TimeId[] = ['5+0', '10+0', 'unlimited'];
export const DEFAULT_TIME: TimeId = '10+0';
export type ColorWish = Color | 'random';
/** `face`: the character this person has chosen now, also in the archive; always sent, null without one. */
export interface Friend { id: string; name: string; face?: FaceId | null }
type Faced = { face?: FaceId | null };

// ---- live game ----

/** The text a client sends every 10 s or so to show it is there. The server answers without even waking up. */
export const PING = '{"t":"ping"}';
export const PONG = '{"t":"pong"}';

type Answer = 'offer' | 'accept' | 'decline';
/** `game` and `ply` (half-moves played so far) say what the sender was looking at, so late or double clicks do no harm. */
export type ClassicClientMsg =
  | { t: 'join' }                                                  // the second player; the game starts at once
  | { t: 'close' }                                                 // whoever created it, while nobody has joined
  | { t: 'move'; game: number; ply: number; move: Uci }            // promotions name the piece: e7e8q
  | { t: 'resign'; game: number }                                  // before both have moved it calls the game off
  | { t: 'draw'; game: number; ply: number; do: Answer }           // an open offer ends when the other side moves
  | { t: 'takeback'; game: number; ply: number; do: Answer }       // my last move; an open request ends with any move
  | { t: 'rematch'; game: number; do: 'offer' | 'decline' }        // starts once both have offered
  | ClassicDrinkMsg
  | { t: 'sync'; c: number };                                      // for the clock offset; also has the server check the flag
/**
 * Drinks (DESIGN.md section 10), decoration only: `drink` changes what I have, `sip` takes a sip, dropped when closer than 3 s.
 * Only players sip. The server does not store the choice: send it again after every connect, tea is the default.
 */
export type ClassicDrinkMsg = { t: 'drink'; kind: DrinkKind } | { t: 'sip' };
export type ClassicServerMsg =
  | { t: 'state'; now: number; room: ClassicRoomView }             // on connecting and after every change, always complete
  | { t: 'synced'; c: number; now: number }
  | { t: 'pong' }
  | { t: 'sip'; side: Color }                                      // to everyone in the room
  | { t: 'error'; error: string };                                 // after a refused move a fresh state follows

/** `drink` is always sent. */
export interface LiveSeat extends Friend { online: boolean; drink?: DrinkKind }
/** `left`: ms on the mover's clock after the move, null without a clock. */
export interface LiveMove { uci: Uci; san: string; left: number | null }
/** Times are server time in ms. `w` and `b` were right at `at`; since then the clock of `running` has been going down. */
export interface LiveClock { w: number; b: number; running: Color | null; at: number }
/** `aborted`: called off before both had moved; not saved. */
export interface LiveResult { result: GameResult; reason: EndReason | 'aborted' }
/** Elo before and after, rounded. */
export interface RatingChange { w: [number, number]; b: [number, number] }

export interface ClassicRoomView {
  code: string;
  status: 'waiting' | 'playing' | 'over';
  host: Friend;
  time: TimeId;
  /** What the creator asked for. */
  color: ColorWish;
  /** Counts the games played in this room, from 1; 0 while waiting. */
  game: number;
  /** null while waiting. */
  white: LiveSeat | null;
  black: LiveSeat | null;
  fen: string;
  turn: Color;
  moves: LiveMove[];
  clock: LiveClock | null;
  /** Timed games only: until when the first move of the side to move has to come. */
  firstMoveBy: number | null;
  /** Who has an open offer. */
  draw: Color | null;
  /** `to`: how many half-moves would be left. */
  takeback: { by: Color; to: number } | null;
  /** By the colours of the game that just ended. */
  rematch: Color | null;
  result: LiveResult | null;
  /** Set a moment after the end, once the game is in the archive. `rating` is null for unrated games. */
  saved: { id: string; rating: RatingChange | null } | null;
  watchers: Friend[];
}

export function clockLeft(clock: LiveClock, side: Color, now: number): number {
  return Math.max(0, clock[side] - (clock.running === side ? Math.max(0, now - clock.at) : 0));
}

/** In the lobby message. */
export interface ClassicSummary {
  code: string; status: ClassicRoomView['status']; time: TimeId; color: ColorWish; host: Friend;
  white: Friend | null; black: Friend | null;
  /** Ids of everyone who has it open, players and watchers. */
  present: string[];
}

// ---- archive ----

/** GET /api/klasik/games, all optional, as query parameters. `result` and `color` are seen from `player`. */
export interface GameFilter {
  player?: string; opponent?: string; source?: ClassicGame['source']; result?: 'win' | 'loss' | 'draw'; color?: Color;
  reviewed?: '1' | '0';
  /** `next` of the page before. */
  before?: string;
  /** 1-50, 20 when absent. */
  limit?: string;
}
export interface GameSummary {
  id: string; source: ClassicGame['source']; white: GamePlayer & Faced; black: GamePlayer & Faced; result: GameResult; reason: EndReason;
  date?: string; timeControl: TimeControl | null; plies: number;
  savedAt: number;
  /** Who saved a bot game or an import; null for friend games. */
  owner: Friend | null;
  /** Which side the owner played, if known. */
  side: Color | null;
  /** From the stored review. */
  accuracy: { w: number; b: number } | null;
  opening: string | null;
  /** null when the game was not rated. Against a bot the other side shows the bot's fixed Elo twice. */
  change?: RatingChange | null;
}
/** Newest first. */
export interface GamePage { games: GameSummary[]; next: string | null }
/** GET /api/klasik/games/ID. `mine`: I may delete it. */
export interface GameDetail { game: ClassicGame; review: Review | null; summary: GameSummary; mine: boolean }

/**
 * Every POST and PUT under /api/klasik/ may say who the sender takes itself for, as a player id. When the session belongs to
 * somebody else, because they have logged in in another tab, the server answers 401 and writes nothing.
 */
export interface Sender { by?: string }

/** POST /api/klasik/games. The same game sent twice is stored once. */
export type SaveRequest = Sender & (
  | { source: 'import'; pgn: string; /** Which side was me. */ side?: Color }
  | {
      source: 'bot'; pgn: string; side: Color; bot: { name: string; rating?: number };
      /** Needed where the board does not say it. */
      result?: GameResult; reason?: EndReason;
      timeControl?: TimeControl | null; clocks?: (number | null)[];
    }
);
/** `rating`: bot games only, my Elo before and after, null when the game does not count. A game sent again gets the first answer. */
export interface SaveResponse { id: string; rating?: [number, number] | null }

/** PUT /api/klasik/games/ID/review with a ReviewRequest. `stored: false`: the one already there is as good or better. */
export type ReviewRequest = Review & Sender;
export interface ReviewResponse { stored: boolean }

/**
 * GET /api/klasik/report?limit=30 (1-100): my newest reviewed games where my side is known, for the personal report.
 * Left out to keep it small: `pgn` is '', there are no `clocks`, `lines` is [], `taken` is missing. My side carries my id, also in imports.
 */
export interface ReportResponse { games: ReviewedGame[] }

/**
 * GET /api/klasik/table: timed friend games only, but `elo` and `results` (rated games so far) count the ones against bots too.
 * `grade`: the class at the teacher's, null before the level test.
 */
export interface ClassicTable {
  players: (Friend & { elo: number; games: number; wins: number; draws: number; losses: number; results: number; grade: number | null })[];
  duels: { a: string; b: string; aWins: number; bWins: number; draws: number }[];
}
export const START_ELO = 1200;
/** Limits of the archive. */
export const MAX_PGN = 64 * 1024;
export const MAX_PLIES = 600;
export const MAX_REVIEW = 1024 * 1024;
