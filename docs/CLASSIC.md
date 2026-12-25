# Klasik: ordinary chess and game review

The site has two doors after login: **Arcade** (docs/DESIGN.md) and **Klasik**, ordinary 1v1 chess with a game review worth reading. Same stack, same privacy rules (no real names, domain or secrets in the repo), same coffeehouse materials. This file is the source of truth for the classic side.

## 1. Structure

| Route | What |
|---|---|
| `/` | Two doors, each showing who is playing there right now; the shared name rack stays on top |
| `/arcade` | today's arcade lobby (`/masa/KODU` keeps working) |
| `/klasik` | classic lobby: play a friend, play the bot, analyse a PGN, your games, head-to-head |
| `/klasik/oyun/KODU` | live game against a friend; others can watch |
| `/klasik/bot` | game against the bot |
| `/klasik/analiz/ID` | game review; `#23` opens move 23 (half-move index), so a moment can be shared |
| `/klasik/tahta` | free analysis board |
| `/klasik/ders`, `/bulmaca` | the teacher and the daily puzzle, docs/SCHOOL.md |

```
shared/classic/          rules wrapper, types, review maths, openings, motifs: pure, no DOM
worker/classic/          ClassicRoom (one object per live game and its rematches), Archive (one object: games, reviews, ratings)
client/src/classic/
  board/                 the 2D board component
  engine/                Stockfish worker, UCI, analysis queue
  review/                review screen, coach texts, retry mode, free board
  play/                  lobby, live game, bot game
```

## 2. Rules and play

