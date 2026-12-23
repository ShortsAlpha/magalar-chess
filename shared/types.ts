import type { CastId, FaceId } from './cast';
import type { ClassicClientMsg, ClassicServerMsg, ClassicSummary, ColorWish, TimeId } from './classic/net';
import type { Bet, BetOffer, LastNight, NightView } from './night';
import type { Bill, SeatExtras, SocialClientMsg, SocialServerMsg } from './social';

export type Seat = number;                       // 0..5, also the colour index
export type Owner = Seat | -1 | -2;              // -1 stone, -2 horde
export type PieceType = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P';
export type BoardKind = 'square' | 'tri' | 'cross' | 'penta' | 'hex';
export type ModeId = 'meydan' | 'simsek' | 'cokus' | 'istaka' | 'gizli' | 'taht' | 'caydanlik' | 'zar' | 'esir' | 'barut';
export type Tempo = 'turn' | 'realtime' | 'secret' | 'coop';
export type TeamMode = 'ffa' | '2v2' | '3v3' | '2v2v2';
export type TileId = 'buz' | 'bomba' | 'isinlan' | 'kalkan' | 'cift' | 'takas' | 'ajan' | 'terfi' | 'cukur' | 'asir';
export type CellId = number;                     // index into Board.cells

export interface Cell {
  id: CellId;
  /** Hex: 0, with a, b the axial q, r. Elsewhere the board is cut into one sector per corner: a, b are the distances from sides `sector` and `sector + 1`. */
  sector: number; a: number; b: number;
  shade: 0 | 1 | 2;                              // 2 only on hex; on tri and penta equal shades meet where two sectors do
  ring: number;                                  // 0 = centre
}
/** size: cells from the rim to the centre (square 4, cross 7), or the hex radius. cut: cells missing along each corner. */
export interface BoardShape { kind: BoardKind; size: number; cut: number }
export interface Board extends BoardShape { cells: Cell[] }

export interface SeatInfo {
  seat: Seat; name: string; playerId: string | null;   // null = bot
  bot: boolean; auto: boolean; team: number;
  alive: boolean; eliminatedAt: number | null;         // order counter
  score: number; tileCount: number; ready: boolean;
  angle: number;                                       // radians; the seat sits at x = cos, z = sin (seat 0 at +z, then clockwise from above)
  deadline: number | null;                             // server ms; what the tea glass shows
  cast?: CastId;                                       // who this bot is, see cast.ts; absent for people
}
export interface Piece {
  id: number; type: PieceType; owner: Owner;
  cell: CellId | null;                                 // null while flying or waiting to respawn
  home: CellId; moved: boolean; forward: number;       // forward: which way it faces; dirAngle(kind, forward) is the angle
  hp: number;                                          // 1 except bosses
  shield: boolean; frozen: number;                     // owner turns left
  readyAt: number;                                     // realtime cooldown end, 0 = ready
  flight: { from: CellId; to: CellId; startAt: number; arriveAt: number; castle?: 'king' | 'rook' } | null;
  respawnAt: number | null;
}
/** `by`: the attacking pieces; `until`: realtime only, server ms at which it becomes mate; it can move later. */
export interface Check { seat: Seat; by: number[]; until: number | null }
/** Why a move the piece could otherwise make is not legal. See `whyNot` and `MOVE_PROBLEMS`. */
export type MoveProblem = 'pinned' | 'inCheck' | 'kingAttacked' | 'dice';
/** Esir: a prisoner. `from`: whose it was. */
export interface Prisoner { type: PieceType; from: Seat }
/** Barut: what a capture would blow up. `pieces`: ids, the captor and the captured piece among them. */
export interface Blast { cells: CellId[]; pieces: number[] }
export interface HandTile { uid: number; tile: TileId }
export interface Bomb { id: number; cell: CellId; seat: Seat; turnsLeft: number }
/** `rook`: this is a castling, `piece` is the king and the rook goes along. */
export interface Plan { piece: number; to: CellId; rook?: { piece: number; to: CellId } }
/** A castling that is legal now. The king goes from its cell to `to`, the rook from `rookFrom` to `rookTo`. */
export interface Castling { king: number; to: CellId; rook: number; rookFrom: CellId; rookTo: CellId }
/**
 * When the rim begins to break up, as a round (turn, secret) or server ms (realtime). `late`: not before the late game,
 * nobody can say when. `set`: the first ring cracks at `at`. `breaking`: it has begun, see `cracked` and `crackFallsAt`.
 */
