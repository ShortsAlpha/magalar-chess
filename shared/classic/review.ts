import { chanceFor, clamp, mateFor, moveAccuracy, phaseStarts, sideReview } from './maths';
import { offer } from './motifs';
import type { Book } from './openings';
import { type Move, other, type Played, Pos, VALUE } from './pos';
import { REVIEW_VERSION, type Color, type EngineLine, type MoveClass, type OpeningInfo, type PlyReview, type Review, type Score, type Uci } from './types';

/** From a game to a review: which positions the engine looks at, how long, and what its numbers mean. No texts here, see coach.ts. */

export interface Job {
  startFen: string;
  moves: Uci[];
  /** MultiPV. */
  lines: number;
  nodes: number;
  /** Upper limit in ms, for slow machines. */
  ms: number;
  /** Look only at these moves. */
  only?: Uci[];
}
/** An AbortSignal; spelled out because the shared code knows no DOM. */
export interface Cancel { readonly aborted: boolean; throwIfAborted(): void }
/** Best line first, scores from White's side. */
export type Analyse = (job: Job, signal?: Cancel) => Promise<EngineLine[]>;

export interface Progress {
  pass: 1 | 2;
  /** 0-1 over both passes. */
  part: number;
  /** The review so far. `plies` ends where the engine has not been yet. */
  review: Review;
  final: boolean;
}
export interface ReviewOptions {
  startFen: string;
  moves: Uci[];
  analyse: Analyse;
  engine: string;
  book?: Book | null;
  /** For slow machines: the same depth, whatever time it takes. */
  patient?: boolean;
  /** How many positions may be worked on at once. */
  width?: number;
  signal?: Cancel;
  onProgress?(p: Progress): void;
}

export const PASS1 = { lines: 2, nodes: 70_000, ms: 1_200 };
export const PASS2 = { lines: 3, nodes: 600_000, ms: 5_000 };
/** The second pass looks at no more positions than this, the most telling first. */
const DEEP_LIMIT = 44;

/** A game replayed for the coach. */
export function replay(startFen: string, moves: readonly Uci[]): { positions: Pos[]; steps: Played[] } {
  const positions = [Pos.from(startFen)];
  const steps: Played[] = [];
  for (const uci of moves) {
    const before = positions.at(-1)!;
    const move = before.move(uci);
    if (!move) throw new Error(`illegal move ${uci} in ${before.fen()}`);
    const after = before.play(move);
    steps.push({ before, move, after });
    positions.push(after);
  }
  return { positions, steps };
}

/** Winning chance for `c` in a position, also when the game is over there. */
export function chanceAt(pos: Pos, lines: readonly EngineLine[] | undefined, c: Color): number | null {
  const score = lines?.[0]?.score;
  if (score) return chanceFor(score, c);
  if (lines === undefined) return null;
  return pos.mated() ? (pos.turn === c ? 0 : 100) : 50;
}

interface Judged extends PlyReview { /** Worth a deeper look, 0 = no. */ doubt: number; gift?: Uci }

const legalCount = new WeakMap<Pos, number>();
const choices = (pos: Pos) => { let n = legalCount.get(pos); if (n === undefined) legalCount.set(pos, (n = pos.moves().length)); return n; };

function retakes(step: Played, prev: Played | undefined): boolean {
  return !!step.move.captured && !!prev?.move.captured && prev.move.to === step.move.to;
}

