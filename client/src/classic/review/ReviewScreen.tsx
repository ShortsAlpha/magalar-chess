import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { chances, isError, sceneOf } from '@shared/classic/coach';
import { colorOf } from '@shared/classic/review';
import { START_FEN, type ClassicGame, type Color, type Review } from '@shared/classic/types';
import { Icon } from '../../ui/art';
import { cx, MuteButton } from '../../ui/bits';
import * as hear from '../sounds';
import { engineState } from '../engine';
import { AboutButton } from './About';
import { FreeBoard, type FreeStart } from './FreeBoard';
import { MoveByMove } from './MoveByMove';
import { Retry } from './Retry';
import { Summary } from './Summary';
import { useReview } from './useReview';
import './review.css';

export type ReviewTab = 'ozet' | 'hamle' | 'duzelt' | 'tahta';
const TABS: { id: ReviewTab; name: string; short: string }[] = [
  { id: 'ozet', name: 'Özet', short: 'Özet' },
  { id: 'hamle', name: 'Hamle hamle', short: 'Hamleler' },
  { id: 'duzelt', name: 'Hatalarını düzelt', short: 'Düzelt' },
  { id: 'tahta', name: 'Serbest tahta', short: 'Tahta' },
];

export interface ReviewScreenProps {
  game: ClassicGame;
  /** From the archive. When it is missing or from an older version, a new one is made here. */
  review?: Review | null;
  /** The side the reader played; null for a spectator, who starts on White's side. */
  me?: Color | null;
  /** Half-moves played, as in the address `#23`: opens "Hamle hamle" right there. */
  at?: number | null;
  /** The shown position changed; null on the other tabs. */
  onAt?(at: number | null): void;
  /** A review was finished here; store it. */
  onReviewed?(review: Review, stored: boolean): void;
  onBack?(): void;
  /** Where that leads; "Geri dön" when absent. */
  backLabel?: string;
  /** More buttons for the header, e.g. sharing. */
  tools?: ComponentChildren;
}

export function ReviewScreen({ game, review: stored, me = null, at: wanted = null, onAt, onReviewed, onBack, backLabel, tools }: ReviewScreenProps) {
  const state = useReview(game, stored, onReviewed);
  const { parsed, review } = state;
  const total = parsed?.moves.length ?? 0;
  const [tab, setTab] = useState<ReviewTab>(wanted === null ? 'ozet' : 'hamle');
  const [at, setAt] = useState(Math.min(wanted ?? 0, total));
  const [reader, setReader] = useState<Color>(me ?? 'w');
  const [turned, setTurned] = useState(false);
  const [single, setSingle] = useState<number | null>(null);
  const [free, setFree] = useState<FreeStart | null>(null);
  const orientation: Color = (reader === 'w') !== turned ? 'w' : 'b';

  const scene = useMemo(() => (review ? sceneOf(review) : null), [review]);
  const curve = useMemo(() => {
    if (state.curve) return state.curve;
    const known = scene ? chances(scene) : [];
    return Array.from({ length: total + 1 }, (_, i) => known[i] ?? null);
  }, [scene, total, state.curve]);
  const mistakes = useMemo(() => (review && state.done ? review.plies.flatMap((p, i) => (isError(p.cls) && p.cls !== 'inaccuracy' && colorOf(review, i) === reader ? [i] : [])) : []), [review, state.done, reader]);

  // The address follows, and the address leads.
  useEffect(() => { onAt?.(tab === 'hamle' ? at : null); }, [tab, at]);
  useEffect(() => { if (wanted !== null && wanted !== at) { setTab('hamle'); setAt(Math.min(wanted, total)); } }, [wanted]);

  const go = (next: number) => {
    const n = Math.min(total, Math.max(0, next));
    if (n !== at && n > 0) hear.move(parsed!.moves[n - 1]!.san);
    setAt(n);
  };
  const open = (n: number) => { setAt(n); setTab('hamle'); scrollTo(0, 0); };
  const choose = (t: ReviewTab) => { setSingle(null); if (t === 'tahta' && !free) setFree({ at }); setTab(t); scrollTo(0, 0); };

  if (!parsed) {
    return (
      <Page title="Analiz" onBack={onBack} backLabel={backLabel}>
        <section class="kagit k-uyari"><h2>Bu oyun okunamadı</h2><p>Kaydındaki hamleler bozuk görünüyor. PGN’i yeniden yapıştırıp dene.</p></section>
      </Page>
    );
  }
  const names = { white: game.white, black: game.black };
  return (
    <Page
      title={`${game.white.name} – ${game.black.name}`} onBack={onBack} backLabel={backLabel} tools={tools}
      nav={(
        <nav class="k-sekmeler" aria-label="Analiz bölümleri">
          {TABS.map((t) => (
            <button key={t.id} type="button" class={cx('tas', 'k-sekme', tab === t.id && 'secili')} aria-current={tab === t.id ? 'page' : undefined} onClick={() => choose(t.id)}>
              <span class="uzun-ad">{t.name}</span><span class="kisa-ad">{t.short}</span>
              {t.id === 'duzelt' && mistakes.length > 0 && <b class="k-sayi">{mistakes.length}</b>}
            </button>
          ))}
        </nav>
      )}
    >
      {!state.done && <Working part={state.part} pass={state.pass} failed={state.failed} total={total} ready={Math.max(0, curve.filter((c) => c !== null).length - 1)} onRetry={state.retry} />}
      {tab === 'ozet' && (state.deeper !== null || state.thin) && (
        <div class="k-calisma k-derin" role="status">
          {state.deeper !== null
            ? <><p>Daha derin bakılıyor…</p><span class="k-dolum"><i style={{ transform: `scaleX(${0.03 + state.deeper * 0.97})` }} /></span></>
            : <><p>Bu inceleme yavaş ya da meşgul bir cihazda yapılmış, motor kısa bakabilmiş.</p><button type="button" class="dugme ikincil" onClick={state.deepen}>Daha derin incele</button></>}
        </div>
      )}
      {tab === 'ozet' && (
        <Summary
          game={game} scene={scene} done={state.done} curve={curve} sure={state.sure} total={total} reader={reader} me={me} mistakes={mistakes.length}
          onReader={setReader} onOpen={open} onTab={choose}
        />
      )}
      {tab === 'hamle' && (
        <MoveByMove
          game={game} parsed={parsed} scene={scene} done={state.done} curve={curve} at={at} orientation={orientation} reader={reader}
          onGo={go} onFlip={() => setTurned((v) => !v)}
          onTry={(ply) => { setSingle(ply); setTab('duzelt'); scrollTo(0, 0); }}
          onFree={() => { setFree({ at }); setTab('tahta'); scrollTo(0, 0); }}
        />
      )}
      {tab === 'duzelt' && (
        <Retry
          key={`${reader}${single ?? ''}`} scene={scene} done={state.done} plies={single === null ? mistakes : [single]} reader={reader} names={names}
          single={single !== null} onOpen={open} onReader={me === null ? () => setReader(reader === 'w' ? 'b' : 'w') : undefined}
        />
      )}
      {tab === 'tahta' && (
        <FreeBoard
          key={free?.at ?? 0} start={free ?? { at: 0 }} startFen={parsed.startFen} moves={parsed.moves} orientation={orientation}
          title={`${game.white.name} – ${game.black.name}`} onFlip={() => setTurned((v) => !v)} onBack={(n) => open(n)}
        />
      )}
    </Page>
  );
}

