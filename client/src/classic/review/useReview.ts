import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { withMotifs } from '@shared/classic/coach';
import { makeReview, renew, shallow, type Progress } from '@shared/classic/review';
import { parsePgn, type ParsedGame } from '@shared/classic/rules';
import { REVIEW_VERSION, type ClassicGame, type Review } from '@shared/classic/types';
import { Engine } from '../engine';

export interface ReviewState {
  parsed: ParsedGame | null;
  /** The finished review, or what there is of it so far. */
  review: Review | null;
  done: boolean;
  /** 0-1 while the engine works. */
  part: number;
  pass: 1 | 2;
  /** The engine could not start or was lost. The game itself can still be played through. */
  failed: boolean;
  retry(): void;
  /** Made in a hurry, on a slow or busy machine. */
  thin: boolean;
  /** 0-1 while the engine looks again. */
  deeper: number | null;
  deepen(): void;
}

type Made = { review: Review; done: boolean; part: number; pass: 1 | 2 };

/** The stored review if it is still good, otherwise a new one made right here. */
export function useReview(game: ClassicGame, stored: Review | null | undefined, onReviewed?: (r: Review) => void): ReviewState {
  const parsed = useMemo(() => { const p = parsePgn(game.pgn); return p.ok ? p.game : null; }, [game.pgn]);
  const fits = stored && stored.plies.length === parsed?.moves.length && stored.lines.length === stored.plies.length + 1 ? stored : null;
  const good = fits?.version === REVIEW_VERSION ? fits : null;
  const [made, setMade] = useState<Made | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  /** Looking again, more patiently, while the review we have stays on the screen. */
  const [deeper, setDeeper] = useState<number | null>(null);
  const wanted = useRef(false);
  const tell = useRef(onReviewed);
  tell.current = onReviewed;

  useEffect(() => {
    const patient = wanted.current;
    wanted.current = false;
    if (!patient) setMade(null);
    setFailed(false);
    if ((good && !patient) || !parsed?.moves.length) return;
    const stop = new AbortController();
    let engine: Engine | null = null;
    void (async () => {
      try {
        const { openBook } = await import('@shared/classic/openings');
        const book = openBook();
        const finish = (review: Review) => {
          const full = withMotifs(review);
          setMade({ review: full, done: true, part: 1, pass: 2 });
          setDeeper(null);
          tell.current?.(full);
        };
        // An older one only has to be judged again, its engine lines are still right.
        // If it turns out to be damaged, the engine looks at the game afresh.
        const again = fits && !patient ? await renew(fits, book).then((r) => (withMotifs(r), r)).catch(() => null) : null;
        if (stop.signal.aborted) return;
        if (again) { finish(again); return; }
        engine = await Engine.start('many');
        if (stop.signal.aborted) { engine.close(); return; }
        const review = await makeReview({
          startFen: parsed.startFen, moves: parsed.moves.map((m) => m.uci), analyse: engine.analyse, engine: engine.name, width: engine.workers,
          book, patient, signal: stop.signal,
          onProgress: (p: Progress) => {
            if (p.final || stop.signal.aborted) return;
            if (patient) setDeeper(p.part); else setMade({ review: p.review, done: false, part: p.part, pass: p.pass });
          },
        });
        finish(review);
      } catch (e) {
        if (stop.signal.aborted) return;
        console.error(e);
        setDeeper(null);
        if (!patient) setFailed(true);
      } finally { engine?.close(); }
    })();
    return () => { stop.abort(); engine?.close(); };
  }, [game.id, game.pgn, good ? good.madeAt : null, round]);

  const review = made?.review ?? good ?? null;
  const done = made ? made.done : !!good;
  return {
    parsed, review, done, part: good && !made ? 1 : made?.part ?? 0, pass: made?.pass ?? 1,
    failed, retry: () => setRound((r) => r + 1),
    thin: done && !!review && shallow(review), deeper,
    deepen: () => { wanted.current = true; setDeeper(0); setRound((r) => r + 1); },
  };
}
