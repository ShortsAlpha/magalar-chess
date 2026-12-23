# Magalar Chess: design and contract

Online arcade chess for a small friend group: 2 to 6 players at one table, seven modes, live rooms.
This file is the single source of truth for game rules, the shared types, and the look. Code and comments are in English; everything the player reads is in Turkish.

## 1. Concept

The site is a Turkish coffeehouse (kıraathane) table at night. Friends sit around green felt under one warm lamp.

- **Okey tiles** are the UI material: player names are ivory okey tiles standing on a wooden rack (ıstaka); power-ups are okey tiles on your own rack.
- **Tea is time.** Each player has a slim-waisted tea glass (ince belli bardak). The tea level is the time left on your turn.
- **The loser pays for the tea.** Last place owes one tea, written in the **Veresiye Defteri** (the credit notebook), which is the group's leaderboard.
- The teaspoon clinking on glass is the "your turn" sound.

## 2. Stack and layout

TypeScript everywhere, one npm package, no monorepo tooling.

```
shared/    pure game engine, no DOM, no Cloudflare, no Date.now(), no Math.random()
worker/    Cloudflare Worker + Durable Objects (Lobby, Room)
client/    Vite app: Preact + @preact/signals for UI, three.js for the table
  src/scene/   three.js table, pieces, animations, effects
  src/ui/      screens and HUD
  src/net/     sockets, clock sync, stores
  src/audio/   synthesised sounds (WebAudio, no audio files)
tests/     vitest: engine, server
docs/      this file, README images
```

Hosting: Cloudflare Workers with static assets and SQLite-backed Durable Objects (must work on the free plan). Fonts are self-hosted (`@fontsource`), no third-party requests at runtime.

Scripts: `npm run dev` (client + worker locally, one command), `npm run build`, `npm run typecheck`, `npm test`, `npm run deploy`.

### Privacy

The repo is public. No real player names, group code or secrets in it. Configuration comes from the environment:

- `PLAYERS`: JSON array of 2 to 8 display names. The default in the repo is generic (`["Oyuncu 1", …, "Oyuncu 6"]`).
- `GROUP_CODE`: shared access code (secret).
- `SESSION_SECRET`: HMAC key (secret).

Local values live in `.dev.vars` (git-ignored); `.dev.vars.example` is committed.

## 3. Boards

**The board takes its shape from the number of players.** The owner's rule: three people do not play on a hexagon. There is no board option; `boardFor(mode, seatCount)` decides.

| Players | Board | Name | Built from |
|---|---|---|---|
| 2 | square 8×8 | Kare | square cells |
| 3 | triangle, three arms | Üçgen | arm board, N = 3 |
| 4 | the 14×14 cross | Artı | arm board, N = 4 |
| 5 | pentagon, five arms | Beşgen | arm board, N = 5 |
| 6 | hexagon | Altıgen | hex cells, one army per corner |

So every seat on a board is equivalent by rotation, and nobody sits next to an empty corner.

**Arm boards** (3, 4 and 5 players) are one construction, the four-player chess board generalised. Take a regular N-gon, one player per side. Cut it into N kites (centre, middle of a side, corner, middle of the next side), divide each kite into k×k four-sided cells by straight interpolation, and remove the c×c cells at each corner. The square is the same construction with N = 4, k = 4 and c = 0. A cell is `(sector, i, j)`: i and j count from the two sides that meet at that sector's corner.

- k = 7, c = 3, so 120 / 160 / 200 cells for N = 3 / 4 / 5. For N = 4 this is exactly the 14×14 cross.
- Every player has the normal chess army, 8+8 on the first two rows of the own arm.

**Movement on arm boards is ordinary chess**, following lines through the cells:

- Every cell has four edge neighbours. "Straight on" means leaving through the edge opposite the one you came in by, also across the seam between two sectors. "Diagonal" means passing through a corner to the cell opposite around that corner.
- Only the centre point is special, because N cells meet there instead of four. N = 4: ordinary. N = 3: a diagonal ends at the centre. N = 5: a diagonal through the centre splits, and the piece may continue on either of the two opposite lines.
- Knight: two steps straight and one to the side, or one straight and two to the side, along those neighbours; all distinct results count.
- Pawns move away from their own side, two cells from the start row, capture diagonally forward, and promote when they cross into the far half (the step after row k). So a pawn never has to choose a direction beyond the seam.

**Implementation:** precompute per board, for every cell, the rook rays, bishop rays, knight targets and king targets as plain lists of cells, and let all move generation, check detection and bots work on these tables. Square, cross, arm and hex boards then share one code path. Colouring: two shades alternate where possible; with N odd two equal shades meet at the seams, which may be drawn with a thin brass inlay.

**Square** (2 players): 8×8, the normal chess position; pawns promote on the last row. Meydan starts at 3 players, because with 2 it is ordinary chess and that lives in Klasik.

**Hexagon** (6 players): hex cells, one army per corner, three-colour shading. A corner of a hexagon opens at 120°, so the cells at distance d from the corner number 2d+1: 1, 3, 5, 7. That is exactly the army shape: `K` / `B Q B` / `R N P N R` / 7 pawns, 16 pieces from the corner inwards. Radius 9.

**Çaydanlık** uses the same shapes without cutting the corners: 147 / 196 / 245 cells for 3 / 4 / 5 players, a 14×14 square for 1 and 2, the hexagon for 6. The pot covers the centre: the centre cell on hex, the cells around the centre point elsewhere (`potCells`). The horde comes from the rim, the armies stand around the pot facing outward: 15 pieces each, on rings 2-4 (hexagon 2-6), with a few gaps so that the pieces behind the pawns can move.

**Start position guarantee:** in every board × army × player-count combination no piece can capture anything on the first move. If a layout above breaks this, rearrange inside the same shape until a test proves it, and note the change here.

*Changed from the first draft:* a hex bishop or queen leaps diagonally past the row in front of it, so it is only a safe start at least two rows behind the front. With the king amid the third row two bishops mated it in round 1 or 2 in most bot games, so it stands in the corner.

### Hex movement

- Rook: slides in the 6 edge directions. Bishop: slides in the 6 diagonal directions (vertex directions, distance-2 cells of the same shade). Queen: both. King: one step in all 12. Knight: the 12 cells at two edge steps plus one step turned 60°, i.e. the nearest cells not on any queen line. Knights jump.
- Pawn: forward is the edge direction from its corner to the centre. Moves 1 forward (2 from its start cell if both are empty); captures on the two edge neighbours at ±60° from forward.

### All boards

- Pawns promote to a queen automatically when they pass the middle of the board (arm boards: as soon as they leave the own half, on the cross that is the 8th rank; square: the last row; hex: one row past the centre row along their forward axis).
- Castling as in section 12, no en passant.

### Check and mate

**A king is never captured.** This is the owner's explicit rule: a game must not end because someone took a king. No move, tile, flight or clash may target or remove a king; a seat goes out by **mate**, as in ordinary chess and chess.com's four-player chess.

