import type { TargetedPointerEvent } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import { plyNumber } from '@shared/classic/review';
import type { MoveClass, Review } from '@shared/classic/types';
import { ClassMark } from '../board/marks';
import { San } from './Text';

/** "4,2 sn", "48 sn", "2 dk 10 sn" */
export const spentText = (ms: number) => (ms < 60_000 ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0).replace('.', ',')} sn` : `${Math.floor(ms / 60_000)} dk${Math.round((ms % 60_000) / 1000) % 60 ? ` ${Math.round((ms % 60_000) / 1000)} sn` : ''}`);
const LOUD: MoveClass[] = ['brilliant', 'great', 'miss', 'mistake', 'blunder'];

/**
 * White's winning chance over the game. Ivory is White's share, dark is Black's. Click or drag to go to a move.
 * `total` is the length of the whole game, so the curve grows into its place while the engine works.
 */
export function Graph({ review, chances, total, at, onGo, times }: {
  review: Review | null; chances: (number | null)[]; total: number; /** Half-moves played in the shown position. */ at: number | null;
  onGo: (at: number) => void; times?: (number | null)[] | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const x = (i: number) => (total ? (i / total) * 100 : 0);
  const known = useMemo(() => { const n = chances.findIndex((c) => c === null); return n < 0 ? chances.length : n; }, [chances]);
  const line = chances.slice(0, known).map((c, i) => `${x(i).toFixed(2)} ${(100 - c!).toFixed(1)}`);
  const area = line.length > 1 ? `M0 100L${line.join('L')}L${x(known - 1).toFixed(2)} 100Z` : '';
  const spot = (e: TargetedPointerEvent<HTMLDivElement>) => {
    const r = box.current!.getBoundingClientRect();
    return Math.min(total, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * total)));
  };
  const phases = review ? [
    { from: 0, name: 'Açılış' },
    ...(review.middlegame !== null ? [{ from: review.middlegame, name: 'Oyun ortası' }] : []),
    ...(review.endgame !== null ? [{ from: review.endgame, name: 'Oyun sonu' }] : []),
  ].filter((p, i, all) => (all[i + 1]?.from ?? total) - p.from > 0) : [];
  const longest = Math.max(1, ...(times ?? []).map((t) => t ?? 0));
  const seen = hover !== null && hover > 0 ? review?.plies[hover - 1] : undefined;

  return (
    <div class="k-grafik">
      <div
        class="k-grafik-alan" ref={box} role="slider" tabIndex={-1} aria-label="Oyunun gidişi" aria-valuemin={0} aria-valuemax={total} aria-valuenow={at ?? 0}
        onPointerDown={(e) => { box.current!.setPointerCapture(e.pointerId); onGo(spot(e)); }}
        onPointerMove={(e) => { const i = spot(e); setHover(i); if (e.buttons) onGo(i); }}
        onPointerLeave={() => setHover(null)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={area} class="k-beyaz-pay" />
          {line.length > 1 && <path d={`M${line.join('L')}`} class="k-egri" vector-effect="non-scaling-stroke" />}
          <path d="M0 50H100" class="k-orta" vector-effect="non-scaling-stroke" />
        </svg>
        {phases.map((p, i) => (
          <span key={p.name} class={`k-evre${i ? '' : ' ilk'}`} style={{ left: `${x(p.from)}%`, width: `${x((phases[i + 1]?.from ?? total) - p.from)}%` }}><b>{p.name}</b></span>
        ))}
        {review?.plies.map((p, i) => (LOUD.includes(p.cls) && chances[i + 1] != null ? (
          <i key={i} class={`k-nokta ${p.cls}${review.moments.includes(i) ? ' onemli' : ''}`} style={{ left: `${x(i + 1)}%`, top: `${100 - chances[i + 1]!}%` }} />
        ) : null))}
        {at !== null && <i class="k-simdi" style={{ left: `${x(at)}%` }} />}
        {hover !== null && hover !== at && <i class="k-simdi soluk" style={{ left: `${x(hover)}%` }} />}
        {seen && (
          <span class="k-ipucu" style={{ left: `clamp(58px, ${x(hover!)}%, calc(100% - 58px))` }}>
            <ClassMark cls={seen.cls} /> {plyNumber(review!, hover! - 1)} <San san={seen.san} />
          </span>
        )}
      </div>
      {times?.some((t) => t !== null) && (
        <div class="k-sureler" aria-hidden="true">
          {times.map((t, i) => <i key={i} class={i % 2 === 0 === (review?.startFen.split(' ')[1] !== 'b') ? 'b' : 's'} style={{ left: `${x(i)}%`, width: `calc(${x(1)}% - 1px)`, height: `${t === null ? 0 : 6 + 94 * Math.sqrt(t / longest)}%` }} />)}
          <span>Düşünme süresi, en uzun {spentText(longest)}</span>
        </div>
      )}
    </div>
  );
}
