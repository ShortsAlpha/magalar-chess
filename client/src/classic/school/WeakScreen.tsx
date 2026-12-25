import { useEffect, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import type { SchoolState } from '@shared/classic/school/net';
import type { ReviewedGame } from '@shared/classic/types';
import { go } from '../../net/route';
import { me } from '../../net/store';
import { archive, whyNot } from '../play/archive';
import { useNextFocus } from './keys';
import { Main, Missing, School, Sheet, Waiting } from './parts';
import { PuzzleSet } from './PuzzleSet';
import { weakSpot, type Weak } from './weak';
import { ways } from './ways';

const out = () => go(ways.path);
const known = signal<{ who: string; weak: Weak | null; at: number } | null>(null);
/** The report is long and changes only with a new review. */
const FRESH_MS = 3 * 60_000;

/** From the personal report; undefined until it has answered. */
export function useWeakSpot(): { weak: Weak | null | undefined; problem: string; again: () => void } {
  const id = me.value?.id ?? '';
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (known.peek()?.who === id && Date.now() - known.peek()!.at < FRESH_MS) return;
    setProblem('');
    const sideOf = (g: ReviewedGame['game']) => (g.white.id === id ? 'w' as const : g.black.id === id ? 'b' as const : null);
    archive.report().then((r) => { known.value = { who: id, weak: weakSpot(r.games, sideOf), at: Date.now() }; }, (e: unknown) => setProblem(whyNot(e)));
  }, [id, round]);
  return { weak: known.value?.who === id ? known.value.weak : undefined, problem, again: () => setRound(round + 1) };
}

const PUZZLES = 5, AROUND = 175;

/** Five puzzles on what I miss most often in my own games. */
export function WeakSpot({ school }: { school: SchoolState }) {
  const { weak, problem, again } = useWeakSpot();
  const [slips, setSlips] = useState(0);
  const [over, setOver] = useState(false);
  const [round, setRound] = useState(0);
  useNextFocus(over ? 'main' : null, over);
  const page = (body: preact.ComponentChildren, desk = false) => <School title="Senin zayıf noktan" back={out} backLabel="Sınıfa dön" desk={desk}>{body}</School>;
  if (weak === undefined) return page(problem ? <Missing text={problem} onAgain={again} onOut={out} /> : <Waiting text="Maçlarına bakıyorum…" />);
  if (!weak) return page(<Sheet title="Tekrar eden hata yok" actions={<Main onClick={out}>Sınıfa dön</Main>}><p>İncelenmiş maçlarında aynı hatayı üç kez görmedim. Oyna, maçlarını incelet, yine bakarız.</p></Sheet>);
  if (over) {
    return page(
      <Sheet title={slips ? 'Beşini de gördün' : 'Beşi de temiz'} mood={slips ? 'calm' : 'happy'} actions={<><Main onClick={out}>Sınıfa dön</Main><button type="button" class="metin-dugme" onClick={() => { setSlips(0); setOver(false); setRound(round + 1); }}>Beş tane daha</button></>}>
        <p>{slips ? 'Takıldığın yerleri gördük. Maçta hamleden önce bunu bir kez sor, yeter.' : 'Demek ki görünce buluyorsun. Maçta da ara, orada kimse “şimdi bak” demiyor.'}</p>
      </Sheet>,
    );
  }
  return page(
    <PuzzleSet
      key={round} step={{ text: `${weak.text} Beş soruda bunun üstüne gidelim.`, themes: weak.themes, from: Math.max(100, school.elo - AROUND), to: Math.max(350, school.elo + AROUND), count: PUZZLES }}
      slip={(n = 1) => setSlips((s) => s + n)} solved={() => undefined} next={() => setOver(true)} back={null} aloud={null} bar={null} mark={null} onMark={() => undefined} last="Bitir"
    />, true,
  );
}
