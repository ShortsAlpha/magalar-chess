import { useEffect, useState } from 'preact/hooks';
import { afterExam } from '@shared/classic/elo';
import { EXAM_PASS, EXAM_PUZZLES, type ExamRequest, type ExamResponse, type SchoolState } from '@shared/classic/school/net';
import { GRADES, type Grade } from '@shared/classic/school/plan';
import { go } from '../../net/route';
import { Button } from '../../ui/bits';
import { whyNot } from '../play/archive';
import { refresh } from '../play/rating';
import { draw } from '../puzzle/pool';
import { school as server } from './api';
import { useNextFocus } from './keys';
import { keep, recall, sawPuzzles, seenPuzzles, type ExamMark } from './memory';
import { EloChange, Main, Missing, RedMark, School, Sheet, Waiting } from './parts';
import { learned } from './state';
import { TestPuzzle } from './TestPuzzle';
import { themeScores } from './themes';
import { ThemeLines } from './ThemeLines';
import { perihan } from './voice';
import { ways } from './ways';

const out = () => go(ways.path);
const requestOf = (m: ExamMark): ExamRequest => ({ grade: m.grade, right: m.right.filter(Boolean).length, of: EXAM_PUZZLES, key: m.key });

/** The exam of the present class: eight questions, one try each, six right pass it. Left in the middle it waits on this device. */
export function Exam({ school }: { school: SchoolState }) {
  // The class of this paper, also when passing it has moved me up already.
  const [grade] = useState(() => GRADES.find((g) => g.n === school.grade) ?? null);
  const [paper, setPaper] = useState<ExamMark | null>(() => { const m = recall('sinav'); return m && m.grade === grade?.n ? m : null; });
  const [on, setOn] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [aloud, setAloud] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const [result, setResult] = useState<ExamResponse | null>(null);
  const [problem, setProblem] = useState('');
  const full = !!paper && paper.right.length >= EXAM_PUZZLES;
  const put = (m: ExamMark): void => { setPaper(m); keep('sinav', m); };

  const send = (m: ExamMark): void => {
    setProblem('');
    server.exam(requestOf(m)).then((r) => {
      learned(r.state);
      void refresh();
      keep('sinav', null);
      if (r.passed) setAloud(perihan('best'));
      setResult(r);
    }, (e: unknown) => setProblem(whyNot(e)));
  };
  useEffect(() => { if (paper && full && !answered && !result) send(paper); }, [full, answered]);
  useEffect(() => { if (!answered) scrollTo(0, 0); }, [on, answered, !!result]);
  useNextFocus(on && !result ? null : 'main', result ? 'result' : on);

  const title = grade ? `${grade.n}. sınıf sınavı` : 'Sınav';
  const page = (body: preact.ComponentChildren, desk = false) => <School title={title} back={out} backLabel="Sınıfa dön" desk={desk}>{body}</School>;
  if (!grade) return page(<Sheet title="Önce seviye testi" actions={<Main onClick={() => go(ways.test)}>Teste başla</Main>}><p>Hangi sınıfta olduğunu bilmeden sınav yapamam.</p></Sheet>);

  if (result && paper) {
    return page(<Result result={result} paper={paper} grade={grade} aloud={aloud} onAgain={() => { setPaper(null); setResult(null); setOn(false); setAloud(null); }} />);
  }
  if (paper && full && !answered) return page(problem ? <Missing text={`${problem} Kâğıdın bu cihazda duruyor.`} onAgain={() => send(paper)} onOut={out} /> : <Waiting text="Kâğıdını okuyorum…" />);

  const start = async (): Promise<void> => {
    if (paper) { setOn(true); return; }
    setState('busy');
    try {
      const puzzles = await draw(grade.exam.themes, { from: grade.from, to: grade.to }, EXAM_PUZZLES, seenPuzzles());
      if (puzzles.length < EXAM_PUZZLES) throw new Error('not enough puzzles');
      put({ grade: grade.n, key: crypto.randomUUID(), puzzles, right: [] });
      // Seen from now on, however the exam ends.
      sawPuzzles(puzzles.map((p) => p.id));
      setState('idle');
      setAloud(perihan('exam'));
      setOn(true);
    } catch (e) { console.error(e); setState('failed'); }
  };
  if (!on || !paper) {
    const passed = !!school.exams[grade.n]?.passed;
    const me = Math.round(school.elo), up = Math.round(afterExam(school.elo, grade, true)) - me, down = me - Math.round(afterExam(school.elo, grade, false));
    return page(
      <Sheet
        exam title={`${grade.n}. sınıf sınavı`}
        actions={<><Main disabled={state === 'busy'} onClick={() => void start()}>{state === 'busy' ? 'Sorular geliyor…' : paper ? 'Sınava devam et' : 'Sınava başla'}</Main><Button kind="ikincil" onClick={out}>Daha çalışacağım</Button></>}
      >
        {paper ? <p>Kâğıdın yarım kaldı: {paper.right.length} soru çözülmüş. Kaldığın yerden sürer.</p>
          : <p>Sekiz soru, her birinde tek deneme. İpucu yok, süre de yok. Altı doğru yeter.</p>}
        <p class="o-kucuk">{passed ? 'Bu sınavı geçtin, artık Elo’nu değiştirmez.' : `Geçersen Elo’n ${up} kadar artar${grade.n < 8 ? ` ve ${grade.n + 1}. sınıf açılır` : ''}. Kalırsan ${down} kadar düşer, o da günde en çok bir kez.`}</p>
        {state === 'failed' && <p class="k-hata" role="alert">Sorular gelmedi. İnternetini kontrol edip yeniden dene.</p>}
      </Sheet>,
    );
  }

  const at = answered ? paper.right.length - 1 : paper.right.length;
  const puzzle = paper.puzzles[at]!;
  return page(
    <TestPuzzle
      key={puzzle.id} puzzle={puzzle} aloud={at === 0 ? aloud : null} dunno={false} next={at + 1 >= EXAM_PUZZLES ? 'Kâğıdı ver' : 'Sıradaki'}
      onEnd={(ok) => { setAnswered(true); put({ ...paper, right: [...paper.right, ok] }); }} onNext={() => setAnswered(false)}
    ><Paper right={paper.right} at={at} /></TestPuzzle>, true,
  );
}

