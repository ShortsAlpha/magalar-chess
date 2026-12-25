import type { ComponentChildren } from 'preact';
import type { Puzzle } from '@shared/classic/school/puzzle';
import { Button } from '../../ui/bits';
import { Desk } from '../puzzle/Desk';
import { usePuzzle } from '../puzzle/usePuzzle';
import { useNextFocus } from './keys';
import { Aloud, Main } from './parts';
import { themeWords } from './PuzzleSet';

/** One question of the level test or an exam: a single try, no hints. */
export function TestPuzzle({ puzzle, aloud = null, next, dunno, onEnd, onNext, children }: {
  puzzle: Puzzle; aloud?: string | null; /** On the button afterwards. */ next: string; /** "Bilmiyorum" is allowed. */ dunno: boolean;
  onEnd: (ok: boolean) => void; onNext: () => void; children: ComponentChildren;
}) {
  const { board, me, stage, show } = usePuzzle(puzzle, 'test', (end) => onEnd(end.ok));
  const over = stage === 'solved' || stage === 'failed' || stage === 'shown';
  useNextFocus(over ? 'main' : stage === 'ask' ? 'board' : null, over ? 'over' : stage === 'ask');
  return (
    <Desk
      board={board} mood={stage === 'solved' ? 'happy' : 'calm'}
      says={<>
        <Aloud text={aloud} />
        {stage === 'coming' ? <p>Rakibin son hamlesine bak.</p>
          : stage === 'solved' ? <p><b>Doğru.</b> Konu: {themeWords(puzzle)}.</p>
            : stage === 'failed' ? <p><b>Bu değildi.</b> Doğrusu okla gösterdiğim hamle. Konu: {themeWords(puzzle)}.</p>
              : stage === 'shown' ? <p>Olsun. Çözümü izle. Konu: {themeWords(puzzle)}.</p>
                : <p><b>{me === 'w' ? 'Beyaz' : 'Siyah'} oynar.</b> {stage === 'reply' ? 'Devam et.' : 'Tek deneme hakkın var, acele etme.'}</p>}
      </>}
      actions={over ? <Main onClick={onNext}>{next}</Main> : dunno ? <Button kind="ikincil" disabled={stage !== 'ask'} onClick={show}>Bilmiyorum</Button> : undefined}
    >{children}</Desk>
  );
}