export interface Rim { state: 'late' | 'set' | 'breaking'; at: number | null }
/** A move of a player that reached its cell. `type`: what the piece was when it set off. */
export interface RecentMove {
  n: number;                                           // counts up through the game
  seat: Seat; piece: number; type: PieceType; from: CellId; to: CellId;
  took: { type: PieceType; owner: Owner } | null;
  round: number;
  castle?: true;                                       // `piece` is the king; its rook went along
  drop?: true;                                         // Esir: put down from the rack; `from` is the same cell as `to`
}

export interface GameConfig {
  mode: ModeId; board: BoardKind; teams: TeamMode; turnMs: number; seed: number;
  seats: { seat: Seat; name: string; playerId: string | null; bot: boolean; team: number; cast?: CastId }[];
}
/** What a client gets: the state minus other people's secrets. */
export interface GameView {
  config: Omit<GameConfig, 'seed'>;
  board: Board;
  holes: CellId[];                                     // fallen cells
  cracked: CellId[]; crackFallsAt: number | null;      // round number (turn/secret) or ms (realtime)
  rim?: Rim | null;                                    // always sent; null where the board never breaks up (Taht, Çaydanlık)
  hill: CellId[];
  potCells: CellId[];                                  // Çaydanlık: the cells under the teapot; nothing can enter them
  seats: SeatInfo[]; pieces: Piece[]; bombs: Bomb[];
  checks: Check[];                                     // every king under attack right now
  phase: 'play' | 'plan' | 'players' | 'horde' | 'over';
  round: number; turn: Seat | null; deadline: number | null; movesLeft: number;
  tileUsed: boolean;                                   // Istaka: a tile was played this turn
  movedThisTurn: number[];                             // Çift Hamle: these may not move again
  hand: HandTile[];                                    // own tiles only
  // Zar: what the seat to move has rolled; it moves a piece of one of these types, two alike give two moves (movesLeft).
  // null in the other modes, and in check, when dice do not count. Always sent.
  dice?: [PieceType, PieceType] | null;
  racks?: Prisoner[][];                                // Esir: the prisoners of every seat, open to all; [] in the other modes. Always sent
  plans: Plan[];                                       // own plans only
  recent: RecentMove[];                                // the last 12 moves of the players, oldest first; without the horde
  wave: number; waves: number; potHp: number; potMaxHp: number;
  startedAt: number; endsAt: number | null;
  result: GameResult | null;
}
/** GameView as it travels: the board's cells follow from its shape. See inflateView(). */
export type WireView = Omit<GameView, 'board'> & { board: BoardShape };

export interface GameResult {
  placements: { seat: Seat; place: number; score: number }[];
  winners: Seat[];
  tea: Seat[];                                         // who owes a tea: worst-placed humans if ≥ 2 humans played; in coop everyone on a loss, nobody on a win
  coop: { won: boolean; wave: number } | null;
  reason: 'last' | 'points' | 'coop';
}
export type Action =
  | { type: 'move'; piece: number; to: CellId }        // in secret tempo: adds or replaces a plan
  | { type: 'unplan'; piece: number }
  | { type: 'tile'; uid: number; picks: CellId[] }
  | { type: 'drop'; piece: PieceType; to: CellId }     // Esir: put a prisoner of this type on the board, see dropCells()
  | { type: 'ready' }                                  // secret and coop
  | { type: 'resign' };

/**
 * In the order things visibly happen. A move into an occupied cell is `move` (or `land`) first, then what it
 * did there: `capture`, or `shield` off / `hit` followed by `bounce` when the attacker is thrown back.
 * `clash` lists the pieces that break; a king that landed there too keeps the cell, two kings `bounce`.
 * A king is never captured: whoever lands on one gets a `bounce`. `back` is usually where the piece came from.
 * A seat that goes out loses its king without a further event (after `mate`, `collapse` or a resignation).
 */
