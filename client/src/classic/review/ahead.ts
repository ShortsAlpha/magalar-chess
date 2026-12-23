import { signal, type Signal } from '@preact/signals';
import { withMotifs } from '@shared/classic/coach';
import { makeReview, type Analyse, type Progress } from '@shared/classic/review';
import { START_FEN, type EngineLine, type Review, type Uci } from '@shared/classic/types';
import { archive } from '../play/archive';
import { Engine, worksQuietly } from '../engine';

/**
 * Reviews are made here, not on a screen: one begins when a game ends, and whoever opens "Maçı incele" finds it running or
 * done. There is never more than one, and none while a game is being played, except for `ponder`.
 */
export interface Run {
  key: string;
  progress: Signal<Progress | null>;
  /** With motifs, ready to be stored. */
  review: Signal<Review | null>;
  failed: Signal<boolean>;
  /** The archive has it, or it is on its way there. */
  stored: boolean;
}

const keyOf = (startFen: string, moves: readonly Uci[], patient: boolean) => `${patient ? '+' : ''}${startFen}|${moves.join(' ')}`;
let run: Run | null = null;
let stop: AbortController | null = null;

// ---- what is already known ----

interface Known { nodes: number; lines: EngineLine[] }
/** Answers of the engine by position, or by position and the moves it was asked about. Only for games from the usual start: those are the ones played here. */
let known = new Map<string, Known>();
const remembering = (analyse: Analyse): Analyse => async (job, cancel) => {
  if (job.startFen !== START_FEN) return analyse(job, cancel);
  const id = `${job.moves.join('')}|${job.only?.join('') ?? ''}`, had = known.get(id);
  if (had && had.nodes >= job.nodes) return had.lines;
  const lines = await analyse(job, cancel);
  known.set(id, { nodes: job.nodes, lines });
  return lines;
};

// ---- a whole game ----

/** The run for this game: the one that is there, or a new one. `id`: where to store the result, once known. */
export function review(startFen: string, moves: Uci[], { patient = false, quiet = false, id }: { patient?: boolean; quiet?: boolean; id?: string } = {}): Run {
  const key = keyOf(startFen, moves, patient);
  if (run?.key === key && !run.failed.value) { if (id) keepIn(id, run); return run; }
  halt();
  const mine: Run = { key, progress: signal(null), review: signal(null), failed: signal(false), stored: false };
  const cancel = new AbortController();
  run = mine;
  stop = cancel;
  rest();
  void (async () => {
    let engine: Engine | null = null;
    try {
      const books = import('@shared/classic/openings');
      engine = await Engine.start('many', { quiet });
      const { openBook } = await books;
      cancel.signal.throwIfAborted();
      const made = await makeReview({
        startFen, moves, analyse: patient ? engine.analyse : remembering(engine.analyse), engine: engine.name, width: engine.workers, book: openBook(), patient, glance: !patient,
        signal: cancel.signal, onProgress: (p) => { if (!cancel.signal.aborted && !p.final) mine.progress.value = p; },
      });
      mine.review.value = withMotifs(made);
      if (!patient) known = new Map();
    } catch (e) {
      if (cancel.signal.aborted) return;
      console.error(e);
      mine.failed.value = true;
    } finally { engine?.close(); }
  })();
  if (id) keepIn(id, mine);
  return mine;
}
/** Stores the review under this game as soon as it is finished, whoever is looking then. */
function keepIn(id: string, r: Run): void {
  if (r.stored) return;
  r.stored = true;
  const off = r.review.subscribe((made) => {
    if (!made) return;
    queueMicrotask(() => off());
    // Not stored: the next visit simply makes it again.
    archive.review(id, made).catch(() => { r.stored = false; });
  });
}
/** A game begins, here or at a friend's table: nothing else thinks from now on. */
export function halt(): void {
  stop?.abort();
  stop = run = null;
}

// ---- during a bot game ----

let quietly: { engine: Promise<Engine>; stop: AbortController | null } | null = null;
/**
 * Looks at the moves played so far while I think about mine, with one engine of its own, so that the bot neither waits nor
 * learns anything. Nothing of it is shown. Never in a game against a friend, and not on phones.
 */
export function ponder(moves: Uci[]): void {
  if (!worksQuietly() || moves.length < 4) return;
  quietly?.stop?.abort();
  quietly ??= { engine: Engine.start('one', { threads: 1, quiet: true }), stop: null };
  const cancel = quietly.stop = new AbortController(), engine = quietly.engine;
  void (async () => {
    try {
      // The bot's move has its glide first.
      await new Promise((r) => setTimeout(r, 500));
      const [{ openBook }, e] = await Promise.all([import('@shared/classic/openings'), engine]);
      cancel.signal.throwIfAborted();
      await makeReview({ startFen: START_FEN, moves, analyse: remembering(e.analyse), engine: e.name, book: openBook(), signal: cancel.signal });
    } catch (error) { if (!cancel.signal.aborted) { console.warn(error); rest(); } }
  })();
}
/** My move is made, or I look elsewhere. */
export const pause = (): void => { quietly?.stop?.abort(); };
/** The game is over or left. What was found stays for its review. */
export function rest(): void {
  pause();
  const was = quietly;
  quietly = null;
  void was?.engine.then((e) => e.close(), () => undefined);
}
/** Another game: the old answers are of no use. */
export const forgetAll = (): void => { known = new Map(); };