- A king is **in check** while a piece of a living enemy team attacks its cell. Stone pieces, frozen pieces and pieces in the air give no check. Realtime cooldown does not stop a piece from giving check.
- `check` is announced the moment it arises, with the attacking pieces.
- **Turn tempo.** You may not make a move that leaves your own king in check, so when you are in check you must get out: move the king, capture the attacker or block. Mate is judged at the start of your own turn: in check and nothing you can do gets you out of it. Until then others may still save you by accident. Not in check but no legal move (stalemate) = the turn passes. If your time runs out while in check, the engine plays a legal escape for you; it never passes and leaves you there.
- **Secret tempo.** Plans are judged on the current board: every plan you add must leave your king out of check, so in check your first plan must be the escape. No escape at the start of planning = mate. If you are in check and send no plan in time, the engine plans an escape for you.
- **Realtime.** You cannot be asked to move, so check runs a clock: when your king comes under attack you have **8 seconds**. Still attacked when they are over = mate. Every attacker has its own 8 seconds and the oldest one still attacking decides, so getting rid of it gives you the time left for the next. A move launched before the deadline counts: if one of your pieces is still in the air, mate is judged when it lands. Leaving check resets the clock. A king in check may move even while cooling down. A king cannot launch to an attacked cell or to one an enemy is flying to.
- Two pieces attacking at once can both be answered by one piece only where their lines meet, which happens at the centre of the pentagon.
- A piece that would land on a king (it moved there meanwhile) bounces back to its origin, or the nearest free cell. Two kings landing on one cell both bounce.
- On mate the king topples and leaves the board, the seat is eliminated and gets a `mate` event before `eliminate`; the seat whose piece gives check gets the K points (several: the one that moved last).
- Two bare kings, or only kings left on the board: the game ends on points at once.
- Falling is not capture: a king on a cell that collapses is lost with it. That is what Çöküş and sudden death are about, and it is announced rounds ahead.

## 4. Common rules

- When a seat is eliminated its remaining pieces turn to **stone** (owner −1): grey, immobile, they block, and can be captured for 0 points.
- Points: P 1, N 3, B 3, R 5, Q 9, mate 10. Points only break ties and feed the stats, unless the mode says otherwise.
- Placement: later elimination is better, then points.
- **Teams** (`ffa`, `2v2`, `3v3`, `2v2v2`): teammates cannot capture each other and share placement; a team is out when all its kings are gone. Teammates sit alternately around the table.
- **Bots** can fill any seat. A seat whose human misses 2 turns in a row, or is disconnected for 30 s, is played by a bot (`auto: true`) until that human acts again. How fast bots play is in section 11.
- **Sudden death** (all modes except Çöküş, Taht and Çaydanlık) is the end game, not a round counter. The board starts to collapse ring by ring (see Çöküş) once the game is late: only two sides are left of more, or less than a third of all starting men, but not before round 42 / 39 / 29 / 21 / 18 for 2 / 3 / 4 / 5 / 6 seats (Istaka, whose turns take longer: 32 / 33 / 20 / 16 / 14; Gizli Hamle: 58; Şimşek: 10 min). In any case it starts at round 64 / 60 / 44 / 32 / 28 (Istaka 48 / 46 / 30 / 24 / 21, Gizli Hamle 90, Şimşek 16 min), so every game ends. A ring falls every 2 rounds (Şimşek 12 s; Istaka with 4 or more every round, so that it comes late and is then dramatic). The rings ≤ 1 never fall; 8 rounds (or 60 s) after only they remain the game ends on points.
- **The announcement:** one round (Şimşek 15 s) before the first crack, also in Çöküş, everyone gets the event `breaking`: "Tahta çatlamaya başlıyor". Until then `rim` in the view says how far away it is: `late` ("geç oyunda"), or `set` with the round or time.

## 5. Modes

| id | Name | Tempo | Army | Seats | One-line rule (shown in the UI) |
|---|---|---|---|---|---|
| `meydan` | Meydan | turn | full | 3-6 | Sırayla oyna, son kalan şah kazanır. |
| `simsek` | Şimşek | realtime | full | 2-6 | Sıra yok. Her taş oynadıktan sonra soğur. |
| `cokus` | Çöküş | turn | full | 2-6 | Tahta kenardan dökülüyor. Ortaya kaç. |
| `istaka` | Istaka | turn | full | 2-6 | Istakandaki güç taşlarını hamlenden önce oyna. |
| `gizli` | Gizli Hamle | secret | full | 2-6 | Herkes gizlice seçer, hamleler aynı anda açılır. |
| `taht` | Taht | realtime | full | 2-6 | Ortayı tut, puanı topla. Yenen taş geri gelir. |
| `caydanlik` | Çaydanlık | coop | guard | 1-6 | Hep birlikte çaydanlığı dalgalara karşı koruyun. |

The board follows from the number of players (section 3). Meydan needs at least 3. Zar, Esir and Barut are in section 13.

**Turn tempo.** Clockwise. `turnMs` 20 / 30 / 60 s, default 30. Timeout = pass, unless in check (see Check and mate). A seat with no legal move passes automatically. A round = every living seat had a turn.

**Şimşek.** Any time, any piece. A move launches the piece: it leaves its cell at once, is in the air for 650 ms and cannot be captured, then lands and captures whatever enemy is there at that moment (so the target can dodge). Path is checked at launch only. A seat cannot target a cell already targeted by its own team's flying piece. Two enemies landing on one cell: the later landing captures the earlier. After landing the piece cools down for 5 s. 300 ms minimum between launches of one seat.

**Çöküş.** The outermost ring cracks (warning) at the start of round 8 and falls at the start of round 14, so that kings can get out from behind their men; after that the next ring cracks as soon as one falls and falls 4 rounds later (10 with 2 seats, whose board has only four rings; 3 with 6). Everything on a falling cell is lost, kings included. No points for falls.

**Istaka.** Start with 1 tile, draw 1 at the start of every second own turn, hold at most 4. At most one tile per turn, before the move. Opponents see how many tiles you hold, not which.

| Tile id | Name | Picks | Effect | Ends turn |
|---|---|---|---|---|
| `buz` | Buz | enemy piece, not king | cannot move for its owner's next 2 turns | no |
| `bomba` | Bomba | empty cell within 3 steps of an own piece | ticking bomb, explodes at the start of your next turn: destroys the cell's and neighbours' pieces, everyone's; kings survive | no |
| `isinlan` | Işınlan | own piece, then empty cell within 4 steps | teleport | yes |
| `kalkan` | Kalkan | own piece, not king | absorbs one capture: the attacker bounces back to its origin | no |
| `cift` | Çift Hamle | none | two moves this turn with different pieces; your king must be safe after each | no |
| `takas` | Takas | two own pieces | swap places | no |
| `ajan` | Ajan | enemy pawn next to an own piece | becomes yours | yes |
| `terfi` | Terfi | own pawn | becomes a random N, B or R | no |
| `cukur` | Çukur | empty cell | the cell falls out of the board for good | no |
| `asir` | Taş Aşır | none | steals a random tile from the opponent with the most tiles | no |

A tile may be played while in check. A turn-ending tile must leave your king safe; any other tile must leave you at least one legal move. It is only mate if no tile in hand helps either. `takas` may include the king if it ends up safe; `cukur` cannot open under a piece.