export type GameEvent =
  | { e: 'turn'; seat: Seat; deadline: number }
  | { e: 'round'; n: number }
  | { e: 'phase'; phase: GameView['phase']; deadline: number | null }
  | { e: 'pass'; seat: Seat; why: 'timeout' | 'stuck' }
  | { e: 'move'; piece: number; from: CellId; to: CellId; how: 'slide' | 'hop' }
  // king and rook together, no `move` or `launch` for either. In realtime both are in the air until `arriveAt` and each gets
  // its `land`; otherwise the times are null and it happens at once. In Gizli Hamle it is part of `reveal`.
  | { e: 'castle'; seat: Seat; king: number; from: CellId; to: CellId; rook: number; rookFrom: CellId; rookTo: CellId; startAt: number | null; arriveAt: number | null }
  | { e: 'launch'; piece: number; from: CellId; to: CellId; startAt: number; arriveAt: number }
  | { e: 'land'; piece: number; cell: CellId }
  // seat: who captured (null: horde, or a flying stone breaking on something)
  | { e: 'capture'; piece: number; by: number | null; seat: Seat | null; cell: CellId; points: number }
  | { e: 'hit'; piece: number; by: number | null; hp: number }
  | { e: 'bounce'; piece: number; at: CellId; back: CellId }
  | { e: 'clash'; cell: CellId; pieces: number[] }
  // all listed pieces fly from `from` to `to` together; no `move` events follow, only clash, capture, promote, …
  // a castling is two entries, king and rook, marked `castle`
  | { e: 'reveal'; plans: { seat: Seat; piece: number; from: CellId; to: CellId; castle?: 'king' | 'rook' }[] }
  | { e: 'promote'; piece: number; to: PieceType }
  // Zar, right after `turn`; not when that seat is in check
  | { e: 'dice'; seat: Seat; faces: [PieceType, PieceType] }
  // Esir, after `capture`: the piece goes to the rack of `seat`, in teams the partner of the captor
  | { e: 'prisoner'; seat: Seat; type: PieceType; from: Seat }
  // Esir: a new piece `piece` stands on `cell`. After a mate the rack of the loser goes to the winner without events
  | { e: 'drop'; seat: Seat; piece: number; type: PieceType; cell: CellId }
  // when a king comes under attack, or under attack by one more piece
  | { e: 'check'; seat: Seat; by: number[]; until: number | null }        // a new attacker, or `until` has moved
  // the king topples in place; `eliminate` follows, in Taht `spawn` (the king is back home) instead
  | { e: 'mate'; seat: Seat; king: number; by: Seat | null }
  // `why`: in Barut a king that is left alone is out; `by` took or blew up the last of its pieces
  | { e: 'eliminate'; seat: Seat; by: Seat | null; why?: 'alone' }
  | { e: 'petrify'; pieces: number[] }
  // "Tahta çatlamaya başlıyor": once a game, a round (realtime: 15 s) before the first crack at `at`
  | { e: 'breaking'; at: number }
  | { e: 'crack'; cells: CellId[] }
  // also a single piece landing in a hole, and the cell dropped by Çukur
  | { e: 'collapse'; cells: CellId[]; pieces: number[] }
  | { e: 'draw'; seat: Seat }
  | { e: 'tile'; seat: Seat; tile: TileId; cells: CellId[] }
  | { e: 'freeze'; piece: number } | { e: 'thaw'; piece: number }
  | { e: 'shield'; piece: number; on: boolean }
  | { e: 'teleport'; piece: number; from: CellId; to: CellId }
  | { e: 'swap'; a: number; b: number }
  | { e: 'convert'; piece: number; to: Seat }
  | { e: 'bomb'; bomb: Bomb }
  // a bomb, or in Barut a capture: then `pieces` are the captor and what stood around, the captured one has its own `capture`
  | { e: 'explode'; cell: CellId; cells: CellId[]; pieces: number[] }
  | { e: 'spawn'; pieces: number[] }                   // horde, respawns, returned pieces
  | { e: 'wave'; n: number }
  // piece `by` hits the teapot and shatters
  | { e: 'pot'; hp: number; by: number }
  // once a second while someone holds the hill; seat null once when it becomes contested or empty
  | { e: 'hill'; seat: Seat | null; points: number }
  | { e: 'auto'; seat: Seat; on: boolean }
  | { e: 'end'; result: GameResult };

