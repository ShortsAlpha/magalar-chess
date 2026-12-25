import { useEffect, useState } from 'preact/hooks';
import { GRADES } from '@shared/classic/school/plan';
import { go } from '../../net/route';
import { whyNot } from '../play/archive';
import { paths } from '../play/paths';
import { Exam } from './Exam';
import { LessonScreen } from './LessonScreen';
import { LevelTest } from './LevelTest';
import { Main, Missing, School, Sheet, Waiting } from './parts';
import { PathScreen } from './PathScreen';
import { nextStop, stopsOf } from './path';
import { refreshSchool, schoolNow } from './state';
import { ways } from './ways';
import { WeakSpot } from './WeakScreen';

/** Öğretmen Perihan (docs/SCHOOL.md). `what`: null the path, 'seviye' the level test, 'sinav' the exam, 'zayif' the weak spot, otherwise a lesson. */
export function SchoolScreen({ what }: { what: string | null }) {
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => { setProblem(''); refreshSchool().catch((e: unknown) => setProblem(whyNot(e))); }, [what === null, round]);
  useEffect(() => scrollTo(0, 0), [what]);
  const school = schoolNow();
  const home = () => go(paths.lobby), path = () => go(ways.path);
  if (!school) {
    return (
      <School title="Perihan’ın sınıfı" back={home} backLabel="Klasik’e dön">
        {problem ? <Missing text={problem} onAgain={() => setRound(round + 1)} onOut={home} /> : <Waiting text="Sınıfa giriliyor…" />}
      </School>
    );
  }
  if (what === null) return <PathScreen school={school} />;
  if (what === 'seviye') return <LevelTest school={school} />;
  if (what === 'sinav') return <Exam school={school} />;
  if (what === 'zayif') return <WeakSpot school={school} />;
  const grade = GRADES.find((g) => g.nodes.some((n) => n.t === 'lesson' && n.id === what));
  const stop = grade && stopsOf(grade, school, nextStop(GRADES, school)).find((s) => s.key === what);
  if (stop?.state === 'closed') {
    return (
      <School title="Kapalı ders" back={path} backLabel="Sınıfa dön">
        <Sheet title="Sıra ona gelmedi" actions={<Main onClick={() => go(school.grade === null ? ways.test : ways.path)}>{school.grade === null ? 'Seviye testine git' : 'Sınıfa dön'}</Main>}>
          <p>{school.grade === null ? 'Önce kısa bir seviye testi yapalım, hangi sınıftan başlayacağını görelim.' : 'Bu ders öncekilerin üstüne kurulu. Tahtadaki sıradan gidelim, çabuk geliriz.'}</p>
        </Sheet>
      </School>
    );
  }
  return <LessonScreen key={what} id={what} school={school} />;
}
