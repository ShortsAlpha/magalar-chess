import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { drawProgram, MODES, NIGHT, nightMinutes, nightModes, programProblem, type ModeId, type NightView } from '@shared';
import { sound } from '../../audio';
import { say, tell } from '../../net/store';
import { Icon, ModeArt } from '../art';
import { Button, cx } from '../bits';
import { modeName, OPEN_MODES } from '../modes';
import { counts2, duration, nameOf, programText, put, RULES, shift } from './night';
import { Face, NightTable } from './Table';
import { Twice } from './Twice';
import './night.css';

/** Between two tiles that turn over, when lots are drawn. */
const TURN_MS = 130;

/**
 * A button that keeps its place and the focus when it has nothing to do any more. Whatever is pressed here changes the rack, and
 * a second press must never meet something else that has slid under the finger.
 */
function Tool({ off, label, kind = 'ikincil', onClick, children }: { off: boolean; label?: string; kind?: 'ikincil' | 'sade'; onClick: () => void; children: ComponentChildren }) {
  return <button type="button" class={cx('dugme', kind)} aria-label={label} aria-disabled={off} onClick={() => { if (off) return; sound.tile(); onClick(); }}>{children}</button>;
}

/** The program of a night as a rack of numbered tiles, and for the host everything that changes it. Everybody else sees the same rack. */
export function Program({ n, host, seats }: { n: NightView; host: boolean; seats: number }) {
  const played = n.games.length;
  const { program } = n;
  // The mode goes with the tile wherever it moves; the place counts while a mode that takes its place is still on its way.
  const [picked, setPicked] = useState<{ mode: ModeId; i: number } | null>(null);
  const [told, setTold] = useState('');
  // Whatever is new on the rack turns over, one after the other, at everybody's table. Remembered until the next change, because
  // the server sends the whole room again for every little thing.
  const key = program.join();
  const rack = useRef({ key, program, fresh: [] as boolean[] });
  if (rack.current.key !== key) rack.current = { key, program, fresh: program.map((mode, i) => rack.current.program[i] !== mode) };
  const { fresh } = rack.current;
  useEffect(() => {
    const turned = fresh.filter(Boolean).length;
    if (!fresh.length) return;
    setTold(`Program: ${programText(program)}`);
    const timers = Array.from({ length: turned }, (_, i) => setTimeout(() => sound.tile(), 120 + i * TURN_MS));
    return () => timers.forEach(clearTimeout);
  }, [key]);

  const send = (next: ModeId[]) => {
    const why = programProblem(next, seats, program.slice(0, played));
    if (why) { sound.no(); say(why); return; }
    tell({ t: 'night', program: next });
  };
  const least = Math.max(NIGHT.min, played + 1);
  const here = picked ? (program.includes(picked.mode) ? program.indexOf(picked.mode) : picked.i) : -1;
  const at = here >= played && here < program.length ? here : null;
  const can = nightModes(seats);
  const pool = OPEN_MODES.filter((m) => MODES[m].tempo !== 'coop');
  const minutes = nightMinutes(program.slice(played), seats);
  let order = 0;

  return (
    <div class="gece-program">
      <div class="gece-program-bas">
        <h2>{played ? 'Kalan program' : 'Gecenin programı'}</h2>
        <p>{played ? `${played} el oynandı, kalanı` : `${program.length} el,`} yaklaşık {duration(minutes)}</p>
      </div>
      {host && (
        <div class="gece-tumu" role="group" aria-label="Bütün program">
          <span class="kac-el" role="group" aria-label="Kaç el">
            {Array.from({ length: NIGHT.max - NIGHT.min + 1 }, (_, i) => i + NIGHT.min).map((x) => (
              <button key={x} type="button" class={cx('tas', 'secenek', program.length === x && 'secili')} aria-pressed={program.length === x} aria-label={`${x} el`} disabled={x < least}
                onClick={() => { if (x !== program.length) { sound.tile(); setPicked(null); send(x < program.length ? program.slice(0, x) : drawProgram(seats, x, program)); } }}>{x}</button>
            ))}
            <span>el</span>
          </span>
          <Button kind="ikincil" onClick={() => { setPicked(null); send(drawProgram(seats, program.length, program.slice(0, played))); }}><Icon name="zar" />Kura çek</Button>
        </div>
      )}
      <ol class="istaka gece-istakasi" aria-label="Gecenin programı">
        {program.map((mode, i) => {
          const done = i < played;
          const next = i === played;
          const double = counts2(n, i);
          const best = done ? n.games[i]!.rows.filter((r) => r.won) : [];
          const label = `${i + 1}. el: ${modeName(mode)}${done ? `, oynandı, ${best.map((r) => nameOf(n, r.who)).join(' ve ')} kazandı` : next ? ', sıradaki' : ''}${double ? ', çift sayılır' : ''}`;
          const inside = (
            <>
              <i class="el-no" aria-hidden="true">{i + 1}</i>
              <ModeArt mode={mode} /><span class="isim">{modeName(mode)}</span>
              {double && <i class="cift" aria-hidden="true">2×</i>}
              {best.length > 0 && <span class="el-galibi">{best.slice(0, 2).map((r) => <Face key={r.who} n={n} who={r.who} size={26} />)}</span>}
            </>
          );
          const cls = cx('tas', 'oyun-tasi', 'el-tasi', done && 'oynandi', next && 'siradaki-el', at === i && 'secili', fresh[i] && 'cevrildi');
          const style = fresh[i] ? { '--s': order++ } : undefined;
          return (
            <li key={`${i}${mode}`}>
              {host && !done
                ? <button type="button" class={cls} style={style} aria-pressed={at === i} aria-label={label} onClick={() => { sound.tile(); setPicked(at === i ? null : { mode, i }); }}>{inside}</button>
                : <span class={cls} style={style} role="img" aria-label={label}>{inside}</span>}
            </li>
          );
        })}
        {Array.from({ length: NIGHT.max - program.length }, (_, i) => <li key={`bos${i}`} aria-hidden="true"><span class="yuva" /></li>)}
      </ol>
      <p class="gizli-yazi" role="status">{told}</p>

      {host && (
        <>
          <div class="gece-araclar" role="group" aria-label={at === null ? 'Seçili el yok' : `${at + 1}. el`}>
            <b class="secilen-el">{at === null ? 'Değiştirmek için bir taşa dokun' : `${at + 1}. el: ${modeName(program[at]!)}`}</b>
            <Tool off={at === null || at <= played} label="Öne al" onClick={() => send(shift(program, at!, -1, played))}><Icon name="geri" />Öne</Tool>
            <Tool off={at === null || at >= program.length - 1} label="Sona doğru al" onClick={() => send(shift(program, at!, 1, played))}>Sona<Icon name="ileri" /></Tool>
            <Tool off={at === null || program.length <= least} kind="sade" onClick={() => { setPicked(null); send(program.filter((_, i) => i !== at)); }}>Çıkar</Tool>
          </div>
          {/* Every mode keeps its place in here, also while it is on the program. */}
          <div class="gece-havuz" role="group" aria-label="Modlar">
            <p>{at !== null ? `${at + 1}. elin yerine:` : program.length < NIGHT.max ? 'Programa ekle:' : 'Program dolu. Önce bir taşa dokun.'}</p>
            {pool.map((mode) => {
              const no = !can.includes(mode);
              const there = program.includes(mode);
              const off = no || there || (at === null && program.length >= NIGHT.max);
              return (
                <button key={mode} type="button" class={cx('tas', 'havuz-tasi', there && 'programda')} aria-disabled={off} title={no ? `${modeName(mode)} en az ${MODES[mode].minSeats} kişi ister` : MODES[mode].tagline}
                  onClick={() => { if (off) return; sound.tile(); if (at !== null) setPicked({ mode, i: at }); send(put(program, mode, at)); }}>
                  <ModeArt mode={mode} /><span>{modeName(mode)}</span>{no && <small>{MODES[mode].minSeats} kişi ister</small>}{there && <span class="gizli-yazi">, programda</span>}
                </button>
              );
            })}
          </div>
        </>
      )}
      {!played && <ol class="gece-kurallar">{RULES.map((line) => <li key={line}>{line}</li>)}</ol>}
    </div>
  );
}