// ---- rooms and messages (section 7) ----

export type ClientMsg =
  | { t: 'sit'; seat: number } | { t: 'stand' }
  | { t: 'bot'; seat: number; on: boolean; cast?: CastId }                                   // host; without `cast` somebody who is not there yet; also changes a seated bot
  | { t: 'team'; seat: number; team: number }      // host
  | { t: 'config'; patch: Partial<Omit<RoomConfig, 'board'>> } | { t: 'start' } | { t: 'again' }             // host
  | { t: 'night'; program: ModeId[] | null }             // host, while waiting. null: single games again, only before the first game
  | { t: 'next' }                                        // host, after a game of a night that goes on: starts the next one
  | { t: 'endNight' }                                    // host, after at least one game, not while one runs
  | { t: 'bet'; on: Seat }                               // whoever has an offer, see RoomView.offers
  | { t: 'finish' }                                      // any seated human, once no human seat is alive (teams: on a living team)
  | { t: 'act'; id: number; action: Action }
  | { t: 'emote'; id: EmoteId }
  | { t: 'drink'; kind: DrinkKind } | { t: 'sip' }       // section 10; sips closer than 3 s are dropped
  | SocialClientMsg
  | { t: 'ping'; c: number };
export type ServerMsg =
  | { t: 'room'; room: RoomView }
  | { t: 'game'; seq: number; now: number; events: GameEvent[]; view: WireView; full: boolean } // full: no animation, just show
  | { t: 'reject'; id: number; error: string }
  | { t: 'emote'; playerId: string; id: EmoteId }
  | { t: 'sip'; seat: number }
  | SocialServerMsg
  | { t: 'pong'; c: number; now: number }
  | { t: 'error'; error: string };
/** `board` follows from mode and seatCount, see boardFor(). */
export interface RoomConfig { mode: ModeId; board: BoardKind; teams: TeamMode; turnMs: number; seatCount: number; botPace: BotPace }
/** How fast bots play: calm, normal, fast. */
export type BotPace = 'sakin' | 'normal' | 'hizli';
export interface RoomView {
  code: string; hostId: string; config: RoomConfig; status: 'waiting' | 'playing' | 'over';
  gameId: string;                                      // of the running or last game; the fortunes follow from it
  seats: ({ seat: number; playerId: string | null; name: string | null; bot: boolean; team: number; online: boolean; drink: DrinkKind; cast?: CastId; face?: FaceId | null } & Partial<SeatExtras>)[];   // always all there
  bill?: Bill;                                         // always sent
  spectators: { playerId: string; name: string; face?: FaceId | null }[];
  night: NightView | null;                             // section 14; null: single games
  bets: Bet[];                                         // of the running or last game, in the order they were made
  offers: BetOffer[];                                  // who may bet right now
}
/** What stands beside a player, only for show. All of them: DRINKS. */
export type DrinkKind = 'cay' | 'kahve' | 'oralet' | 'kivi' | 'muz' | 'ayran' | 'gazoz' | 'salep' | 'limonata' | 'su';
export type EmoteId = 'cay' | 'eyvah' | 'helal' | 'hadi' | 'kahkaha' | 'nazar';
/** `teas`: owed; below zero the house owes them. `nights`: nights won. */
export interface LedgerRow { playerId: string; name: string; games: number; wins: number; teas: number; nights: number }
export interface RoomSummary { code: string; mode: ModeId; status: RoomView['status']; hostName: string; seated: string[]; seatCount: number;
  night: { game: number; of: number; over: boolean } | null;   // the game being prepared or played, from 1; the last one played when over
}

/** `face`: the character this person has chosen, null without one; left out only where nobody shows it (invites). */
export interface PlayerRef { id: string; name: string; face?: FaceId | null }
/** An invite does wherever the group code does. */
export type LoginRequest = ({ code: string } | { invite: string }) & { playerId?: string };
/** Without `playerId` the server answers with the names; with it, with `MeResponse` and a cookie. */
export interface LoginResponse { players: (PlayerRef & { taken: boolean })[] }
/** `invite`: a signed token for an invite link, valid for 7 days or until the group code changes. */
export interface MeResponse { me: PlayerRef; invite: string }
export interface ApiError { error: string }

