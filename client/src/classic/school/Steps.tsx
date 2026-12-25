import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { checkSquare, legalTargets, splitUci, tryMove, turnOf, type PlayedMove } from '@shared/classic/rules';
import { answerTo, type ChooseStep, type CollectStep, type MoveStep, type TellStep } from '@shared/classic/school/lesson';
import type { BoardArrow, BoardMark, BoardMove, Square, Uci } from '@shared/classic/types';
import { Button, cx } from '../../ui/bits';
import * as hear from '../sounds';
import { Desk } from '../puzzle/Desk';
import { Text } from '../review/Text';
import { goOn, newRound, ways, type Round } from './collect';
import { useNextFocus } from './keys';
import { Aloud, Back, Main, played, RedMark } from './parts';

/** The steps of a lesson that need nothing but the board. `Finish` and `PuzzleSet` have files of their own. */

export interface StepProps<S> {
  step: S;
  /** A wrong move or a hint. */ slip: (n?: number) => void;
  /** Done what the step asks for; from now on nothing counts against me. */ solved: () => void;
  next: () => void; back: (() => void) | null;
  /** Heard aloud when the lesson began. */ aloud: string | null;
  /** How far the lesson is. */ bar: ComponentChildren;
}

/** Pauses in ms: before a line begins, between its moves, before a wrong move is taken back. */
const LEAD = 1500, PACE = 1250, REPLY = 650, STANDS = 1100;
const ends = (uci: Uci) => { const { from, to } = splitUci(uci); return { from, to }; };
const NONE = new Map<Square, Square[]>();
export const Said = ({ text }: { text: string }) => <p><Text text={text} /></p>;

export function Tell({ step, solved, next, back, aloud, bar }: StepProps<TellStep>) {
  const line = useMemo(() => played(step.fen, step.line ?? []), [step]);
  const [shown, setShown] = useState(0);
  const last = shown ? line[shown - 1]! : null, fen = last?.after ?? step.fen;
  useEffect(solved, []);
  useEffect(() => {
    const move = line[shown];
    if (!move) return;
    const t = setTimeout(() => { hear.move(move.san); setShown(shown + 1); }, shown ? PACE : LEAD);
    return () => clearTimeout(t);
  }, [shown, line]);
  useNextFocus('main', step);
  return (
    <Desk
      board={{
        fen, orientation: step.side ?? turnOf(step.fen), check: checkSquare(fen), lastMove: last && { from: last.from, to: last.to },
        // They belong to the position she begins with.
        arrows: last ? [] : step.arrows ?? [], marks: last ? [] : step.marks ?? [], label: 'Perihan’ın tahtası',
      }}
      says={<><Aloud text={aloud} /><Said text={step.text} /></>}
      actions={<>
        {back && <Back onClick={back} />}
        {line.length > 0 && <Button kind="ikincil" disabled={shown < line.length} onClick={() => setShown(0)}>Baştan göster</Button>}
        <Main onClick={next}>Devam</Main>
      </>}
    >{bar}</Desk>
  );
}

type MoveStage = { at: 'ask' } | { at: 'wrong' | 'right'; line: PlayedMove[]; shown: number };

export function Move({ step, slip, solved, next, back, aloud, bar }: StepProps<MoveStep>) {
  const [stage, setStage] = useState<MoveStage>({ at: 'ask' });
  /** Her answer to the last try. */
  const [answer, setAnswer] = useState<string | null>(null);
  const [hint, setHint] = useState(0);
  const now = stage.at === 'ask' ? null : stage.line[stage.shown - 1]!;
  const fen = now?.after ?? step.fen;
  const legal = useMemo(() => (stage.at === 'ask' ? legalTargets(step.fen) : NONE), [stage.at, step]);

  useEffect(() => {
    if (stage.at === 'ask') return;
    const more = stage.line[stage.shown];
    if (!more && stage.at === 'right') return;
    const t = setTimeout(() => {
      if (!more) { setStage({ at: 'ask' }); return; }
      hear.move(more.san);
      setStage({ ...stage, shown: stage.shown + 1 });
    }, more ? REPLY : STANDS);
    return () => clearTimeout(t);
  }, [stage]);

  const attempt = (m: BoardMove): void => {
    const mine = tryMove(step.fen, m);
    if (!mine) return;
    hear.move(mine.san);
    const { ok, text } = answerTo(step, mine.uci);
    setAnswer(text);
    if (ok) {
      const goesOn = mine.uci === Object.keys(step.good)[0] ? step.then ?? [] : [];
      setStage({ at: 'right', line: [mine, ...played(mine.after, goesOn)], shown: 1 });
      setTimeout(hear.start, 260);
      solved();
      return;
    }
    hear.no();
    slip();
    setStage({ at: 'wrong', line: [mine, ...played(mine.after, step.punish?.[mine.uci] ?? [])], shown: 1 });
  };

  const asking = stage.at !== 'right';
  useNextFocus(asking ? 'board' : 'main', asking);
  const marks: BoardMark[] = stage.at === 'ask' ? [...step.marks ?? []] : [];
  if (stage.at === 'ask' && hint > 1) marks.push({ square: ends(Object.keys(step.good)[0]!).from, tone: 'best' });
  const wrong = stage.at === 'wrong' ? stage.line[0]! : null;
  return (
    <Desk
      board={{
        fen, orientation: step.side ?? turnOf(step.fen), legal, onMove: attempt, check: checkSquare(fen), marks, arrows: stage.at === 'ask' ? step.arrows ?? [] : [],
        lastMove: now && { from: now.from, to: now.to },
        badge: wrong && stage.at === 'wrong' && stage.shown === 1 ? { square: wrong.to, cls: 'mistake' } : stage.at === 'right' && stage.shown === 1 ? { square: stage.line[0]!.to, cls: 'best' } : null,
        label: 'Hamleni tahtada oyna',
      }}
      mood={asking ? 'calm' : 'happy'}
      says={<>
        <Aloud text={answer === null ? aloud : null} />
        {answer !== null && <Said text={answer} />}
        {/* Above the task, which has been read already: on a phone the end of the bubble may lie under the buttons. */}
        {asking && hint > 0 && <div class="k-ipucu-soz"><Said text={step.hint} /></div>}
        {asking && <div class={answer === null && !hint ? undefined : 'o-gorev'}><Said text={step.text} /></div>}
      </>}
      actions={<>
        {back && <Back onClick={back} />}
        {asking ? <Button kind="ikincil" disabled={hint > 1} onClick={() => { slip(); setHint(hint + 1); }}>{hint === 0 ? 'İpucu' : 'Hangi taş?'}</Button> : <Main onClick={next}>Devam</Main>}
      </>}
    >{bar}</Desk>
  );
}

