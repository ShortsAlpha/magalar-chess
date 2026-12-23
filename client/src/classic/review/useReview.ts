import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { withMotifs } from '@shared/classic/coach';
import { chance } from '@shared/classic/maths';
import { renew, shallow } from '@shared/classic/review';
import { parsePgn, type ParsedGame } from '@shared/classic/rules';
import { REVIEW_VERSION, type ClassicGame, type Review } from '@shared/classic/types';
import { review as reviewAhead, type Run } from './ahead';

export interface ReviewState {
  parsed: ParsedGame | null;
  /** The finished review, or what there is of it so far. */
  review: Review | null;
  done: boolean;
  /** 0-1 while the engine works. */
  part: number;
  pass: 1 | 2;
  /** White's winning chance in every position as far as known; null when the finished review says it better. */
  curve: (number | null)[] | null;
  /** By half-move: its label and text will not change any more. */
  sure: boolean[] | null;
  /** The engine could not start or was lost. The game itself can still be played through. */
  failed: boolean;
  retry(): void;
  /** Made in a hurry, on a slow or busy machine. */
  thin: boolean;
  /** 0-1 while the engine looks again. */
  deeper: number | null;
  deepen(): void;
}

/** The stored review if it is still good, otherwise the one that is being made, see ahead.ts. `stored`: the archive has it already. */
export function useReview(game: ClassicGame, stored: Review | null | undefined, onReviewed?: (r: Review, stored: boolean) => void): ReviewState {
  const parsed = useMemo(() => { const p = parsePgn(game.pgn); return p.ok ? p.game : null; }, [game.pgn]);
  const fits = stored && stored.plies.length === parsed?.moves.length && stored.lines.length === stored.plies.length + 1 ? stored : null;
  const good = fits?.version === REVIEW_VERSION ? fits : null;
  const [made, setMade] = useState<Review | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [round, setRound] = useState(0);
  /** Looking again, more patiently, while the review we have stays on the screen. */
  const [again, setAgain] = useState<Run | null>(null);
  const tell = useRef(onReviewed);
  tell.current = onReviewed;

  useEffect(() => {
    setMade(null);
    setRun(null);
    setAgain(null);
    if (good || !parsed?.moves.length) return;
    let here = true;
    void (async () => {
      // An older one only has to be judged again, its engine lines are still right. If it turns out to be damaged, the engine looks afresh.
      if (fits) {
        const { openBook } = await import('@shared/classic/openings');
        const judged = await renew(fits, openBook()).then(withMotifs).catch(() => null);
        if (!here) return;
        if (judged) { setMade(judged); tell.current?.(judged, false); return; }
      }
      setRun(reviewAhead(parsed.startFen, parsed.moves.map((m) => m.uci)));
    })();
    return () => { here = false; };
  }, [game.id, game.pgn, good ? good.madeAt : null, round]);

  // Whoever watches a run is told once when it is done.
  const working = again ?? run, finished = working?.review.value ?? null;
  useEffect(() => {
    if (!working || !finished) return;
    setMade(finished);
    setRun(null);
    setAgain(null);
    tell.current?.(finished, working.stored);
    working.stored = true;
  }, [working, finished]);
  useEffect(() => { if (again?.failed.value) setAgain(null); }, [again, again?.failed.value]);

  const p = run?.progress.value ?? null;
  const review = made ?? finished ?? good ?? p?.review ?? null;
  const done = !!(made ?? finished ?? good);
  return {
    parsed, review, done, part: done ? 1 : p?.part ?? 0, pass: p?.pass ?? 1,
    curve: done ? null : p?.scores.map((s, i) => (s ? chance(s) : i ? null : 50)) ?? null,
    sure: done ? null : p?.sure ?? null,
    failed: !done && !!run?.failed.value, retry: () => setRound((r) => r + 1),
    thin: done && !!review && shallow(review), deeper: again ? again.progress.value?.part ?? 0 : null,
    deepen: () => { if (parsed) setAgain(reviewAhead(parsed.startFen, parsed.moves.map((m) => m.uci), { patient: true })); },
  };
}