export type LobbyClientMsg =
  | { t: 'create'; mode: ModeId; night?: true }          // night: `mode` is the first of a drawn program of three
  // answered with `createdClassic`; `friend`: only this player may take the other seat
  | { t: 'createClassic'; time: TimeId; color: ColorWish; friend?: string }
  // my character, null for none; one person at a time each. Everybody who shows me hears of it at once
  | { t: 'face'; id: FaceId | null }
  // calls a friend to the table the sender is at; path: `/masa/KODU` or `/klasik/oyun/KODU`. Refusals come back as `error`.
  | { t: 'invite'; playerId: string; path: string };
export type LobbyServerMsg =
  | {
      t: 'lobby'; me: PlayerRef;
      players: (PlayerRef & { online: boolean; room: string | null })[];
      rooms: RoomSummary[];
      /** Always sent. A game that waits for one certain friend is shown only to its host and that friend. */
      classic?: (ClassicSummary & ClassicReserved)[];
      ledger: LedgerRow[]; coopBest: CoopBest | null; lastNight: LastNight | null;
    }
  | { t: 'created'; code: string }
  | { t: 'createdClassic'; code: string }
  | { t: 'invite'; from: PlayerRef; path: string; mode: ModeId }
  | { t: 'inviteClassic'; from: PlayerRef; path: string; time: TimeId }
  | { t: 'error'; error: string };
/** Klasik: for whom the free seat is kept, in the lobby and in the room view; always sent, null when anyone may join. */
export interface ClassicReserved { reserved?: PlayerRef | null }
/** What the classic socket takes; `open`: the host lets anyone take the seat. */
export type ClassicRoomMsg = ClassicClientMsg | { t: 'open' } | Extract<SocialClientMsg, { t: 'chat' }>;
/** What it sends. */
export type ClassicRoomNews = ClassicServerMsg | Extract<SocialServerMsg, { t: 'chat' }>;

/** Best Çaydanlık run so far. */
export interface CoopBest { wave: number; won: boolean; names: string[] }

// ---- static descriptions and the server-side state ----

/** `guard`: Çaydanlık, the full army without its king. */
export type ArmyId = 'full' | 'guard';

export interface ModeInfo {
  id: ModeId; name: string; tagline: string;
  how: string[];                                       // at most three short lines
  tempo: Tempo; army: ArmyId;
  minSeats: number; maxSeats: number;
  teams: TeamMode[];                                   // see teamModesFor() for a given seat count
}
export interface TileInfo { id: TileId; name: string; text: string; picks: number; endsTurn: boolean }

/** Full server state: a GameView plus what no client may see. `hand` and `plans` stay empty here. */
export interface GameState extends GameView {
  config: GameConfig;
  hidden: Hidden;
}
/** Lists are indexed by seat. "When" is a round number, or ms in realtime modes. */
export interface Hidden {
  rng: number;
  nextId: number;
  hands: HandTile[][];
  planned: Plan[][];
  seatMoves: number[];                                 // coop: moves left this phase
  turnsTaken: number[];
  missed: number[];                                    // turns missed in a row
  trail: { piece: number; from: CellId }[][];          // the last moves of each seat, so that bots do not go in circles
  moveOrder: number[];                                 // piece ids, the one that moved last at the end
  attacks: { piece: number; since: number }[][];       // realtime: who has been attacking each king, and since when
  rescue: ({ due: number; until: number } | null)[];   // realtime: a mate due at `due` waits until `until` for a piece in the air
  immuneUntil: number[];                               // Taht: no check for a king that has just come back
  lastLaunch: number[];
  eliminations: number;
  outerRing: number;                                   // outermost ring still standing
  crackAt: number | null;                              // when the next ring cracks, once it has begun
  warned: boolean;                                     // `breaking` has been announced
  finalAt: number | null;                              // when the game ends on points
  hillAt: number | null; hillSeat: Seat | null;        // next hill second, current holder
  promoted: number[];                                  // pieces that started as pawns
  lost: Piece[];                                       // coop: may come back between waves
  waveRounds: number;
  queue: { type: PieceType; hp: number }[][];          // coop: groups of this wave still to come
}
