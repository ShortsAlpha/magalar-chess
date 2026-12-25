import { useEffect, useState } from 'preact/hooks';
import type { PlacementResponse, SchoolState, Start } from '@shared/classic/school/net';
import { afterPlacement } from '@shared/classic/elo';
import { nextQuestion, QUESTIONS } from '@shared/classic/school/placement';
import { GRADES } from '@shared/classic/school/plan';
import { go } from '../../net/route';
import { Button } from '../../ui/bits';
import { whyNot } from '../play/archive';
import { refresh } from '../play/rating';
import { school as server } from './api';
import { useNextFocus } from './keys';
import { keep, recall, type TestMark } from './memory';
import { EloChange, Main, Missing, Progress, School, Sheet, Waiting } from './parts';
import { nextStop } from './path';
import { learned } from './state';
import { TestPuzzle } from './TestPuzzle';
import { themeScores } from './themes';
import { ThemeLines } from './ThemeLines';
import { ways } from './ways';

const out = () => go(ways.path);
/** What the server takes for somebody who does not know the rules, docs/SCHOOL.md section 2.1. */
const BEGINNER = 300;
const LEVELS: { id: Start; text: string; more: string }[] = [
  { id: 'none', text: 'Kuralları bilmiyorum', more: 'Testi atlar, ilk derse geçeriz.' },
  { id: 'new', text: 'Yeni başladım', more: 'Taşların nasıl gittiğini biliyorum.' },
  { id: 'casual', text: 'Arkadaşlarla oynuyorum', more: 'Ara sıra kazandığım da olur.' },
  { id: 'club', text: 'Kulüpte ya da turnuvada oynadım', more: 'Çatalı, açmazı bana anlatma.' },
];

/** The level test, docs/SCHOOL.md section 2.1. Left in the middle it waits on this device. */
export function LevelTest({ school }: { school: SchoolState }) {
  const [test, setTest] = useState<TestMark | null>(() => {
    const t = recall('test');
    // Left while the answer to a question still stood on the board.
    return t?.now && t.answers.some((a) => a.id === t.now!.id) && t.answers.length < QUESTIONS ? { ...t, now: nextQuestion(t.start, t.answers, Math.random) } : t;
  });
  /** Asked once more before the test is skipped: the Elo it sets stays. */
  const [sure, setSure] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [result, setResult] = useState<PlacementResponse | null>(null);
  const [problem, setProblem] = useState('');
  const put = (t: TestMark): void => { setTest(t); keep('test', t); };
  const done = !!test && (test.start === 'none' || test.answers.length >= QUESTIONS);

  const begin = (start: Start): void => {
    setAnswered(false);
    put({ start, answers: [], now: start === 'none' ? null : nextQuestion(start, [], Math.random) });
  };
  const send = (t: TestMark): void => {
    setProblem('');
    server.place({ start: t.start, answers: t.answers.map(({ id, ok }) => ({ id, ok })) })
      .then((r) => { learned(r.state); void refresh(); keep('test', null); setResult(r); }, (e: unknown) => setProblem(whyNot(e)));
  };
  // Also when I come back to a finished test that never arrived.
  useEffect(() => { if (test && done && !answered && !result) send(test); }, [done, answered]);
  useEffect(() => scrollTo(0, 0), [test?.now?.id, !!result]);
  useNextFocus(result || sure ? 'main' : null, result ? 'result' : sure);

  const page = (body: preact.ComponentChildren, desk = false) => <School title="Seviye testi" back={out} backLabel="Sınıfa dön" desk={desk}>{body}</School>;
  if (result && test) return page(<Result result={result} test={test} />);
  if (test && done && !answered) return page(problem ? <Missing text={`${problem} Cevapların bu cihazda duruyor.`} onAgain={() => send(test)} onOut={out} /> : <Waiting text="Kâğıdını okuyorum…" />);
  if (!test?.now && sure) {
    const low = Math.round(afterPlacement(school.elo, BEGINNER, school.results));
    return page(
      <Sheet title="Kuralları hiç mi bilmiyorsun?" actions={<><Main onClick={() => setSure(false)}>Soruları çözeyim</Main><Button kind="ikincil" onClick={() => { setSure(false); begin('none'); }}>Bilmiyorum, 1. sınıftan başlat</Button></>}>
        {school.placed
          ? <p>O zaman 1. sınıfa, taşların nasıl gittiğine döneriz. Elo’n değişmez; sınavla açtığın sınıflar da sende kalır.</p>
          : <p>O zaman 1. sınıftan, taşların nasıl gittiğinden başlarız. Elo’n da alçaktan başlar: {low}. Testi sonra yapsan da değişmez, yalnız maçlar ve sınavlar yükseltir.</p>}
        <p>Kuralları biliyorsan on iki soruyu çöz. Orada “Bilmiyorum” da bir cevap.</p>
      </Sheet>,
    );
  }
  if (!test?.now) {
    return page(
      <Sheet title="Satrancı ne kadar biliyorsun?">
        <p>Dürüst söyle, not vermiyorum. Sonra on iki konum gösteririm; bilemediğine “Bilmiyorum” dersin, geçeriz.</p>
        <p>{school.placed ? 'Testi daha önce yaptın: bu kez yalnız sınıfına bakar, Elo’n değişmez.' : school.results ? 'Sonuç sınıfını belirler ve bir kez Elo’na işlenir.' : 'Sonuç sınıfını ve başlangıç Elo’nu belirler, o yüzden acele etme.'}</p>
        <ul class="o-secim">
          {LEVELS.map((l) => <li key={l.id}><button type="button" class="tas" onClick={() => { if (l.id === 'none') setSure(true); else begin(l.id); }}><b>{l.text}</b><small>{l.more}</small></button></li>)}
        </ul>
      </Sheet>,
    );
  }

  const { now, answers, start } = test;
  const on = (): void => {
    setAnswered(false);
    if (answers.length < QUESTIONS) put({ ...test, now: nextQuestion(start, answers, Math.random) });
  };
  return page(
    <TestPuzzle
      key={now.id} puzzle={now} dunno next={answers.length >= QUESTIONS ? 'Sonucu göster' : 'Sıradaki'}
      onEnd={(ok) => { setAnswered(true); put({ ...test, answers: [...answers, { id: now.id, ok, themes: now.themes }] }); }} onNext={on}
    >
      <Progress at={answered ? answers.length - 1 : answers.length} of={QUESTIONS} what="Soru" />
      <p class="o-sayac"><b>{answered ? answers.length : answers.length + 1}</b> / {QUESTIONS} <span>Sorular cevabına göre zorlaşır ya da kolaylaşır.</span></p>
    </TestPuzzle>, true,
  );
}