- Full rules through `chess.js`: castling, en passant, promotion choice, check, mate, stalemate, threefold repetition, fifty moves, insufficient material (also when the clock runs out against bare material).
- **Friend games:** the server is the authority for moves and clocks. Time per player: 5, 10, 20, 30 or 60 minutes, or unlimited (the owner's choice; no increments). Colour: white, black, random. Resign, draw offer, takeback by consent, rematch with colours swapped, premove, reconnect with the right clock, spectators. Leaving a timed game does not stop the clock.
- **Bot games:** Stockfish in the browser, so the server does no work. Six opponents from the coffeehouse with honest approximate strength (about 400, 800, 1200, 1600, 2000, full strength), playing human-like mistakes at the low end rather than random moves. Time per player: 5 or 10 minutes, or unlimited. With a clock the bot lives under the same rules: it spends its time like a person, speeds up when it runs low, and can lose on time. Takeback only in unlimited games. Finished games are saved like the others.
- **Archive:** every finished game keeps PGN, players, result and reason, time per move, date and, once made, its review. Visible to the group. Head-to-head table from timed friend games. One Elo per player, moved by timed games against friends and bots and by the teacher's exams: docs/SCHOOL.md section 1.
- **Fine print of live games:** message types and endpoints are in `shared/classic/net.ts`. The second player joins with an explicit `join`, which starts the game; everyone else watches. A game made for one friend (`createClassic` with `friend`) keeps the seat for them: nobody else can join, the lobby shows it only to the two, and the host can let everyone in with `open`. In timed games each side has 60 s for its first move, otherwise the game is called off and not saved; so is one resigned before both have moved. Clocks start after both first moves. A flag against a lone king, king and one minor piece, or two knights alone against a bare king is a draw. Threefold and fifty moves end the game at once. A draw offer stands until the other side moves; a takeback request ends with any move, goes back to the asker's last move and restores both clocks. An unlimited game nobody opens for 30 days ends as `*` / `abandoned`.
- **Cost:** the live room keeps no timers. Every deadline is an alarm, pings are answered without waking it, and an unlimited game nobody has open has only its 30-day alarm.
- **PGN import:** paste a PGN, for example exported from chess.com, and get the same review, as often as you like.

## 3. Board component

```ts
interface BoardProps {
  fen: string; orientation: 'w' | 'b';
  lastMove?: { from: Square; to: Square };
  check?: Square | null;
  legal?: Map<Square, Square[]>;                       // empty = not movable
  onMove?(m: { from: Square; to: Square; promotion?: 'q' | 'r' | 'b' | 'n' }): void;
  premove?: { from: Square; to: Square } | null; onPremove?(m: { from: Square; to: Square } | null): void;
  arrows?: { from: Square; to: Square; tone: 'best' | 'played' | 'threat' | 'user' | 'alt'; weight?: number }[];
  marks?: { square: Square; tone: 'best' | 'played' | 'threat' | 'user' }[];
  badge?: { square: Square; cls: MoveClass } | null;   // review symbol on the moved piece
  coordinates?: boolean; animate?: boolean;
}
```

Drag, tap-tap and keyboard; right-drag draws arrows on desktop; pieces glide in about 180 ms, also when stepping back or jumping several moves; crisp at any size; usable on a 360 px phone. Ivory and walnut squares; an own flat Staunton-style SVG piece set drawn for this project, judged at 40 px. If the own set is not clearly good, use the Cburnett set under its BSD licence with attribution.

## 4. Review: what it must achieve

Studied from chess.com's game review by playing and reviewing a game there on 2026-12-22. It offers: accuracy, counts per move class, estimated game rating, phase ratings, an evaluation graph with coloured moments, a coach bubble per move, "Explain" (steps through the engine line), "Best", next key moment. We build our own version with our own wording, symbols and look, and nothing copied from it.

Where it is weak, and where ours has to be better: its texts are generic and often awkward ("you missed a better way to win a pawn") and it praises a sacrifice without saying why it works.

**The test for every feature here: after the review the player can say in one sentence what they did wrong, why, and what to look for next time.**

### 4.1 Engine

- `stockfish` (npm, WASM, NNUE lite build) in a Web Worker; multi-threaded when the page is cross-origin isolated, single-threaded otherwise. Every static file must stay under Cloudflare's 25 MB limit. CSP needs `'wasm-unsafe-eval'` and `worker-src 'self'`; COOP/COEP headers on pages.
- Stockfish is GPL-3.0. It runs as a separate program behind UCI messages and is shipped unmodified from the npm package with its licence file and a link to its source; README and an in-app "Hakkında" line say so. Our own code stays MIT.
- Loaded only when needed, with progress shown.
- **Two passes.** Pass 1: every position quickly (MultiPV 2), so graph and labels appear while it runs, from the first seconds. Pass 2: deeper (MultiPV 3) on positions where the label is uncertain, the evaluation swings, or a sacrifice, only move or missed win is suspected. A 40-move game should be fully reviewed in about a minute on a normal laptop and stay responsive on a phone.
- The finished review is stored with the game, so friends open it at once.

### 4.2 Numbers

- Winning chance from centipawns: `W = 50 + 50 · (2 / (1 + e^(−0.00368208·cp)) − 1)`; mate scores count as 100 / 0.
- Move accuracy: `103.1668 · e^(−0.04354·(W_before − W_after)) − 3.1669`, clamped to 0-100, from the mover's view. Game accuracy: mean of the volatility-weighted mean and the harmonic mean. (Both formulas are Lichess's published ones.)
- Loss in winning chance, relative to the best move, gives the base class:

| Class | Turkish | Symbol | Rule |
|---|---|---|---|
| `brilliant` | Muhteşem | !! | sound sacrifice: gives up at least a minor piece's worth that can really be taken, is best or nearly best, not losing afterwards, and the game was not trivially won without it |
| `great` | Çok iyi | ! | the only move that holds or wins: second best is at least 10 points worse; not a plain recapture |
| `best` | En iyi | ★ | engine's first choice, or equal to it |
| `excellent` | Güzel | | loss ≤ 2 |
| `good` | İyi | | loss ≤ 5 |
| `book` | Kitap | | position still in the opening table |
| `inaccuracy` | Küçük hata | ?! | loss ≤ 10 |
| `mistake` | Hata | ? | loss ≤ 20 |
| `miss` | Kaçan fırsat | × | the opponent just erred and this move gives back most of the gain, without becoming worse than before |
| `blunder` | Ağır hata | ?? | loss > 20, or walking into a forced mate, or losing a won game |
| `forced` | Zorunlu | | only legal move |

- No performance rating: tried and dropped, because accuracy does not separate weak from strong players well enough (a 400 bot scored higher than a 1200 bot).
- Openings: names and moves from the CC0 `lichess-org/chess-openings` table, compiled into a compact lookup; Turkish names for the common openings, original names otherwise.

### 4.3 Explanations

Texts are assembled from facts proven on the board, never guessed. A motif is only named if code verified it in the position or in the engine line:

