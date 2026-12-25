import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { GameDetail } from '@shared/classic/net';
import type { Color, ReviewedGame } from '@shared/classic/types';
import { Refused } from '../../net/api';
import { go } from '../../net/route';
import { me, say } from '../../net/store';
import { Icon } from '../../ui/art';
import { Button, Stop } from '../../ui/bits';
import { Guard } from '../review/Guard';
import { PersonalReport } from '../review/Report';
import { FreeScreen, ReviewScreen } from '../review/ReviewScreen';
import { isLessonGame, lessonGameSeen } from '../school/game';
import { archive, whyNot } from './archive';
import { Frame } from './Frame';
import { paths } from './paths';

/** Which side I had; imports know it only when I said so. */
export function sideOf(d: Pick<GameDetail, 'game' | 'summary'>, id: string | undefined): Color | null {
  if (!id) return null;
  if (d.game.white.id === id) return 'w';
  if (d.game.black.id === id) return 'b';
  return d.summary.owner?.id === id ? d.summary.side : null;
}

/** The half-move in the address, `#23`. */
const plyInAddress = (): number | null => { const m = /^#(\d{1,3})$/.exec(location.hash); return m ? Number(m[1]) : null; };

export function AnalysisScreen({ id }: { id: string }) {
  const [found, setFound] = useState<GameDetail | null>(null);
  const [error, setError] = useState<{ gone: boolean; text: string } | null>(null);
  const [round, setRound] = useState(0);
  const [at, setAt] = useState(plyInAddress);
  useEffect(() => {
    let mine = true;
    setFound(null);
    setError(null);
    archive.game(id).then((d) => { if (mine) setFound(d); }, (e: unknown) => { if (mine) setError({ gone: e instanceof Refused && e.status === 404, text: whyNot(e) }); });
    return () => { mine = false; };
  }, [id, round]);
  useEffect(() => {
    const moved = () => setAt(plyInAddress());
    addEventListener('hashchange', moved);
    return () => removeEventListener('hashchange', moved);
  }, []);
  // Perihan sent me here from her path, so that is where I go back to.
  const lesson = isLessonGame(id);
  useEffect(() => { if (lesson) lessonGameSeen(); }, [lesson]);
  const out = () => go(lesson ? paths.school : paths.lobby);

  if (error) {
    return (
      <Stop icon={error.gone ? 'ev' : 'kopuk'} title={error.gone ? 'Bu maç arşivde yok' : 'Maça ulaşamadık'} text={error.text}>
        {!error.gone && <Button onClick={() => setRound(round + 1)}>Yeniden dene</Button>}
        <Button kind={error.gone ? 'ana' : 'ikincil'} onClick={out}>{lesson ? 'Perihan’a dön' : 'Klasik’e dön'}</Button>
      </Stop>
    );
  }
  if (!found) return <main class="durak"><p class="bekleme" role="status">Maç açılıyor…</p></main>;
  return (
    <Guard
      title="Bu inceleme açılamadı" text="Saklanan inceleme bozuk görünüyor. Maç duruyor; motor ona yeniden bakabilir."
      again="Yeniden incele" onAgain={() => { setAt(null); setFound({ ...found, review: null }); }}
    ><ReviewScreen
      game={found.game} review={found.review} me={sideOf(found, me.value?.id)} at={at} onBack={out} backLabel={lesson ? 'Perihan’a dön' : 'Klasik’e dön'}
      onAt={(n) => { history.replaceState(history.state, '', location.pathname + location.search + (n === null ? '' : `#${n}`)); setAt(n); }}
      onReviewed={(review, stored) => {
        setFound({ ...found, review });
        if (!stored) archive.review(id, review).catch((e: unknown) => say(`İnceleme kaydedilemedi. ${whyNot(e)}`));
      }}
      tools={<CopyAddress />}
    /></Guard>
  );
}

/** Friends who open it land on the same move. */
function CopyAddress() {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setDone(true);
      setTimeout(() => setDone(false), 2200);
    } catch { say('Link kopyalanamadı. Adres çubuğundan alabilirsin.'); }
  };
  const label = done ? 'Link kopyalandı' : 'Bu hamlenin linkini kopyala';
  return <button type="button" class="yuvarlak" aria-label={label} title={label} onClick={() => void copy()}><Icon name={done ? 'tamam' : 'link'} /></button>;
}

export const BoardScreen = () => <FreeScreen onBack={() => go(paths.lobby)} />;

/** Shown at once on the next visit, while a fresh one is on its way. */
const report = signal<{ who: string; list: ReviewedGame[] } | null>(null);

export function ReportScreen() {
  const id = me.value!.id;
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const list = report.value?.who === id ? report.value.list : null;
  useEffect(() => {
    let mine = true;
    setError('');
    archive.report().then((r) => { if (mine) report.value = { who: id, list: r.games }; }, (e: unknown) => { if (mine) setError(whyNot(e)); });
    return () => { mine = false; };
  }, [id, round]);
  // Imports carry my id on my side too.
  const side = useMemo(() => (g: ReviewedGame['game']): Color | null => (g.white.id === id ? 'w' : g.black.id === id ? 'b' : null), [id]);
  const open = (game: string, at: number | null) => {
    go(paths.review(game));
    if (at) history.replaceState(history.state, '', paths.review(game, at));
  };
  return (
    <Frame title="Senin raporun" back={() => go(paths.lobby)} backLabel="Klasik’e dön">
      <div class="k-rapor-yeri">
        {error && !list ? <section class="kagit k-uyari"><p>{error}</p><div class="dugmeler"><Button onClick={() => setRound(round + 1)}>Yeniden dene</Button></div></section>
          : list ? <PersonalReport games={list} sideOf={side} onOpen={open} /> : <p class="bekleme" role="status">Maçların toplanıyor…</p>}
      </div>
    </Frame>
  );
}