**Gizli Hamle.** Each round has a 30 s planning phase. It ends when every human is ready; bots that have not chosen by then choose at once. Each seat plans up to 2 moves with different pieces and different targets, legal on the current board. Then all planned pieces lift off together and land together: two or more pieces landing on one cell **clash** and all of them are destroyed except a king, which keeps the cell (whatever stood on the cell survives); a single piece captures the enemy that stayed there; if the target left, it just moves in. Paths crossing do not matter. Plans are secret until the reveal; others only see "hazır".

**Taht.** Şimşek movement rules, no elimination. The hill is the cells with ring ≤ 1 (hexagon ≤ 2). Every second the side with strictly the most pieces on the hill gets 1 point; a mate gives 5, and the mated king returns to its home cell with 3 seconds of immunity from check. Captured pieces respawn after 10 s on their home cell, or the nearest free cell to it. First to 240 points, or most after 15 minutes.

**Çaydanlık.** The teapot stands in the centre with 10 HP. Each player has the full army without the king, pawns outermost and facing outward. Each round: a 45 s player phase where everyone acts at the same time in any order, 2 moves per seat, ending early when all are done or press "Hazır" (also when no enemy is left); then the horde phase. Horde pieces (owner −2) spawn on the rim and head for the pot; a horde piece that reaches a cell next to the pot hits it next phase and shatters (pawn 1, N/B 2, R 3, Q 4 damage). Horde pawns step one cell in any edge direction towards the pot and capture where they step; the others move like their type, preferring pot distance, then captures. 8 waves, scaled by player count and arriving in two groups each, bosses in waves 4 and 8 (a queen that takes 3 hits). Between waves each seat gets back 2 lost pieces. Player pawns promote on the rim. Win: survive wave 8. If the pot breaks, **everyone** owes a tea.

Numbers here are starting values; keep them in one `shared/tuning.ts` so they are easy to change.

## 6. Engine contract (`shared/`)

The engine is a pure, deterministic state machine. State is plain JSON. Randomness comes from a seeded PRNG stored in the state. Time is always passed in as `now` (server ms).

```ts
// shared/types.ts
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
  sector: number; a: number; b: number;          // arm boards and square: sector, distances from its two sides; hex: 0, axial q, r
  shade: 0 | 1 | 2;                              // cross uses 0 and 1
  ring: number;                                  // 0 = centre
}
export interface BoardShape { kind: BoardKind; size: number; cut: number }   // size: k or hex radius; cut: c
export interface Board extends BoardShape { cells: Cell[] }

export interface SeatInfo {
  seat: Seat; name: string; playerId: string | null;   // null = bot
  bot: boolean; auto: boolean; team: number;
  alive: boolean; eliminatedAt: number | null;         // order counter
  score: number; tileCount: number; ready: boolean;
  angle: number;                                       // radians, where this seat sits around the table
  deadline: number | null;                             // server ms; what the tea glass shows
}
export interface Piece {
  id: number; type: PieceType; owner: Owner;
  cell: CellId | null;                                 // null while flying or waiting to respawn
  home: CellId; moved: boolean; forward: number;       // forward: direction index
  hp: number;                                          // 1 except bosses
  shield: boolean; frozen: number;                     // owner turns left
  readyAt: number;                                     // realtime cooldown end, 0 = ready
  flight: { from: CellId; to: CellId; startAt: number; arriveAt: number } | null;
  respawnAt: number | null;
}
export interface HandTile { uid: number; tile: TileId }
export interface Bomb { id: number; cell: CellId; seat: Seat; turnsLeft: number }
export interface Plan { piece: number; to: CellId }

export interface GameConfig {
  mode: ModeId; board: BoardKind; teams: TeamMode; turnMs: number; seed: number;
  seats: { seat: Seat; name: string; playerId: string | null; bot: boolean; team: number }[];
}
/** What a client gets: the state minus other people's secrets. */
export interface GameView {
  config: Omit<GameConfig, 'seed'>;
  board: Board;
  holes: CellId[];                                     // fallen cells
  cracked: CellId[]; crackFallsAt: number | null;      // round number (turn/secret) or ms (realtime)
  hill: CellId[];
  seats: SeatInfo[]; pieces: Piece[]; bombs: Bomb[];
  phase: 'play' | 'plan' | 'players' | 'horde' | 'over';
  round: number; turn: Seat | null; deadline: number | null; movesLeft: number;
  tileUsed: boolean;
  movedThisTurn: number[];                             // Çift Hamle: may not move again
  hand: HandTile[];                                    // own tiles only
  plans: Plan[];                                       // own plans only
  dice?: [PieceType, PieceType] | null;                // Zar: rolled by the seat to move; null in check and in the other modes
  racks?: { type: PieceType; from: Seat }[][];         // Esir: the prisoners of every seat; [] in the other modes
  recent: RecentMove[];                                // the last 12 moves of the players: { n, seat, piece, type, from, to, took, round, castle? }
  rim: { state: 'late' | 'set' | 'breaking'; at: number | null } | null;  // when the board begins to break up; null in Taht and Çaydanlık
  wave: number; waves: number; potHp: number; potMaxHp: number;
  startedAt: number; endsAt: number | null;
  result: GameResult | null;
}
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
  | { type: 'drop'; piece: PieceType; to: CellId }     // Esir
  | { type: 'ready' }                                  // secret and coop
  | { type: 'resign' };

export type GameEvent =
  | { e: 'turn'; seat: Seat; deadline: number }
  | { e: 'round'; n: number }
  | { e: 'phase'; phase: GameView['phase']; deadline: number | null }
  | { e: 'pass'; seat: Seat; why: 'timeout' | 'stuck' }
  | { e: 'move'; piece: number; from: CellId; to: CellId; how: 'slide' | 'hop' }
  | { e: 'launch'; piece: number; from: CellId; to: CellId; startAt: number; arriveAt: number }
  | { e: 'land'; piece: number; cell: CellId }
  | { e: 'capture'; piece: number; by: number | null; seat: Seat | null; cell: CellId; points: number }
  | { e: 'hit'; piece: number; by: number | null; hp: number }
  | { e: 'bounce'; piece: number; at: CellId; back: CellId }
  | { e: 'clash'; cell: CellId; pieces: number[] }
  | { e: 'reveal'; plans: { seat: Seat; piece: number; from: CellId; to: CellId }[] }
  | { e: 'promote'; piece: number; to: PieceType }
  | { e: 'check'; seat: Seat; by: number[]; until: number | null }   // until: realtime only, server ms
  | { e: 'mate'; seat: Seat; king: number; by: Seat | null }        // the king topples in place; `eliminate` follows (Taht: `spawn` instead)
  | { e: 'eliminate'; seat: Seat; by: Seat | null; why?: 'alone' }   // alone: Barut, only the king was left
  | { e: 'dice'; seat: Seat; faces: [PieceType, PieceType] }        // Zar, right after `turn`
  | { e: 'prisoner'; seat: Seat; type: PieceType; from: Seat }      // Esir, after `capture`: goes to the rack of `seat`
  | { e: 'drop'; seat: Seat; piece: number; type: PieceType; cell: CellId }   // Esir
  | { e: 'petrify'; pieces: number[] }
  | { e: 'breaking'; at: number }                      // a round (15 s) before the first crack
  | { e: 'crack'; cells: CellId[] }
  | { e: 'castle'; seat; king; from; to; rook; rookFrom; rookTo; startAt; arriveAt }  // times only in realtime, then two `land` follow; in Gizli Hamle part of `reveal`
  | { e: 'collapse'; cells: CellId[]; pieces: number[] }
  | { e: 'draw'; seat: Seat }
  | { e: 'tile'; seat: Seat; tile: TileId; cells: CellId[] }
  | { e: 'freeze'; piece: number } | { e: 'thaw'; piece: number }
  | { e: 'shield'; piece: number; on: boolean }
  | { e: 'teleport'; piece: number; from: CellId; to: CellId }
  | { e: 'swap'; a: number; b: number }
  | { e: 'convert'; piece: number; to: Seat }
  | { e: 'bomb'; bomb: Bomb }
  | { e: 'explode'; cell: CellId; cells: CellId[]; pieces: number[] }   // a bomb, or in Barut a capture: the captured piece has its own `capture`
  | { e: 'spawn'; pieces: number[] }                   // horde, respawns, returned pieces
  | { e: 'wave'; n: number }
  | { e: 'pot'; hp: number; by: number }
  | { e: 'hill'; seat: Seat | null; points: number }
  | { e: 'auto'; seat: Seat; on: boolean }
  | { e: 'end'; result: GameResult };
```