/** The answer sheet, marked in red. */
function Paper({ right, at = -1 }: { right: boolean[]; at?: number }) {
  return (
    <ol class="kagit o-cevaplar" aria-label="Cevap kâğıdı">
      {Array.from({ length: EXAM_PUZZLES }, (_, i) => (
        <li key={i} class={i === at ? 'simdi' : undefined} aria-label={`${i + 1}. soru${right[i] === undefined ? '' : right[i] ? ', doğru' : ', yanlış'}`}><small>{i + 1}</small>{right[i] !== undefined && <RedMark right={right[i]!} />}</li>
      ))}
    </ol>
  );
}

function Result({ result, paper, grade, aloud, onAgain }: { result: ExamResponse; paper: ExamMark; grade: Grade; aloud: string | null; onAgain: () => void }) {
  const right = paper.right.filter(Boolean).length;
  const next = GRADES.find((g) => g.n === grade.n + 1);
  return (
    <Sheet
      exam mood={result.passed ? 'happy' : 'calm'} aloud={aloud} title={result.passed ? 'Geçtin' : 'Bu kez olmadı'}
      actions={result.passed ? <Main onClick={out}>{next ? `${next.n}. sınıfa geç` : 'Sınıfa dön'}</Main> : <><Main onClick={out}>Sınıfa dön</Main><Button kind="ikincil" onClick={onAgain}>Yeni kâğıt</Button></>}
    >
      <p class="o-not" role="img" aria-label={`${EXAM_PUZZLES} soruda ${right} doğru`}><b>{right}</b><i />{EXAM_PUZZLES}</p>
      <Paper right={paper.right} />
      <p>{result.passed ? (next ? `Sırada ${next.n}. sınıf var: ${next.title}.` : 'Bu okulda sana verecek sınavım kalmadı.') : `${EXAM_PASS} doğru gerekiyordu. Aşağıdaki konulara bir daha bakıp gel, sorular her seferinde başka.`}</p>
      <ThemeLines {...themeScores(paper.right.map((ok, i) => ({ ok, themes: (paper.puzzles[i]!.themes).filter((t) => grade.exam.themes.includes(t)) })))} />
      {result.rating ? <EloChange rating={result.rating} /> : <p class="o-kucuk">Bu kâğıt Elo’nu değiştirmedi.</p>}
    </Sheet>
  );
}
