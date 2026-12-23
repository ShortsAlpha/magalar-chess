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
  /** The position after a sacrifice has been taken; not one of the game. */
  aside?: true;
  /** Neighbouring positions share a lane: the engine that has just seen the next one already knows much about this one. */
  lane?: number;
}
/** An AbortSignal; spelled out because the shared code knows no DOM. */
export interface Cancel { readonly aborted: boolean; throwIfAborted(): void }
/** Best line first, scores from White's side. */
export type Analyse = (job: Job, signal?: Cancel) => Promise<EngineLine[]>;

export interface Progress {
  pass: 1 | 2;
  /** 0-1 over both passes. */
  part: number;
  /** The review so far. `plies` ends where the engine has not been yet; in pass 2 it is complete, but labels may still change. */
  review: Review;
  /** What is known of every position, from a first glance on; null where nobody has looked. */
  scores: (Score | null)[];
  /** For every half-move whether its label and text are final. */
  sure: boolean[];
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
  /** Begin with a glance at every position, so that the curve is there at once. Never part of the result. */
  glance?: boolean;
  signal?: Cancel;
  onProgress?(p: Progress): void;
}

/**
 * One line at a time. Three lines together cost two to three times as much for the same depth, and a label needs only the
 * best one. The runner-up is asked for by itself where it matters: for only moves, sacrifices and the answer to a mistake.
 */
