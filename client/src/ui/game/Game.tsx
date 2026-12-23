import { useSignal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { humansOut, MODES, kingCells, pieceAt, REALTIME, type CellId, type GameView, type SeatInfo } from '@shared';
import { sound } from '../../audio';
import { serverNow } from '../../net/clock';
import { go } from '../../net/route';
import { act, mySeat, notice, onGame, roomLink, room, takeBack, tell, view } from '../../net/store';
import { GestureArt, Icon, PieceIcon, Symbol, PIECE_NAMES, SEAT_NAMES } from '../art';
import { Button, cx, Dialog, fit, MuteButton, RoundButton, SeatFace, secondsLeft, Stop, VoiceButton } from '../bits';
import { Drink, Simit } from '../Drink';
import { drinkOf, serveTable, sips } from '../drinks';
import { LookButton } from '../Look';
import { locative } from '../ek';
import { camera, cellOnScreen, onTableTap, playEvents, setCamera, setInsets, showGame, tableKind, tableState, turnCups } from '../table';
import { advice, attackers, myCheck } from './check';
import { alarmAfter, QUIET } from './alarm';
import { blast, cancel, canMove, picked, placing, prompt, redraw, selected, stance, tap, turnTotal, using } from './control';
import { aloneText, blastText } from './blast';
import { DiceBar } from './DiceBar';
import { SmallRack } from './Prisoners';
import { HeavyNote } from '../SlowNote';
import { SIMIT_BITES } from '../../scene/types';
import { gesture, order, orderedText, simitOf } from '../social';
import { chatShown, TableChat, TableChatButton } from '../TableChat';
import { aim, sideOf, type Aim } from './aim';
import { Castles } from './Castles';
import { nextUp } from './moves';
import { LastMoves, myMove, MyTurn, whenSettled } from './MyTurn';
import { clearNews, news, remember, report } from './news';
import { betGoes, endingText, myBetText, watchBets } from './bets';
import { BetMarks, BetReminder, BetSlip } from './BetSlip';
import { Bubble } from './Bubble';
import { Offer, Rail } from './Rail';
import { Twice } from '../night/Twice';
import { Result } from './Result';
import { Strip } from './Strip';
import { Tray } from './Tray';

export function Game() {
  const v = view.value!;
  const seat = mySeat.value;
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const leaving = useSignal(false);
  const showResult = useSignal(false);

  useEffect(() => {
    showGame(view.peek()!, mySeat.peek());
    redraw();
    remember(view.peek()!);
    onTableTap((cell) => {
      const what = aim.peek();
      if (!what) return tap(cell);
      const to = cell === null ? null : sideOf(view.peek()!, cell, mySeat.peek());
      if (to === null) aim.value = null; else hand(what, to);
    });
    const off = onGame((events, next, full) => {
      if (full) { showGame(next, mySeat.peek()); redraw(); remember(next); return; }
      playEvents(events, next);
      report(events, next);
    });
    return () => { off(); onTableTap(null); clearNews(); cancel(); aim.value = null; };
  }, []);

  useEffect(serveTable, []);
  useEffect(watchBets, []);

  // The HUD says how much room it takes; the scene fits the board into the rest.
  useLayoutEffect(() => {
    const measure = () => {
      const a = top.current?.getBoundingClientRect();
      const b = bottom.current?.getBoundingClientRect();
      if (!a || !b) return;
      const side = matchMedia('(min-width: 900px), (orientation: landscape) and (max-height: 540px)').matches;
      setInsets({ top: side ? 12 : a.bottom, left: side ? a.right : 0, right: side ? (chatShown() ? 296 : Math.min(a.right, 24)) : 0, bottom: innerHeight - b.top + 6 });
    };
    const watch = new ResizeObserver(measure);
    if (top.current) watch.observe(top.current);
    if (bottom.current) watch.observe(bottom.current);
    addEventListener('resize', measure);
    measure();
    return () => { watch.disconnect(); removeEventListener('resize', measure); };
  }, [tableState.value, chatShown()]);

  // My turn goes before everything else that was about to happen.
  const turnNow = myMove();
  useEffect(() => { if (turnNow) aim.value = null; }, [turnNow]);

  const check = myCheck.value;
  // From the view itself: planning a way out and taking it back is not a new check.
  const attack = v.phase === 'over' ? [] : v.checks.find((c) => c.seat === seat)?.by ?? [];
  const alarm = useRef(QUIET);
  alarm.current = alarmAfter(alarm.current, attack);
  const threat = attack.length ? alarm.current.n : 0;
  useEffect(() => {
    if (!threat) return;
    // Often my turn has just begun as well: its chime goes first.
    return whenSettled(1100, () => { sound.check(); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([60, 60, 60]); });
  }, [threat]);

  const over = v.phase === 'over' && !!v.result;
  useEffect(() => {
    if (!over) { showResult.value = false; return; }
    cancel();
    let settled: (() => void) | undefined;
    const timer = setTimeout(() => {
      settled = whenSettled(5000, () => {
        showResult.value = true;
        turnCups(v.seats.map((s) => s.seat).filter((s) => drinkOf(s) === 'kahve'));
        // In a night nobody pays for a single game; the last one is the last one all the same.
        const lost = v.result!.coop ? !v.result!.coop.won : seat !== null && v.result!.tea.includes(seat);
        if (lost) sound.lose(); else sound.win();
      });
    }, news.peek()?.mate ? 3200 : 900);
    return () => { clearTimeout(timer); settled?.(); };
  }, [over]);

  useEffect(() => {
    const keys = (e: KeyboardEvent) => { if (e.key === 'Escape' && !leaving.value) { cancel(); aim.value = null; } };
    addEventListener('keydown', keys);
    return () => removeEventListener('keydown', keys);
  }, []);

  if (tableState.value === 'missing') {
    return (
      <Stop icon="kopuk" title="Tahta çizilemiyor" text="Masa yüklenemedi. İnternetini kontrol edip yeniden dene. Koltuğun duruyor.">
        <Button onClick={() => location.reload()}>Yeniden dene</Button>
        <Button kind="ikincil" onClick={() => go('/arcade')}>Masalara dön</Button>
      </Stop>
    );
  }

  const others = seat === null ? v.seats : [...v.seats.slice(seat + 1), ...v.seats.slice(0, seat)];
  const me = seat === null ? null : v.seats[seat]!;
  const online = roomLink.state.value === 'open';
  return (
    <div class={cx('oyun', `mod-${v.config.mode}`, turnNow && 'sira-bende', chatShown() && 'sohbetli')} style={seat === null ? undefined : { '--isik': `var(--isik-${seat})`, '--koltuk': `var(--koltuk-${seat})` }}>
      <h1 class="gizli-yazi">{MODES[v.config.mode].name}, masa {room.value?.code}</h1>
      <div ref={top} class="oyun-ust">
        <ol class={cx('istaka', 'oyuncular', `n${others.length}`)}>
          {others.map((s) => <Player key={s.seat} v={v} s={s} ally={me !== null && v.config.teams !== 'ffa' && s.team === me.team} />)}
        </ol>
        <Strip v={v} />
        <LastMoves v={v} />
      </div>

      <div class="oyun-orta">
        <Castles />
        <News />
        <MyTurn v={v} />
        <HeavyNote />
        {!turnNow && !over && <Offer v={v} />}
        {!over && <BetSlip v={v} />}
        {threat > 0 && <span key={threat} class="sah-damga" aria-hidden="true">Şah!</span>}
        {check?.until != null && <Countdown until={check.until} />}
        {tableState.value === 'ready' && seat !== null && <Cursor v={v} />}
      </div>

      <div class="oyun-sohbet"><TableChat alert={!over && turnNow && 'Sıra sende'} /></div>

      <div ref={bottom} class="oyun-alt">
        <div class="araclar">
          <RoundButton icon="cik" label="Masadan kalk" onClick={() => { leaving.value = true; }} />
          <MuteButton />
          {v.seats.some((s) => s.bot) && <VoiceButton />}
          <LookButton />
          {tableKind.value !== 'light' && <RoundButton icon={camera.value === 'top' ? 'egik' : 'ust'} label={camera.value === 'top' ? 'Koltuğundan bak' : 'Tepeden bak'} onClick={() => setCamera(camera.value === 'top' ? 'seat' : 'top')} />}
          <TableChatButton />
          <Tray v={v} />
        </div>
        {me?.auto && me.alive && online && !over && (
          <div class="kagit uzakta" role="status">
            <span>Uzak kaldın, yerine bot oynuyor.</span>
            <Button onClick={takeBack}>Oyuna dön</Button>
          </div>
        )}
        {me && online && !over && humansOut(v) && (
          <div class="kagit uzakta" role="status">
            <span id="eli-bitir">Masada yalnız botlar kaldı.{endingText() && <> {endingText()}</>}</span>
            <Twice kind="ikincil" again="Eminsen yine bas" aria-describedby="eli-bitir" onSure={() => tell({ t: 'finish' })}>Eli bitir</Twice>
          </div>
        )}
        <Prompt v={v} />
        <Rail v={v} me={me} />
      </div>

      {!online && (
        <div class="kagit koptu" role="alert">
          <Icon name="kopuk" />
          <span><b>{roomLink.state.value === 'down' ? 'Sunucuya ulaşılamıyor.' : 'Bağlantın koptu.'}</b> {roomLink.state.value === 'down' ? 'Denemeye devam ediyoruz.' : 'Yeniden bağlanıyor, koltuğun duruyor.'}</span>
          <Button kind="ikincil" onClick={() => roomLink.nudge()}>Şimdi dene</Button>
        </div>
      )}
      {showResult.value && v.result && <><Result v={v} result={v.result} /><div class="sonuc-sohbet"><TableChatButton /></div></>}

      <Dialog open={leaving.value} onClose={() => { leaving.value = false; }} label="Masadan kalk">
        <h2>Masadan kalkıyor musun?</h2>
        <p>{me?.alive && !over ? 'Yerine bot oynar. Masa açık kaldıkça geri dönebilirsin.' : 'Masa açık kaldıkça geri dönebilirsin.'}{me?.alive && !over && betGoes(v) && <><br />Pes eden bu elde bahis oynayamaz.</>}</p>
        <div class="dugmeler">
          <Button onClick={() => go('/arcade')}>Masalara dön</Button>
          {me?.alive && !over && v.config.mode !== 'caydanlik' && (
            <Button kind="ikincil" onClick={() => { act({ type: 'resign' }); leaving.value = false; }}>Pes et</Button>
          )}
          <Button kind="sade" onClick={() => { leaving.value = false; }}>Oyunda kal</Button>
        </div>
      </Dialog>
    </div>
  );
}

function Player({ v, s, ally }: { v: GameView; s: SeatInfo; ally: boolean }) {
  const tempo = MODES[v.config.mode].tempo;
  const active = v.phase !== 'over' && v.turn === s.seat;
  const thinking = active || (s.deadline !== null && !s.ready && s.alive);
  const seconds = active ? secondsLeft(s.deadline ?? v.deadline) : null;
  const checked = s.alive && v.checks.some((c) => c.seat === s.seat);
  const live = room.value?.seats[s.seat];
  const gone = !s.bot && live !== undefined && !live.online;
  return (
    <li class={cx('oyuncu', active && 'sirasi', !s.alive && 'elendi')} aria-current={active ? 'true' : undefined}>
      <Drink kind={drinkOf(s.seat)} sips={sips.value[s.seat]} deadline={thinking ? s.deadline ?? (active ? v.deadline : null) : null} total={turnTotal(v)} out={!s.alive} idle={s.ready ? 'empty' : 'full'} />
      <SeatFace cast={s.cast} player={s.playerId} name={s.name} seat={s.seat} size={46} />
      <span class="tas isim-tasi" style={{ '--yazi': `var(--yazi-${s.seat})` }}>
        <Symbol seat={s.seat} />
        <span class={cx('isim', fit(s.name))} title={s.name}>{s.name}</span>
      </span>
      <BetMarks v={v} seat={s.seat} />
      <span class="oyuncu-alt">
        {!s.alive ? <b>elendi</b> : (
          <>
            {seconds !== null ? <b class={cx('saniye', seconds <= 5 && 'az')}>{seconds} sn</b> : tempo !== 'coop' && !(tempo === 'secret' && s.ready) && <span>{s.score} puan</span>}
            {ally && tempo !== 'coop' && <span class="ortak">ortağın</span>}
            {(tempo === 'secret' || tempo === 'coop') && s.ready && <span class="hazir"><Icon name="tamam" />hazır</span>}
            {v.config.mode === 'istaka' && (
              <span class="gizli-taslar" role="img" aria-label={`${s.tileCount} güç taşı`}>{Array.from({ length: s.tileCount }, (_, i) => <i key={i} />)}</span>
            )}
            {(s.bot || s.auto) && <span class="bot-isareti" title={s.auto ? 'Yerine bot oynuyor' : 'Bot'}>{!s.cast && <Icon name="bot" />}<span class="gizli-yazi">bot</span></span>}
            {gone && <span class="kopuk-isareti" title="Bağlantısı yok"><Icon name="kopuk" /><span class="gizli-yazi">bağlantısı yok</span></span>}
          </>
        )}
      </span>
      {v.config.mode === 'esir' && <SmallRack v={v} s={s} />}
      {checked && <span class="sahta" title="Şah altında"><PieceIcon type="K" /><span class="gizli-yazi">şah altında</span></span>}
      {simitOf(s.seat) !== null && <Simit left={simitOf(s.seat)!} of={SIMIT_BITES} />}
      <Bubble playerId={s.playerId} seat={s.seat} />
      {aim.value && mySeat.value !== null && <button type="button" class="kime" aria-label={`${s.name}, bu kişiye`} onClick={() => hand(aim.value!, s.seat)} />}
    </li>
  );
}

/** Whoever was tapped gets what I have in my hand. */
function hand(what: Aim, to: number): void {
  aim.value = null;
  if (what.what === 'throw') gesture(what.id, to); else order(what.kind, to);
}

function Prompt({ v }: { v: GameView }) {
  const what = aim.value;
  if (what) {
    return (
      <div class="yonerge nisan">
        {what.what === 'throw' ? <GestureArt id={what.id} /> : what.kind === 'simit' ? <Simit left={1} of={1} /> : <Drink kind={what.kind} />}
        <p role="status">{what.what === 'throw' ? 'Kime? İsmine ya da tahtanın onun tarafına dokun.' : `Bir ${orderedText(what.kind)} kime gitsin? İsmine dokun.`}</p>
        <button type="button" class="vazgec" onClick={() => { aim.value = null; }}><Icon name="kapat" />Vazgeç</button>
      </div>
    );
  }
  return <Orders v={v} />;
}

function Orders({ v }: { v: GameView }) {
  const line = prompt(v);
  const hint = notice.value;
  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => { if (notice.value === hint) notice.value = null; }, 2400);
    return () => clearTimeout(timer);
  }, [hint]);
  const next = mySeat.value !== null && nextUp(v, mySeat.value);
  const waiting = stance.value === 'wait' && v.turn !== null ? `Sıra ${locative(v.seats[v.turn]!.name)}${next ? '. Sıradaki sensin' : ''}` : null;
  const check = myCheck.value;
  const alarm = check && !using.value && !picked.value && !placing.value && `${attackers(v, check.by)} şahını tehdit ediyor. ${advice(v, check, canMove(stance.value))}`;
  const boom = blast.value;
  const warning = boom && (boom.alone.length ? `${aloneText(v, boom.alone, mySeat.value!)}${boom.armed ? ' Eminsen yine dokun.' : ''}` : `${blastText(v, boom, mySeat.value!)}${boom.armed ? ' Yine dokun, patlat.' : ''}`);
  const text = hint?.text ?? (alarm || warning || (stance.value === 'out' && myBetText(v)) || (waiting && !selected.value && !placing.value ? waiting : line.text));
  return (
    <div class={cx('yonerge', check ? 'sahli' : hint ? 'uyari' : warning ? cx('patlar', !!boom?.alone.length && 'son-tas') : line.strong && 'guclu', next && 'siradaki')}>
      {check && <b role="alert">Şah!</b>}
      <DiceBar v={v} />
      <p key={hint?.n ?? 0} tabIndex={-1} class={cx(hint && 'silkin')} role="status" aria-live="polite">{text}</p>
      {(using.value || placing.value || selected.value !== null) && <button type="button" class="vazgec" onClick={cancel}><Icon name="kapat" />Vazgeç</button>}
      <BetReminder />
    </div>
  );
}