export function Collect({ step, slip, solved, next, back, aloud, bar }: StepProps<CollectStep>) {
  const [now, setNow] = useState(() => newRound(step));
  /** Stepped into fire: stands there for a moment, then goes back. */
  const [burnt, setBurnt] = useState<Round | null>(null);
  const [warned, setWarned] = useState(false);
  const seen = burnt ?? now, over = !now.left.length;
  const legal = useMemo(() => (burnt ? NONE : ways(now)), [now, burnt]);
  useEffect(() => {
    if (!burnt) return;
    const t = setTimeout(() => setBurnt(null), STANDS);
    return () => clearTimeout(t);
  }, [burnt]);

  const go = ({ to }: BoardMove): void => {
    const after = burnt ? null : goOn(now, to);
    if (!after) return;
    if (step.caught && after.burnt) { hear.no(); slip(); setWarned(true); setBurnt(after.round); return; }
    hear.move(after.round.left.length < now.left.length ? 'x' : '');
    setWarned(false);
    setNow(after.round);
    if (!after.round.left.length) { setTimeout(hear.start, 260); solved(); }
  };
  useNextFocus(over ? 'main' : 'board', over);
  const long = over && now.count > step.best;
  return (
    <Desk
      board={{
        fen: seen.fen, orientation: step.side ?? turnOf(step.fen), legal, onMove: go, lastMove: seen.last,
        marks: [...(now.count ? [] : step.marks ?? []), ...now.left.map((square): BoardMark => ({ square, tone: 'user' }))], arrows: now.count ? [] : step.arrows ?? [],
        badge: burnt ? { square: burnt.at, cls: 'mistake' } : null, label: 'İşaretli kareleri topla',
      }}
      mood={over && !long ? 'happy' : 'calm'}
      says={<>
        <Aloud text={aloud} />
        {over ? <p>{long ? `Topladın, ${now.count} hamlede. ${step.best} hamlede de oluyor; istersen bir daha dene.` : `${now.count} hamlede topladın. Daha azı yok.`}</p>
          : <>{warned && step.caught && <Said text={step.caught} />}<div class={warned ? 'o-gorev' : undefined}><Said text={step.text} /></div></>}
      </>}
      actions={<>
        {back && <Back onClick={back} />}
        <Button kind="ikincil" disabled={!now.count} onClick={() => { setNow(newRound(step)); setBurnt(null); setWarned(false); }}>Baştan</Button>
        {over && <Main onClick={next}>Devam</Main>}
      </>}
    >
      {bar}
      <p class="o-sayac" role="status"><b>{now.count}</b> hamle <span>{step.targets.length - now.left.length} / {step.targets.length} kare</span> <span>en azı {step.best}</span></p>
    </Desk>
  );
}

export function Choose({ step, slip, solved, next, back, aloud, bar }: StepProps<ChooseStep>) {
  const [tried, setTried] = useState<number[]>([]);
  const last = tried.at(-1), picked = last === undefined ? null : step.options[last]!;
  const done = !!picked?.right;
  const pick = (i: number): void => {
    if (done || tried.includes(i)) return;
    setTried([...tried, i]);
    if (step.options[i]!.right) { hear.start(); solved(); } else { hear.no(); slip(); }
  };
  useNextFocus(done ? 'main' : 'choice', tried.length);
  const arrows: BoardArrow[] = picked?.move ? [{ ...ends(picked.move), tone: picked.right ? 'best' : 'threat' }] : step.arrows ?? [];
  return (
    <Desk
      board={{ fen: step.fen, orientation: step.side ?? turnOf(step.fen), check: checkSquare(step.fen), arrows, marks: step.marks ?? [], label: 'Sorunun konumu' }}
      mood={done ? 'happy' : 'calm'}
      says={<><Aloud text={picked ? null : aloud} />{picked && <Said text={picked.why} />}{!done && <div class={picked ? 'o-gorev' : undefined}><Said text={step.text} /></div>}</>}
      actions={(back || done) && <>{back && <Back onClick={back} />}{done && <Main onClick={next}>Devam</Main>}</>}
    >
      {bar}
      <ul class="o-siklar">
        {step.options.map((o, i) => (
          <li key={i}>
            <button type="button" class={cx('tas', tried.includes(i) && (o.right ? 'dogru' : 'yanlis'))} disabled={done ? !o.right : tried.includes(i)} aria-pressed={tried.includes(i)} onClick={() => pick(i)}>
              <b>{'ABCD'[i]}</b><span><Text text={o.text} /></span>{tried.includes(i) && <RedMark right={!!o.right} />}
            </button>
          </li>
        ))}
      </ul>
    </Desk>
  );
}
