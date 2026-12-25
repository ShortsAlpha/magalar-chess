import { useEffect, useMemo } from 'preact/hooks';
import { TIMES, type ClassicRoomView } from '@shared/classic/net';
import type { ClassicReserved } from '@shared';
import { SETTLED } from '@shared/classic/elo';
import { timeText } from '@shared/classic/tr';
import { START_FEN, type Color } from '@shared/classic/types';
import { serverNow, tick } from '../../net/clock';
import { go } from '../../net/route';
import { me } from '../../net/store';
import { accusative, andList, genitive } from '../../ui/ek';
import { Button, Stop } from '../../ui/bits';
import * as ahead from '../review/ahead';
import { callTurn } from '../../ui/turn';
import { myKind } from './cups';
import { chat, chatShown, LiveChat, LiveChatButton, talking, tight } from './LiveChat';
import { Duel, Sure, useMoves, type Player } from './Duel';
import { Frame } from './Frame';
import { current, enter, flagged, leave, left, link, mySide, pick, play, premove, sent, sip, table, tell } from './live';
import { paths } from './paths';
import { accepted, inGame } from './quiet';
import { NewElo } from './Elo';
import { eloText, refresh, refreshTable, standingOf } from './rating';
import { Fortune, howItEnded, ResultSlip } from './Result';
import { CallFriends, ShareLink } from './Share';

const COLORS = { w: 'beyaz', b: 'siyah' } as const;

export function LiveScreen({ code }: { code: string }) {
  useEffect(() => { enter(code); return leave; }, [code]);
  const t = table.value, state = link.state.value;
  const busy = t?.status === 'playing' && mySide.value !== null;
  useEffect(() => { inGame.value = busy; return () => { inGame.value = false; }; }, [busy]);
  // No engine while a game against a friend runs. When mine is over, its review begins behind the result slip.
  useEffect(() => { if (t?.status === 'playing') ahead.halt(); }, [t?.status, t?.game]);
  const over = !!t?.result && t.result.reason !== 'aborted' && mySide.value !== null, saved = t?.saved?.id;
  useEffect(() => {
    if (over && t!.moves.length > 1) ahead.review(START_FEN, t!.moves.map((m) => m.uci), { quiet: true, ...(saved ? { id: saved } : {}) });
  }, [over, saved, t?.game]);
  useEffect(() => { void refreshTable(); if (saved) void refresh(); }, [saved]);
  const out = () => go(paths.lobby);
  if (state === 'missing') {
    return <Stop icon="ev" title="Böyle bir oyun yok" text={`${code} kodlu oyun kapanmış ya da kod yanlış. Biten oyunlar arşivde durur.`}><Button onClick={out}>Klasik’e dön</Button></Stop>;
  }
  if (!t) {
    return state === 'down' ? (
      <Stop icon="kopuk" title="Oyuna ulaşamıyoruz" text="Sunucu cevap vermiyor. Biz denemeye devam ediyoruz.">
        <Button onClick={() => link.nudge()}>Şimdi dene</Button><Button kind="ikincil" onClick={out}>Klasik’e dön</Button>
      </Stop>
    ) : <main class="durak"><p class="bekleme" role="status">Oyuna geçiliyor…</p></main>;
  }
  return t.status === 'waiting' ? <Waiting t={t} out={out} online={state === 'open'} /> : <Playing t={t} out={out} online={state === 'open'} />;
}

const write = (text: string) => link.send({ t: 'chat', text });