Functions exported from `shared/index.ts`:

```ts
createGame(config: GameConfig, now: number): GameState;
applyAction(s: GameState, seat: Seat, action: Action, now: number):
  { ok: true; events: GameEvent[] } | { ok: false; error: string };          // mutates s only when ok; error is Turkish, shown to the player
tick(s: GameState, now: number): GameEvent[];                                 // timeouts, landings, collapse, reveal, horde, scoring
nextWakeAt(s: GameState): number | null;                                      // when tick must run next
setAuto(s: GameState, seat: Seat, on: boolean): GameEvent[];                  // the server calls it with false when that human acts again
shiftClock(s: GameState, ms: number): void;                                   // after a pause or a restart
viewFor(s: GameState, seat: Seat | null): GameView;                           // redacted; null = spectator
botAction(s: GameState, seat: Seat, now: number): { action: Action; delayMs: number } | null;
class Pacer { next(s, now, pace); take(s, now, pace); saw(events, now); reset() }  // when bots act, see section 11

// usable on a GameView too, so the client can show legal moves without asking the server
legalMoves(v: GameView | GameState, pieceId: number, now: number): CellId[];
tileTargets(v: GameView | GameState, seat: Seat, tile: TileId, picks: CellId[]): CellId[];  // legal cells for the next pick; [] when none is needed
tilePickCount(tile: TileId): number;
attackersOf(v: GameView | GameState, cell: CellId, seat: Seat): number[];     // enemy pieces attacking a cell
cellToWorld(board: Board, cell: CellId): { x: number; z: number };            // 1 unit = one cell pitch, centre at 0,0
cellPolygon(board: Board, cell: CellId): { x: number; z: number }[];              // corners in order, same units; the scene builds the cell bodies from this
boardOutline(board: Board): { x: number; z: number }[];                       // rim of the whole board, for the frame
boardFor(mode: ModeId, seatCount: number): BoardShape;
boardOf(shape: BoardShape): Board;
seatSides(kind: BoardKind, seatCount: number): number[];                      // dirAngle(kind, side) is where a seat sits, also before the game
whyNot(v, pieceId, to, now): 'pinned' | 'inCheck' | 'kingAttacked' | 'dice' | null;    // texts in MOVE_PROBLEMS
dropCells(v, seat, type): CellId[];  heldTypes(v, seat): PieceType[];         // Esir: where a prisoner may go now; the types on a rack
ownHalf(board, seatCount, seat): CellId[];                                    // Esir: the cells nearer to that side than to any other
blastOf(v, pieceId, to): { cells: CellId[]; pieces: number[] } | null;        // Barut: what this capture would blow up
UNFINISHED: ModeId[];                                                         // modes the lobby hides and the server refuses
humansOut(v): boolean;                                                        // only bots are still in it, see 'finish'
finishNow(s, now): GameEvent[];
MODES: Record<ModeId, ModeInfo>;                                              // name, tagline, how-to lines, tempo, seats, teams
```

Horde moves arrive as ordinary `move` / `capture` / `pot` events in one batch.

## 7. Server contract (`worker/`)

HTTP:

- `POST /api/login` `{ code }` → `{ players: { id, name, taken: boolean }[] }`; `POST /api/login` `{ code, playerId }` → sets the session cookie (HttpOnly, Secure, SameSite=Lax, HMAC-signed, 30 days). Names are never revealed without the right code. Wrong codes are rate-limited per IP; comparison is constant time.
- `GET /api/me` → `{ me, invite }`, `POST /api/logout`.
- **Invite links:** `invite` is a signed token (HMAC with the session key, 7 days, void when `GROUP_CODE` changes). `POST /api/login` takes `{ invite }` wherever it takes `{ code }`; old or invalid invites do not count as wrong codes. The code itself is never sent to a client.
- `GET /api/ws/lobby`, `GET /api/ws/room/:code`: WebSocket upgrade, session and same-origin required.

Lobby socket: server sends `{ t: 'lobby', me, players: { id, name, online, room }[], rooms: RoomSummary[], ledger: LedgerRow[], coopBest }` on every change. Client sends `{ t: 'create', mode }` → `{ t: 'created', code }`.

**Inviting someone who is online:** `{ t: 'invite', playerId, path }` with `path` `/masa/KODU`, from someone who is at that table; the friend's open lobby sockets get `{ t: 'invite', from: { id, name }, path, mode }`. Once per sender and target every 10 s; refusals come back as `{ t: 'error', error }`. The lobby socket works alongside a room socket, so a client that keeps it open in a waiting room hears who comes online there and can send and receive invites.

Room socket, client → server:

```ts
type ClientMsg =
  | { t: 'sit'; seat: number } | { t: 'stand' }
  | { t: 'bot'; seat: number; on: boolean } | { t: 'team'; seat: number; team: number }      // host
  | { t: 'config'; patch: Partial<Omit<RoomConfig, 'board'>> } | { t: 'start' } | { t: 'again' }   // host
  | { t: 'finish' }                                                                           // any seated human, once humansOut()
  | { t: 'act'; id: number; action: Action }
  | { t: 'emote'; id: EmoteId }
  | { t: 'ping'; c: number };
type ServerMsg =
  | { t: 'room'; room: RoomView }
  | { t: 'game'; seq: number; now: number; events: GameEvent[]; view: WireView; full: boolean } // full: no animation, just show
  | { t: 'reject'; id: number; error: string }
  | { t: 'emote'; playerId: string; id: EmoteId }
  | { t: 'pong'; c: number; now: number }
  | { t: 'error'; error: string };
interface RoomConfig { mode: ModeId; board: BoardKind; teams: TeamMode; turnMs: number; seatCount: number; botPace: 'sakin' | 'normal' | 'hizli' }
interface RoomView {
  code: string; hostId: string; config: RoomConfig; status: 'waiting' | 'playing' | 'over';
  seats: { seat: number; playerId: string | null; name: string | null; bot: boolean; team: number; online: boolean }[];
  spectators: { playerId: string; name: string }[];
}
type EmoteId = 'cay' | 'eyvah' | 'helal' | 'hadi' | 'kahkaha' | 'nazar';
interface LedgerRow { playerId: string; name: string; games: number; wins: number; teas: number }
interface RoomSummary { code: string; mode: ModeId; status: RoomView['status']; hostName: string; seated: string[]; seatCount: number }
```

