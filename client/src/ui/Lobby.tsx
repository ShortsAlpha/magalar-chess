import { useSignal } from '@preact/signals';
import { MODES, type ModeId, type RoomSummary } from '@shared';
import { sound } from '../audio';
import { KLASIK } from '../net/doors';
import { go } from '../net/route';
import { createRoom, leaveSession, lobby, lobbyLink, me } from '../net/store';
import { ModeArt, Tally } from './art';
import { andList, genitive } from './ek';
import { Button, cx, fit, MuteButton, RoundButton } from './bits';
import { canChoose, choosing } from './faces';
import { InviteButton } from './Invite';
import { Portrait } from './Portrait';
import { ModeRack } from './ModeRack';
import { modeName } from './modes';

export function Lobby() {
  const data = lobby.value;
  const link = lobbyLink.state.value;
  return (
    <main class="lobi">
      <header class="ust-serit">
        {KLASIK && <RoundButton icon="ev" label="Kahvehaneye dön" onClick={() => go('/')} />}
        <h1 class="kucuk-tabela">{KLASIK ? 'Arcade' : 'Magalar Chess'}</h1>
        <InviteButton />
        <MuteButton />
        <RoundButton icon="cik" label="Çıkış yap" onClick={() => void leaveSession()} />
      </header>
      {link !== 'open' && (
        <p class="kagit serit-not" role="status">
          {link === 'down'
            ? <>Sunucu cevap vermiyor. <button type="button" class="metin-dugme" onClick={() => lobbyLink.nudge()}>Şimdi dene</button></>
            : link === 'connecting' && !data ? 'Kahveye giriliyor…' : 'Bağlantı koptu, yeniden bağlanıyor…'}
        </p>
      )}
      {data && (
        <div class="lobi-izgara">
          <Friends />
          <div class="lobi-sol">
            <Tables rooms={data.rooms} />
            <NewTable />
          </div>
          <Ledger />
        </div>
      )}
    </main>
  );
}

export function Friends() {
  const { players } = lobby.value!;
  return (
    <section class="ahali" aria-label="Kimler burada">
      <ul class="istaka isim-istakasi">
        {players.map((p, i) => (
          <li key={p.id} style={{ '--i': i }} class={cx('tas', 'isim-tasi', 'buyuk', !p.online && 'yatik', p.id === me.value?.id && 'ben')}>
            <span class={cx('isim', fit(p.name))} title={p.name}>{p.name}</span>
            <Portrait player={p.id} name={p.name} size={46} color="var(--yazi)" />
            {p.id === me.value?.id && canChoose.value && <button type="button" class="karakterim" aria-label="Karakterini seç" title="Karakterini seç" onClick={() => { sound.tile(); choosing.value = true; }} />}
            <span class="gizli-yazi">{p.online ? (p.room ? 'masada' : 'burada') : 'yok'}</span>
            {p.online && p.room && (
              <button type="button" class="masada" onClick={() => go(`/masa/${p.room}`)}>masada</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

const STATUS: Record<RoomSummary['status'], string> = { waiting: 'oyuncu bekliyor', playing: 'oyun sürüyor', over: 'el bitti' };

function Tables({ rooms }: { rooms: RoomSummary[] }) {
  return (
    <section class="masalar" aria-labelledby="masalar">
      <h2 id="masalar">Açık masalar</h2>
      {!rooms.length && <p class="bos-masa">Şu an açık masa yok. Aşağıdan bir oyun seç, ilk masayı sen kur.</p>}
      <ul>
        {rooms.map((r) => {
          const mine = r.seated.includes(me.value?.name ?? '');
          const free = r.status === 'waiting' && r.seated.length < r.seatCount;
          return (
            <li key={r.code}>
              <button type="button" class="tepsi" onClick={() => { sound.tile(); go(`/masa/${r.code}`); }}>
                <span class="tas amblem-tasi"><ModeArt mode={r.mode} /></span>
                <span class="tepsi-yazi">
                  <b>{modeName(r.mode)}</b>
                  <span>{genitive(r.hostName)} masası, {STATUS[r.status]}</span>
                  <span class="oturanlar">{r.seated.length ? andList(r.seated) : 'Henüz oturan yok'}</span>
                </span>
                <span class="tepsi-son">
                  <span class="sayi">{r.seated.length}/{r.seatCount}</span>
                  <span class="cagri">{mine ? 'Masana dön' : free ? 'Otur' : 'İzle'}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NewTable() {
  const mode = useSignal<ModeId>('meydan');
  const busy = useSignal(false);
  const info = MODES[mode.value];
  const create = () => {
    busy.value = true;
    setTimeout(() => { busy.value = false; }, 4000);
    createRoom(mode.value, (code) => go(`/masa/${code}`));
  };
  return (
    <section class="yeni-masa" aria-labelledby="yeni">
      <h2 id="yeni">Masa kur</h2>
      <ModeRack value={mode.value} onPick={(m) => { mode.value = m; }} />
      <div class="yeni-alt">
        <p><b>{info.name}.</b> {info.tagline}</p>
        <Button disabled={busy.value || lobbyLink.state.value !== 'open'} onClick={create}>{info.name} masası kur</Button>
      </div>
    </section>
  );
}

function Ledger() {
  const { ledger, coopBest } = lobby.value!;
  const page = useSignal<'cay' | 'galibiyet'>('cay');
  const teas = page.value === 'cay';
  const rows = [...ledger].sort((a, b) => (teas ? b.teas - a.teas : b.wins - a.wins) || a.name.localeCompare(b.name, 'tr'));
  return (
    <section class="defter" aria-labelledby="defter">
      <div key={page.value} class="yaprak">
        <h2 id="defter">{teas ? 'Veresiye Defteri' : 'Galibiyetler'}</h2>
        <p class="defter-alt">{teas ? 'Kimin kaç çay borcu var' : 'Kim kaç el kazandı'}</p>
        <ul>
          {rows.map((r) => {
            const n = teas ? r.teas : r.wins;
            return (
              <li key={r.playerId}>
                <Portrait player={r.playerId} name={r.name} size={30} />
                <span class={cx('isim', fit(r.name))} title={r.name}>{r.name}</span>
                <Tally count={n} />
                <span class="adet">{n}<span class="gizli-yazi">{teas ? ' çay' : ' galibiyet'}, {r.games} el</span></span>
              </li>
            );
          })}
        </ul>
        <p class="defter-not">
          {coopBest
            ? `Çaydanlık rekoru: ${coopBest.won ? 'bütün dalgalar' : `${coopBest.wave}. dalga`}, ${andList(coopBest.names)}.`
            : 'Çaydanlık rekoru henüz yazılmadı.'}
        </p>
      </div>
      <button type="button" class="sayfa-kosesi" onClick={() => { sound.page(); page.value = teas ? 'galibiyet' : 'cay'; }}>
        {teas ? 'Galibiyetlere bak' : 'Borçlara dön'}
      </button>
    </section>
  );
}
