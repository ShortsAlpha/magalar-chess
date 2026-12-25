<p align="center">
  <img src="docs/media/hero.webp" width="100%" alt="Six players around a hexagonal chess board on green felt, each with a portrait and a drink; pieces are captured, somebody throws a slipper, then the outer ring cracks and falls into the dark" />
</p>

<h1 align="center">Magalar Chess</h1>

<p align="center">
  Arcade chess for up to six friends around one coffeehouse table, and a quiet corner for ordinary chess.<br />
  Live rooms, ten modes, a game review that explains itself, and the loser pays for the tea.
</p>

<p align="center">
  <a href="https://github.com/ShortsAlpha/magalar-chess/actions/workflows/ci.yml"><img src="https://github.com/ShortsAlpha/magalar-chess/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <img src="https://img.shields.io/badge/TypeScript-strict-3178c6" alt="TypeScript, strict" />
  <img src="https://img.shields.io/badge/three.js-table-0E4B3A" alt="three.js" />
  <img src="https://img.shields.io/badge/Cloudflare-Durable%20Objects-f38020" alt="Cloudflare Durable Objects" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-D9A441" alt="MIT license" /></a>
</p>

Chess is a game for two, and there are six of us. So this is a *kıraathane*, a Turkish coffeehouse table at night, where everyone sits down at once. Names are ivory okey tiles on a wooden rack, your remaining time is the tea left in your glass, and whoever finishes last gets a tally mark in the credit notebook.

The interface is in Turkish. The code and this page are in English.

<p align="center">
  <img src="docs/media/doors.webp" width="100%" alt="The two doors after login: Arcade, a round table under a lamp, and Klasik, a chessboard by the window" />
</p>

## Arcade: ten modes

Kings are never captured. You go out by mate, as in ordinary chess, and your army turns to stone where it stands. In the real-time modes a king in check has eight seconds to get away.

| Mode | Tempo | What happens |
|---|---|---|
| **Meydan** | Turns | Full armies on one board. The last king standing wins. |
| **Şimşek** | Real time | No turns. Any piece can jump at any moment, then has to cool down. A piece in the air cannot be hit, so you can dodge. |
| **Çöküş** | Turns | The board cracks and falls away ring by ring, with whoever is still standing on it. |
| **Istaka** | Turns | Ten power tiles: freeze, bomb, teleport, shield, double move, swap, recruit, promote, dig a hole, steal. |
| **Gizli Hamle** | Simultaneous | Everyone plans in secret, then all moves happen at once. Two pieces landing on one cell destroy each other. |
| **Taht** | Real time | Hold the centre for points. Captured pieces come back. |
| **Çaydanlık** | Co-op | All players together defend a teapot against eight waves. |
| **Zar** | Turns | Two dice show which pieces you may move. A double gives two moves, and in check the dice do not count. |
| **Esir** | Turns | What you capture comes to your rack and returns to the board as your own piece. In teams it goes to your partner. |
| **Barut** | Turns | Every capture explodes and takes the neighbours with it. A king left alone is out. |

The board takes its shape from the number of players: a square for two, a triangle for three, a cross for four, a pentagon for five and a hexagon for six. Every seat is the same as every other. Play alone against everyone or in teams, and fill empty seats with bots, who take their time and talk now and then.

**A night at the coffeehouse** strings two to six games together, each in another mode, with one table of points: one for everyone you leave behind, one more for the winner, and the last game counts double. Whoever ends up at the bottom pays for the evening, one tea per game. And nobody sits idle after being mated: those who are out bet a tea on who wins, at odds that depend on how many are still playing.

<p align="center">
  <img src="docs/media/night.webp" width="100%" alt="The end of a night: the winner on a brass medal, the ruled table with the points of five games, and the bill with five glasses of tea for the last" />
</p>

There is chat at every table, and many ways to be a nuisance: order someone an ayran, clink glasses, throw a slipper. Coffee drinkers get their fortune read when the game is over.

<p align="center">
  <img src="docs/media/boards.webp" width="100%" alt="The five boards from above: square, triangle, cross, pentagon and hexagon" />
</p>

<p align="center">
  <img src="docs/media/cast.webp" width="100%" alt="The seventeen regulars who play as bots, in three rows like a group photograph, among them a fisherman, a judge, a barber, a taxi driver, a waitress and a cat" />
</p>

<p align="center">
  <img src="docs/media/login.webp" width="49%" alt="Login screen: player names on okey tiles standing on a wooden rack" />
  <img src="docs/media/lobby.webp" width="49%" alt="Lobby with the friends and their characters, open tables, the mode tiles and the tea debt notebook" />
</p>
<p align="center">
  <img src="docs/media/teapot.webp" width="49%" alt="Co-op mode: six armies around a brass teapot, enemies closing in from the rim" />
  <img src="docs/media/result.webp" width="49%" alt="Result screen: a podium with portraits, the beaten regulars looking unhappy, and a tea for the loser" />
</p>

## Klasik: ordinary chess

Timed games against a friend or one of twelve coffeehouse regulars, a ladder from the house cat (about 200) to full-strength Stockfish. Every finished game can be reviewed, and so can any PGN you paste.

<p align="center">
  <img src="docs/media/review.webp" width="100%" alt="Game review: a blunder explained as a knight fork, with its cost, the better move and what to look for next time" />
