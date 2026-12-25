import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { chanceFor } from '@shared/classic/maths';
import { checkSquare, legalTargets, tryMove, turnOf } from '@shared/classic/rules';
import type { FinishStep } from '@shared/classic/school/lesson';
import type { BoardMove, Square, Uci } from '@shared/classic/types';
import { Button } from '../../ui/bits';
import { Engine, engineState } from '../engine';
import * as hear from '../sounds';
import { Desk } from '../puzzle/Desk';
import { atTheEnd, myMoves, onBoard, type Ending } from './finish';
import { useNextFocus } from './keys';
import { Aloud, Back, Main, played } from './parts';
import { Said, type StepProps } from './Steps';

/** Enough to defend an ending well, and an answer within a second. */
const WORK = { nodes: 150_000, ms: 900 };
const PAUSE = 550;
/** After so many lost tries one may go on without it. */
const ENOUGH = 2;
const NONE = new Map<Square, Square[]>();

const words = (e: Ending, used: number): string => {
  switch (e.why) {
    case 'mate': return `Mat. ${used} hamlede bitirdin.`;
    case 'queen': return 'Piyon vezir oldu ve yerinde duruyor. Gerisi kolay.';
    case 'won': return 'Hamleler doldu, konum açıkça kazanç. Buradan sonrası sende.';
    case 'held': return 'Hamleler doldu, konum hâlâ tutuluyor. İstediğim buydu.';
    case 'drawn': return 'Berabere. Tam istediğim gibi.';
    case 'stalemate': return 'Pat. Şahı tehdit altında değil ama oynayacak hamlesi yok, o yüzden berabere.';
    case 'draw': return 'Berabere bitti, kazanç elden kaçtı.';
    case 'mated': return 'Bu kez mat olan sen oldun.';
    case 'late': return 'Hamleler doldu, hedefe varamadık.';
  }
};
const GOAL = { mate: 'mat et', win: 'kazan', draw: 'berabere tut' } as const;

/** A position played to its end against the engine. */
export function Finish({ step, slip, solved, next, back, aloud, bar }: StepProps<FinishStep>) {
  const [moves, setMoves] = useState<Uci[]>([]);
  const [end, setEnd] = useState<Ending | null>(null);
  const [losses, setLosses] = useState(0);
  const [hint, setHint] = useState(false);
  /** The last answer of the engine says that the goal has slipped away. */
  const [gone, setGone] = useState(false);
  const [broken, setBroken] = useState(false);
  const engine = useRef<Promise<Engine> | null>(null);
  useEffect(() => () => { void engine.current?.then((e) => e.close(), () => undefined); }, []);

  const line = useMemo(() => played(step.fen, moves), [moves, step]);
  const last = line.at(-1) ?? null, fen = last?.after ?? step.fen;
  const mine = turnOf(fen) === step.side, used = myMoves(step, moves);
  const legal = useMemo(() => (mine && !end ? legalTargets(fen) : NONE), [mine, end, fen]);

  const close = (e: Ending): void => {
    setEnd(e);
    if (e.ok) { setTimeout(hear.start, 260); solved(); } else { hear.no(); slip(); setLosses((n) => n + 1); }
  };
  const put = (uci: Uci, san: string): void => {
    const all = [...moves, uci];
    hear.move(san);
    setMoves(all);
    const e = onBoard(step, all);
    if (e) close(e);
  };
  const play = (m: BoardMove): void => {
    const move = mine && !end ? tryMove(fen, m) : null;
    if (move) put(move.uci, move.san);
  };

  // The other side, played by the engine.
  useEffect(() => {
    if (mine || end || broken) return;
    const stop = new AbortController(), began = performance.now();
    void (async () => {
      try {
        engine.current ??= Engine.start('one', { threads: 1 });
        const { lines } = await (await engine.current).search({ startFen: step.fen, moves, ...WORK }, stop.signal);
        const answer = tryMove(fen, lines[0]?.pv[0] ?? '');
        if (!answer) throw new Error('no move from the engine');
        await new Promise((r) => setTimeout(r, Math.max(0, PAUSE - (performance.now() - began))));
        if (stop.signal.aborted) return;
        const chance = chanceFor(lines[0]!.score, step.side);
        setGone(step.goal === 'draw' ? chance < 12 : chance < 60);
        const reply = onBoard(step, [...moves, answer.uci]);
        // No move left for me: what stands on the board now decides.
        if (used >= step.moves && !reply) close(atTheEnd(step, lines[0])); else put(answer.uci, answer.san);
      } catch (error) {
        if (stop.signal.aborted) return;
        console.error(error);
        engine.current = null;
        setBroken(true);
      }
    })();
    return () => stop.abort();
  }, [mine, end, moves, broken]);

  const again = (): void => { setMoves([]); setEnd(null); setGone(false); };
  useNextFocus(end ? 'main' : mine ? 'board' : null, end ? 'end' : moves.length);
  const left = step.moves - used;
  return (
    <Desk
      board={{
        fen, orientation: step.side, legal, onMove: play, check: checkSquare(fen), lastMove: last && { from: last.from, to: last.to },
        arrows: moves.length ? [] : step.arrows ?? [], marks: moves.length ? [] : step.marks ?? [], label: 'Konumu sonuna kadar oyna',
      }}
      mood={end?.ok ? 'happy' : 'calm'}
      says={<>
        <Aloud text={aloud} />
        {broken ? <p>{engineState.value.phase === 'failed' && engineState.value.why === 'wasm' ? 'Bu tarayıcı motoru çalıştıramıyor, karşına kimseyi oturtamadım. Bu adımı geçelim.' : 'Rakip masaya gelemedi: motor yüklenemedi.'}</p>
          : end ? <><p><b>{end.ok ? 'Oldu.' : 'Olmadı.'}</b> {words(end, used)}</p>{!end.ok && <div class="k-ipucu-soz"><Said text={step.hint} /></div>}</>
            : <>
              {gone && moves.length > 1 ? <p>Son hamlenle iş zorlaştı. Baştan almak ayıp değil.</p> : <Said text={step.text} />}
              {hint && <div class="k-ipucu-soz"><Said text={step.hint} /></div>}
            </>}
      </>}
      actions={<>
        {back && <Back onClick={back} />}
        {broken ? <><Button kind="ikincil" onClick={next}>Bu adımı geç</Button><Main onClick={() => setBroken(false)}>Yeniden dene</Main></>
          : end?.ok ? <Main onClick={next}>Devam</Main>
            : end ? <>{losses >= ENOUGH && <Button kind="ikincil" onClick={next}>Şimdilik geç</Button>}<Main onClick={again}>Yeniden dene</Main></>
              : <><Button kind="ikincil" disabled={hint} onClick={() => { slip(); setHint(true); }}>İpucu</Button><Button kind={gone ? 'ana' : 'ikincil'} disabled={!moves.length} onClick={again}>Baştan</Button></>}
      </>}
    >
      {bar}
      <p class="o-sayac" role="status">
        <b>{left}</b> hamlen kaldı <span>{mine || end || broken ? `Hedef: ${GOAL[step.goal]}` : engineState.value.phase === 'loading' ? 'Rakip geliyor…' : 'Rakip düşünüyor…'}</span>
      </p>
    </Desk>
  );
}
