import { useSignal } from '@preact/signals';
import { drawProgram, MODES, type LedgerRow, type ModeId, type RoomSummary } from '@shared';
import { sound } from '../audio';
import { KLASIK } from '../net/doors';
import { go } from '../net/route';
import { createRoom, leaveSession, lobby, lobbyLink, me } from '../net/store';
import { ModeArt, Tally } from './art';
import { andList, genitive } from './ek';
import { Button, cx, fit, MuteButton, RoundButton } from './bits';
import { DailySlip } from './DailySlip';
import { canChoose, choosing } from './faces';
import { InviteButton } from './Invite';
import { Portrait } from './Portrait';
import { ModeRack } from './ModeRack';
import { modeName } from './modes';
import { lastNightText } from './night/night';
import './night/night.css';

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
          <DailySlip />
          <div class="lobi-sol">
            <Tables rooms={data.rooms} />
            {/* Older servers know nothing of nights, and say so by leaving the field out. */}
            {data.ledger.some((r) => r.nights !== undefined) && <NewNight />}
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
                  <span>{r.night && <b class="gece-kaci">{r.night.over ? 'Gece bitti' : `Gece, ${r.night.game}/${r.night.of}. el`}</b>}{genitive(r.hostName)} masası{!r.night?.over && `, ${STATUS[r.status]}`}</span>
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

function NewNight() {
  const busy = useSignal(false);
  const open = () => {
    busy.value = true;
    setTimeout(() => { busy.value = false; }, 4000);
    // The server draws the rest of the program around this first game; the host changes it in the waiting room.
    createRoom(drawProgram(4)[0]!, (code) => go(`/masa/${code}`), true);
  };
  return (
    <section class="gece-ac" aria-labelledby="gece-ac">
      <span class="gece-ac-taslar" aria-hidden="true">{([['simsek', 1], ['esir', 2], ['meydan', 3]] as const).map(([m, i]) => <span key={m} class="tas"><i class="el-no">{i}</i><ModeArt mode={m} /></span>)}</span>
      <div>
        <h2 id="gece-ac">Kahvehane gecesi</h2>
        <p>Birkaç oyun, tek puan tablosu, gecenin sonunda tek hesap.</p>
      </div>
      <Button disabled={busy.value || lobbyLink.state.value !== 'open'} onClick={open}>Gece aç</Button>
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

type Page = 'cay' | 'galibiyet' | 'gece';
const PAGES: Record<Page, { title: string; sub: string; unit: string; turn: string }> = {
  cay: { title: 'Veresiye Defteri', sub: 'Kimin kaç çay borcu var', unit: 'çay', turn: 'Borçlara dön' },
  galibiyet: { title: 'Galibiyetler', sub: 'Kim kaç el kazandı', unit: 'galibiyet', turn: 'Galibiyetlere bak' },
  gece: { title: 'Geceler', sub: 'Kim kaç geceyi aldı', unit: 'gece', turn: 'Gecelere bak' },
};

function Ledger() {
  const { ledger, coopBest, lastNight } = lobby.value!;
  const page = useSignal<Page>('cay');
  // An older server keeps no count of nights.
  const pages: Page[] = ledger.some((r) => r.nights !== undefined) ? ['cay', 'galibiyet', 'gece'] : ['cay', 'galibiyet'];
  const now = page.value;
  const next = pages[(pages.indexOf(now) + 1) % pages.length]!;
  const count = (r: LedgerRow) => (now === 'cay' ? r.teas : now === 'gece' ? r.nights ?? 0 : r.wins);
  const rows = [...ledger].sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name, 'tr'));
  const { title, sub, unit } = PAGES[now];
  return (
    <section class="defter" aria-labelledby="defter">
      <div key={now} class="yaprak">
        <h2 id="defter">{title}</h2>
        <p class="defter-alt">{sub}</p>
        <ul>
          {rows.map((r) => {
            const n = count(r);
            return (
              <li key={r.playerId}>
                <Portrait player={r.playerId} name={r.name} size={30} />
                <span class={cx('isim', fit(r.name))} title={r.name}>{r.name}</span>
                {/* Below zero it is the house that owes. */}
                {n < 0 ? <span class="alacakli">kahveden {-n} çay alacaklı</span> : (
                  <>
                    <Tally count={n} none={now === 'cay' ? 'temiz' : 'henüz yok'} />
                    <span class="adet">{n}<span class="gizli-yazi"> {unit}, {r.games} el</span></span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <p class="defter-not">
          {now === 'gece' ? (lastNight ? lastNightText(lastNight) : 'Daha gece yapılmadı. İlkini sen aç.')
            : coopBest
              ? `Çaydanlık rekoru: ${coopBest.won ? 'bütün dalgalar' : `${coopBest.wave}. dalga`}, ${andList(coopBest.names)}.`
              : 'Çaydanlık rekoru henüz yazılmadı.'}
        </p>
      </div>
      <button type="button" class="sayfa-kosesi" onClick={() => { sound.page(); page.value = next; }}>{PAGES[next].turn}</button>
    </section>
  );
}