/** The free board on its own, without a game: route /klasik/tahta. */
export function FreeScreen({ fen, onBack }: { fen?: string; onBack?(): void }) {
  const [turned, setTurned] = useState(fen?.split(' ')[1] === 'b');
  return (
    <Page title="Serbest tahta" onBack={onBack}>
      <FreeBoard start={{ at: 0 }} startFen={fen ?? START_FEN} moves={[]} orientation={turned ? 'b' : 'w'} title="Serbest tahta" onFlip={() => setTurned((v) => !v)} />
    </Page>
  );
}

export function Page({ title, onBack, backLabel = 'Geri dön', nav, tools, children }: { title: string; onBack?: (() => void) | undefined; backLabel?: string | undefined; nav?: ComponentChildren; tools?: ComponentChildren; children: ComponentChildren }) {
  return (
    <main class="k-sayfa">
      <header class="k-ust">
        {onBack && <button type="button" class="yuvarlak k-geri" aria-label={backLabel} title={backLabel} onClick={onBack}><Icon name="geri" /></button>}
        <h1 title={title}>{title}</h1>
        {nav}
        <div class="k-ust-son">
          {tools}
          <MuteButton />
          <AboutButton />
        </div>
      </header>
      {children}
    </main>
  );
}

function Working({ part, pass, failed, total, ready, onRetry }: { part: number; pass: 1 | 2; failed: boolean; total: number; ready: number; onRetry: () => void }) {
  const engine = engineState.value;
  if (failed || engine.phase === 'failed') {
    const never = engine.phase === 'failed' && engine.why === 'wasm';
    return (
      <div class="k-calisma" role="alert">
        <p>{never ? 'Bu tarayıcı analiz motorunu çalıştıramıyor. Oyunu yine de hamle hamle izleyebilirsin; inceleme için güncel bir Chrome, Edge, Firefox ya da Safari aç.' : 'Analiz motoru yüklenemedi. İnternetini kontrol edip yeniden dene; oyunu bu arada izleyebilirsin.'}</p>
        {!never && <button type="button" class="dugme" onClick={onRetry}>Yeniden dene</button>}
      </div>
    );
  }
  const text = engine.phase === 'loading' && !part ? 'Analiz motoru yükleniyor…' : pass === 1 ? `Oyuna bakılıyor: ${ready} / ${total} hamle` : 'Önemli anlara daha derinden bakılıyor…';
  const shown = engine.phase === 'loading' && !part ? engine.part * 0.04 : 0.04 + part * 0.96;
  return (
    <div class="k-calisma" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown * 100)} aria-label={text}>
      <p>{text}</p>
      <span class="k-dolum"><i style={{ transform: `scaleX(${shown})` }} /></span>
    </div>
  );
}