hanging piece, piece attacked by a lower one, fork, pin, skewer, discovered attack or check, double check, back-rank mate, mate in N, trapped piece, removed or overloaded defender, missed free capture, bad trade (material count over the line), king safety (castling lost, open file next to the king), passed pawn, promotion, stalemate trick, perpetual check.

For every move that is not good: **what it allows** (the refutation, as moves that can be played through on the board, each step with a short caption), **what it costs** (material or mate, counted over the line, not centipawns), **what was better and why**. For `brilliant` and `great`: what happens if the piece is taken, and why nothing else worked. For ordinary moves one short line or nothing.

If no motif is proven, say plainly what the line leads to. A missing explanation is fine, a wrong one is a bug.

Turkish: natural, short, "sen", correct suffixes on squares and pieces ("e5'teki at", "f7'ye", "kaleyi"). Moves are written with piece figurines.

### 4.4 Screen

1. **Özet.** Result, both players with accuracy, counts per class side by side, and accuracy for opening, middlegame and endgame. **Oyunun hikâyesi**: four to six sentences on how the game went: opening and where it left the book, who stood better when, the turning points, how it ended. Below it the three to five **dönüm noktası** cards with a small board, one line each, tap to go there.
2. **Hamle hamle.** Large board with evaluation bar, the class symbol on the moved piece, arrows for the played and the better move. Coach panel with the explanation and the buttons "Neden?" (plays the refutation or the idea step by step), "Daha iyisi" (shows the better move and its line), "Dene" (find it yourself). Move list with symbols; clickable evaluation graph with phase shading and marked moments; second lane with time used per move when the game had a clock. Keys: arrows, Home/End, F to flip, space for the next key moment.
3. **Hatalarını düzelt.** Your mistakes, blunders and misses as puzzles from your own game: find the better move, near-equal moves count, two hints (piece, then square), then the idea. A short summary at the end.
4. **Serbest tahta.** From any position: play your own moves, variations as a tree, live engine with up to three lines, "Ne tehdit ediyor?" (what the other side would play if you passed), copy FEN and PGN, back to the game.
5. **Senin raporun** (classic lobby, from about five reviewed games on): accuracy over time, results by opening and colour, the kinds of mistakes you repeat, with links to the moves.

The layout is board first: on a laptop the board left at full height, panel right; on a phone the board on top, coach under it, controls within thumb reach.

### 4.5 Reference game

Played on chess.com against a 1000-rated bot and reviewed there on 2026-12-22. Use it as a fixture.

```
1. e4 e5 2. Nf3 f5 3. Bc4 d6 4. d4 fxe4 5. Nxe5 Qe7 6. Qh5+ Kd8 7. Bg5 dxe5 8. Bxe7+ Nxe7 9. Qxe5 a5
10. Nc3 Nbc6 11. Nxe4 Nxe5 12. dxe5 c6 13. O-O-O+ Kc7 14. Nd6 Nf5 15. Nf7 h6 16. Nxh8 a4 17. Ng6 Bc5
18. g4 Ne7 19. Rhe1 Nxg6 0-1
```

chess.com's verdict: accuracy 73.2 / 61.5; 4. d4 great; 5. Nxe5 brilliant (+4.1); 5…Qe7 and 6…Kd8 mistakes; 11. Nxe4 blunder (leaves the queen hanging, −5.1); 12…c6 great; 14…Nf5 blunder; 15. Nf7 miss; 15…h6 blunder; 19. Rhe1 blunder. Ours must agree on the brilliant move and the blunders, and land within about 5 points on accuracy; other differences need a reason.

## 5. Look

The quiet table by the window: same felt, walnut, ivory and brass, but the board is flat, large and calm, and nothing moves unless a move is made. Class colours are their own set, readable on ivory and walnut, always with a symbol. The review reads like a well-set page: Alfa Slab One for the few headings and big numbers, Albert Sans for text, generous line length and spacing. Sounds from the existing audio module, quieter.

## 6. Quality

Engine facts are tested, not only snapshots: a set of positions per motif with positive and negative cases, class rules on the reference game and several master games, texts checked for suffixes and for claims (every named piece really stands on the named square). The server part is tested over real WebSockets like the arcade rooms: clocks, flag, reconnect, draw, takeback, two tabs, spectator cannot move.
