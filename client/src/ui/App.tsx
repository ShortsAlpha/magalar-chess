import { useEffect, useRef, useState } from 'preact/hooks';
import { Doors } from '../classic/play/Doors';
import { placeOf, type Place } from '../classic/play/paths';
import { inGame } from '../classic/play/quiet';
import { whereIs } from '../net/doors';
import { dropInvite, go, path, roomCode } from '../net/route';
import { boot, bootFailed, enterRoom, leaveRoom, lobby, lobbyOpen, me, room, roomLink, view } from '../net/store';
import { Button, Notice, Stop } from './bits';
import { Game } from './game/Game';
import { SlowNote } from './SlowNote';
import { Visitors } from './Invite';
import { FaceChoice } from './Kadro';
import { Lobby } from './Lobby';
import { knows, NEW_MODE } from './modes';
import { Login } from './Login';
import { Room } from './Room';
import { openTable, showIdle, tableState } from './table';

export function App() {
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => { void boot(); }, []);

  const code = roomCode.value;
  const who = me.value?.id;
  const where = whereIs(path.value);
  const place = where === 'klasik' ? placeOf(path.value) : null;
  // The 3D table stands in the arcade and behind the login. Elsewhere it is not even fetched, and rests if it is there.
  const arcade = !who || !!code || where === 'arcade';
  const opened = useRef(false);
  useEffect(() => {
    if (!arcade || opened.current || !table.current || me.value === undefined) return;
    opened.current = true;
    openTable(table.current);
  }, [arcade, me.value]);
  useEffect(() => {
    if (!who) return;
    dropInvite();
    if (!code) return;
    enterRoom(code);
    return () => leaveRoom();
  }, [who, code]);

  const waiting = !code || (room.value?.status === 'waiting' && !view.value);
  const busy = !who || (!!code && !!view.value) || place?.at === 'bot' || inGame.value;
  useEffect(() => {
    // Between two screens it stays as it is, so nobody sees me leave and come back.
    if (busy) lobbyOpen(false);
    else if (waiting) lobbyOpen(true);
  }, [waiting, busy]);

  const playing = !!who && !!code && !!view.value;
  useEffect(() => { if (!playing) showIdle(); }, [playing]);

  return (
    <>
      <div ref={table} hidden={!arcade} class={playing ? 'masa-3b oyunda' : 'masa-3b'} data-durum={tableState.value} />
      {!playing && arcade && <div class={who ? 'los koyu' : 'los'} />}
      <Screen />
      {who && !playing && where !== 'klasik' && <SlowNote />}
      {who && !playing && !busy && <Visitors />}
      {who && !playing && !busy && <FaceChoice ask={!code && (where === 'doors' || where === 'arcade')} />}
      <Notice />
    </>
  );
}

type Klasik = typeof import('../classic/play')['Klasik'];
/** Klasik comes with its own board and rules, so it is fetched when somebody goes through its door. */
let klasik: Klasik | null = null;
function Behind({ place }: { place: Place }) {
  const [state, setState] = useState<'coming' | 'here' | 'failed'>(klasik ? 'here' : 'coming');
  useEffect(() => {
    // The variable stands here in full: a build without Klasik then drops the import.
    if (import.meta.env.VITE_KLASIK !== 'kapali' && !klasik) import('../classic/play').then((m) => { klasik = m.Klasik; setState('here'); }, () => setState('failed'));
  }, []);
  if (state === 'here' && klasik) { const Klasik = klasik; return <Klasik place={place} games={lobby.value?.classic ?? []} />; }
  return state === 'failed' ? (
    <Stop icon="kopuk" title="Klasik açılamadı" text="İnternetini kontrol et, sonra yeniden dene."><Button onClick={() => location.reload()}>Yeniden dene</Button></Stop>
  ) : <main class="durak"><p class="bekleme" role="status">Tahta hazırlanıyor…</p></main>;
}

function Screen() {
  if (me.value === undefined) {
    return bootFailed.value ? (
      <Stop icon="kopuk" title="Kahvehane kapalı görünüyor" text="Sunucuya ulaşamadık. İnternetini kontrol et, sonra yeniden dene.">
        <Button onClick={() => void boot()}>Yeniden dene</Button>
      </Stop>
    ) : <main class="durak"><p class="bekleme">Lamba yakılıyor…</p></main>;
  }
  if (!me.value) return <Login />;
  const where = whereIs(path.value);
  if (where === 'arcade') return <Lobby />;
  if (import.meta.env.VITE_KLASIK !== 'kapali' && where !== 'table') {
    const place = placeOf(path.value);
    return where === 'klasik' && place ? <Behind place={place} /> : <Doors classic={lobby.value?.classic ?? []} />;
  }

  const link = roomLink.state.value;
  if (link === 'missing') {
    return (
      <Stop icon="ev" title="Böyle bir masa yok" text={`${roomCode.value} kodlu masa kalkmış ya da kod yanlış. Boş kalan masalar 10 dakika sonra toplanır.`}>
        <Button onClick={() => go('/arcade')}>Masalara dön</Button>
      </Stop>
    );
  }
  if (!room.value) {
    return link === 'down' ? (
      <Stop icon="kopuk" title="Masaya ulaşamıyoruz" text="Sunucu cevap vermiyor. Biz denemeye devam ediyoruz.">
        <Button onClick={() => roomLink.nudge()}>Şimdi dene</Button>
        <Button kind="ikincil" onClick={() => go('/arcade')}>Masalara dön</Button>
      </Stop>
    ) : <main class="durak"><p class="bekleme" role="status">Masaya geçiliyor…</p></main>;
  }
  if (!knows(room.value.config.mode)) {
    return (
      <Stop icon="ev" title="Bu masada yeni bir oyun var" text={`${NEW_MODE}. Masa seni bekler.`}>
        <Button onClick={() => location.reload()}>Sayfayı yenile</Button>
        <Button kind="ikincil" onClick={() => go('/arcade')}>Masalara dön</Button>
      </Stop>
    );
  }
  return view.value ? <Game /> : <Room />;
}
