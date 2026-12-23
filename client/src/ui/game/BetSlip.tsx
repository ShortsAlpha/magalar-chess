import { useSignal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { GameView, Seat } from '@shared';
import { sound } from '../../audio';
import { mySeat, tell } from '../../net/store';
import { Icon } from '../art';
import { Button, cx, fit, secondsLeft, SeatFace } from '../bits';
import { Drink } from '../Drink';
import { andList, dative } from '../ek';
import { bets, bettorsOn, lostOn, myOffer, putAway, sideName, sidesOf, stakeText, wentText, type Side } from './bets';
import { aim } from './aim';
import { whenSettled } from './MyTurn';
import '../night/night.css';

/** The moment of my king is over before anybody asks me for a tea. */
const LET_FALL_MS = 3800;

/** Between "1 çay koy" and the answer: long enough for a second press, short enough to try again after a refusal. */
const SENT_MS = 1500;
/** By hand, out of the bar. */
let takenOut = false;
const NEXT = ['ArrowRight', 'ArrowDown'];
const BACK = ['ArrowLeft', 'ArrowUp'];

/** The slip for a tea on the winner. Lies over the near edge of the table, where my own stones stand. */
export function BetSlip({ v }: { v: GameView }) {
  const offer = myOffer.value;
  const ready = useSignal(false);
  const team = useSignal<number | null>(null);
  const has = offer !== null;
  useEffect(() => {
    ready.value = false;
    if (!has) return;
    let stop: (() => void) | undefined;
    // Out for a while already, for instance after a reload: no need to wait.
    const late = (secondsLeft(offer.until) ?? 0) < 55;
    const timer = setTimeout(() => { stop = whenSettled(4000, () => { ready.value = true; sound.page(); }); }, late ? 400 : LET_FALL_MS);
    return () => { clearTimeout(timer); stop?.(); };
  }, [has]);

  const box = useRef<HTMLElement>(null);
  const sent = useSignal(false);
  const left = secondsLeft(offer?.until);
  const open = !!offer && ready.value && !putAway.value && !!left;
  // While this runs the page is still the old one: was somebody at work in here?
  const inside = !!box.current?.contains(document.activeElement);
  const was = useRef(false);
  useLayoutEffect(() => {
    if (open === was.current) return;
    was.current = open;
    // Taken out by hand it takes the focus; coming by itself it takes it from nobody. Put away, placed or out of time it hands
    // it to the bar, which says how things stand.
    if (open && takenOut) box.current?.querySelector<HTMLElement>('[role=radio][tabindex="0"]')?.focus({ preventScroll: true });
    if (!open && inside) setTimeout(() => { (document.querySelector<HTMLElement>('.bahis-cikar') ?? document.querySelector<HTMLElement>('.yonerge p'))?.focus({ preventScroll: true }); });
    takenOut = false;
  });
  useEffect(() => {
    if (!open) return;
    const keys = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement).matches?.('input, textarea') || aim.peek() || document.querySelector('dialog[open]')) return;
      sound.tile();
      putAway.value = true;
    };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, [open]);
  if (!open) return null;
  const sides = sidesOf(v);
  const picked = sides.find((s) => s.team === team.value) ?? null;
  const teams = v.config.teams !== 'ffa';
  const place = () => {
    if (!picked || sent.value) return;
    sent.value = true;
    setTimeout(() => { sent.value = false; }, SENT_MS);
    tell({ t: 'bet', on: picked.seats[0]! });
  };
  const pick = (s: Side) => { sound.pop(); team.value = s.team; };
  /** One stop for Tab; the arrows go round and choose, as with every group of this kind. */
  const arrows = (e: KeyboardEvent) => {
    const by = NEXT.includes(e.key) ? 1 : BACK.includes(e.key) ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const all = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role=radio]')];
    const to = (all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length;
    all[to]?.focus();
    pick(sides[to]!);
  };
  return (
    <section ref={box} class="kagit bahis-fisi" aria-labelledby="bahis">
      <header>
        <Drink kind="cay" />
        <h2 id="bahis">Bahis: kim kazanır?</h2>
        <b class={cx('bahis-sure', left <= 10 && 'az')} role="timer" aria-label={`${left} saniye kaldı`}>{left}</b>
        <button type="button" class="bahis-kaldir" aria-label="Fişi kaldır" title="Fişi kaldır" onClick={() => { sound.tile(); putAway.value = true; }}><Icon name="kapat" /></button>
      </header>
      <div class="bahis-taraflar" role="radiogroup" aria-label="Kim kazanır?" onKeyDown={arrows}>
        {sides.map((s) => (
          <button key={s.team} type="button" role="radio" aria-checked={s === picked} tabIndex={s === (picked ?? sides[0]) ? 0 : -1} class={cx('bahis-taraf', s === picked && 'secili')} aria-label={andList(sideName(v, s.seats))} onClick={() => pick(s)}>
            <span class="bahis-yuzler">{s.seats.map((seat) => { const x = v.seats[seat]!; return <SeatFace key={seat} cast={x.cast} player={x.playerId} name={x.name} seat={seat} size={teams ? 34 : 42} />; })}</span>
            {s.seats.map((seat) => <span key={seat} class={cx('isim', fit(v.seats[seat]!.name))}>{v.seats[seat]!.name}</span>)}
          </button>
        ))}
      </div>
      <div class="bahis-alt">
        <p>{stakeText(offer.win)}</p>
        <Button disabled={!picked} onClick={place}>{!picked ? 'Birini seç' : teams ? `${picked.team + 1}. takıma 1 çay koy` : `${dative(v.seats[picked.seats[0]!]!.name)} 1 çay koy`}</Button>
      </div>
    </section>
  );
}