const GLANCE = 3_000;
export const PASS1 = { nodes: 40_000, ms: 1_200 };
/** Nobody asks what the engine thinks of book moves; this finds the famous blunders among them. */
const BOOKISH = 8_000;
/** The second pass: a closer look at everything in doubt, and the full one where much depends on it or the first two disagree. */
export const PASS2 = { nodes: 260_000, check: 110_000, second: 60_000, ms: 5_000 };
/** The second pass looks at no more positions than this, the most telling first. */
const DEEP_LIMIT = 44;
/** From this doubt on a move gets the full look at once: mistakes, mates, sacrifices, chances missed. */
const TELLING = 15;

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

  const matedNow = mate1 !== null && mate1 < 0 && !(mate0 !== null && mate0 < 0);
  // When the engine would have played the same, it has only seen the mate one move later: the game was lost before.
  // Unless the mate is short and the position was playable: then the first look was blind (Réti's 9.Qd8+).
  const walksIntoMate = matedNow && (!first || (mate1 >= -5 && w0 >= 35));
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
  // What it really led to must still stand above the runner-up (17.Qa6 before Morphy's 17…Qxf3 does not).
  if (cls === 'best' && first && gap >= 10 && raw - second! >= 5 && w0 >= 40 && second! < 75 && mate0 !== 1 && !retakes(step, prev) && step.move.promo !== 'q'
    && !(step.move.captured && step.before.gain(step.move) >= 2)
    && !(step.before.checked() && choices(step.before) <= 5) && !flees(step)) cls = 'great';

  const doubt = Math.max(
    loss > 2 ? loss + 6 : 0,
    // Its own first choice, and yet it likes the position less afterwards: one of the two looks was too short.
    first && !inBook && w0 - raw > 4 ? 6 + w0 - raw : 0,
    first && gap >= 7 && w0 >= 35 && second! < 80 ? 10 + gap / 4 : 0,
    gave ? 60 : 0,
    matedNow || letsMateGo ? 30 : 0,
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

/** Close to the border of another label, or it has just crossed one. */
function shaky(p: Judged, was: MoveClass | undefined): boolean {
  return (was !== undefined && was !== p.cls) || [5, 10, 20].some((x) => Math.abs(p.loss - x) < 1);
}
/** What a position with a single legal move is worth, told by the line that begins after that move. */
function throughForced({ move, before, after }: Played, next: EngineLine | undefined): EngineLine {
  const uci = uciName(move), side = before.turn;
  if (!next) return { score: after.mated() ? { mate: side === 'w' ? 1 : -1 } : { cp: 0 }, depth: 0, pv: [uci] };
  const { score } = next;
  // Whoever mates has made one move more by then.
  const own = score.mate !== undefined && score.mate > 0 === (side === 'w');
  return { score: own ? { mate: score.mate! + (side === 'w' ? 1 : -1) } : score, depth: next.depth, pv: [uci, ...next.pv].slice(0, 16) };
}

export async function makeReview(o: ReviewOptions): Promise<Review> {
  const { startFen, moves, analyse, book, signal, onProgress } = o;
  const patience = o.patient ? 6 : 1, width = clamp(o.width ?? 1, 1, 8);
  const { positions, steps } = replay(startFen, moves);
  const n = steps.length;
  const lines: (EngineLine[] | undefined)[] = positions.map((p) => (choices(p) ? undefined : []));
  const taken: (EngineLine | undefined)[] = [];
  const glances: (Score | undefined)[] = [];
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

  const ask = async (i: number, nodes: number, lane?: number, only?: Uci[]): Promise<EngineLine | undefined> =>
    trim(await analyse({ startFen, moves: moves.slice(0, i), lines: 1, nodes, ms: (nodes > 100_000 ? PASS2.ms : PASS1.ms) * patience, ...(only ? { only } : {}), ...(lane === undefined ? {} : { lane }) }, signal))[0];
  /** Nodes behind the best line and behind the runner-up of a position. */
  const seen = new Map<number, number>(), seen2 = new Map<number, number>();
  /** The best line; what was best before stays as an alternative. */
  const look = async (i: number, nodes: number, lane: number) => {
    const best = await ask(i, nodes, lane);
    if (!best) return;
    lines[i] = [best, ...(lines[i] ?? []).filter((l) => l.pv[0] !== best.pv[0])].slice(0, 3);
    seen.set(i, nodes);
  };
  /** The best line without the best move. */
  const lookPast = async (i: number, nodes: number, lane: number) => {
    const best = lines[i]?.[0];
    if (!best) return;
    const rest = positions[i]!.moves().filter((m) => !m.promo || m.promo === 'q').map(uciName).filter((u) => u !== best.pv[0]);
    if (!rest.length) return;
    const next = await ask(i, nodes, lane, rest);
    if (next && lines[i]![0] === best) lines[i] = [best, next, ...lines[i]!.slice(1).filter((l) => l.pv[0] !== next.pv[0])].slice(0, 3);
    seen2.set(i, nodes);
  };
  /** The side to move has one legal move: what the next position is worth, this one is worth too. */
  const forced = (i: number) => i < n && choices(positions[i]!) === 1;
  const pullForced = () => { for (let i = n - 1; i >= 0; i--) if (forced(i) && lines[i + 1]) lines[i] = [throughForced(steps[i]!, lines[i + 1]![0])]; };

  let spent = 0, planned = 1;
  let lastReport = 0;
  /** Looked at for the last time. */
  const settled = lines.map((l) => !!l);
  const report = (pass: 1 | 2, force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastReport < 160) return;
    lastReport = now;
    pullForced();
    const review = build();
    onProgress({
      pass, part: Math.min(0.99, spent / planned), review, final: false,
      scores: positions.map((p, i) => lines[i]?.[0]?.score ?? (choices(p) ? glances[i] ?? null : null)),
      sure: steps.map((_, i) => pass === 2 && settled[i]! && settled[i + 1]!),
    });
  };
  /** `take` hands out the work, lane by lane, until there is none. */
  const crew = async (take: (lane: number) => number | undefined, work: (i: number, lane: number) => Promise<void>) => {
    await Promise.all(Array.from({ length: width }, async (_, lane) => {
      for (;;) {
        signal?.throwIfAborted();
        const i = take(lane);
        if (i === undefined) return;
        await work(i, lane);
      }
    }));
  };

  // Every lane gets a stretch of the game and walks it backwards, so that the engine meets positions it has just thought about.
  const open = lines.flatMap((l, i) => (l || forced(i) ? [] : [i]));
  const size = Math.ceil(open.length / width) || 1;
  const owner = new Map(open.map((i, k) => [i, Math.floor(k / size)]));
  const stretches = () => {
    const mine = Array.from({ length: width }, (_, lane) => open.filter((i) => owner.get(i) === lane));
    // Whoever is done early helps the one with the most left, from the far end.
    return (lane: number) => mine[lane]!.pop() ?? mine.reduce((a, b) => (b.length > a.length ? b : a)).shift();
  };
  const cost = (i: number) => (i < known ? BOOKISH : PASS1.nodes);
  planned = open.reduce((sum, i) => sum + cost(i), 0) * 3.5;
  if (o.glance) {
    // From left to right, as the curve is read.
    let next = 0;
    await crew(() => open[next++], async (i, lane) => {
      const line = await ask(i, GLANCE, lane);
      if (line) glances[i] = line.score;
      report(1);
    });
    report(1, true);
  }
  await crew(stretches(), async (i, lane) => {
    await look(i, cost(i), lane);
    spent += cost(i);
    report(1);
  });
  pullForced();
  build();

  // Pass 2: a move is judged by the positions before and after it, so both get the same look.
  // Where the runner-up decides (only moves, sacrifices), it gets as much as the best.
  interface Wish { i: number; /** The best line, or the runner-up. */ past: boolean; nodes: number; weight: number }
  let before: (MoveClass | undefined)[] = judged.map((p) => p.cls);
  const wishes = (): Wish[] => {
    const want = new Map<string, Wish>();
    const wish = (i: number, past: boolean, nodes: number, weight: number) => {
      if (((past ? seen2 : seen).get(i) ?? 0) >= nodes || !lines[i]?.length) return;
      const id = `${i}${past}`, had = want.get(id);
      want.set(id, { i, past, nodes: Math.max(nodes, had?.nodes ?? 0), weight: Math.max(weight, had?.weight ?? 0) });
    };
    const places = new Set<number>();
    for (const { i, doubt } of judged.map((p, i) => ({ i, doubt: p.doubt })).filter((d) => d.doubt > 0).sort((a, b) => b.doubt - a.doubt)) {
      if (places.size >= DEEP_LIMIT) break;
      const p = judged[i]!, full = doubt >= TELLING || shaky(p, before[i]);
      let next = i + 1;
      while (forced(next)) next++;
      for (const k of [i, next]) { places.add(k); wish(k, false, full ? PASS2.nodes : PASS2.check, doubt); }
      if (p.gift || (p.uci === lines[i]?.[0]?.pv[0])) wish(i, true, PASS2.check, doubt - 0.5);
      // A mistake often has two good answers, and the second may explain more.
      else if (p.loss > 5) wish(next, true, PASS2.second, doubt - 0.2);
    }
    return [...want.values()];
  };
  /** Before any of that: whose first choice stands so far above the rest that it may have been the only move? */
  const chosen = judged.flatMap((p, i) => (i >= known && p.uci === lines[i]?.[0]?.pv[0] && p.before >= 35 && p.cls !== 'forced' && !steps[i]!.after.mated() ? [i] : []));
  const gave = judged.flatMap((p, i) => (p.loss <= 2.5 && p.after >= 45 && offer(steps[i]!) && !chosen.includes(i) ? [i] : []));
  planned = spent + (chosen.length + gave.length) * PASS1.nodes / 2 + PASS2.nodes * 26;
  const singles = [...chosen, ...gave].sort((a, b) => b - a);
  report(2, true);
  await crew((lane) => { const k = singles.findIndex((i) => owner.get(i) === lane); return singles.splice(Math.max(0, k), 1)[0]; }, async (i, lane) => {
    await lookPast(i, PASS1.nodes / 2, lane);
    spent += PASS1.nodes / 2;
    report(2);
  });
  build();

  for (let round = 0; round < 3; round++) {
    // The most telling first. Of two neighbours the later one, so that the earlier can use what the engine has just learnt.
    const todo = wishes().sort((a, b) => b.weight - a.weight || Number(a.past) - Number(b.past) || b.i - a.i);
    const gifts = judged.flatMap((p, i) => (p.gift && !taken[i] ? [i] : []));
    if (!todo.length && !gifts.length) break;
    planned = spent + todo.reduce((sum, t) => sum + t.nodes, 0) + gifts.length * PASS2.check + (round ? 0 : PASS2.nodes * 3);
    const mark = () => { const i = new Set(todo.map((t) => t.i)); busy.forEach((k) => i.add(k)); settled.forEach((_, k) => { let at = k; while (forced(at)) at++; settled[k] = !i.has(at); }); };
    const busy = new Set<number>();
    before = judged.map((p) => p.cls);
    mark();
    report(2, true);
    const now = new Map<number, Wish>();
    await crew((lane) => {
      // Among the next few rather one from the own stretch, but never two lanes at the same position.
      const near = todo.slice(0, width * 2);
      const k = [near.findIndex((t) => owner.get(t.i) === lane && !busy.has(t.i)), near.findIndex((t) => !busy.has(t.i)), todo.length ? 0 : -1].find((x) => x >= 0);
      if (k === undefined) return gifts.length ? -1 - gifts.shift()! : undefined;
      const t = todo.splice(k, 1)[0]!;
      busy.add(t.i);
      now.set(lane, t);
      return t.i;
    }, async (i, lane) => {
      if (i < 0) {
        const accept = judged[-1 - i]?.gift;
        if (accept) taken[-1 - i] = await answer(-1 - i, accept);
        spent += PASS2.check;
      } else {
        const t = now.get(lane)!;
        await (t.past ? lookPast : look)(i, t.nodes, lane);
        spent += t.nodes;
        busy.delete(i);
        mark();
      }
      report(2);
    });
    pullForced();
    build();
  }
  async function answer(i: number, accept: Uci): Promise<EngineLine | undefined> {
    const after = [...moves.slice(0, i + 1), accept];
    const [line] = trim(await analyse({ startFen, moves: after, lines: 1, nodes: PASS2.check, ms: (PASS2.ms / 2) * patience, aside: true }, signal));
    if (line) return { ...line, pv: [accept, ...line.pv] };
    // Taking ends the game at once.
    const end = replay(startFen, after).positions.at(-1)!;
    const score: Score = end.mated() ? { mate: end.turn === 'w' ? -1 : 1 } : { cp: 0 };
    return { score, depth: 0, pv: [accept] };
  }
  const review = build();
  onProgress?.({ pass: 2, part: 1, review, scores: lines.map((l) => l?.[0]?.score ?? null), sure: steps.map(() => true), final: true });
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
/** What stored lines answer to a question for the best line, or for the best one among certain moves. */
export const pickLine = (lines: EngineLine[], { only }: Pick<Job, 'only'>): EngineLine[] => lines.filter((l) => !only || only.includes(l.pv[0]!)).slice(0, 1);
/** A review of an older version, judged again from the engine lines it already has. */
export function renew(old: Review, book: Book | null): Promise<Review> {
  const moves = old.plies.map((p) => p.uci);
  return makeReview({
    startFen: old.startFen, moves, engine: old.engine, book,
    analyse: async (job) => {
      const i = job.moves.length;
      if (job.aside) {
        const taken = old.plies[i - 2]?.taken;
        return taken && taken.pv[0] === job.moves[i - 1] ? [{ ...taken, pv: taken.pv.slice(1) }] : [];
      }
      return pickLine(old.lines[i] ?? [], job);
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