</p>

The review runs Stockfish in the browser, but its point is the explanation: what you missed, what it costs, what was better, and what to look for next time. Each sentence is built from facts proven on the board, never guessed, and a separate checker replays games and compares every claim with the position. When nothing can be proven, the coach says so little that it cannot be wrong.

**The Elo** is one number per player, starting at 1200. Timed games move it, against friends and against the regulars alike, and so do the exams of the teacher. Before a game you see what a win, a draw or a loss would bring. Getting up from a running timed game is a loss like any other, and the button says so first.

**Perihan's class.** Perihan, the teacher among the regulars, gives you a level test of twelve positions and then teaches from there, through eight classes from how the rook moves to rook endings. One thing per lesson, more doing than reading, and in between she sends you to play a full game against somebody at the next table. An exam opens the next class. A test plays through every step with the engine, so that no lesson says anything untrue.

**The daily puzzle** is the same one for everybody. It begins at midnight in Istanbul and gets harder from Monday to Sunday, and a slip of paper in the lobbies asks whether you have solved it. Who has solved it is shown, how is not.

## How it works

```mermaid
flowchart LR
  subgraph Browser
    UI["UI<br/>Preact + signals"]
    Scene["Table<br/>three.js"]
    UI <--> Scene
  end
  subgraph Cloudflare
    Worker["Worker<br/>login, static files"]
    Lobby["Lobby<br/>Durable Object"]
    Room["Room<br/>Durable Object, one per table"]
    Worker --> Lobby
    Worker --> Room
    Room -- result --> Lobby
    Classic["ClassicRoom, Archive<br/>Durable Objects"]
    Worker --> Classic
  end
  UI <-- WebSocket --> Room
  UI <-- WebSocket --> Lobby
  UI <-- WebSocket --> Classic
  Fish["Stockfish<br/>Web Workers"] --> UI
  Engine(["shared/ engine"]) -.-> UI
  Engine -.-> Room
```

- **One engine, two homes.** `shared/` is a pure, deterministic state machine: no clock, no DOM, seeded randomness, plain JSON state. The room runs it as the authority; the browser uses the same code to show legal moves without asking.
- **Events and a snapshot.** Every update carries what happened and what is now true. The 3D table animates the events and always settles on the snapshot, so a lost or late message cannot leave a ghost piece on the board.
- **Secrets stay on the server.** Each player gets their own view. Hidden plans and the tiles in someone else's hand are never sent.
- **Rooms survive.** A table keeps its state in storage and continues after a restart. If you lose your connection, a bot plays for you until you are back.
- **Two tables, one interface.** Many people browse with hardware acceleration switched off. They get a flat table drawn without WebGL that shows the same game at a twentieth of the cost.
- **The table is made in code.** Pieces, wood grain, tea, steam and the sounds of the game are generated at runtime, without model or texture files. Only the portraits and the voices of the regulars are files.

The full rules and contracts are in [docs/DESIGN.md](docs/DESIGN.md) for the arcade and [docs/CLASSIC.md](docs/CLASSIC.md) for the classic side, with the teacher, the Elo and the daily puzzle in [docs/SCHOOL.md](docs/SCHOOL.md).

## Run it

You need Node.js 22 or newer.

```bash
npm install
cp .dev.vars.example .dev.vars   # player names, group code, session secret
npm run dev                      # http://localhost:5180
```

| Command | What it does |
|---|---|
| `npm test` | Rules, and bot games through every mode, seat count, board and team setup |
| `npm run test:server` | Plays full games over real WebSockets against a local worker (about 20 minutes) |
| `npm run test:layout` | Measures in Chrome or Edge that no button is covered, from 320 to 1600 px |
| `npm run typecheck` | Type checks everything |
| `npm run build` | Builds the client |

## Host your own table

It fits the free plan of Cloudflare Workers for a group of friends.

```bash
npx wrangler login
npm run deploy
npx wrangler secret put PLAYERS          # ["Ada","Deniz","Ege"], 2 to 8 names
npx wrangler secret put GROUP_CODE       # the code your friends type in
npx wrangler secret put SESSION_SECRET   # a long random string
```

There are no accounts: friends enter the group code and pick their name.

## Layout

```
shared/   game engine, boards, bots, types
worker/   Worker, Lobby and Room Durable Objects
client/   Preact UI, three.js table, synthesised sound
tests/    engine and server tests
docs/     design documents
```

## Credits

- **Stockfish** analyses the classic games and plays the coffeehouse regulars. It is a program of its own under the [GPL-3.0](https://www.gnu.org/licenses/gpl-3.0.html), used here unmodified: the "lite" build of version 19 from the npm package [`stockfish`](https://github.com/nmrugg/stockfish.js), where its source is. It runs in the browser's Web Workers and is only spoken to in UCI text; its licence is shipped with the site.
- **Opening names** come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0). `shared/classic/openings/build.mjs` turns them into the compact table.
- **Puzzles** come from the [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0). `scripts/puzzles.mjs` chooses them once from a local copy.
- **chess.js** (BSD-2-Clause) knows the rules of the classic side.
- **Portraits** were drawn with OpenAI's image model, **voices** recorded with ElevenLabs from the lines in `shared/cast.ts`. The characters are invented.

## License

[MIT](LICENSE)