Behaviour:

- The room is authoritative: it runs the engine, schedules `nextWakeAt` and bot delays, sends every client its own `viewFor`.
- A player who reloads or loses the connection gets the full state back on reconnect. A room survives Durable Object eviction or a redeploy mid-game (snapshot in storage). A game saved by an older version goes on, on the board it was started on, if `worker/saved.ts` knows how to read it; otherwise the table goes back to waiting. Snapshots are throttled in realtime modes to stay inside the free plan's write limits.
- The board follows from mode and seat count; a `board` in a patch is ignored. A seat count below the mode's minimum is refused with a reason.
- The host is the creator; if they are away for 10 s during a game or 3 min before one, the longest-present human takes over. Before a game a seat is freed after 3 min as well.
- Realtime games: a person counts as away after 15 s without a message (clients ping every 5 s), and a bot also takes over after 45 s without a move. A single action brings the human back.
- Once no human is alive (in teams: on a living team) any seated human may send `finish`; the game ends on points at once. Empty rooms disappear after 10 minutes.
- One player can have several tabs open; the same seat follows them.
- When a game ends, the room reports the result to the lobby once (idempotent by game id). Games with fewer than 2 humans do not count, except the Çaydanlık record.
- While nobody is connected the game is paused; it continues when someone returns.
- Malformed, oversized or too frequent messages are rejected without crashing the room.

## 8. Scene contract (`client/src/scene/`)

```ts
export interface TableScene {
  mount(el: HTMLElement): void;
  dispose(): void;
  idle(): void;                                                    // attract scene behind login and lobby
  load(view: GameView, mySeat: Seat | null): void;                 // build board and pieces at once, no animation
  play(events: GameEvent[], view: GameView): void;                 // queue animations; always ends exactly at `view`
  select(sel: Selection | null): void;
  setServerOffset(ms: number): void;                               // serverNow = Date.now() + offset
  setCamera(mode: 'seat' | 'top'): void;
  onTap(cb: (cell: CellId | null) => void): void;                  // tap on a cell or the piece on it
  onHover(cb: (cell: CellId | null) => void): void;
  onBeat(cb: (beat: Beat) => void): void;                          // fires at the visual moment of an event, so sound matches
  toScreen(cell: CellId): { x: number; y: number };
  setReducedMotion(on: boolean): void;
}
export interface Selection { piece: CellId | null; moves: CellId[]; captures: CellId[]; picks: CellId[]; plans: { from: CellId; to: CellId }[] }
export interface Beat { e: GameEvent['e']; cell?: CellId; strength: number }
export function createScene(): TableScene;
```

If events arrive faster than they can be shown, the scene speeds up and never lags more than about a second behind; in realtime modes animations use the real `startAt` / `arriveAt`.

## 9. Look

**Palette**

| Token | Hex | Use |
|---|---|---|
| `--cuha` | `#0E4B3A` | felt, page background |
| `--cuha-koyu` | `#07281F` | room darkness, vignette |
| `--fildisi` | `#F3E9D2` | okey tile, light cells |
| `--ceviz` | `#5B3420` | rack, table rim, dark cells (lighter walnut) |
| `--dem` | `#B3401C` | brewed tea: time, primary action |
| `--pirinc` | `#D9A441` | brass: teapot, focus ring, selection |

**Seat colours**, in order: kırmızı `#D62839`, mavi `#2563EB`, sarı `#F5B700`, siyah `#23262D`, pembe `#F472B6`, turkuaz `#14B8A6`. Each seat also has a symbol (▲ ● ■ ◆ ★ ✚) shown on the piece base, name tile and player chip, so colour is never the only cue.

**Type:** Alfa Slab One for names, titles and tile numerals (the painted coffeehouse sign and the okey digit); Albert Sans for everything else. Both must render ğ ş ı İ ç ö ü.

**Table:** three.js, one warm key light from above with soft shadows and a dark room around it. The board is a slab of inlaid ivory and walnut cells with a brass edge. Pieces are lathe-turned lacquered wood in the seat colour, with clear silhouettes; the knight is a carved profile. Each seat has a tea glass on the felt at its side whose level follows `deadline`. Steam rises from it. The camera sits behind your seat, tilted; `top` is a straight-down view with flat piece icons for reading the position.

**Motion.** Money goes where it matters: a piece hop with squash on landing, a capture that shatters the piece into lacquer chips, tiles that crack, shake and drop into the dark, a bomb whose fuse visibly burns down, the simultaneous reveal in Gizli Hamle in slow motion, the king's fall with a camera push. Everything else stays quiet. `prefers-reduced-motion` turns off camera moves, shake and particles.

**Screens**

1. **Giriş:** the lamp-lit table behind; a code field; then six name tiles standing on a rack, pick yours. Taken-and-online names are face down.
2. **Masalar (lobby):** the rack with everyone's tile (upright = online, lying flat = offline), open tables, "Masa kur" with the seven modes, and the Veresiye Defteri as a ruled notebook page with tally marks for teas owed.
3. **Masa (room, `/masa/KODU`):** seats around the table, mode, board, teams, turn time, bots, "Linki kopyala", "Başla". Each mode explains itself in at most three short lines.
4. **Oyun:** the board owns the screen. Player chips with tea glasses, points and state; the current turn is unmistakable; your rack at the bottom in Istaka; "Hazır" in Gizli Hamle and Çaydanlık; emotes; top view, sound and leave buttons.
5. **Sonuç:** podium, then "Çaylar … 'dan!" with the right Turkish suffix, a tray of tea sliding to that player, "Bir el daha" and "Masalara dön".

**Quality floor:** works on a phone in portrait with touch (board and own controls reachable without scrolling), keyboard focus visible, text contrast AA, 60 fps on a normal laptop and usable on a mid-range phone, no layout shift when names are long.

**Copy:** Turkish, informal "sen", short. Buttons say what happens. Errors say what to do next.

## 10. Drinks

Everyone at the table has a drink, and drinking it is part of being there. It never affects the game.