/** One move, judged by the engine's view of the position before and after it. */
export function judge(step: Played, prev: Played | undefined, prevPly: PlyReview | undefined, before: EngineLine[], after: EngineLine[] | undefined, inBook: boolean, taken?: EngineLine): Judged {
  const side = step.move.piece.c;
  const uci = uciName(step.move);
  const san = step.before.san(step.move);
  const best = before[0];
  const w0 = chanceAt(step.before, before, side) ?? 50;
  const raw = chanceAt(step.after, after, side) ?? w0;
  const first = best?.pv[0] === uci;
  const loss = first ? 0 : Math.max(0, w0 - raw);
  const mate0 = mateFor(best?.score, side), mate1 = step.after.mated() ? 0 : mateFor(after?.[0]?.score, side);
  const second = before[1] ? chanceFor(before[1].score, side) : null;
  const gap = second === null ? 0 : w0 - second;
  const base = { uci, san, before: w0, after: raw, loss, accuracy: moveAccuracy(loss) };

  if (choices(step.before) === 1) return { ...base, loss: 0, accuracy: 100, cls: 'forced', doubt: 0 };
  // The table also knows famous blunders; those are judged like any other move.
  if (inBook && loss <= 10 && !step.after.mated()) return { ...base, loss: Math.min(loss, 2), accuracy: moveAccuracy(Math.min(loss, 2)), cls: 'book', doubt: 0 };

  const walksIntoMate = mate1 !== null && mate1 < 0 && !(mate0 !== null && mate0 < 0);
  const letsMateGo = mate0 !== null && mate0 > 0 && !(mate1 !== null && mate1 >= 0);
  let cls: MoveClass = loss < 0.4 ? 'best' : loss <= 2 ? 'excellent' : loss <= 5 ? 'good' : loss <= 10 ? 'inaccuracy' : loss <= 20 ? 'mistake' : 'blunder';

  // Mate changes the picture where the winning chance alone hardly moves.
  if (walksIntoMate && cls !== 'blunder') cls = w0 >= 12 ? 'blunder' : w0 >= 4 ? 'mistake' : 'inaccuracy';
  if (letsMateGo && mate0 <= 3 && (cls === 'best' || cls === 'excellent' || cls === 'good')) cls = 'inaccuracy';

  // The other side had just erred and the gift goes back unopened. Only where there was something to win, and not when
  // the move itself loses the game: then it is an ordinary mistake.
  const gift = prevPly && prevPly.cls !== 'book' ? prevPly.loss : 0;
  if (prevPly && !walksIntoMate && ((gift > 8 && loss > 5 && loss >= 0.55 * gift && w0 >= 50 && raw >= 25 && raw >= 100 - prevPly.before - 5) || (letsMateGo && mate0 <= 3 && gift > 0 && raw >= 50))) cls = 'miss';

  // Sacrifices and only moves, both only when nearly nothing better existed.
  let gave: Uci | undefined;
  const held = first ? w0 : raw;
  if (loss <= 2 && held >= 45) {
    const offered = offer(step);
    if (offered) {
      const rest = before.find((l) => l.pv[0] !== uci);
      const without = rest ? chanceFor(rest.score, side) : 0;
      const restMates = rest ? (mateFor(rest.score, side) ?? 0) > 0 : false;
      const mates = mate1 !== null && mate1 >= 0;
      const needed = without < 88 || (mates && !restMates && VALUE[offered.piece.piece.t] >= 5 && without < 99.5);
      const dying = offered.piece.s === step.move.to && doomed(step.before, step.move.from);
      // A piece that was already under attack and simply stays is a gift only when it is the queen.
      const s = offered.piece.s;
      const fresh = s === step.move.to || offered.piece.piece.t === 'q' || step.before.checked() || step.before.pass().exchange(s) <= 0;
      if (needed && fresh && !dying && !regains(step.after, offered.take, side)) {
        gave = uciName(offered.take);
        // Taking must really be answered: with the capture on the board the mover still stands well.
        const proof = taken ? chanceFor(taken.score, side) : null;
        if (proof === null || proof >= Math.max(45, held - 12)) cls = 'brilliant';
      }
    }
  }
  if (cls === 'best' && first && gap >= 10 && w0 >= 40 && second! < 75 && mate0 !== 1 && !retakes(step, prev) && step.move.promo !== 'q'
    && !(step.move.captured && step.before.gain(step.move) >= 2)
    && !(step.before.checked() && choices(step.before) <= 5) && !flees(step)) cls = 'great';

  const doubt = Math.max(
    loss > 2 ? loss + 6 : 0,
    first && gap >= 7 && w0 >= 35 && second! < 80 ? 10 + gap / 4 : 0,
    gave ? 60 : 0,
    walksIntoMate || letsMateGo ? 30 : 0,
    cls === 'miss' ? 25 : 0,
  );
  return { ...base, cls, doubt, ...(gave ? { gift: gave } : {}), ...(taken && cls === 'brilliant' ? { taken } : {}) };
}
const uciName = (m: Move): Uci => 'abcdefgh'[m.from & 7]! + ((m.from >> 3) + 1) + 'abcdefgh'[m.to & 7]! + ((m.to >> 3) + 1) + (m.promo ?? '');

/** Rook or queen is attacked and steps aside: everybody finds that. */
function flees({ before, move }: Played): boolean {
  return !move.captured && VALUE[move.piece.t] >= 5 && move.piece.t !== 'k' && !before.checked() && before.pass().exchange(move.from) > 0;
}
/** The piece was lost anyway: attacked, and no square is safe. Selling it dearly is good technique, not brilliance. */
function doomed(pos: Pos, s: number): boolean {
  if (pos.pass().checked(pos.turn) || pos.pass().exchange(s) <= 0) return false;
  return pos.movesFrom(s).every((m) => pos.play(m).exchange(m.to) > 0);
}
/** The offer is only half of a trade: after the capture an equal piece can be taken at once. */
function regains(after: Pos, take: Move, side: Color): boolean {
  const pos = after.play(take);
  if (pos.turn !== side) return false;
  const back = pos.bestCapture();
  return !!back && back.move.captured!.t !== 'p' && back.gain >= VALUE[take.captured!.t] - 1 && back.move.to !== take.to;
}