function Result({ result, test }: { result: PlacementResponse; test: TestMark }) {
  const grade = GRADES.find((g) => g.n === result.grade)!;
  const first = nextStop(GRADES, result.state);
  const changed = result.rating[0] !== result.rating[1];
  // A class opened by an exam stays, whatever a later test says.
  const says = GRADES.findLast((g) => g.from <= result.test)?.n ?? 1;
  const lesson = first?.node.t === 'lesson' ? first.node : null;
  return (
    <Sheet
      title={`${grade.n}. sınıf: ${grade.title}`} mood="happy"
      actions={<><Main onClick={() => go(lesson ? ways.lesson(lesson.id) : ways.path)}>{!lesson ? 'Sınıfa dön' : Object.keys(result.state.done).length ? 'Sıradaki derse geç' : 'İlk derse başla'}</Main>{lesson && <Button kind="ikincil" onClick={out}>Sınıfa bak</Button>}</>}
    >
      <p class="o-buyuk-sayi"><b>≈ {result.test}</b> <span>{test.start === 'none' ? 'Buradan başlıyoruz, kuralları birlikte öğreneceğiz.' : 'Gücün aşağı yukarı bu. İlk yirmi maçın onu yerine oturtur.'}</span></p>
      {test.answers.length > 0 && <>
        <p>{test.answers.filter((a) => a.ok).length} / {test.answers.length} doğru.</p>
        <ThemeLines {...themeScores(test.answers)} />
      </>}
      {!changed ? <p class="o-kucuk">Elo’n {result.rating[1]} olarak kaldı.</p> : result.state.results > 0 ? <EloChange rating={result.rating} />
        : <p class="o-kucuk">Herkes {result.rating[0]} ile başlar; seninki artık {result.rating[1]}.</p>}
      <p>{says < grade.n ? `Bu test ${says}. sınıfı gösteriyor. Ama ${grade.n}. sınıfı sınavla açtın, o sende kalır; eski dersler de hep açık.` : grade.text}</p>
    </Sheet>
  );
}
