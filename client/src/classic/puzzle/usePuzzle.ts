import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { checkSquare, legalTargets, tryMove, turnOf, type PlayedMove } from '@shared/classic/rules';
import type { Puzzle } from '@shared/classic/school/puzzle';
import type { BoardArrow, BoardMark, BoardMove, BoardProps, Color, Square } from '@shared/classic/types';
import * as hear from '../sounds';

/** Pauses in ms: before the lead-in move, before the reply, how long a wrong move stands, between the moves of a shown solution. */
const LEAD = 750, REPLY = 480, STANDS = 900, SHOW = 850;
export const HINTS = 2;

export interface PuzzleEnd { ok: boolean; wrong: number; hints: number; ms: number; shown: boolean }
/**
 * `wrong` lasts until the next move: the wrong move stands for a moment, is taken back, and one may play again.
 * In `failed` the wrong move is taken back as well, and an arrow shows the right one.
 */
export type PuzzleStage = 'coming' | 'ask' | 'wrong' | 'reply' | 'solved' | 'failed' | 'shown';

interface State {
  id: string; stage: PuzzleStage;
  /** Moves of the puzzle on the board. */
  at: number;
  /** A wrong move still standing on the board. */
  slip: PlayedMove | null;
  /** The last move, when it was another mate than the stored one. */
  other: PlayedMove | null;
  /** Hints for the present move: 1 the piece, 2 its square. */
  hint: number; hints: number; wrong: number;
}
const fresh = (id: string): State => ({ id, stage: 'coming', at: 0, slip: null, other: null, hint: 0, hints: 0, wrong: 0 });
const NONE = new Map<Square, Square[]>();

/** Everything about solving one puzzle, without any layout. Another puzzle id starts over; to repeat the same one, give the caller a new `key`. */
export function usePuzzle(puzzle: Puzzle, mode: 'learn' | 'test', onEnd: (end: PuzzleEnd) => void): {
  board: BoardProps; me: Color; stage: PuzzleStage; hintsLeft: number; hint(): void; show(): void;
} {
  const [kept, setState] = useState(() => fresh(puzzle.id));
  const s = kept.id === puzzle.id ? kept : fresh(puzzle.id);
  const line = useMemo(() => {
    const out: PlayedMove[] = [];
    let fen = puzzle.fen;
    for (const uci of puzzle.moves) { const m = tryMove(fen, uci); if (!m) break; out.push(m); fen = m.after; }
    return out;
  }, [puzzle.id]);
  const me: Color = turnOf(puzzle.fen) === 'w' ? 'b' : 'w';

  const end = useRef(onEnd);
  end.current = onEnd;
  const began = useRef(0);
  const told = useRef('');
  const finish = (ok: boolean, shown: boolean, wrong: number, hints: number) => {
    if (told.current === puzzle.id) return;
    told.current = puzzle.id;
    end.current({ ok, wrong, hints, shown, ms: began.current ? Math.round(performance.now() - began.current) : 0 });
  };
  // Another puzzle: also the same one again after a different one counts anew.
  useEffect(() => { told.current = ''; began.current = 0; }, [puzzle.id]);

  // What happens by itself.
  useEffect(() => {
    const after = (ms: number, act: () => void) => { const t = setTimeout(act, ms); return () => clearTimeout(t); };
    const next = line[s.at];
    if (s.slip) return after(STANDS, () => setState({ ...s, slip: null }));
    if (s.stage === 'coming' && next) return after(LEAD, () => { hear.move(next.san); began.current = performance.now(); setState({ ...s, stage: 'ask', at: 1 }); });
    if (s.stage === 'reply' && next) return after(REPLY, () => { hear.move(next.san); setState({ ...s, stage: 'ask', at: s.at + 1 }); });
    if (s.stage === 'shown' && next) return after(s.at ? SHOW : LEAD, () => { hear.move(next.san); setState({ ...s, at: s.at + 1 }); });
    return undefined;
  }, [s.id, s.stage, s.at, s.slip]);

  const open = (s.stage === 'ask' || s.stage === 'wrong') && !s.slip;
  const last = s.slip ?? s.other ?? line[s.at - 1] ?? null;
  const fen = last?.after ?? puzzle.fen;
  const legal = useMemo(() => (open ? legalTargets(fen) : NONE), [open, fen]);
  const wanted = line[s.at];

  const onMove = (m: BoardMove): void => {
    const mine = open ? tryMove(fen, m) : null;
    if (!mine) return;
    hear.move(mine.san);
    const right = mine.uci === wanted?.uci;
    if (right || mine.san.endsWith('#')) {
      const done = !right || s.at + 1 >= line.length;
      setState({ ...s, stage: done ? 'solved' : 'reply', at: s.at + 1, other: right ? null : mine, hint: 0 });
      if (done) { setTimeout(hear.start, 260); finish(true, false, s.wrong, s.hints); }
      return;
    }
    hear.no();
    setState({ ...s, stage: mode === 'test' ? 'failed' : 'wrong', slip: mine, wrong: s.wrong + 1 });
    if (mode === 'test') finish(false, false, s.wrong + 1, s.hints);
  };

  const hintsLeft = mode === 'test' ? 0 : HINTS - s.hints;
  const hint = useCallback(() => {
    if (open && hintsLeft > 0 && s.hint < 2) setState({ ...s, hint: s.hint + 1, hints: s.hints + 1 });
  }, [open, hintsLeft, s]);
  const show = useCallback(() => {
    if (s.stage === 'solved' || s.stage === 'shown') return;
    setState({ ...s, stage: 'shown', slip: null, hint: 0 });
    finish(false, true, s.wrong, s.hints);
  }, [s]);

  const marks: BoardMark[] = [];
  const arrows: BoardArrow[] = [];
  if (wanted && open && s.hint > 0) marks.push({ square: wanted.from, tone: 'best' });
  if (wanted && open && s.hint > 1) marks.push({ square: wanted.to, tone: 'best' });
  if (wanted && s.stage === 'failed' && !s.slip) arrows.push({ from: wanted.from, to: wanted.to, tone: 'best', weight: 0.6 });
  const badge: BoardProps['badge'] = s.slip ? { square: s.slip.to, cls: 'mistake' } : s.stage === 'solved' && last ? { square: last.to, cls: 'best' } : null;

  return {
    board: {
      fen, orientation: me, legal, onMove, marks, arrows, badge, check: checkSquare(fen),
      lastMove: last && { from: last.from, to: last.to },
      label: `Bulmaca, ${me === 'w' ? 'beyaz' : 'siyah'} oynar`,
    },
    me, stage: s.stage, hintsLeft, hint, show,
  };
}