/** In the bar of somebody who is out: takes the slip out again. */
export function BetReminder() {
  const offer = myOffer.value;
  const left = secondsLeft(offer?.until);
  if (!offer || !putAway.value || !left) return null;
  return <button type="button" class="vazgec bahis-cikar" aria-label={`Bahis fişini çıkar, ${left} saniye kaldı`} onClick={() => { sound.page(); takenOut = true; putAway.value = false; }}><Drink kind="cay" />Bahis {left}</button>;
}

/** At a name tile: who has put a tea on this player. Two faces, then a number. */
export function BetMarks({ v, seat }: { v: GameView; seat: Seat }) {
  const by = bettorsOn(v, seat);
  if (!by.length) return null;
  const gone = lostOn(v, seat);
  const text = `${andList(sideName(v, by))} ${dative(v.seats[seat]!.name)} çay koydu${gone ? ', tutmadı' : ''}`;
  return (
    <span class={cx('bahisciler', gone && 'yandi')} role="img" aria-label={text} title={text}>
      {by.slice(0, by.length > 2 ? 1 : 2).map((s) => { const x = v.seats[s]!; return <SeatFace key={s} cast={x.cast} player={x.playerId} name={x.name} seat={s} size={18} />; })}
      {by.length > 2 && <b>+{by.length - 1}</b>}
    </span>
  );
}

/** On the result: how the bets went. */
export function BetsWent({ v }: { v: GameView }) {
  const all = bets.value;
  if (!all.length) return null;
  return (
    <section class="kagit bahis-sonuc" aria-label="Bahisler">
      <h3>Çayına bahis</h3>
      <ul>
        {all.map((b) => {
          const by = v.seats[b.by]!;
          const on = v.seats[b.on]!;
          const me = b.by === mySeat.value;
          return (
            <li key={b.by} class={`bahis-${b.state}`}>
              <SeatFace cast={by.cast} player={by.playerId} name={by.name} seat={b.by} size={26} />
              <span><b>{me ? 'Sen' : by.name}</b>, {v.config.teams === 'ffa' ? dative(on.name) : `${on.team + 1}. takıma`}: {wentText(b, v, v.result)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