- **Choice:** `cay` (tea in the slim glass, the default) or `kahve` (Turkish coffee in a small patterned porcelain cup with foam, on its saucer, with a glass of water and a piece of lokum). Chosen in the waiting room and changeable during the game; remembered on the device; everyone sees what everyone drinks.
- **Sip:** tapping your own drink, on the table or in the bar at the bottom, takes a sip: the glass or cup lifts from its saucer towards its owner, tilts, pauses for a moment, and is set down again with a soft clink. Others see and faintly hear it. Works at any time, also while waiting, watching or after elimination. At most one sip every 3 seconds. It must never cover the board, block a tap or delay a move. Bots take one now and then.
- **Time stays readable.** The level still shows the time left on the turn, in both drinks. For coffee the level sinks until the grounds show; the number in the bar is the same as for tea. A sip does not change the level. When a turn ends the drink is full again.
- **Fal:** when the game is over, everyone who drank coffee turns the cup upside down onto the saucer, and on the result screen gets a fortune: one or two sentences in the voice of a coffeehouse fortune teller, about their chess ("Fincanda bir at görüyorum; L çizip geliyor, ama arkası açık."). Everyone at the table sees the same fortunes. At least 40 texts, varied by how the game went for that player (won, last, mated early, survived long), never mean. The texts talk about the game only.
- **Wire:** `RoomView.gameId`; `RoomView.seats[].drink: 'cay' | 'kahve'`; client `{ t: 'drink', kind }` and `{ t: 'sip' }`; server `{ t: 'sip', seat }`. The fortune index comes from the game id and seat, so all clients pick the same text without another message.
- **Scene:** `setDrinks(d: Record<Seat, 'cay' | 'kahve'>)`, `sip(seat)`, `turnCups(seats)`, and `onDrinkTap(cb)` for a tap on your own drink.
- The tea debt in the Veresiye Defteri stays tea.

## 11. After the first evening (owner's feedback, 2026-12-22)

These points come from real play and override earlier sections where they differ.

### Full armies everywhere

Every arcade mode uses the same army as ordinary chess: king, queen, 2 rooks, 2 bishops, 2 knights and 8 pawns, 16 pieces. The `compact` army is gone. Boards grow accordingly (arm boards k = 7, c = 3; 8×8 for two; hexagon radius 9). On the hexagon the army has 16 pieces with the same counts, also if its shape needs one more pawn place found. Çaydanlık has no kings: 15 pieces per player, which fit around the pot at every player count, with the horde scaled to match. Collapse, sudden death, hill and wave numbers are tuned again for the larger boards.

### The table moves at the pace of its people

Bots must never make a human feel rushed or lose the thread.

- **Turn modes:** a bot takes 2.5 to 6 seconds, longer for captures, checks and difficult positions, and never starts before the previous move has been shown completely. Two bots in a row are clearly two separate moves.
- **Realtime modes:** a bot launches a piece about every 4 to 8 seconds, never several at once, and starts slowly in the first 15 seconds.
- **Gizli Hamle:** planning takes 30 seconds, ends when every human is ready, and is never shortened by bots.
- **Çaydanlık:** the player phase takes 45 seconds and ends when every human has used their moves or pressed "Hazır". Bots move last: they wait until all humans are done, or until 10 seconds are left, then move one after the other with a pause of about 1.5 seconds. They leave a target alone that a human has just aimed at.
- **Setting:** "Bot hızı: Sakin / Normal / Hızlı" in the waiting room, default Sakin (the values above); Normal is about 1.7 times and Hızlı about 3 times as fast.
- Turn time choices are 20, 30 and 60 seconds, default 30.

### Nobody misses their turn

- **Sound:** a clear two-note chime of a spoon on glass, louder than all other sounds, only for "it is your turn". A soft reminder when half the time has passed without a move, ticking in the last 5 seconds.
- **Picture:** a large "Sıra sende" tile drops into view near the board for about a second and a half, the edge of the screen glows in the seat colour as long as it is your turn, your movable pieces lift for a moment, and the bar at the bottom changes colour completely. It does not block a tap.
- **Away from the tab:** the page title and icon change ("● Sıra sende"), phones vibrate, and after a one-time question a system notification appears when the tab is hidden.
- **Next up:** "Sıradaki sensin" when the player before you is thinking.
- **What did I miss?** When your turn starts, the last move of every opponent since your own last move is shown as a fading arrow in their colour, with captures marked, and a short list of the last moves stays available at the side ("Kalfa: atıyla filini yedi").
- The same rules apply to phases: start of planning in Gizli Hamle, start of the player phase in Çaydanlık. In Klasik the chime, the title and the vibration work the same way.

## 12. Livelier table (owner's wishes, 2026-12-22)

### Castling in the arcade

With full armies the boards with a straight back rank (square, triangle, cross, pentagon) have castling as in ordinary chess, short and long: king and that rook have not moved, nothing stands between them, the king is not in check and neither crosses nor reaches an attacked cell. The king goes two cells towards the rook, the rook to the cell the king crossed. It is one move everywhere: one turn, one plan in Gizli Hamle, one launch in the realtime modes (both pieces fly together and both cool down). A returned rook or king in Taht may not castle. The hexagon has no back rank, so there is no castling with six players, and Çaydanlık has no kings.

Both ways of doing it work everywhere, also in Klasik: king to the castling cell, or king onto the own rook. The castling cell carries its own small sign so that people discover it.

### Chat at the table

- **Where:** every arcade table and every Klasik game against a friend, in the waiting room, during the game and on the result screen. Everyone at the table can write, spectators and eliminated players too.
- **Fresh for every game:** when a new game starts, the chat is empty. The waiting room's chat stays until the start. Nothing is kept after the table is gone, nothing goes into the archive.
- **Klasik:** while a game runs, what spectators write is shown to spectators only, so nobody gets help; after the game everyone sees everything.
- **Teams:** in team games a switch "Herkes / Takım".
- **Limits:** 200 characters, plain text, links are not clickable, at most 5 messages in 10 seconds. A message counts for the person, never for the game. Each person can be muted on one's own device. No word filter: this is a private group.
- **Look:** a new message appears for a few seconds as a speech bubble at the writer's name tile, in their seat colour. On a laptop the chat is a slim slip of paper at the side; on a phone a button with a counter that opens it from below. It never covers the board during my turn without being asked, and typing never triggers a game key. Enter opens and sends, Escape closes.
- **Quick lines** for people who are busy: "Çayın soğudu", "Acele etme", "Bunu unutmam", "Güzel hamle", "Beni kovalama", "Barışalım mı?", and a few more.
- **The regulars talk too:** now and then a bot drops a line in character when something happens ("Kalfa: Vezirini aldım, çayı ben ısmarlarım."). At most one bot line a minute, never during someone's countdown, and they can be muted together.

### More to drink

Next to tea and Turkish coffee: oralet (orange, steaming), ayran with foam, gazoz with bubbles, salep with cinnamon (winter), limonata, and su. Also kivi and muz, the hot instant drinks of the coffeehouse: served like oralet in the slim tea glass with a spoon, kivi clear green, muz cloudy yellow, both steaming. Each has its own glass and its own sound, and the level shows the time like the tea does. A coffee fortune stays special to coffee.

