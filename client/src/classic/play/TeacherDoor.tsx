import { useEffect } from 'preact/hooks';
import { castOf } from '@shared';
import { GRADES } from '@shared/classic/school/plan';
import type { SchoolState } from '@shared/classic/school/net';
import { go } from '../../net/route';
import { Portrait } from '../../ui/Portrait';
import { nextStop } from '../school/path';
import { refreshSchool, schoolNow } from '../school/state';
import { paths } from './paths';

/** The way into Perihan's class, with one sentence that fits where I am. */
export function TeacherDoor() {
  useEffect(() => { refreshSchool().catch(() => undefined); }, []);
  const school = schoolNow();
  return (
    <button type="button" class="k-ders-kapisi" onClick={() => go(paths.school)}>
      <Portrait cast="ogretmen" size={64} />
      <span class="k-ders-yazi"><b>Perihan’ın sınıfı</b><span>{invitation(school)}</span></span>
      <span class="cagri">{school?.grade ? 'Devam et' : 'Başla'}</span>
    </button>
  );
}

export function invitation(school: SchoolState | null): string {
  if (!school) return 'Satrancı sınıf sınıf öğretir, arada maça çıkarır.';
  if (school.grade === null) return 'Önce seviyene bakalım: on iki soru, ardından sana göre ilk ders.';
  const next = nextStop(GRADES, school);
  if (!next) return 'Bütün sınıfları bitirdin. Dersler tekrar için açık.';
  const { node } = next;
  const step = node.t === 'lesson' ? `ders: ${node.title}` : node.t === 'game' ? `maç: ${castOf(node.bot).name}` : 'sınıf sınavı';
  if (next.left) return `Son sınıfı da geçtin. Geride kalan ${step}`;
  return `${next.grade}. sınıftasın. Sıradaki ${step}`;
}
