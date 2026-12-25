import { useEffect, useRef, useState } from 'preact/hooks';
import { THEME_NAMES, type Puzzle, type Theme } from '@shared/classic/school/puzzle';
import { Button } from '../../ui/bits';
import { Desk } from '../puzzle/Desk';
import { draw } from '../puzzle/pool';
import { usePuzzle, type PuzzleEnd } from '../puzzle/usePuzzle';
import { useNextFocus } from './keys';
import { sawPuzzles, seenPuzzles, type SetMark } from './memory';
import { Aloud, Back, Main, Progress } from './parts';
import type { StepProps } from './Steps';
import { Said } from './Steps';
import { perihan } from './voice';

export interface Wanted { text: string; themes: Theme[]; from: number; to: number; count: number }

/** A row of puzzles from the pool, each until it is solved. Used in lessons and for the weak spot. */
export function PuzzleSet({ step, slip, solved, next, back, aloud, bar, mark, onMark, last = 'Devam' }: StepProps<Wanted> & {
  /** Where I left it. */ mark: Omit<SetMark, 'step'> | null; onMark: (mark: Omit<SetMark, 'step'>) => void; /** On the button after the last one. */ last?: string;
}) {
  const [set, setSet] = useState<Puzzle[] | null>(mark?.puzzles ?? null);
  const [at, setAt] = useState(mark?.at ?? 0);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const clean = useRef(!mark?.at);
  const [praise, setPraise] = useState<string | null>(null);
  useEffect(() => {
    if (set) return;
    let here = true;
    setFailed(false);
    draw(step.themes, { from: step.from, to: step.to }, step.count, seenPuzzles()).then((puzzles) => {
      if (!here) return;
      if (!puzzles.length) { setFailed(true); return; }
      setSet(puzzles);
      onMark({ puzzles, at: 0 });
    }, () => { if (here) setFailed(true); });
    return () => { here = false; };
  }, [round]);

  const board = { fen: '8/8/8/8/8/8/8/8 w - - 0 1', orientation: 'w' as const, label: 'Boş tahta' };
  if (!set) {
    return (
      <Desk
        board={board}
        says={failed ? <p>Bulmacalar gelmedi. İnternetini kontrol et, ya da bunu şimdilik geçelim.</p> : <p role="status">Soruları tahtaya yazıyorum…</p>}
        actions={<>{back && <Back onClick={back} />}{failed && <><Button kind="ikincil" onClick={next}>Geç</Button><Main onClick={() => setRound(round + 1)}>Yeniden dene</Main></>}</>}
      >{bar}</Desk>
    );
  }
  const puzzle = set[at]!, final = at + 1 >= set.length;
  const over = (end: PuzzleEnd): void => {
    const slips = end.wrong + end.hints + (end.shown ? 2 : 0);
    if (slips) { slip(slips); clean.current = false; }
    sawPuzzles([puzzle.id]);
    if (final) { if (clean.current) setPraise(perihan('clean')); solved(); }
  };
  const on = (): void => {
    if (final) { next(); return; }
    setAt(at + 1);
    onMark({ puzzles: set, at: at + 1 });
  };
  return (
    <One
      key={puzzle.id} puzzle={puzzle} text={at === 0 ? step.text : null} aloud={at === 0 ? aloud : null} praise={praise} onEnd={over} onNext={on} next={final ? last : 'Sıradaki'} back={back}
      bar={bar ? <>{bar}<p class="o-sayac"><b>{at + 1}</b> / {set.length} bulmaca</p></> : <Progress at={at} of={set.length} what="Bulmaca" />}
    />
  );
}

function One({ puzzle, text, aloud, praise, onEnd, onNext, next, back, bar }: {
  puzzle: Puzzle; text: string | null; aloud: string | null; praise: string | null; onEnd: (end: PuzzleEnd) => void; onNext: () => void; next: string; back: (() => void) | null; bar: preact.ComponentChildren;
}) {
  const { board, me, stage, hintsLeft, hint, show } = usePuzzle(puzzle, 'learn', onEnd);
  const over = stage === 'solved' || stage === 'shown';
  const asking = stage === 'ask' || stage === 'wrong';
  useNextFocus(over ? 'main' : stage === 'ask' ? 'board' : null, over ? 'over' : stage === 'ask');
  const turn = `${me === 'w' ? 'Beyaz' : 'Siyah'} oynar.`;
  return (
    <Desk
      board={board} mood={stage === 'solved' ? 'happy' : 'calm'}
      says={<>
        <Aloud text={aloud ?? praise} />
        {text !== null && !over && stage !== 'wrong' && <Said text={text} />}
        {stage === 'coming' ? <p>Rakibin son hamlesine bak.</p> : stage === 'ask' ? <p><b>{turn}</b></p> : stage === 'wrong' ? <p>Bu değil. Rakip ne cevap verir, ona bak. <b>{turn}</b></p>
          : stage === 'reply' ? <p>Güzel, devam et.</p> : stage === 'solved' ? <p><b>Doğru.</b> Konu: {themeWords(puzzle)}.</p> : <p>Çözüm bu. Konu: {themeWords(puzzle)}.</p>}
      </>}
      actions={<>
        {back && <Back onClick={back} />}
        {over ? <Main onClick={onNext}>{next}</Main> : <>
          <Button kind="ikincil" disabled={!asking || hintsLeft < 1} onClick={hint}>İpucu</Button>
          <Button kind="ikincil" disabled={!asking} onClick={show}>Çözümü göster</Button>
        </>}
      </>}
    >{bar}</Desk>
  );
}
export const themeWords = (p: Puzzle): string => p.themes.slice(0, 2).map((t) => THEME_NAMES[t]).join(', ') || 'taktik';
