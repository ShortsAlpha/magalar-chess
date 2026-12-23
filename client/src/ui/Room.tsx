import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { MODES, teamModesFor, TURN_MS_CHOICES, type BotPace, type RoomConfig, type RoomView, type TeamMode } from '@shared';
import { sound } from '../audio';
import { KLASIK } from '../net/doors';
import { go } from '../net/route';
import { amHost, me, room, roomLink, tell } from '../net/store';
import { Crown, Icon, SEAT_NAMES } from './art';
import { Button, cx, MuteButton, NameTile, RoundButton, SeatFace, VoiceButton } from './bits';
import { Says } from './Chat';
import { Drink, DrinkChoice } from './Drink';
import { chat, personAt } from './social';
import { chatShown, TableChat, TableChatButton } from './TableChat';
import { drinkOf, myDrink, pickDrink } from './drinks';
import { andList } from './ek';
import { canChoose, choosing } from './faces';
import { BotChoice } from './Kadro';
import { LookButton } from './Look';
import { CallOver, InviteButton } from './Invite';
import { ModeRack } from './ModeRack';
import { NightEnd } from './night/End';
import { gameNo, lastText, nightly } from './night/night';
import { Between, NightSwitch, Program } from './night/Program';
import { BoardPicture, ShapeMark, shapeOf } from './shape';

const TEAM_NAMES: Record<TeamMode, string> = { ffa: 'Herkes tek', '2v2': '2’ye 2', '3v3': '3’e 3', '2v2v2': '2’li 3 takım' };
const PACES: Record<BotPace, string> = { sakin: 'Sakin', normal: 'Normal', hizli: 'Hızlı' };
const TEAM_SEATS: Record<TeamMode, number> = { ffa: 0, '2v2': 4, '3v3': 6, '2v2v2': 6 };

export function Room() {
  const r = room.value!;
  const n = r.night ?? null;
  const host = amHost.value;
  const info = MODES[r.config.mode];
  const patch = (p: Partial<RoomConfig>) => tell({ t: 'config', patch: fitConfig({ ...r.config, ...p }, r.config) });
  const seated = r.seats.some((s) => s.playerId === me.value?.id);
  const empty = r.seats.filter((s) => !s.playerId && !s.bot).length;
  const hostName = r.seats.find((s) => s.playerId === r.hostId)?.name ?? r.spectators.find((s) => s.playerId === r.hostId)?.name ?? 'Masa sahibi';
  const online = roomLink.state.value === 'open';

  // Ended in here: nothing can be started before the host has opened something new, so there is nothing else to show.
  if (n?.over) {
    return (
      <main class={cx('oda', chatShown() && 'sohbetli')}>
        <NightEnd n={n} />
        <div class="oda-sohbet"><TableChat /></div>
        <div class="sonuc-sohbet"><TableChatButton /></div>
      </main>
    );
  }

  return (
    <main class={cx('oda', chatShown() && 'sohbetli')}>
      <header class="ust-serit">
        <RoundButton icon="geri" label="Masalara dön" onClick={() => go('/arcade')} />
        <h1 class="kucuk-tabela"><span class="masa-soz">Masa </span>{r.code}</h1>
        <InviteButton />
        <TableChatButton />
        <LookButton down />
        <MuteButton />
        {r.seats.some((s) => s.bot) && <VoiceButton />}
      </header>
      {!online && <p class="kagit serit-not" role="status">Bağlantı koptu, yeniden bağlanıyor…</p>}

      <div class="oda-izgara">
        <section class="oda-masa" aria-label="Koltuklar">
          <SeatTable r={r} host={host} />
          <p class="oda-durum" role="status">
            {!seated ? 'Ayaktasın. Boş bir koltuğa otur ya da izle.'
              : empty ? `${empty} koltuk boş. Arkadaşlarını çağır${host ? ' ya da bot oturt' : ''}.`
              : host ? 'Masa tamam. Sen başlatınca oyun açılır.' : `Masa tamam. ${hostName} başlatınca oyun açılır.`}
            {seated && <button type="button" class="metin-dugme" onClick={() => tell({ t: 'stand' })}>Koltuktan kalk</button>}
          </p>
          {r.spectators.length > 0 && <p class="izleyenler"><Icon name="goz" /> İzleyen: {andList(r.spectators.map((s) => s.name))}</p>}
          <div class="ne-icersin" role="group" aria-labelledby="ne-icersin">
            <span id="ne-icersin">Ne içersin?</span>
            <DrinkChoice value={myDrink.value} onPick={pickDrink} />
          </div>
          <CallOver />
        </section>

        {n?.games.length ? <Between n={n} host={host} /> : null}
        <section class="oda-kurulum" aria-label="Oyun ayarları">
          {nightly.value && !n?.games.length && <NightSwitch n={n} host={host} seats={r.seats.length} mode={r.config.mode} />}
          {n ? <Program n={n} host={host} seats={r.seats.length} /> : <ModeRack value={r.config.mode} readOnly={!host} onPick={(mode) => patch({ mode })} />}
          <div key={r.config.mode} class="kagit fis">
            <h2>{n && <small>{gameNo(n)}. el: </small>}{info.name}</h2>
            {n && lastText(n) && <p class="son-el">{lastText(n)}</p>}
            <ol>{info.how.map((line) => <li key={line}>{line}</li>)}</ol>
          </div>
          <Options config={r.config} host={host} onPatch={patch} />
        </section>
      </div>

      <div class="oda-sohbet"><TableChat /></div>

      <footer class="oda-alt">
        {host ? (
          <>
            <Button class="basla" disabled={!online || empty > 0} aria-describedby="basla-neden" onClick={() => tell({ t: 'start' })}>{!n ? 'Oyunu başlat' : n.games.length ? `${gameNo(n)}. eli başlat` : 'Geceyi başlat'}</Button>
            <span id="basla-neden">{empty > 0 ? <>Boş koltuk kalmasın: <button type="button" class="metin-dugme" onClick={() => fillWithBots(r)}>boşlara bot oturt</button></> : `${r.seats.length} koltuk dolu.`}</span>
          </>
        ) : <p>Ayarları {hostName} yapıyor.</p>}
      </footer>
    </main>
  );
}

