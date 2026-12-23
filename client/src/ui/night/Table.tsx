import { useEffect, useRef, useState } from 'preact/hooks';
import { nightTable, type NightRow, type NightView, type NightWho } from '@shared';
import { sound } from '../../audio';
import { me } from '../../net/store';
import { ModeArt } from '../art';
import { cx, fit } from '../bits';
import { modeName } from '../modes';
import { Portrait } from '../Portrait';
import { counts2, nameOf } from './night';
import './night.css';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A night has people in it, not seats: the colour somebody plays with changes, and the one of the lobby is another one again. So ink for all of us, and the green of the house for the regulars. */
const INK = '#25304f';
const HOUSE = '#0e4b3a';
/** As it was, then this game's points are written in, then everybody goes to their place. */
const WRITE_MS = 1100;
const MOVE_MS = 1900;
/** The winner first; then, if need be, the page moves on to the table. */
const SHOW_MS = 1700;

export function Face({ n, who, size, ring, lost }: { n: Pick<NightView, 'people'>; who: NightWho; size: number; ring?: string; lost?: boolean }) {
  const p = n.people[who];
  const more = { size, ...(ring ? { ring } : {}), ...(lost ? { lost } : {}) };
  if (p?.cast) return <Portrait cast={p.cast} {...more} />;
  return <Portrait player={p?.playerId ?? who} name={nameOf(n, who)} face={p?.face} color={INK} {...more} />;
}

/** The table of the night: a page of the notebook, a column for every game. `fresh`: the last game is news and gets written in before everybody's eyes. */
export function NightTable({ n, fresh = false, title = 'Gecenin defteri' }: { n: NightView; fresh?: boolean; title?: string }) {
  const [step, setStep] = useState(fresh && !calm() ? 0 : 2);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLElement>(null);
  // On a small screen it may lie further down: nobody shall miss it, so it begins when it is in sight, and comes into sight by itself.
  useEffect(() => {
    const el = box.current;
    if (!fresh || !el) return;
    const eye = new IntersectionObserver(([e]) => { if (e!.isIntersecting) { setSeen(true); eye.disconnect(); } }, { threshold: 0.75 });
    eye.observe(el);
    const page = el.closest('.sonuc');
    const timer = setTimeout(() => { if (page?.scrollTop === 0) el.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); }, SHOW_MS);
    return () => { eye.disconnect(); clearTimeout(timer); };
  }, []);
  useEffect(() => {
    if (step > 1 || !seen) return;
    const timer = setTimeout(() => {
      if (step === 0) sound.page(); else sound.tile();
      setStep(step + 1);
    }, step === 0 ? WRITE_MS : MOVE_MS - WRITE_MS + 500);
    return () => clearTimeout(timer);
  }, [step, seen]);

  const now = nightTable(n);
  const old = nightTable({ games: n.games.slice(0, -1) });
  const was = new Map(old.map((r) => [r.who, r]));
  // Who has just come in stands below the others until the points are in.
  const before: NightRow[] = [...old, ...now.filter((r) => !was.has(r.who)).map((r) => ({ ...r, rank: 0, points: 0, wins: 0, played: 0 }))];
  const order = step < 2 ? before : now;
  const games = n.over ? n.games.map((g) => g.mode) : n.program;
  const newest = n.games.length - 1;

  return (
    <section ref={box} class="gece-defteri" style={{ '--el': games.length, '--kisi': now.length }}>
      <div class="gece-yaprak">
        <h3>{title}</h3>
        <div role="table" aria-label={title} class="gece-tablo">
          <div role="row" class="gece-satir gece-bas">
            <span role="columnheader"><span class="gizli-yazi">Sıra</span></span>
            <span role="columnheader" class="gece-kim"><span class="gizli-yazi">Kim</span></span>
            {games.map((mode, i) => (
              <span key={mode} role="columnheader" class={cx('gece-mod', i > newest && 'gelecek', !n.over && i === newest + 1 && 'siradaki-el')} title={modeName(mode)}>
                <ModeArt mode={mode} /><span class="gizli-yazi">{i + 1}. el {modeName(mode)}{counts2(n, i) ? ', çift sayılır' : ''}</span>
                {counts2(n, i) && <i class="cift" aria-hidden="true">2×</i>}
              </span>
            ))}
            <span role="columnheader" class="gece-toplam">puan</span>
          </div>
          <div role="rowgroup" class="gece-govde">
            {now.map((r) => {
              const i = order.findIndex((x) => x.who === r.who);
              const row = order[i]!;
              const total = step === 1 ? r.points : row.points;
              const up = (was.get(r.who)?.rank ?? 0) - r.rank;
              return (
                <div key={r.who} role="row" class={cx('gece-satir', r.who === me.value?.id && 'benim-satirim', step === 2 && r.rank === 1 && 'birinci')} style={{ '--i': i }}>
                  <span role="cell" class="gece-sira">{row.rank ? `${row.rank}.` : '–'}</span>
                  <span role="rowheader" class="gece-kim">
                    <Face n={n} who={r.who} size={28} />
                    <span class={cx('isim', fit(nameOf(n, r.who)))} title={nameOf(n, r.who)} style={{ color: n.people[r.who]?.playerId ? INK : HOUSE }}>{nameOf(n, r.who)}</span>
                    {fresh && step === 2 && was.has(r.who) && up !== 0 && <small class={up > 0 ? 'yukseldi' : 'dustu-sira'} aria-label={`${Math.abs(up)} sıra ${up > 0 ? 'yükseldi' : 'düştü'}`}>{up > 0 ? '▲' : '▼'}{Math.abs(up)}</small>}
                  </span>
                  {games.map((mode, g) => {
                    const x = n.games[g]?.rows.find((y) => y.who === r.who);
                    if (g > newest || (g === newest && step === 0)) return <span key={mode} role="cell" class="gece-puan" />;
                    return (
                      <span key={mode} role="cell" class={cx('gece-puan', x?.won && 'kazandi', fresh && g === newest && 'yeni')} style={{ '--s': i }}>
                        {x ? x.points : '–'}{x?.won && <span class="gizli-yazi"> kazandı</span>}{!x && <span class="gizli-yazi"> oynamadı</span>}
                      </span>
                    );
                  })}
                  <span role="cell" class="gece-toplam">{total}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