- **Ismarla:** order a drink for someone at the table. A small tray slides to them, the glass appears at their place, and everyone reads "Deniz, Ege'ye ayran ısmarladı". They can drink it or keep their own.
- **Tokuştur:** two people who sip within two seconds of each other clink glasses.
- **Simit:** a plate beside the glass, one bite per sip until it is gone.
- **Hesap:** on the result screen a small bill: who drank what and who ordered for whom, tonight at this table. It is a joke, the tea debt in the notebook is not touched.

### On the wire

The shapes are in `shared/social.ts`; the classic room speaks only `chat`. The server keeps the last 50 lines, sends them after connecting, and writes talk to storage at most every 5 s. Orders, simit, sips and the bill are saved only together with the room. A glass on the bill is six sips. A bot takes what it is offered after a moment. The bots' lines are in `shared/banter.ts`; who speaks when is decided in `worker/talkers.ts`.

### More gestures

The six reactions stay. New ones are thrown across the table from my place to someone else's and land there for everyone to see, in 3D and on the light table: slipper (terlik), rose, tomato, sugar cube, evil eye bead, paper plane. And three for the whole table: slam an okey tile on the table, applause, take off the hat. One gesture every 4 seconds per person, at most two in the air at once per target, and everyone can switch them off. They never hide a piece for longer than a second, never block a tap, and in a game the target's own turn is left alone during the last 5 seconds.

## 13. Three more modes

The owner asked for a few more. All three are turn modes with full armies, 2 to 6 seats, teams, bots, castling, the late break-up and all other common rules; each changes one thing only, which can be said in one sentence.

| id | Name | One-line rule (shown in the UI) |
|---|---|---|
| `zar` | Zar | Zarda hangi taş gelirse onu oynarsın. Çift gelirse iki hamle. |
| `esir` | Esir | Yediğin taş ıstakana gelir, sonra senin taşın olarak masaya iner. |
| `barut` | Barut | Her yemede patlama olur, yanındakiler de gider. |

**Zar.** A die has six faces and chess has six pieces, so each face is a piece. At the start of a turn two dice roll across the table from the player's place. The player moves one piece of either type; a double gives two moves with that type (the same piece or two different ones). The dice are fair among the types the player still has, but at least one of them must have a legal move; if not, they are rolled again before anyone sees them. **In check the dice do not count:** every legal escape is allowed, and mate is judged as usual. Castling counts as a king's move. The dice are drawn by the server from the seeded generator, known to everybody at once, and part of the view (`dice`). Event `dice { seat, faces }`. The regulars comment on doubles as at backgammon.

**Esir.** A captured piece goes to the captor's rack and becomes theirs (a promoted queen comes back as a pawn, stone is not taken prisoner, at most eight on a rack). Instead of moving, a player may put one of them on an empty cell of their own half: the cells that are nearer to their own side than to any other side, ties excluded, marked when a rack piece is picked. A pawn not on the back row. A piece may be placed to block a check; it may not give check at the moment it lands. Racks are open to everybody. Who mates someone also gets that rack. **In teams the prisoner goes to the partner** clockwise next, so partners feed each other. View `racks`, action `drop { type, to }`, event `drop { seat, piece, cell }`.

**Barut.** A capture blows up the captor, the captured piece and every piece on the neighbouring cells, everyone's, one's own as well, except pawns (unless captured or capturing) and kings. When a king captures, nothing explodes. A move is legal only if the own king is not in check after the smoke has cleared, and mate is judged with explosions in mind. Points for every enemy piece that goes. Uses the existing `explode` event, whose `pieces` are the captor and its neighbours; the captured piece has its own `capture`.

**A king left alone is out** (`eliminate` with `why: 'alone'`), whoever took, blew up or dropped the last of its pieces; if several are left alone at once they go together and points decide between them. This was not in the first draft. Without it Barut trades one for one until only kings are left. Share of games with five seats decided on points, and of those that ended with nothing but kings, 120 bot games each: as drafted 51 % and 30 %; blast across edges only 52 / 23; rooks that stand it 43 / 15; pawns that capture without exploding 49 / 26; a captor that survives when it took something dearer 52 / 29, or always 48 / 28 (and duels of 7 minutes). Sparing one's own pieces changed nothing, and a longer end game only turned one kind of draw into the other. With the rule for lone kings it is 11 % and 0, the explosions stay as they were, and it is said in one line.

**How they play** (bots, one or two seats at the pace of people; median minutes, in brackets the 90th percentile; 160 games each):

| Seats | 2 | 3 | 4 | 5 | 6 | decided on points |
|---|---|---|---|---|---|---|
| Zar | 12 (17) | 16 (23) | 25 (30) | 24 (28) | 25 (31) | 11-25 % |
| Esir | 13 (17) | 11 (15) | 15 (22) | 18 (21) | 20 (23) | 2-18 % |
| Barut | 11 (13) | 15 (18) | 21 (24) | 22 (24) | 22 (27) | 1-11 % |

They use the turn-mode numbers of sudden death. No seat has an advantage (500 games each, differences within chance). In Esir 20 to 27 prisoners come down per game, so the racks do not make games endless; no rule had to change there or in Zar, where a fifth of all rolls are doubles.

**Release:** a mode on the list `UNFINISHED` (`shared/modes.ts`) is hidden in the lobby and refused by the server. Only the test server opens it, with `UNFINISHED_MODES='open'`.

**UI:** ten mode tiles in two rows of five. Zar: two brass-edged ivory dice with piece symbols on the felt, the playable pieces lift, the dice stay visible in the bar. Esir: the rack of the Istaka mode holds the prisoners in the captor's colour with a count; small racks beside the name tiles of the others. Barut: before a capture is confirmed, the cells of the blast are marked when the target is hovered or tapped the first time on touch, with the pieces that would go.

**Bots** play each of them sensibly: use a double, place prisoners where they defend or threaten, and never blow up more of their own than of others without need.

## 14. A night at the coffeehouse, and bets for those who are out

Until now every game stands alone, and with six players the first one to be mated waits a long time. Both are answered with the notebook that is already there.

### Kahvehane gecesi

A night is a series of 2 to 6 games ("el") at one table, each in another mode, with one table of points and one bill at the end. It belongs to the room: same code, same people, same chat rules.