function fillWithBots(r: RoomView): void {
  for (const s of r.seats) if (!s.playerId && !s.bot) tell({ t: 'bot', seat: s.seat, on: true });
}

/** Keeps a host's change inside the rules, so the other options follow instead of failing. */
function fitConfig(next: RoomConfig, was: RoomConfig): Partial<RoomConfig> {
  const info = MODES[next.mode];
  next.seatCount = Math.min(info.maxSeats, Math.max(info.minSeats, next.seatCount));
  if (!teamModesFor(next.mode, next.seatCount).includes(next.teams)) next.teams = 'ffa';
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => was[k as keyof RoomConfig] !== v)) as Partial<RoomConfig>;
}

function SeatTable({ r, host }: { r: RoomView; host: boolean }) {
  const { mode, teams } = r.config;
  const { angles } = shapeOf(mode, r.seats.length);
  const mine = r.seats.find((s) => s.playerId === me.value?.id)?.seat;
  const turn = angles[mine ?? 0]! - Math.PI / 2;
  /** The bot somebody else shall take the place of. */
  const swap = useSignal<number | null>(null);
  const swapped = swap.value === null ? undefined : r.seats[swap.value];
  return (
    <div class={cx('yuvarlak-masa', teams !== 'ffa' && 'takimli')}>
      <div class="masa-ortu"><BoardPicture mode={mode} count={r.seats.length} turn={turn} /></div>
      <ol>
        {r.seats.map((s) => {
          const angle = angles[s.seat]! - turn;
          const style = { '--x': Math.cos(angle).toFixed(3), '--y': Math.sin(angle).toFixed(3) };
          const team = teams !== 'ffa' && <span class="takim">{s.team + 1}. takım</span>;
          return (
            <li key={s.seat} style={style} class={cx('koltuk', s.seat === mine && 'benim')}>
              {s.playerId || s.bot ? (
                <span class={cx('oturan', !s.bot && !s.online && 'dustu')}>
                  <NameTile name={s.name ?? 'Bot'} seat={s.seat} face={<SeatFace cast={s.cast} player={s.playerId} name={s.name ?? ''} seat={s.seat} size={46} />}>
                    {s.playerId === r.hostId && <Crown />}
                    {s.bot && <Icon name="bot" />}
                    {s.cast && host && <button type="button" class="degistir" aria-label={`${s.name}, botu değiştir`} title="Botu değiştir" onClick={() => { sound.tile(); swap.value = s.seat; }} />}
                    {s.seat === mine && canChoose.value && <button type="button" class="degistir" aria-label="Karakterini seç" title="Karakterini seç" onClick={() => { sound.tile(); choosing.value = true; }} />}
                  </NameTile>
                  <Drink kind={drinkOf(s.seat)} />
                  <Says said={chat.bubbles.value[personAt(s.playerId, s.seat)]} />
                  {!s.bot && !s.online && <span class="koltuk-not">bağlantısı yok</span>}
                  {s.bot && host && (
                    <button type="button" class="kaldir" aria-label={`${s.seat + 1}. koltuktaki botu kaldır`} onClick={() => tell({ t: 'bot', seat: s.seat, on: false })}><Icon name="kapat" /></button>
                  )}
                </span>
              ) : (
                <span class="bos-koltuk">
                  <button type="button" onClick={() => tell({ t: 'sit', seat: s.seat })} aria-label={`${SEAT_NAMES[s.seat]} koltuğa otur`}>{mine === undefined ? 'Otur' : 'Geç'}</button>
                  {host && <button type="button" onClick={() => tell({ t: 'bot', seat: s.seat, on: true })} aria-label={`${s.seat + 1}. koltuğa bot oturt`}><Icon name="bot" />Bot</button>}
                </span>
              )}
              {team && (host
                ? <button type="button" class="takim" aria-label={`${s.seat + 1}. koltuk ${s.team + 1}. takımda, değiştir`} onClick={() => tell({ t: 'team', seat: s.seat, team: (s.team + 1) % (teams === '2v2v2' ? 3 : 2) })}>{s.team + 1}. takım</button>
                : team)}
            </li>
          );
        })}
      </ol>
      <BotChoice
        open={!!swapped?.bot} now={swapped?.cast} here={r.seats.map((s) => s.cast)}
        onPick={(cast) => tell({ t: 'bot', seat: swap.peek()!, on: true, cast })} onClose={() => { swap.value = null; }}
      />
    </div>
  );
}

