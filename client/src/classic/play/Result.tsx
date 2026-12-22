import type { ComponentChildren } from 'preact';
import type { LiveResult } from '@shared/classic/net';
import type { Color, EndReason } from '@shared/classic/types';
import { Drink } from '../../ui/Drink';
import { genitive } from '../../ui/ek';
import { fortune, type Fate } from '../../ui/fal';
import { Button } from '../../ui/bits';

const DRAWS: Partial<Record<LiveResult['reason'], string>> = {
  stalemate: 'Pat: oynayacak hamle kalmadı.', threefold: 'Aynı konum üç kez tekrarlandı.', fifty: 'Elli hamledir taş alınmadı, piyon oynanmadı.',
  material: 'Mat edecek taş kalmadı.', timeMaterial: 'Süre bitti ama karşı tarafın mat edecek taşı yok.', agreement: 'Beraberlikte anlaştınız.',
};
/** One line on how it ended, seen by `me`; null for a spectator. */
export function howItEnded(result: LiveResult['result'], reason: EndReason | 'aborted', names: { w: string; b: string }, me: Color | null): { title: string; text: string } {
  if (reason === 'aborted') return { title: 'Oyun başlamadı', text: 'İlk hamleler gelmeden oyun iptal edildi. Kayda geçmedi.' };
  if (result === '*') return { title: 'Oyun yarım kaldı', text: 'Uzun süre kimse dönmedi.' };
  if (result === '1/2-1/2') return { title: 'Berabere', text: DRAWS[reason] ?? 'Oyun berabere bitti.' };
  const winner: Color = result === '1-0' ? 'w' : 'b', loser: Color = winner === 'w' ? 'b' : 'w';
  const title = me === null ? `${names[winner]} kazandı` : me === winner ? 'Kazandın' : 'Kaybettin';
  const them = names[loser];
  const text = reason === 'mate' ? 'Şah mat.'
    : reason === 'time' ? (me === loser ? 'Süren bitti.' : `${genitive(them)} süresi bitti.`)
      : reason === 'resign' ? (me === loser ? 'Terk ettin.' : `${them} terk etti.`)
        : reason === 'abandoned' ? `${them} oyunu bıraktı.` : '';
  return { title, text };
}

export function ResultSlip({ title, text, extra, below, onReview, reviewing, children }: {
  title: string; text: string; extra?: ComponentChildren; /** Under the buttons, which have to stay in sight. */ below?: ComponentChildren; /** null while the game is on its way to the archive. */ onReview: (() => void) | null;
  reviewing?: string; children?: ComponentChildren;
}) {
  return (
    <section class="kagit k-bitti" role="status">
      <h2>{title}</h2>
      <p>{text}</p>
      {extra}
      <div class="dugmeler">
        {reviewing !== undefined && <Button disabled={!onReview} onClick={() => onReview?.()}>{onReview ? 'Maçı incele' : reviewing}</Button>}
        {children}
      </div>
      {below}
    </section>
  );
}

/** Whoever drank coffee turns the cup over when the game is finished. `game` picks the text, so it stays the same on a second look. */
export function Fortune({ game, side, result, plies }: { game: string; side: Color; result: LiveResult['result']; plies: number }) {
  const won = (result === '1-0') === (side === 'w');
  const fate: Fate = result === '1/2-1/2' ? 'draw' : won ? 'won' : plies <= 40 ? 'early' : plies <= 80 ? 'last' : 'long';
  return <div class="k-fal"><Drink kind="kahve" turned /><p><b>Senin falın</b> {fortune(game, side === 'w' ? 0 : 1, fate)}</p></div>;
}