- **Program:** the host picks the modes in order, or draws them ("Kura çek": all different, at least one of Şimşek, Taht and Gizli Hamle from three games on). Default three games. Çaydanlık has no winner among the players and is not offered; Meydan needs three seats, here too. The room says about how long the night will take, from measured medians per mode and seat count, rounded to 5 minutes.
- **Points, in one sentence:** "Geride bıraktığın her kişi 1 puan, kazanana 1 puan daha." So four seats give 4, 2, 1, 0. The same sentence covers teams and shared places: only seats with a worse place count as left behind. **The last game of the program counts double**, so nobody is out of it early. That holds for the length the night was started with: if the host shortens the program after the first game, the new last game counts once, so that nobody can decide afterwards what counts double. If the program gets its old length back, or more, its last game is doubled again.
- **Order of the table:** points, then games won, then the better place in the latest game both of them played; still equal means a shared place. (With people who missed games this last comparison can go in a circle; those in it share the place.)
- **Bots play for the table too.** They keep their character and their row through the night. If one of them is first, it is first, and the best human is named beside it.
- **People come and go.** Someone who misses a game gets nothing for it and keeps their row. Between two games the host can go back to the waiting room ("Masayı düzenle") to change seats, bots, teams, tempo, the modes still to come, or to make the next game the last one. Games already played cannot be changed.
- **The bill:** during a night single games write games and wins into the notebook as always, but **no tea**. At the end the last human pays one tea for every game played. Only people who were in at least half of the games can be last; if they share the last place each of them pays; with fewer than two such people there is no bill. **Whoever is first overall never pays:** partners who win together would otherwise be the last people as well. "Geceyi bitir" (host, after a game, asks once more) ends the night with the table as it stands; nothing is doubled afterwards.
- **In the notebook:** nights in which at least two people played: nights won, by humans who were first overall, on a third page; and one line about the last night: who won, who paid, how many teas.
- **An empty table** with a night under way is kept for 2 hours instead of 10 minutes. A night that dies this way leaves no bill.

**Flow.** Waiting room → game → result with the points of this game and the table of the night → "Sıradaki el: Zar" starts the next game at once, without the waiting room (if a chair is empty it leads to the waiting room and says why) → … → after the last game its result, then the end of the night: the winner, the whole table game by game, the bill. "Yeni gece" returns to the waiting room with the same program and an empty table.

### Çayına bahis

Whoever is out bets a tea on who wins.

- **Who and when:** a seated human whose side is out, in a game with at least two humans and at least two sides still playing, once per game, within 60 s of going out (a paused game stops this clock). Not in Taht and Çaydanlık, where nobody goes out. In team games only when the whole team is out. A bot that took over the seat does not bet, and neither does somebody who gave up: a bet is a consolation, not a reason to resign. The dialog for giving up says so.
- **Stake:** wrong costs 1 tea. Right takes off 1 tea with two or three sides left when the bet was made, 2 with four or more. The first draft paid one tea for every other side; betting on whoever had the most pieces then earned 0.38 teas per bet (515 bets, half of them right), and the notebook would have emptied itself. With the stakes as they are, the same bet brings +0.27 teas with two sides left, -0.12 with three, -0.01 with four and -0.28 with five (7017 bets in eight modes, 47 % right, +0.04 on average); in Şimşek, where the strongest side wins more often, +0.32. The number stands on the slip: "Tutarsa 2 çayın silinir, tutmazsa 1 çay yazılır."
- A bet cannot be changed or taken back. Everybody sees it at once, and with the result; it leaves the view when the table goes back to the waiting room.
- It is right if the chosen side is among the winners, and lost at the moment that side goes out. If somebody ends the game early with "Eli bitir", their own open bet is lost and the open bets of the others are void; what was lost before stays lost. The button says so while there are open bets.
- Debt may go below zero: then the house owes a tea ("kahveden 2 çay alacaklı").
- Bets are settled in the notebook with the game's report, once, in a night as well.

### Contract

`shared/night.ts` is pure and holds everything both sides need: limits, points, table, payers, drawing a program, minutes. The engine does not know about nights or bets; the room does.

```ts
/** A row of the table: a player id, or `bot-<castId>`. */
export type NightWho = string;
export interface NightGame { gameId: string; mode: ModeId; double: boolean; rows: { who: NightWho; place: number; points: number; won: boolean }[] }
export interface NightView {
  id: string;
  program: ModeId[];              // 2 to 6, all different
  games: NightGame[];             // finished; games.length is the index of the game being prepared or played
  people: Record<NightWho, { name: string; playerId: string | null; cast?: CastId; face?: FaceId | null }>;
  planned: number;                // length of the program when the first game started, 0 before; the last game is doubled if program.length >= planned
  over: boolean;
  bill: { who: NightWho[]; teas: number } | null;   // set when over
}
export function drawProgram(seatCount: number, count?: number, keep?: ModeId[], random?: () => number): ModeId[];   // keep: played or picked, stays in front
export function programProblem(program: ModeId[], seatCount: number, played?: ModeId[]): string | null;           // why not, in Turkish; the server says the same
export function nightModes(seatCount: number): ModeId[];                    // what can be on a program
export function nightMinutes(modes: ModeId[], seatCount: number): number;   // to 5 minutes; for the rest of a night pass its rest
export function countsDouble(night, game?: number): boolean;                // by index in the program; without one the next or running game
export function bestPeople(night): NightWho[];                              // the best humans, also behind a bot
export interface NightRow { who: NightWho; rank: number; points: number; wins: number; played: number }
export function nightTable(night: Pick<NightView, 'games'>): NightRow[];

export interface Bet { by: Seat; on: Seat; win: number; state: 'open' | 'won' | 'lost' | 'void' }
/** Who may bet now: until when (server ms) and what a right bet takes off. */
export interface BetOffer { seat: Seat; until: number; win: number }

// RoomView gets
night: NightView | null; bets: Bet[]; offers: BetOffer[];
// ClientMsg gets
| { t: 'night'; program: ModeId[] | null }   // host, waiting; null: single games again, only before the first game
| { t: 'next' }                              // host, after a game of a night that goes on: start the next one
| { t: 'endNight' }                          // host, after at least one game, not while one runs
| { t: 'bet'; on: Seat }
// LobbyClientMsg 'create' gets `night?: true` (the mode is then the first of a drawn program of three)
// RoomSummary gets `night: { game: number; of: number; over: boolean } | null`; LedgerRow gets `nights: number`
// the lobby message gets `lastNight: { at: number; winners: string[]; payers: string[]; teas: number; games: number } | null`
```

`again` in a night leads to the waiting room with the next mode of the program set; once the night is over it starts a new one with the same program, also from the waiting room, where a night can be ended too (`status: 'waiting'`, `night.over`). There `start` is refused; `night` with `null` or with a program goes on instead. The program must fit the number of seats, so fewer seats than a mode still to come needs are refused. Partners stay partners from game to game. `night.game` in the summary counts from 1 and stays on the finished game until the next one is prepared. While a night is on, a `mode` in a config patch is refused; the mode follows the program. The end of the night is reported to the lobby like a game: kept until confirmed, counted once.

**Going back to the version before (`f8fbaf9`) is safe, and forward again.** `ledger` keeps its four columns; nights won have a table of their own (`nights`). A room keeps its unconfirmed results in `reports` and the first game among them also in `report`, where the old version looks for it; bets are a result of their own, so that the old version can count the game without swallowing them. While the old version runs:

- Every game is a single game with its own tea, also at the table of a night. The night waits; games played meanwhile do not belong to it, and a game of the night that ends under the old version is played again afterwards.
- Open bets wait. They are settled when the new version is back and the result is still on the table; if the table has gone on to another game they are gone, and if the game ended on points they are void, because the old version does not say whether somebody ended it.
- An empty table closes after 10 minutes, with its night, its open bets and any result of bets or of a night the notebook had not confirmed yet. A second game that ends while the first is still unconfirmed overwrites it, as it always did in that version. For a debt already decided these are the only ways to get lost, and both take a lobby that does not answer.
