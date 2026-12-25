import { useEffect, useMemo, useState } from 'preact/hooks';
import type { SchoolState } from '@shared/classic/school/net';
import { lessonsOf, type Lesson } from '@shared/classic/school/lesson';
import { GRADES } from '@shared/classic/school/plan';
import { go } from '../../net/route';
import { Button } from '../../ui/bits';
import { whyNot } from '../play/archive';
import { Finish } from './FinishBoard';
import { useNextFocus } from './keys';
import { keepLesson, lessonMark, type LessonMark, type SetMark } from './memory';
import { Main, Missing, Progress, School, Sheet, StarRow, Waiting } from './parts';
import { nextStop, starsFor, type Next, type Stars } from './path';
import { PuzzleSet } from './PuzzleSet';
import { finishLesson } from './state';
import { Choose, Collect, Move, Tell, type StepProps } from './Steps';
import { perihan } from './voice';
import { ways } from './ways';

const out = () => go(ways.path);

/** One lesson, step by step. Left in the middle it goes on at the same step, on this device. */
export function LessonScreen({ id, school }: { id: string; school: SchoolState }) {
  const grade = GRADES.find((g) => g.nodes.some((n) => n.t === 'lesson' && n.id === id));
  const [lesson, setLesson] = useState<Lesson | 'none' | 'failed' | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let here = true;
    setLesson(null);
    if (grade) lessonsOf(grade.n).then((all) => { if (here) setLesson(all.find((l) => l.id === id) ?? 'none'); }, () => { if (here) setLesson('failed'); });
    return () => { here = false; };
  }, [id, round]);
  const title = grade?.nodes.flatMap((n) => (n.t === 'lesson' && n.id === id ? [n.title] : []))[0] ?? 'Ders';
  const page = (body: preact.ComponentChildren) => <School title={title} back={out} backLabel="Sınıfa dön">{body}</School>;
  if (!grade) return page(<Missing text="Böyle bir ders yok. Belki adresi yanlış yazdın." onOut={out} />);
  if (lesson === 'none') return page(<Missing text="Bu dersin notlarını daha temize çekmedim. Sıradakiyle devam edelim." onOut={out} />);
  if (lesson === 'failed') return page(<Missing text="Ders gelmedi. İnternetini kontrol edip yeniden dene." onAgain={() => setRound(round + 1)} onOut={out} />);
  if (!lesson) return page(<Waiting text="Tahtayı siliyorum…" />);
  return <Player key={id} lesson={lesson} school={school} />;
}