export async function makeReview(o: ReviewOptions): Promise<Review> {
  const { startFen, moves, analyse, book, signal, onProgress } = o;
  const patience = o.patient ? 6 : 1;
  const quick = { ...PASS1, ms: PASS1.ms * patience }, slow = { ...PASS2, ms: PASS2.ms * patience };
  const { positions, steps } = replay(startFen, moves);
  const n = steps.length;
  const lines: (EngineLine[] | undefined)[] = positions.map((p) => (choices(p) ? undefined : []));
  const taken: (EngineLine | undefined)[] = [];
  const madeAt = new Date().toISOString();

  let known = 0;
  let opening: OpeningInfo | null = null;
  if (book) {
    if (book.has(positions[0]!.key())) while (known < n && book.has(positions[known + 1]!.key())) known++;
    for (let i = known; i > 0 && !opening; i--) {
      const hit = book.name(positions[i]!.key());
      if (hit) opening = { ...hit, plies: known };
    }
  }
  const marks = phaseStarts(positions);
  const first = positions[0]!.turn;

  let judged: Judged[] = [];
  const build = (): Review => {
    judged = [];
    for (let i = 0; i < n && lines[i] && lines[i + 1]; i++) judged.push(judge(steps[i]!, steps[i - 1], judged[i - 1], lines[i]!, lines[i + 1], i < known, taken[i]));
    // A combination is praised where it begins, not again on every check that follows from it.
    const flow = new Set<number>();
    judged.forEach((p, i) => {
      if (p.cls !== 'great') return;
      const own = judged[i - 2];
      if (own && steps[i - 1]!.before.checked() && (own.cls === 'brilliant' || own.cls === 'great' || flow.has(i - 2))) { p.cls = 'best'; flow.add(i); }
    });
    const plies = judged.map(({ doubt: _, gift: __, ...ply }): PlyReview => ply);
    return {
      version: REVIEW_VERSION, engine: o.engine, madeAt, startFen, plies,
      lines: lines.map((l) => l ?? []),
      opening, ...marks,
      white: sideReview(plies, 'w', first, marks),
      black: sideReview(plies, 'b', first, marks),
      moments: moments(plies, steps),
    };
  };

  let total = lines.filter((l) => !l).length * PASS1.nodes, done = 0;
  // Pass 1 ends at 45 % of the bar until we know how much pass 2 has to do.
  let part = 0;
  let lastReport = 0;
  const report = (pass: 1 | 2, force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastReport < 160) return;
    lastReport = now;
    onProgress({ pass, part, review: build(), final: false });
  };

  const run = async <T>(items: T[], work: (item: T) => Promise<void>) => {
    let next = 0;
    const lane = async () => { while (next < items.length) { signal?.throwIfAborted(); await work(items[next++]!); } };
    await Promise.all(Array.from({ length: clamp(o.width ?? 1, 1, 8) }, lane));
  };

  await run(lines.flatMap((l, i) => (l ? [] : [i])), async (i) => {
    lines[i] = trim(await analyse({ startFen, moves: moves.slice(0, i), ...quick }, signal));
    done += PASS1.nodes;
    part = 0.3 * (done / total);
    report(1);
  });
  build();

  // Pass 2: doubtful moves need both their positions; a sacrifice also needs the answer to taking it.
  const doubts = judged.map((p, i) => ({ i, doubt: p.doubt })).filter((d) => d.doubt > 0).sort((a, b) => b.doubt - a.doubt);
  const deep = new Set<number>();
  for (const { i } of doubts) {
    if (deep.size >= DEEP_LIMIT) break;
    for (const k of [i, i + 1]) if (lines[k]?.length) deep.add(k);
  }
  const gifts = doubts.filter(({ i }) => judged[i]!.gift).map(({ i }) => i);
  const jobs = [...[...deep].sort((a, b) => a - b).map((i) => ({ i, take: false })), ...gifts.map((i) => ({ i, take: true }))];
  total = jobs.length;
  done = 0;
  await run(jobs, async ({ i, take }) => {
    if (take) {
      const accept = judged[i]?.gift;
      if (accept) taken[i] = await answer(i, accept);
    } else lines[i] = trim(await analyse({ startFen, moves: moves.slice(0, i), ...slow }, signal));
    done++;
    part = 0.3 + 0.7 * (done / total);
    report(2);
  });
  async function answer(i: number, accept: Uci): Promise<EngineLine | undefined> {
    const after = [...moves.slice(0, i + 1), accept];
    const [line] = trim(await analyse({ startFen, moves: after, lines: 1, nodes: PASS2.nodes / 2, ms: slow.ms / 2 }, signal));
    if (line) return { ...line, pv: [accept, ...line.pv] };
    // Taking ends the game at once.
    const end = replay(startFen, after).positions.at(-1)!;
    const score: Score = end.mated() ? { mate: end.turn === 'w' ? -1 : 1 } : { cp: 0 };
    return { score, depth: 0, pv: [accept] };
  }
  build();
  // The deeper look may have found a sacrifice the first one missed.
  const late = judged.flatMap((p, i) => (p.gift && !taken[i] ? [i] : []));
  await run(late, async (i) => { taken[i] = await answer(i, judged[i]!.gift!); });

  const review = build();
  part = 1;
  onProgress?.({ pass: 2, part, review, final: true });
  return review;
}