interface Choice { key: string; text: string; on: boolean; off?: string | boolean; pick: () => void; face?: ComponentChildren }

function Options({ config, host, onPatch }: { config: RoomConfig; host: boolean; onPatch: (p: Partial<RoomConfig>) => void }) {
  const info = MODES[config.mode];
  const n = config.seatCount;
  const coop = info.tempo === 'coop';
  const teams = teamModesFor(config.mode, n);
  return (
    <div class="ayarlar">
      <Row label="Kişi" host={host} shapes note={info.minSeats === 3 && (KLASIK ? '2 kişiyle bu normal satranç: Klasik’te oyna.' : 'Meydan en az 3 kişiyle oynanır.')} options={Array.from({ length: 6 }, (_, i) => i + 1).filter((x) => x > 1 || info.minSeats === 1).map((x) => ({
        key: String(x), text: `${x} kişi`, face: <ShapeMark mode={config.mode} count={x} />, on: x === n, off: x < info.minSeats, pick: () => onPatch({ seatCount: x }),
      }))} />
      {!coop && <Row label="Takım" host={host} options={info.teams.map((t) => ({
        key: t, text: TEAM_NAMES[t], on: t === config.teams, off: !teams.includes(t) && `${TEAM_SEATS[t]} kişi ister`, pick: () => onPatch({ teams: t }),
      }))} />}
      {info.tempo === 'turn' && <Row label="Hamle süresi" host={host} options={TURN_MS_CHOICES.map((ms) => ({
        key: String(ms), text: `${ms / 1000} sn`, on: ms === config.turnMs, pick: () => onPatch({ turnMs: ms }),
      }))} />}
      <Row label="Bot hızı" host={host} options={(Object.keys(PACES) as BotPace[]).map((pace) => ({
        key: pace, text: PACES[pace], on: pace === config.botPace, pick: () => onPatch({ botPace: pace }),
      }))} />
    </div>
  );
}

function Row({ label, options, host, shapes, note }: { label: string; options: Choice[]; host: boolean; shapes?: boolean; note?: string | false }) {
  const id = `ayar-${label.replace(/\s/g, '')}`;
  return (
    <div class="ayar" role="group" aria-labelledby={id}>
      <span id={id} class="ayar-ad">{label}</span>
      <div class={cx('secenekler', shapes && 'sekiller')}>
        {options.map((o) => (
          <button
            key={o.key} type="button" aria-label={o.face ? o.text : undefined} aria-pressed={o.on} disabled={!!o.off || (!host && !o.on)}
            class={cx('tas', 'secenek', !!o.face && 'sekilli', o.on && 'secili')} onClick={() => host && !o.on && o.pick()}
          >
            {o.face ?? <span>{o.text}</span>}
            {typeof o.off === 'string' && <small>{o.off}</small>}
          </button>
        ))}
      </div>
      {note && <p class="ayar-not">{note}</p>}
    </div>
  );
}