function Player({ lesson, school }: { lesson: Lesson; school: SchoolState }) {
  const of = lesson.steps.length;
  const [mark, setMark] = useState<LessonMark>(() => lessonMark(lesson.id, of) ?? { at: 0, finished: 0, slips: 0, of });
  const [begun, setBegun] = useState(mark.at > 0);
  const [aloud, setAloud] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const put = (change: (m: LessonMark) => LessonMark): void => setMark((m) => { const n = change(m); keepLesson(lesson.id, n.at < of && (n.at > 0 || n.slips > 0 || !!n.set) ? n : null); return n; });
  useNextFocus(begun ? null : 'main', begun);
  // On a phone the board stands above what I have just read.
  useEffect(() => scrollTo(0, 0), [mark.at, begun]);

  if (!begun) {
    return (
      <School title={lesson.title} back={out} backLabel="Sınıfa dön">
        <Sheet title={lesson.title} actions={<Main onClick={() => { setAloud(perihan('begin')); setBegun(true); }}>Derse başla</Main>}>
          <p>{lesson.goal}</p>
          <p class="o-kucuk">{of} adım. Yarım bırakırsan aynı yerden sürer.</p>
        </Sheet>
      </School>
    );
  }
  if (mark.at >= of) return <Over lesson={lesson} school={school} stars={starsFor(mark.slips)} onAgain={() => { setMark({ at: 0, finished: 0, slips: 0, of }); setRound(round + 1); }} />;

  const step = lesson.steps[mark.at]!, here = mark.at;
  const props = {
    aloud: here === 0 ? aloud : null,
    slip: (n = 1) => put((m) => (here >= m.finished ? { ...m, slips: m.slips + n } : m)),
    solved: () => put((m) => ({ ...m, finished: Math.max(m.finished, here + 1) })),
    next: () => put((m) => ({ ...m, at: here + 1, finished: Math.max(m.finished, here + 1), set: undefined })),
    back: here ? () => put((m) => ({ ...m, at: here - 1, set: undefined })) : null,
    bar: <Progress at={here} of={of} what="Adım" />,
  };
  const key = `${round}-${here}`;
  const with_ = <S,>(s: S): StepProps<S> => ({ ...props, step: s });
  return (
    <School title={lesson.title} back={out} backLabel="Sınıfa dön" desk>
      {/* Every step brings a bubble of its own; a screen reader hears of the new text only from something that stays. */}
      <p class="gizli-yazi" role="status">{`Adım ${here + 1} / ${of}. ${step.text.replace(/\[\[|\]\]/g, '')}`}</p>
      {step.t === 'tell' ? <Tell key={key} {...with_(step)} />
        : step.t === 'move' ? <Move key={key} {...with_(step)} />
          : step.t === 'collect' ? <Collect key={key} {...with_(step)} />
            : step.t === 'choose' ? <Choose key={key} {...with_(step)} />
              : step.t === 'finish' ? <Finish key={key} {...with_(step)} />
                : <PuzzleSet key={key} {...with_(step)} mark={mark.set?.step === here ? mark.set : null} onMark={(set: Omit<SetMark, 'step'>) => put((m) => ({ ...m, set: { ...set, step: here } }))} />}
    </School>
  );
}

const WORDS: Record<Stars, string> = { 3: 'Hiç takılmadın.', 2: 'Bir iki yerde durakladın, olur.', 1: 'Zor geldi ama bitirdin. Yarın bir daha bak, daha kolay gelir.' };

function Over({ lesson, school, stars, onAgain }: { lesson: Lesson; school: SchoolState; stars: Stars; onAgain: () => void }) {
  const [problem, setProblem] = useState('');
  const [aloud, setAloud] = useState<string | null>(null);
  const send = () => { setProblem(''); finishLesson(lesson.id, stars).catch((e: unknown) => setProblem(whyNot(e))); };
  useEffect(() => { if (stars === 3) setAloud(perihan('best')); send(); }, []);
  // The server may still be busy with it; for the next step it counts already.
  const after = useMemo(() => nextStop(GRADES, { ...school, done: { ...school.done, [lesson.id]: stars } }), [school]);
  useNextFocus('main', 'over');
  return (
    <School title={lesson.title} back={out} backLabel="Sınıfa dön">
      <Sheet
        title="Ders bitti" mood={stars === 3 ? 'happy' : 'calm'} aloud={aloud}
        actions={<><Main onClick={() => go(after?.node.t === 'lesson' ? ways.lesson(after.node.id) : ways.path)}>{nextWords(after)}</Main>{after?.node.t === 'lesson' && <Button kind="ikincil" onClick={out}>Sınıfa dön</Button>}<Button kind="sade" onClick={onAgain}>Baştan yap</Button></>}
      >
        <StarRow stars={stars} big />
        <p>{WORDS[stars]}</p>
        <p class="k-ders"><b>Maçlarında ara</b> {lesson.take}</p>
        {problem && <p class="k-hata">{problem} Yıldızların bu cihazda duruyor. <button type="button" class="metin-dugme" onClick={send}>Yeniden gönder</button></p>}
      </Sheet>
    </School>
  );
}
const nextWords = (next: Next | null): string => (!next ? 'Sınıfa dön' : next.node.t === 'lesson' ? `Sıradaki: ${next.node.title}` : next.node.t === 'game' ? 'Şimdi maç zamanı' : 'Sınav zamanı');