/** Between two games: how it stands, what is still to come, and the ways to end it earlier. */
export function Between({ n, host }: { n: NightView; host: boolean }) {
  const played = n.games.length;
  return (
    <section class="gece-arada" aria-label="Gecenin durumu">
      <NightTable n={n} />
      {host && (
        <div class="gece-bitis dugmeler">
          <Tool off={n.program.length <= played + 1} onClick={() => tell({ t: 'night', program: n.program.slice(0, played + 1) })}>Bu son el olsun</Tool>
          <Twice again="Eminsen yine bas, gece biter" onSure={() => tell({ t: 'endNight' })}>Geceyi bitir</Twice>
        </div>
      )}
    </section>
  );
}

/** One game, or a whole night? */
export function NightSwitch({ n, host, seats, mode }: { n: NightView | null; host: boolean; seats: number; mode: ModeId }) {
  const start = () => tell({ t: 'night', program: drawProgram(seats, NIGHT.start, nightModes(seats).includes(mode) ? [mode] : []) });
  return (
    <div class="gece-secimi" role="radiogroup" aria-label="Ne oynayalım">
      {([[!n, 'Tek el', 'Bir oyun, bir hesap', () => tell({ t: 'night', program: null })], [!!n, 'Kahvehane gecesi', 'Birkaç oyun, tek tablo', start]] as const).map(([on, name, text, pick]) => (
        <button key={name} type="button" role="radio" aria-checked={on} aria-disabled={!host && !on} class={cx('tas', 'secenek', on && 'secili')} onClick={() => { if (host && !on) { sound.tile(); pick(); } }}>
          <b>{name}</b><small>{text}</small>
        </button>
      ))}
    </div>
  );
}
