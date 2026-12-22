import { useEffect, useRef } from 'preact/hooks';
import { dropInvite, go, roomCode } from '../net/route';
import { boot, bootFailed, enterRoom, leaveRoom, lobbyOpen, me, room, roomLink, view } from '../net/store';
import { Button, Notice, Stop } from './bits';
import { Game } from './game/Game';
import { Visitors } from './Invite';
import { Lobby } from './Lobby';
import { Login } from './Login';
import { Room } from './Room';
import { openTable, showIdle, tableState } from './table';

export function App() {
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void boot();
    if (table.current) void openTable(table.current);
  }, []);

  const code = roomCode.value;
  const who = me.value?.id;
  useEffect(() => {
    if (!who) return;
    dropInvite();
    if (!code) return;
    enterRoom(code);
    return () => leaveRoom();
  }, [who, code]);

  const waiting = !code || (room.value?.status === 'waiting' && !view.value);
  const busy = !who || (!!code && !!view.value);
  useEffect(() => {
    // Between two screens it stays as it is, so nobody sees me leave and come back.
    if (busy) lobbyOpen(false);
    else if (waiting) lobbyOpen(true);
  }, [waiting, busy]);

  const playing = !!who && !!code && !!view.value;
  useEffect(() => { if (!playing) showIdle(); }, [playing]);

  return (
    <>
      <div ref={table} class={playing ? 'masa-3b oyunda' : 'masa-3b'} data-durum={tableState.value} />
      {!playing && <div class={who ? 'los koyu' : 'los'} />}
      <Screen />
      {who && !playing && <Visitors />}
      <Notice />
    </>
  );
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
  if (!roomCode.value) return <Lobby />;

  const link = roomLink.state.value;
  if (link === 'missing') {
    return (
      <Stop icon="ev" title="Böyle bir masa yok" text={`${roomCode.value} kodlu masa kalkmış ya da kod yanlış. Boş kalan masalar 10 dakika sonra toplanır.`}>
        <Button onClick={() => go('/')}>Masalara dön</Button>
      </Stop>
    );
  }
  if (!room.value) {
    return link === 'down' ? (
      <Stop icon="kopuk" title="Masaya ulaşamıyoruz" text="Sunucu cevap vermiyor. Biz denemeye devam ediyoruz.">
        <Button onClick={() => roomLink.nudge()}>Şimdi dene</Button>
        <Button kind="ikincil" onClick={() => go('/')}>Masalara dön</Button>
      </Stop>
    ) : <main class="durak"><p class="bekleme" role="status">Masaya geçiliyor…</p></main>;
  }
  return view.value ? <Game /> : <Room />;
}
