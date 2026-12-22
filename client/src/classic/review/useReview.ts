import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { withMotifs } from '@shared/classic/coach';
import { makeReview, type Progress } from '@shared/classic/review';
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
}

/** The stored review if it is still good, otherwise a new one made right here. */
export function useReview(game: ClassicGame, stored: Review | null | undefined, onReviewed?: (r: Review) => void): ReviewState {
  const parsed = useMemo(() => { const p = parsePgn(game.pgn); return p.ok ? p.game : null; }, [game.pgn]);
  const good = stored && stored.version === REVIEW_VERSION && stored.plies.length === parsed?.moves.length ? stored : null;
  const [made, setMade] = useState<{ review: Review; done: boolean; part: number; pass: 1 | 2 } | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const tell = useRef(onReviewed);
  tell.current = onReviewed;

  useEffect(() => {
    setMade(null);
    setFailed(false);
    if (good || !parsed?.moves.length) return;
    const stop = new AbortController();
    let engine: Engine | null = null;
    void (async () => {
      try {
        const [{ openBook }, started] = await Promise.all([import('@shared/classic/openings'), Engine.start('many')]);
        engine = started;
        if (stop.signal.aborted) { engine.close(); return; }
        const review = await makeReview({
          startFen: parsed.startFen, moves: parsed.moves.map((m) => m.uci), analyse: engine.analyse, engine: engine.name, width: engine.workers,
          book: openBook(), ratings: { white: game.white.rating, black: game.black.rating }, signal: stop.signal,
          onProgress: (p: Progress) => { if (!p.final && !stop.signal.aborted) setMade({ review: p.review, done: false, part: p.part, pass: p.pass }); },
        });
        const full = withMotifs(review);
        setMade({ review: full, done: true, part: 1, pass: 2 });
        tell.current?.(full);
      } catch (e) {
        if (stop.signal.aborted) return;
        console.error(e);
        setFailed(true);
      } finally { engine?.close(); }
    })();
    return () => { stop.abort(); engine?.close(); };
  }, [game.id, game.pgn, good, round]);

  return {
    parsed,
    review: good ?? made?.review ?? null, done: !!good || !!made?.done, part: good ? 1 : made?.part ?? 0, pass: made?.pass ?? 1,
    failed, retry: () => setRound((r) => r + 1),
  };
}
