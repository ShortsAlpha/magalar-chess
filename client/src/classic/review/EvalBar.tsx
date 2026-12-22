import { chance, scoreText } from '@shared/classic/maths';
import type { Color, GameResult, Score } from '@shared/classic/types';

/** Who stands better: ivory is White's share. `over` shows the result where there is nothing left to evaluate. */
export function EvalBar({ score, over, orientation }: { score: Score | null; over?: GameResult | null; orientation: Color }) {
  const w = over && over !== '*' ? (over === '1-0' ? 100 : over === '0-1' ? 0 : 50) : score ? chance(score) : 50;
  const text = over && over !== '*' ? (over === '1/2-1/2' ? '½' : over.replace('-', '–')) : score ? scoreText(score).replace(/^[+-]/, '') : '';
  const whiteLeads = w >= 50;
  return (
    <div class={`k-cubuk${orientation === 'b' ? ' ters' : ''}`} role="img" aria-label={score || over ? `Değerlendirme: ${over && over !== '*' ? over : scoreText(score!)}` : 'Değerlendirme bekleniyor'} style={{ '--pay': `${Math.min(97, Math.max(3, w))}%` }}>
      <i />
      <b class={whiteLeads ? 'beyazda' : 'siyahta'}>{text}</b>
    </div>
  );
}
