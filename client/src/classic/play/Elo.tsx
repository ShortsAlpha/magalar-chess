import type { ComponentChildren } from 'preact';
import { preview, SETTLED } from '@shared/classic/elo';
import { TIMES, type TimeId } from '@shared/classic/net';
import type { RatingStep } from '@shared/classic/school/net';
import { go } from '../../net/route';
import { me } from '../../net/store';
import { cx } from '../../ui/bits';
import { ablative, dative } from '../../ui/ek';
import { Portrait } from '../../ui/Portrait';
import type { Bot } from './bots';
import { paths } from './paths';
import { cardError, eloText, myCard, signed, standingOf, table } from './rating';
import { whoPlayed } from './who';

/** Everything that puts the Elo into words: my card, what a game would bring, and what it brought. */

export function EloCard() {
  const card = myCard.value;
  const grade = table.value?.players.find((p) => p.id === me.value?.id)?.grade ?? null;
  return (
    <section class="kagit k-puanim" aria-labelledby="k-puanim">
      <h2 id="k-puanim">Puanın</h2>
      {!card ? <p class="k-bekle">{cardError.value || 'Defter açılıyor…'}</p> : (
        <>
          <div class="k-puan-ust">
            <b class="k-puan-sayi">{eloText(card)}</b>
            <p>
              {card.log.length > 0 && <>En yüksek <b>{Math.max(card.peak, ...pathOf(card.log))}</b><br /></>}
              {grade !== null ? `${grade}. sınıftasın` : card.log.length ? `${card.results} puanlı maç` : 'Herkes buradan başlar'}
            </p>
          </div>
          {card.log.length > 0 ? <><Curve log={card.log} /><Changes log={card.log} /></> : <p class="k-dipnot">Süreli bir maç bitir ya da Perihan’ın seviye sınavına gir, defterin ilk satırı yazılsın.</p>}
          {card.log.length > 0 && card.results < SETTLED && <p class="k-dipnot">≈ işareti {SETTLED - card.results} puanlı maç sonra kalkar. O zamana kadar puanın yerini arıyor, büyük adımlarla oynar.</p>}
        </>
      )}
    </section>
  );
}

const W = 332, H = 116, LEFT = 38, RIGHT = 10, TOP = 9, BOTTOM = 9;
/** Rules at round numbers, at least two of them. */
export function rulesFor(low: number, high: number): number[] {
  const step = [20, 50, 100, 200, 500].find((s) => (high - low) / s <= 4) ?? 1000;
  const first = Math.floor(low / step) * step, last = Math.max(first + step, Math.ceil(high / step) * step);
  return Array.from({ length: Math.round((last - first) / step) + 1 }, (_, i) => first + i * step);
}
/** The Elo before the first change and after each. A level test at the very beginning says where I start, not that I fell from 1200. */
export function pathOf(log: readonly RatingStep[]): number[] {
  const first = log[0], elos = log.map((s) => s.elo);
  return !first || first.why === 'placement' ? elos : [first.elo - first.change, ...elos];
}
/** One step to the right per change; the days between them say nothing about playing. */
function Curve({ log }: { log: RatingStep[] }) {
  const elos = pathOf(log), before = elos.length - log.length;
  if (elos.length < 2) return null;
  const low = Math.min(...elos), high = Math.max(...elos), rules = rulesFor(low, high);
  const [bottom, top] = [rules[0]!, rules.at(-1)!];
  const x = (i: number) => LEFT + 6 + (i / (elos.length - 1)) * (W - LEFT - RIGHT - 6);
  const y = (elo: number) => TOP + ((top - elo) / (top - bottom)) * (H - TOP - BOTTOM);
  const last = elos.length - 1;
  return (
    <svg
      class="k-puan-egri" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={`Puanın son ${log.length} değişiklikte ${ablative(String(elos[0]!))} ${dative(String(elos[last]!))} geldi. Bu arada en düşük ${low}, en yüksek ${high}.`}
    >
      {rules.map((r) => <g key={r}><path class="cizgi" d={`M${LEFT} ${y(r)}H${W - RIGHT}`} /><text x={LEFT - 6} y={y(r)} dy="0.35em" text-anchor="end">{r}</text></g>)}
      <polyline points={elos.map((e, i) => `${x(i).toFixed(1)},${y(e).toFixed(1)}`).join(' ')} />
      {/* What came from the teacher is a square, not a game. */}
      {log.map((s, i) => (s.why === 'exam' || s.why === 'placement') && <rect key={i} x={x(i + before) - 3.5} y={y(s.elo) - 3.5} width="7" height="7" />)}
      <circle cx={x(last)} cy={y(elos[last]!)} r="4.5" />
    </svg>
  );
}

const LATELY = 5;
const dayOf = (at: number) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(at);
function Changes({ log }: { log: RatingStep[] }) {
  return (
    <ol class="k-puan-son" aria-label="Son değişiklikler">
      {log.slice(-LATELY).reverse().map((s) => {
        const teacher = s.why === 'exam' || s.why === 'placement';
        const text = s.why === 'placement' ? 'Seviye sınavı' : s.why === 'exam' ? `${s.rival ?? ''}. sınıf sınavı` : s.rival ?? 'Maç';
        const friend = s.why === 'friend' ? table.value?.players.find((p) => p.name === s.rival) : undefined;
        const row = (
          <>
            {teacher ? <Portrait cast="ogretmen" size={28} /> : <Portrait {...whoPlayed(friend ?? { name: text })} size={28} />}
            <span class="k-puan-neden">{text}<small>{dayOf(s.at)}</small></span>
            <Change by={s.change} />
          </>
        );
        return <li key={`${s.at}${s.ref ?? ''}`}>{s.ref && !teacher ? <button type="button" title="Maçı aç" onClick={() => go(paths.review(s.ref!))}>{row}</button> : <div>{row}</div>}</li>;
      })}
    </ol>
  );
}

/** "+12" in green, "−8" in red; the sign says the same without colour. */
export const Change = ({ by }: { by: number }) => <span class={cx('k-fark', by > 0 && 'arti', by < 0 && 'eksi')}>{signed(by)}</span>;

/** On the result slip. */
export function NewElo({ change, results }: { change: readonly [number, number]; results: number | undefined }) {
  return <p class="k-elo">Puanın <b>{results === undefined ? change[1] : eloText({ elo: change[1], results })}</b> <Change by={change[1] - change[0]} /></p>;
}

/** What the game I am about to begin is worth. */
export function Stakes({ bot, friend, time }: { bot: Bot | undefined; friend: string | undefined; time: TimeId }) {
  const card = myCard.value, them = friend === undefined ? undefined : standingOf(friend);
  let text: ComponentChildren;
  if (!TIMES[time]) text = 'Süresiz oyun puanını değiştirmez. Rahat rahat dene.';
  else if (!bot && friend === undefined) text = 'Puanlı oyun. Kaç puan getireceği karşına kimin oturduğuna bağlı.';
  else {
    const p = card && (bot ? preview(card.elo, bot.rating, 'bot', card.results) : them && preview(card.elo, them.elo, 'friend', card.results));
    text = p ? <>Puanlı oyun. Kazanırsan <Change by={p.win} />, berabere <Change by={p.draw} />, kaybedersen <Change by={p.loss} />.</> : 'Puanlı oyun.';
  }
  return <p class="k-ne-getirir" aria-live="polite">{text}</p>;
}