function Waiting({ t, out, online }: { t: ClassicRoomView & ClassicReserved; out: () => void; online: boolean }) {
  const host = t.host.id === me.value?.id;
  const kept = t.reserved ?? null, mine = !kept || kept.id === me.value?.id;
  useEffect(() => {
    if (host || !mine || accepted.value !== paths.live(t.code)) return;
    accepted.value = '';
    tell({ t: 'join' });
  }, []);
  const time = TIMES[t.time] ? `Kişi başı ${timeText(TIMES[t.time])}` : 'Süresiz oyun';
  // The guest gets what the host did not take.
  const color = t.color === 'random' ? 'Renkler kurayla belli olacak.' : host ? `Sen ${COLORS[t.color]} oynuyorsun.` : `Sen ${COLORS[t.color === 'w' ? 'b' : 'w']} oynuyorsun.`;
  return (
    <Frame title="Yeni oyun" back={out} backLabel="Klasik’e dön" tools={<LiveChatButton />} {...(chatShown() ? { also: 'k-sohbetli' } : {})}>
      {!online && <p class="kagit k-hat" role="status">Bağlantı koptu, yeniden bağlanıyor…</p>}
      <section class="kagit k-bekleyen">
        {host ? (
          <>
            <h2>{kept ? `${accusative(kept.name)} bekliyorsun` : 'Rakibini bekliyorsun'}</h2>
            <p>{time}. {color} {kept ? `Karşındaki yer ${kept.name} için ayrıldı; başkası oturamaz.` : 'Oyun, biri oturunca başlar.'}</p>
            <CallFriends here={[t.host.id]} only={kept?.id} />
            <div class="dugmeler">
              <ShareLink kind="ana" path={paths.live(t.code)} text={`${t.host.name} seni satranca çağırıyor (${timeText(TIMES[t.time])}). Gel:`}>Oyunun linkini gönder</ShareLink>
              {kept && <Button kind="ikincil" disabled={!online} onClick={() => tell({ t: 'open' })}>Herkese aç</Button>}
              <Button kind="ikincil" onClick={() => { if (tell({ t: 'close' })) out(); }}>Vazgeç</Button>
            </div>
            {t.watchers.length > 0 && <p>{andList(t.watchers.map((w) => w.name))} oyuna bakıyor.</p>}
          </>
        ) : (
          <>
            <h2>{mine ? `${t.host.name} seni bekliyor` : `${t.host.name} ile ${kept!.name} oynayacak`}</h2>
            <p>{mine ? `${time}. ${color}` : `Boş yer ${kept!.name} için ayrıldı. Oyun başlayınca buradan izleyebilirsin.`}</p>
            <div class="dugmeler">
              {mine && <Button disabled={!online} onClick={() => tell({ t: 'join' })}>Otur ve oyna</Button>}
              <Button kind="ikincil" onClick={out}>{mine ? 'Şimdi olmaz' : 'Klasik’e dön'}</Button>
            </div>
          </>
        )}
      </section>
      <LiveChat room={t} online={online} send={write} />
    </Frame>
  );
}

function Playing({ t, out, online }: { t: ClassicRoomView; out: () => void; online: boolean }) {
  const side = mySide.value;
  const shown = current.value!;
  const ucis = useMemo(() => [...t.moves.map((m) => m.uci), ...(shown.ahead ? [shown.ahead.uci] : [])], [t.moves, shown.ahead]);
  const moves = useMoves(ucis);
  const playing = t.status === 'playing';
  const mine = playing && side !== null && shown.turn === side;
  const time = TIMES[t.time];
  const names = { w: t.white!.name, b: t.black!.name };

  // The chime, the title and, if I am elsewhere, a notification.
  const calls = mine && !sent.value;
  useEffect(() => {
    if (!calls) return;
    const last = t.moves.at(-1);
    return callTurn({
      title: 'Sıra sende', body: last ? `${names[side === 'w' ? 'b' : 'w']} oynadı: ${last.san}` : 'İlk hamle senin.',
      // Half of what is left spent on one move is worth a reminder.
      left: () => left(side!), total: left(side!) ?? 0,
      acted: () => !!sent.peek(),
    });
  }, [calls, t.game, t.moves.length]);

  // The flag falls on the server, but only when somebody asks.
  void tick.value;
  const running = t.clock?.running ?? null;
  useEffect(() => { if (playing && running && left(running) === 0) flagged(); });

  const player = (c: Color): Player => {
    const seat = t[c === 'w' ? 'white' : 'black']!;
    const away = !seat.online && seat.id !== me.value?.id;
    const known = standingOf(seat.id), now = t.saved?.rating?.[c][1] ?? known?.elo;
    return {
      name: seat.name, side: c, you: side === c, away, ...(away && playing ? { note: 'bağlantısı koptu' } : {}), ...(now === undefined ? {} : { rating: eloText({ elo: now, results: known?.results ?? SETTLED }) }),
      drink: side === c ? { kind: myKind.value, sip, pick } : { kind: seat.drink ?? 'cay' },
      ...(talking.value && chat.bubbles.value[seat.id] ? { said: chat.bubbles.value[seat.id] } : {}),
      left: t.clock ? () => left(c) : null, running: playing && running === c && !(shown.ahead && c === side),
    };
  };
  const title = `${side ? `${names[side === 'w' ? 'b' : 'w']} ile` : `${names.w} – ${names.b}`}, ${timeText(time)}`;
  const base = { game: t.game, ply: t.moves.length };

  return (
    <Frame title={title} back={out} backLabel="Klasik’e dön" wide tools={<LiveChatButton />} {...(chatShown() && !tight.value ? { also: 'k-sohbetli' } : {})}>
      <Duel
        key={t.game} moves={moves} orientation={side ?? 'w'} white={player('w')} black={player('b')} movable={mine && !sent.value}
        base={time?.base ?? null}
        {...(side ? { onMove: play } : {})}
        premove={premove.value} {...(side && playing && !mine ? { onPremove: (m) => { premove.value = m; } } : {})}
        panel={<Panel t={t} side={side} names={names} online={online} out={out} />}
        actions={side && playing ? (
          <div class="k-eylem">
            <button type="button" class="dugme ikincil" disabled={t.moves.length < (side === 'w' ? 1 : 2) || !!t.takeback} onClick={() => tell({ t: 'takeback', ...base, do: 'offer' })}>Geri al</button>
            <button type="button" class="dugme ikincil" disabled={t.moves.length < 2 || t.draw === side} onClick={() => tell({ t: 'draw', ...base, do: 'offer' })}>Berabere</button>
            <Sure again="Emin misin?" onSure={() => tell({ t: 'resign', game: t.game })}>{t.moves.length < 2 ? 'İptal et' : 'Terk et'}</Sure>
          </div>
        ) : <span class="k-eylem" />}
        beside={<LiveChat room={t} online={online} send={write} alert={mine && 'Sıra sende'} />} unread={chatShown() && tight.value ? chat.unread.value : null}
      />
    </Frame>
  );
}

