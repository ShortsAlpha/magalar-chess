# Perihan'ın sınıfı: teacher, Elo and the daily puzzle

Part of Klasik (docs/CLASSIC.md). Three things that belong together:

1. **Elo that means something.** One number per player, moved by everything that is a real result.
2. **A teacher.** Öğretmen Perihan (cast id `ogretmen`) gives a level test, then teaches class by class, with full games in between.
3. **A daily puzzle.** The same one for everybody, with a small slip in the lobbies asking whether you have solved it.

The flow was studied on chess.com (a coach with a speech bubble beside the board, a path of lessons with one obvious next step, a daily puzzle that gets harder from Monday to Sunday). Wording, lessons, puzzles and look are our own; nothing is copied from it. The engine and its thinking times stay exactly as they are (owner's decision, 2026-12-25).

**The test for the teacher:** after a lesson the player can say in one sentence what is new, and has used it on the board at least five times. One thing per lesson, more doing than reading, never more than about 240 characters of text before the next move.

## 1. Elo

One rating per player, stored as a real number, shown rounded. `shared/classic/elo.ts` holds the arithmetic, the server applies it, the client only previews it.

| Source | When it counts | Rival | K (first 20 results / later) |
|---|---|---|---|
| `friend` | timed friend game, as today | the friend's Elo | 48 / 24 |
| `bot` | timed bot game, both sides have moved, result is not `*` | the bot's `klasik` value from `shared/cast.ts`, never a number sent by the client | 32 / 16 |
| `exam` | class exam, until it is passed for the first time | see below | |
| `placement` | the first level test only | | |

- Usual formula: `K · (score − 1 / (1 + 10^((rival − mine) / 400)))`. Each side uses its own K. Never below 100.
- **Placement:** with `n` rated results so far (at most 40 counted) the new Elo is `(mine · n + test · 10) / (n + 10)`, so for a newcomer simply the result of the test. The test can be repeated for the class it suggests, but moves the Elo once.
- **Exam passed** (first time only): the larger of 5, `40 · (1 − E)` and a quarter of the way from the present Elo to the top of that class. **Exam failed:** `−24 · E`, at least 3, and only the first failure per class and day counts. `E` is the expected score against the middle of the class.
- Reading a lesson gives stars, never Elo.
- Unlimited games, imports and called-off games never count. Walking away from a timed bot game after both have moved counts as resigning, and the button says so before.
- Every change is written to a log with time, source, rival and the game's id. Friend games already in the archive are written into the log once, from their stored change.
- Shown: a card in the classic lobby (number, peak, small graph, last changes), next to the names at the board, what a win, draw or loss would bring before the game starts, and the change on the result slip. The standings list shows Elo and class of every friend.
- Until 20 results the number carries a small "≈": it is still settling.

## 2. The class

Levels are school classes, 1 to 8. The class is where you learn, the Elo is how you play; they are related but not the same.

| Class | Title | Elo | Lessons (id: title) | Games | Exam themes |
|---|---|---|---|---|---|
| 1 | Taşlar ve kurallar | 100–400 | `s1-kale-fil` Kale ve fil · `s1-vezir-sah` Vezir ve şah · `s1-at` At · `s1-piyon` Piyon · `s1-sah-cekmek` Şah çekmek ve kurtulmak · `s1-mat-pat` Mat ve pat · `s1-rok` Rok | after 7: Tekir | mateIn1, hangingPiece |
| 2 | Taşını koru | 400–700 | `s2-deger` Taşların değeri · `s2-bedava` Bedava taş · `s2-tehdit` Rakip ne istiyor? · `s2-degisim` Değişimi say · `s2-tek-mat` Tek hamlede mat · `s2-acilis` Açılışın üç kuralı | after 3: Çırak Tufan · after 6: Simitçi Cemal | hangingPiece, mateIn1 |
| 3 | İlk taktikler | 700–950 | `s3-at-catali` At çatalı · `s3-catal` Her taş çatal atar · `s3-acmaz` Açmaz · `s3-sis` Şiş · `s3-arka-sira` Arka sıra · `s3-vezirle-mat` Vezirle ve iki kaleyle mat | after 3: Simitçi Cemal · after 6: Taksici Rıza | fork, pin, skewer, backRankMate, mateIn1 |
| 4 | İki hamle ötesi | 950–1200 | `s4-acarak` Açarak saldırı · `s4-koruyani-kaldir` Koruyanı kaldır · `s4-iki-mat` İki hamlede mat · `s4-kaleyle-mat` Tek kaleyle mat · `s4-piyon-sonu` Piyon oyunsonu: kare ve karşı karşıya şahlar · `s4-acilis-plani` Açılıştan sonra plan | after 3: Bakkal Naciye · after 6: Berber Nuri | discoveredAttack, capturingDefender, mateIn2, fork, pin |
| 5 | Hesap yap | 1200–1450 | `s5-aday` Önce şah, sonra alış, sonra tehdit · `s5-saptirma` Saptırma ve çekme · `s5-yuklu-tas` İki işe koşan taş · `s5-acik-hat` Açık hat ve yedinci yatay · `s5-zayif-kare` Zayıf kare ve ileri karakol · `s5-kale-sonu` Kale oyunsonu: Lucena ve Philidor | after 3: Berber Nuri · after 6: Balıkçı Dursun | deflection, attraction, mateIn2, discoveredAttack, rookEndgame |
| 6 | Şaha hücum | 1450–1700 | `s6-ara-hamle` Ara hamle · `s6-h7` h7 fedası · `s6-uc-mat` Üç hamlede mat · `s6-piyon-yapisi` Piyon yapısı · `s6-iyi-kotu-fil` İyi fil, kötü fil · `s6-savunma` Savunma da hamledir | after 3: Balıkçı Dursun · after 6: Emekli Hikmet | intermezzo, sacrifice, mateIn3, defensiveMove, kingsideAttack |
| 7 | Derin düşün | 1700–2000 | `s7-agac` Hamle ağacı · `s7-hat-kapama` Hattı kapat · `s7-onlem` Önce rakibin planı · `s7-kalite` Kalite fedası · `s7-piyon-sonu` Uzak geçer ve üçgen · `s7-vezir-sonu` Vezir oyunsonu | after 3: Terzi Sevim · after 6: Öğretmen Perihan | interference, quietMove, defensiveMove, pawnEndgame, queenEndgame |
| 8 | Ustalar sınıfı | 2000–2300 | `s8-dengesizlik` Dengesiz konum · `s8-zugzwang` Hamle sırası lanet olunca · `s8-kale-teknigi` Kale oyunsonunda teknik · `s8-sessiz` Sessiz hamle · `s8-karmasa` Karışık konumda düzen · `s8-kazanca-cevir` Üstünlüğü kazanca çevir | after 3: Hâkim Turgut · after 6: Kahveci Nazmi | zugzwang, quietMove, rookEndgame, sacrifice, mateIn3 |

- **Games** are ordinary bot games at 10 minutes (unlimited is allowed; then no Elo). A game node is done with one win against that regular, also an older one. After two losses the teacher lets you go on ("Takılma, sonra döneriz"), and the node stays open. Against Nazmi nobody has to win: 40 moves of one's own, or any draw or win.
- **After a game** the teacher sends you to its review with one sentence, and comes back to the path.
- **Exam:** eight puzzles from the themes of the class, one try each, no hints; six right pass it. Different puzzles every time. It can be taken at any time in the present class, also before the lessons. Passing opens the next class.
- **Order:** inside the present class one node after the other. Everything of the classes below is open. The classes above are visible and closed.
- **One obvious next step.** The path always has exactly one big button: the next lesson, game or exam.
- **Weak spot:** from the personal report (`GET report`, motifs of my mistakes in reviewed games) the teacher proposes five puzzles on what I miss most often, with the number: "Son maçlarında çatalı 4 kez kaçırdın." Shown only when a motif that has puzzles appears at least three times.

### 2.1 Level test

1. "Satrancı ne kadar biliyorsun?" `none` Kuralları bilmiyorum · `new` Yeni başladım · `casual` Arkadaşlarla oynuyorum · `club` Kulüpte ya da turnuvada oynadım. `none` skips the test: class 1, Elo 300.
2. Twelve positions, one try each, "Bilmiyorum" allowed. Adaptive: each next one lies close to the present estimate, no theme three times in a row. No right or wrong is hidden: a short nod or the solution's first move, then on.
3. Result: Elo, class, one sentence on what went well and what did not (by theme), "İlk derse başla".

The estimate is the mean of the posterior over 100–2400, prior by the answer to question 1 (centre 500 / 900 / 1500, wide), likelihood logistic in the difference between the player's Elo and `eloOf(puzzle.rating)`. Lichess puzzle ratings run higher than playing strength; `eloOf` maps them down through the points 600→250, 1000→600, 1200→800, 1500→1100, 1800→1400, 2100→1750, 2400→2100, 2700→2400, straight lines in between. This is an estimate and the texts say "yaklaşık"; the first twenty results correct it.

### 2.2 How she teaches

- Natural, short Turkish, "sen". Warm, dry humour in small doses, never a lecture, never scolding. No English terms where Turkish has one: çatal, açmaz, şiş, açarak saldırı, saptırma, ara hamle, opozisyon is "karşı karşıya şahlar".
- A lesson: what it is for, in one sentence with a picture on the board → the smallest example, done by the player → a second with a twist, or a counterexample where it does not work → five or so puzzles from the pool at that strength → what to look for in one's own games.
- Wrong moves get an answer to that move where the author foresaw it, otherwise a general one that points at the reason; then try again. Hint: first the idea, then the piece.
- **Nothing untrue.** Every position is legal, every accepted move is as good as the best one by the engine (within 5 points of winning chance; in class 1 rule exercises within what the task asks), every other move that is just as good is accepted as well, every piece named on a square stands there. A test proves it, as for the review coach.
- Stars: 3 without a wrong move or hint, 2 with at most two, otherwise 1. Doing it again keeps the better result.
- Her recorded lines (moments `hello`, `good`, `blunder`, `win`) may be heard at the start, after a clean set and at the end, under the rules of docs/CAST.md section 4. New texts have no voice.

## 3. The daily puzzle

- The day begins at midnight in Istanbul (UTC+3 all year). Everybody gets the same position. It gets harder through the week: Monday about 1000, Tuesday 1150, Wednesday 1300, Thursday 1450, Friday 1600, Saturday 1800, Sunday 2000 (Lichess puzzle rating, ±60).
- Wrong moves may be repeated, there are two hints, and "Çözümü göster" gives up. **Solved:** found to the end, however often one had to try. **Clean:** without a wrong move or hint, marked with a star. Having looked at the solution is not solved. The first result of a day stays.
- **Streak:** days in a row solved on their own day, up to today or yesterday. Best streak is kept.
- Who has solved it today is shown with portraits, never how. No Elo.
- **Going back in time** (owner's wish, 2026-12-25): the puzzle changes every day, but nobody is limited to one a day. The calendar reaches back to 2025-01-01, long before the site had puzzles, and every one of those days can be opened and solved. That fills the calendar, not the streak. Future days are refused by the server.
- **Moving about:** arrows to the day before and after, the calendar by month, and "Bir tane daha": the newest earlier day that is still open, as often as one likes. The weekday tells how hard it is, and the calendar says so ("pazartesi kolay, pazar zor"), so one can also pick by strength.
- After solving: the idea in one line (from the themes), "Bir tane daha" as the main button, "Tahtada incele" opens the free board.
- **The slip:** a small piece of paper in the arcade lobby, in the classic lobby and at the two doors: tiny board, "Günlük bulmacanı çözdün mü?", the friends who already have. After solving it shrinks to a tick and the streak. Tapping opens `/bulmaca`; its back button returns to where one came from. It covers nothing, and never appears during a game.
- Address: `/bulmaca` for today, `/bulmaca/2026-12-25` for a day. It belongs to Klasik's part of the code (loaded when opened); with `VITE_KLASIK=kapali` it does not exist.

## 4. Puzzles

From the Lichess puzzle database (CC0, database.lichess.org), chosen once by `scripts/puzzles.mjs` from a local copy of the CSV, which is not in the repo. Taken: popularity ≥ 90, at least 1000 plays, rating deviation ≤ 90. The same position is never used twice across the three sets.

- **Daily:** 7 weekdays × 420 weeks, from 2025-01-01 on, in the server's bundle.
- **Placement:** about 300, evenly over 400–2600, mixed themes, in `shared/` because client and server both need the ratings.
- **Pool:** by theme and strength for lessons, exams and weak spots, one file per theme, fetched when needed; about 5000 in all, each file under 60 kB.

**The daily list is fixed once it is released.** Another run of the script, with other numbers or a newer CSV, would change the puzzles of days people have already solved. To go on after 2033, append.

Stored as compact lines. `fen` is the position *before* the opponent's last move and `moves[0]` is that move, so that it can be shown; the solution starts at `moves[1]`. Any mate is accepted where the solution's last move mates.

## 5. Contracts

Owner of each file in brackets. The owner writes it first, exactly like this, so that the others can build on it; changes only by adding.

```ts
// shared/classic/elo.ts  [server]
export type EloSource = 'friend' | 'bot' | 'exam' | 'placement';
export const LEAST_ELO = 100, SETTLED = 20;
export function expected(mine: number, rival: number): number;
export function stepOf(source: 'friend' | 'bot', results: number): number;                         // K
export function after(mine: number, rival: number, score: 0 | 0.5 | 1, source: 'friend' | 'bot', results: number): number;
export function preview(mine: number, rival: number, source: 'friend' | 'bot', results: number): { win: number; draw: number; loss: number }; // rounded differences
export function afterExam(mine: number, grade: { from: number; to: number }, passed: boolean): number;
export function afterPlacement(mine: number, test: number, results: number): number;

// shared/classic/school/net.ts  [server]
export interface RatingStep { at: number; elo: number; change: number; why: EloSource; /** Name of the rival, or the class of an exam. */ rival?: string; /** Game id. */ ref?: string }
export interface RatingCard { elo: number; /** Rated results so far. */ results: number; peak: number; /** Oldest first, at most 100. */ log: RatingStep[] }
export interface SchoolState {
  elo: number; results: number;
  /** 1-8, null before the level test. */ grade: number | null;
  placed: { at: number; elo: number } | null;
  /** Lesson id -> stars. */ done: Record<string, 1 | 2 | 3>;
  /** By class. */ exams: Record<string, { passed: boolean; tries: number }>;
  /** Finished games in the archive, by cast id. `longest`: my own moves in the longest one. */ bots: Record<string, { won: number; drawn: number; lost: number; longest: number }>;
}
export type Start = 'none' | 'new' | 'casual' | 'club';
export interface PlacementRequest { start: Start; answers: { id: string; ok: boolean }[] }
export interface PlacementResponse { test: number; grade: number; rating: [number, number]; state: SchoolState }
export interface ExamRequest { grade: number; right: number; of: number; /** Random, so that a repeated request counts once. */ key: string }
export interface ExamResponse { passed: boolean; /** null when it did not count. */ rating: [number, number] | null; state: SchoolState }
export interface DailyResult { solved: boolean; wrong: number; hints: number; ms: number }
export interface DailyView {
  day: string; today: string; puzzle: Puzzle; mine: DailyResult | null;
  /** Who solved it, first come first. */ solvers: (Friend & { clean: boolean })[];
  streak: { now: number; best: number };
}
export interface DailyMonth { month: string; days: Record<string, 'clean' | 'solved' | 'late' | 'seen'> }

// GET  /api/klasik/puan?oyuncu=p2            -> RatingCard (me when absent)
// GET  /api/klasik/okul                      -> SchoolState
// POST /api/klasik/okul/yerlestirme          PlacementRequest -> PlacementResponse
// POST /api/klasik/okul/ders                 { id, stars } -> SchoolState
// POST /api/klasik/okul/sinav                ExamRequest -> ExamResponse
// GET  /api/klasik/bulmaca?gun=2026-12-25    -> DailyView (today when absent)
// POST /api/klasik/bulmaca                   { day } & DailyResult -> DailyView
// GET  /api/klasik/bulmaca/ay?ay=2026-12     -> DailyMonth
// Added to what exists: SaveResponse.rating?: [number, number] | null; GameSummary.change?: RatingChange | null;
// ClassicTable.players[].results: number and .grade: number | null.

// client/src/classic/school/api.ts  [server]: `school` with one function per address above, built like `archive` in play/archive.ts.

// shared/classic/school/puzzle.ts  [puzzles]
export interface Puzzle { id: string; fen: string; moves: Uci[]; /** Lichess's. */ rating: number; themes: Theme[] }
export type Theme = 'mateIn1' | 'mateIn2' | 'mateIn3' | 'hangingPiece' | 'fork' | 'pin' | 'skewer' | 'discoveredAttack' | 'doubleCheck' | 'backRankMate' | 'smotheredMate'
  | 'capturingDefender' | 'deflection' | 'attraction' | 'intermezzo' | 'interference' | 'clearance' | 'sacrifice' | 'trappedPiece' | 'quietMove' | 'defensiveMove'
  | 'zugzwang' | 'promotion' | 'kingsideAttack' | 'exposedKing' | 'pawnEndgame' | 'rookEndgame' | 'queenEndgame' | 'bishopEndgame' | 'knightEndgame';
export const THEME_NAMES: Record<Theme, string>;                                                    // Turkish, for texts
export function eloOf(rating: number): number;
export function ratingOf(elo: number): number;                                                       // the way back
// shared/classic/school/placement.ts  [puzzles]
export const QUESTIONS = 12;
export function estimate(start: Start, answers: { id: string; ok: boolean }[]): { elo: number; spread: number };
export function nextQuestion(start: Start, answers: { id: string; ok: boolean }[], random: () => number): Puzzle;
// shared/classic/school/daily.ts  [puzzles]
export function dayOf(time: number): string;                                                        // Istanbul
export const FIRST_DAY = '2025-01-01';
export function dailyPuzzle(day: string): Puzzle | null;                                             // null before the first day
// client/src/classic/puzzle/pool.ts  [puzzles]
export function draw(themes: Theme[], elo: { from: number; to: number }, count: number, avoid?: ReadonlySet<string>): Promise<Puzzle[]>;
// client/src/classic/puzzle/usePuzzle.ts  [puzzles]: everything about solving one, without any layout.
export interface PuzzleEnd { ok: boolean; wrong: number; hints: number; ms: number; shown: boolean }
export function usePuzzle(puzzle: Puzzle, mode: 'learn' | 'test', onEnd: (end: PuzzleEnd) => void): {
  board: BoardProps; me: Color;
  stage: 'coming' | 'ask' | 'wrong' | 'reply' | 'solved' | 'failed' | 'shown';                       // `test`: the first wrong move fails it
  hintsLeft: number; hint(): void; show(): void;
};
// client/src/classic/puzzle/Desk.tsx  [puzzles]: board at full height on the left and a panel beside it; on a phone board on top, panel below, buttons within reach.
export function Desk(p: { board: BoardProps; /** Perihan's bubble. */ says: ComponentChildren; mood?: 'calm' | 'happy' | 'sad'; children?: ComponentChildren; /** Buttons. */ actions?: ComponentChildren }): JSX.Element;

// shared/classic/school/plan.ts  [lessons 1-4]: the table of section 2 as data.
export type PlanNode = { t: 'lesson'; id: string; title: string } | { t: 'game'; bot: CastId; text: string };
export interface Grade { n: number; title: string; text: string; from: number; to: number; nodes: PlanNode[]; exam: { themes: Theme[] } }
export const GRADES: readonly Grade[];
// shared/classic/school/lesson.ts  [lessons 1-4]
export interface Lesson { id: string; title: string; /** "Bu dersten sonra …" in one sentence. */ goal: string; steps: Step[]; /** What to look for in one's own games. */ take: string }
type Shown = { fen: string; text: string; /** Seen from; the side to move when absent. */ side?: Color; arrows?: BoardArrow[]; marks?: BoardMark[] };
export type Step =
  | (Shown & { t: 'tell'; /** Played on the board while she talks. */ line?: Uci[] })
  | (Shown & { t: 'move'; /** Every accepted move with her answer. */ good: Record<Uci, string>; bad?: Record<Uci, string>; otherwise: string; hint: string; /** What follows by itself after the good move. */ then?: Uci[] })
  | (Shown & { t: 'collect'; from: Square; targets: Square[]; /** Fewest moves. */ best: number })    // one piece picks up all marked squares, the other side does not move
  | (Shown & { t: 'choose'; options: { text: string; right?: true; why: string }[] })
  | { t: 'puzzles'; text: string; themes: Theme[]; /** Elo, not Lichess rating. */ from: number; to: number; count: number }
  | (Shown & { t: 'finish'; side: Color; goal: 'mate' | 'win' | 'draw'; /** At most so many moves of mine. */ moves: number; hint: string }); // play it out against the engine
export function lessonsOf(grade: number): Promise<Lesson[]>;                                          // one file per class, lessons/s1.ts … s8.ts, imported when needed
```

Addresses: `/klasik/ders` the path, `/klasik/ders/seviye` the level test, `/klasik/ders/<lesson id>` a lesson, `/klasik/ders/sinav` the exam of the present class, `/klasik/ders/zayif` the weak spot, `/bulmaca[/day]` the daily puzzle.

## 6. Look

The corner of the coffeehouse where Perihan has hung up her blackboard: dark green board in a walnut frame, chalk lines for the path, the nodes are things from the room (tiles with a piece for lessons, the portrait of a regular for games, a red-pen exam sheet). Same materials, type and buttons as the rest of Klasik; no confetti, no hearts, no streak pressure. The slip is a page torn from the notebook.

## 7. Quality

- Elo: arithmetic, exact numbers for each source, first-time and repeat rules, a game sent twice counts once, old archives keep their ratings and get their log.
- Level test: simulated players from 300 to 2200 land within 200 of their strength on average, and nobody ends more than 450 away in 95 of 100 runs.
- Puzzles: every stored one is legal from start to end, mates where it says so, no position twice; every weekday in its range.
- Lessons: see 2.2, proven by a test with the engine for every step of every lesson.
- Server parts over the real worker, like the archive tests: another player's data cannot be written, nonsense is refused, days in the future are refused.
- Screens from 320 px up, keyboard and screen reader like the rest of Klasik.