function News() {
  const n = news.value;
  return (
    <div class="haber-yeri" role="status" aria-live="polite">
      {n && <p key={n.n} class={cx('kagit', 'haber', n.loud && 'manset')}>{n.text}{n.why && <small>{n.why}</small>}</p>}
    </div>
  );
}

/**
 * Realtime only: this long to get out of check, big beside the board. `until` moves later while a rescuing piece
 * is in the air; the ring then glides back, and only seconds that go down are heard.
 */
function Countdown({ until }: { until: number }) {
  // Clocks differ by a few ms; that must not show one second too many.
  const left = Math.min(REALTIME.checkMs / 1000, secondsLeft(until) ?? 0);
  const was = useRef(Infinity);
  useEffect(() => { if (left > 0 && left < was.current) sound.second(left); was.current = left; }, [left]);
  // One tick ahead, because the transition takes that long to get there.
  const gone = 1 - Math.min(1, Math.max(0, until - serverNow() - 250) / REALTIME.checkMs);
  return (
    <div class={cx('sah-sayac', left <= 2 && 'son')} role="timer" aria-label={`Şahtan çıkmak için ${left} saniye`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="43" />
        <circle class="kalan" cx="50" cy="50" r="43" pathLength="1" style={{ strokeDashoffset: gone }} />
      </svg>
      <b key={left}>{left}</b>
    </div>
  );
}

/** Playing without a pointer: the arrows walk a brass ring over the board, Enter taps the cell. */
function Cursor({ v }: { v: GameView }) {
  const cell = useSignal<CellId | null>(null);
  const spot = useSignal<{ x: number; y: number } | null>(null);
  const start = () => v.pieces.find((p) => p.owner === mySeat.value && p.type === 'K' && p.cell !== null)?.cell ?? 0;
  const put = (to: CellId) => { cell.value = to; spot.value = cellOnScreen(to); };
  const keys = (e: KeyboardEvent) => {
    const at = cell.value ?? start();
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(at); return; }
    const want = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    const from = cellOnScreen(at);
    if (!want || !from) return;
    e.preventDefault();
    let best: { to: CellId; score: number } | null = null;
    for (const to of kingCells(v.board, at)) {
      const p = cellOnScreen(to);
      if (!p || v.holes.includes(to)) continue;
      const [dx, dy] = [p.x - from.x, p.y - from.y];
      const length = Math.hypot(dx, dy) || 1;
      const straight = (dx * want[0]! + dy * want[1]!) / length;
      const score = straight - length / 2000;
      if (straight > 0.5 && (!best || score > best.score)) best = { to, score };
    }
    if (best) put(best.to);
  };
  const piece = cell.value === null ? undefined : pieceAt(v, cell.value);
  const what = !piece ? 'boş' : piece.owner === -1 ? 'taş kesmiş parça' : piece.owner === -2 ? `düşman ${PIECE_NAMES[piece.type]}` : `${SEAT_NAMES[piece.owner]} ${PIECE_NAMES[piece.type]}`;
  return (
    <div
      class="imlec" tabIndex={0} role="application" aria-label="Tahta. Ok tuşlarıyla gez, Enter ile seç."
      style={spot.value ? { left: `${spot.value.x}px`, top: `${spot.value.y}px` } : undefined}
      onFocus={() => put(cell.value ?? start())} onKeyDown={keys}
    ><span class="gizli-yazi" aria-live="polite">{what}</span></div>
  );
}