/** The one place for words: how it ended, an offer, who is waited for. */
function Panel({ t, side, names, online, out }: { t: ClassicRoomView; side: Color | null; names: { w: string; b: string }; online: boolean; out: () => void }) {
  const foe = side && names[side === 'w' ? 'b' : 'w'];
  const base = { game: t.game, ply: t.moves.length };
  const lost = !online && <p class="k-kopuk" role="status">Bağlantın koptu, yeniden bağlanıyor… {t.clock && t.status === 'playing' ? 'Saat işlemeye devam ediyor.' : ''}</p>;
  if (t.result) {
    const { title, text } = howItEnded(t.result.result, t.result.reason, names, side);
    const real = t.result.reason !== 'aborted' && t.moves.length > 0;
    const change = side && t.saved?.rating?.[side];
    const theirs = side && t.rematch && t.rematch !== side;
    return (
      <ResultSlip
        title={title} text={text} onReview={t.saved ? () => go(paths.review(t.saved!.id)) : null} {...(real ? { reviewing: 'Kaydediliyor…' } : {})}
        below={side && real && myKind.value === 'kahve' && <Fortune game={`${t.code}${t.game}`} side={side} result={t.result.result} plies={t.moves.length} />}
        extra={<>{lost}{change && <NewElo change={change} results={standingOf(me.value!.id)?.results} />}</>}
      >
        {side && (theirs ? (
          <><Button kind={real ? 'ikincil' : 'ana'} onClick={() => tell({ t: 'rematch', game: t.game, do: 'offer' })}>Rövanşı kabul et</Button><button type="button" class="metin-dugme" onClick={() => tell({ t: 'rematch', game: t.game, do: 'decline' })}>Olmaz</button></>
        ) : <Button kind="ikincil" disabled={t.rematch === side} onClick={() => tell({ t: 'rematch', game: t.game, do: 'offer' })}>{t.rematch === side ? 'Cevap bekleniyor' : 'Rövanş'}</Button>)}
        {!side && <Button kind="ikincil" onClick={out}>Klasik’e dön</Button>}
        {theirs && <p class="k-istek">{foe} rövanş istiyor.</p>}
      </ResultSlip>
    );
  }
  if (side && t.takeback && t.takeback.by !== side) {
    return <Ask text={`${foe} son hamlesini geri almak istiyor.`} yes="İzin ver" onYes={() => tell({ t: 'takeback', ...base, do: 'accept' })} onNo={() => tell({ t: 'takeback', ...base, do: 'decline' })} />;
  }
  if (side && t.draw && t.draw !== side) {
    return <Ask text={`${foe} beraberlik teklif ediyor.`} yes="Kabul et" onYes={() => tell({ t: 'draw', ...base, do: 'accept' })} onNo={() => tell({ t: 'draw', ...base, do: 'decline' })} />;
  }
  const wait = t.firstMoveBy !== null ? Math.max(0, Math.ceil((t.firstMoveBy - serverNow()) / 1000)) : null;
  const line = side && t.takeback ? 'Geri alma isteğin iletildi.' : side && t.draw ? 'Beraberlik teklifin iletildi.'
    : wait !== null ? (t.turn === side ? `İlk hamleni yap: ${wait} sn` : side ? `${genitive(names[t.turn])} ilk hamlesi bekleniyor: ${wait} sn` : 'Oyun başlıyor.')
      : side ? (current.value!.turn === side ? 'Sıra sende.' : `${names[current.value!.turn]} düşünüyor.`) : `${genitive(names[t.turn])} sırası.`;
  return (
    <div class="k-durum">
      {lost || <p role="status">{line}</p>}
      {t.watchers.length > 0 && <p class="k-izleyen">{andList(t.watchers.map((w) => w.name))} izliyor</p>}
    </div>
  );
}
export function Ask({ text, yes, onYes, onNo }: { text: string; yes: string; onYes: () => void; onNo: () => void }) {
  return (
    <section class="kagit k-soru-fisi" role="alert">
      <p>{text}</p>
      <div class="dugmeler"><Button onClick={onYes}>{yes}</Button><Button kind="ikincil" onClick={onNo}>Hayır</Button></div>
    </section>
  );
}
