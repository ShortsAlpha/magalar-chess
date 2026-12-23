import type { CastId } from './cast';
import type { DrinkKind, Seat } from './types';

/**
 * Everything at a table that is not the game (DESIGN.md section 12). Part of ClientMsg, ServerMsg and RoomView; of these the
 * classic room speaks only `chat`. Refusals come back as `error`, except what came too soon: that is dropped.
 */

/** Thrown at one seat: slipper, rose, tomato, sugar cube, evil eye bead, paper plane. */
export type ThrownGesture = 'terlik' | 'gul' | 'domates' | 'seker' | 'nazarlik' | 'ucak';
/** For everyone: okey tile on the table, applause, hat. */
export type TableGesture = 'tas' | 'alkis' | 'sapka';

/** `team`: arcade team games. `watchers`: Klasik, written by a spectator while the game runs; players get it after the end. */
export type ChatScope = 'all' | 'team' | 'watchers';
export interface ChatLine {
  id: number;                                          // counts up at one table
  at: number;                                          // server ms
  by: string;                                          // player id, for a bot `bot-<seat>`
  name: string;
  seat: Seat | null;                                   // null for spectators and in Klasik
  bot: boolean;
  scope: ChatScope;
  text: string;                                        // plain text, at most 200 characters
  // only for bots: who speaks, and `cirak/capture-1`, the name of the recording under `/ses/`, without `.mp3`
  cast?: CastId;
  line?: string;
}

export type SocialClientMsg =
  | { t: 'chat'; text: string; team?: boolean }        // at most 5 in 10 s; `team` only counts in arcade team games
  // from here on only for those who have a seat. One order every 5 s; a simit may also be ordered for oneself and is there at once
  | { t: 'order'; to: Seat; kind: DrinkKind | 'simit' }
  | { t: 'answer'; yes: boolean }                      // drink what was ordered for me, or keep my own
  | { t: 'throw'; kind: ThrownGesture; to: Seat }
  | { t: 'gesture'; kind: TableGesture };              // both kinds together: one every 4 s

export type SocialServerMsg =
  // `fresh`: new lines to add. Otherwise the whole chat, at most 50 lines: after connecting, empty when a game starts, and in
  // Klasik once for the players when the game is over, now with what the watchers said. Ids only ever go up.
  | { t: 'chat'; lines: ChatLine[]; fresh: boolean }
  | { t: 'order'; from: Seat; to: Seat; kind: DrinkKind | 'simit' }
  | { t: 'clink'; a: Seat; b: Seat }                   // follows the second `sip`
  | { t: 'gesture'; from: Seat; to: Seat | null; kind: ThrownGesture | TableGesture };

/** Added to every seat of the room view. */
export interface SeatExtras {
  offer: { from: Seat; kind: DrinkKind } | null;       // waits for `answer`; a bot takes it by itself after a moment
  simit: number | null;                                // bites left, one goes with every sip; 0 = crumbs, null = never had one
}
/** Added to the room view: this table, this game. A glass is six sips. Up to date at the latest when the game is over. */
export interface Bill {
  drunk: { seat: Seat; items: { kind: DrinkKind | 'simit'; n: number }[] }[];
  orders: { from: Seat; to: Seat; kind: DrinkKind | 'simit' }[];
}