const trim = (lines: EngineLine[]): EngineLine[] => lines.map((l, i) => ({ score: l.score, depth: l.depth, pv: l.pv.slice(0, i ? 8 : 16) }));

const WEIGHT: Partial<Record<MoveClass, number>> = { blunder: 14, brilliant: 45, miss: 12, mistake: 4, great: 9 };
/** The three to five half-moves worth a card. */
export function moments(plies: readonly PlyReview[], steps: readonly Played[]): number[] {
  const rated = plies.map((p, i) => {
    const w = WEIGHT[p.cls];
    if (w === undefined) return { i, x: 0 };
    // A slip in a game that was long decided is no turning point.
    const alive = p.before > 8 && p.after < 92;
    return { i, x: p.cls === 'brilliant' ? w : p.cls === 'great' ? w : (alive ? 1 : 0.35) * (w + p.loss) };
  }).filter((r) => r.x >= 8).sort((a, b) => b.x - a.x);
  const picks: number[] = [];
  // One good idea is one moment: another "only move" right beside it adds nothing.
  for (const { i } of rated) if (picks.length < 5 && !(plies[i]!.cls === 'great' && picks.some((k) => Math.abs(k - i) <= 6))) picks.push(i);
  // Quiet games still have a moment: the largest loss of either side.
  for (const p of plies.map((q, i) => ({ i, x: q.loss })).filter((q) => q.x > 3).sort((a, b) => b.x - a.x)) {
    if (picks.length >= 3) break;
    if (!picks.includes(p.i)) picks.push(p.i);
  }
  const last = steps.length - 1;
  if (picks.length < 5 && last >= 0 && steps[last]!.after.mated() && !picks.includes(last) && plies.length === steps.length) picks.push(last);
  return picks.sort((a, b) => a - b);
}

/** The engine had too little time for this one: a slow or busy machine. A normal review looks 13 or more half-moves deep. */
export function shallow(review: Review): boolean {
  const depths = review.lines.flatMap((l) => (l[0] && l[0].score.mate === undefined ? [l[0].depth] : [])).sort((a, b) => a - b);
  return depths.length >= 6 && depths[depths.length >> 1]! < 11;
}
/** A review of an older version, judged again from the engine lines it already has. */
export function renew(old: Review, book: Book | null): Promise<Review> {
  const moves = old.plies.map((p) => p.uci);
  return makeReview({
    startFen: old.startFen, moves, engine: old.engine, book,
    analyse: async (job) => {
      const i = job.moves.length;
      // One line is asked for only to see what follows when a sacrifice is taken.
      const taken = job.lines === 1 ? old.plies[i - 2]?.taken : undefined;
      if (job.lines === 1) return taken && taken.pv[0] === job.moves[i - 1] ? [{ ...taken, pv: taken.pv.slice(1) }] : [];
      return old.lines[i] ?? [];
    },
  }).then((r) => ({ ...r, madeAt: old.madeAt }));
}

export const colorOf = (review: Review, ply: number): Color => {
  const first: Color = review.startFen.split(' ')[1] === 'b' ? 'b' : 'w';
  return ply % 2 ? other(first) : first;
};
/** Number as printed before a move: "5." or "5…". */
export function plyNumber(review: Pick<Review, 'startFen'>, ply: number): string {
  const [, turn, , , , full] = review.startFen.split(' ');
  const half = (Number(full) || 1) * 2 + (turn === 'b' ? 1 : 0) + ply;
  return `${half >> 1}${half % 2 ? '…' : '.'}`;
}
