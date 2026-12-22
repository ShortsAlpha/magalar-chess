import { useMemo } from 'preact/hooks';
import { HABITS, isError, lessonOf } from '@shared/classic/coach';
import { colorOf, plyNumber } from '@shared/classic/review';
import { openingFamily } from '@shared/classic/tr';
import type { Color, Motif, Phase, ReviewedGame } from '@shared/classic/types';
import { ClassMark } from '../board/marks';
import { San } from './Text';
import './review.css';

/** Below this the numbers would say more about one evening than about the player. */
export const REPORT_FROM = 5;

interface Entry extends ReviewedGame { side: Color; accuracy: number; points: number | null }
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const decimal = (n: number) => n.toFixed(1).replace('.', ',');

export interface PersonalReportProps {
  /** Any order; unfinished games are fine. */
  games: readonly ReviewedGame[];
  /** Which side the reader had, null when they did not play in it. */
  sideOf(game: ReviewedGame['game']): Color | null;
  /** Open the review of a game; `at` is the half-move count for the address. */
  onOpen(gameId: string, at: number | null): void;
}

/** "Senin raporun": what the reviewed games have in common. */
export function PersonalReport({ games, sideOf, onOpen }: PersonalReportProps) {
  const mine = useMemo(() => games.flatMap((g): Entry[] => {
    const side = sideOf(g.game);
    if (!side || !g.review.plies.length) return [];
    const r = g.game.result;
    return [{ ...g, side, accuracy: (side === 'w' ? g.review.white : g.review.black).accuracy, points: r === '*' ? null : r === '1/2-1/2' ? 0.5 : (r === '1-0') === (side === 'w') ? 1 : 0 }];
  }).sort((a, b) => (a.game.date ?? a.review.madeAt).localeCompare(b.game.date ?? b.review.madeAt)), [games, sideOf]);

  if (mine.length < REPORT_FROM) {
    return (
      <section class="kagit k-rapor">
        <h2>Senin raporun</h2>
        <p>{REPORT_FROM - mine.length} oyun daha incelet, hangi hataları tekrarladığını burada göstereyim.</p>
        <p class="k-ilerleme" aria-hidden="true">{Array.from({ length: REPORT_FROM }, (_, i) => <i key={i} class={i < mine.length ? 'dolu' : undefined} />)}</p>
      </section>
    );
  }

  const last = mine.slice(-10), before = mine.slice(0, -10);
  const change = before.length >= 5 ? mean(last.map((e) => e.accuracy)) - mean(before.map((e) => e.accuracy)) : null;

  const habits = new Map<Motif, { entry: Entry; ply: number }[]>();
  for (const entry of mine) entry.review.plies.forEach((p, ply) => {
    if (!p.motif || p.motif === 'position' || !isError(p.cls) || colorOf(entry.review, ply) !== entry.side) return;
    habits.set(p.motif, [...(habits.get(p.motif) ?? []), { entry, ply }]);
  });
  // One bad evening is not a habit: it has to come from at least two games.
  const worst = [...habits].filter(([, list]) => new Set(list.map((x) => x.entry.game.id)).size >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 4);

  const openings = new Map<string, Entry[]>();
  for (const e of mine) if (e.review.opening) { const name = openingFamily(e.review.opening.name); openings.set(name, [...(openings.get(name) ?? []), e]); }
  const common = [...openings].sort((a, b) => b[1].length - a[1].length).slice(0, 6);

  const phases = ([['opening', 'Açılış'], ['middlegame', 'Oyun ortası'], ['endgame', 'Oyun sonu']] as [Phase, string][]).flatMap(([phase, name]) => {
    const list = mine.flatMap((e) => (e.side === 'w' ? e.review.white : e.review.black).phases[phase] ?? []);
    return list.length >= 3 ? [{ name, value: mean(list) }] : [];
  });
  const weakest = phases.length > 1 ? phases.reduce((a, b) => (b.value < a.value ? b : a)) : null;

  const low = Math.min(50, Math.floor(Math.min(...mine.map((e) => e.accuracy)) / 10) * 10);
  const x = (i: number) => (i / (mine.length - 1)) * 100, y = (a: number) => ((100 - a) / (100 - low)) * 100;

  return (
    <section class="kagit k-rapor">
      <h2>Senin raporun</h2>
      <p>
        Son {last.length} oyunda ortalama isabetin <b>{decimal(mean(last.map((e) => e.accuracy)))}</b>
        {change === null ? '.' : Math.abs(change) < 1 ? ', öncekilerle aynı.' : change > 0 ? `, öncekilerden ${decimal(change)} puan yüksek.` : `, öncekilerden ${decimal(-change)} puan düşük.`}
        {weakest && ` En çok ${weakest.name === 'Açılış' ? 'açılışta' : weakest.name === 'Oyun ortası' ? 'oyun ortasında' : 'oyun sonunda'} zorlanıyorsun.`}
      </p>

      <div class="k-zaman">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={`M${mine.map((e, i) => `${x(i)} ${y(e.accuracy)}`).join('L')}`} vector-effect="non-scaling-stroke" /></svg>
        {mine.map((e, i) => (
          <button
            key={e.game.id} type="button" class={e.points === 1 ? 'galip' : e.points === 0 ? 'maglup' : 'berabere'} style={{ left: `${x(i)}%`, top: `${y(e.accuracy)}%` }}
            title={`${e.game.white.name} – ${e.game.black.name}`} aria-label={`${e.game.white.name} – ${e.game.black.name}, isabet ${decimal(e.accuracy)}`} onClick={() => onOpen(e.game.id, null)}
          />
        ))}
        <span class="ust">100</span><span class="alt">{low}</span>
      </div>
      <p class="k-anahtar"><i class="galip" /> kazandın <i class="berabere" /> berabere <i class="maglup" /> kaybettin</p>

      <h3>Tekrar eden hataların</h3>
      {worst.length ? (
        <ol class="k-aliskanlik">
          {worst.map(([motif, list]) => (
            <li key={motif}>
              <h4>{HABITS[motif]} <b>{list.length} kez</b></h4>
              <p>{lessonOf(motif)}</p>
              <p class="k-ornekler">
                {list.slice(-4).reverse().map(({ entry, ply }) => {
                  const p = entry.review.plies[ply]!;
                  const rival = entry.side === 'w' ? entry.game.black.name : entry.game.white.name;
                  return <button key={entry.game.id + ply} type="button" onClick={() => onOpen(entry.game.id, ply + 1)}><ClassMark cls={p.cls} />{plyNumber(entry.review, ply)} <San san={p.san} /><small>{rival}</small></button>;
                })}
              </p>
            </li>
          ))}
        </ol>
      ) : <p>Aynı hatayı iki ayrı oyunda yapmamışsın.</p>}

      <h3>Renkler ve açılışlar</h3>
      <table>
        <thead><tr><td /><th scope="col">Oyun</th><th scope="col">Puan</th><th scope="col">İsabet</th></tr></thead>
        <tbody>
          <Row name="Beyazla" list={mine.filter((e) => e.side === 'w')} />
          <Row name="Siyahla" list={mine.filter((e) => e.side === 'b')} />
          {common.map(([name, list], i) => <Row key={name} name={name} list={list} first={!i} />)}
        </tbody>
      </table>
    </section>
  );
}

function Row({ name, list, first }: { name: string; list: Entry[]; first?: boolean }) {
  if (!list.length) return null;
  const counted = list.flatMap((e) => (e.points === null ? [] : [e.points]));
  return (
    <tr class={first ? 'ilk' : undefined}>
      <th scope="row">{name}</th><td>{list.length}</td>
      <td>{counted.length ? `${String(counted.reduce((a, b) => a + b, 0)).replace('.', ',')} / ${counted.length}` : '–'}</td>
      <td>{decimal(mean(list.map((e) => e.accuracy)))}</td>
    </tr>
  );
}
