import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { BOT_TIMES, DEFAULT_TIME, FRIEND_TIMES, TIME_LABELS, type ClassicSummary, type ClassicTable, type ColorWish, type GameSummary, type TimeId } from '@shared/classic/net';
import { castOf, type ClassicReserved } from '@shared';
import { parsePgn } from '@shared/classic/rules';
import { timeText } from '@shared/classic/tr';
import type { Color } from '@shared/classic/types';
import { go } from '../../net/route';
import { callFriend, lobby, lobbyLink, me, say } from '../../net/store';
import { Icon } from '../../ui/art';
import { Button, cx, fit } from '../../ui/bits';
import { Portrait } from '../../ui/Portrait';
import { accusative } from '../../ui/ek';
import { REPORT_FROM } from '../review/Report';
import { archive, whyNot } from './archive';
import { createClassic } from './borrowed';
import { begin, deliver, forget, match } from './botgame';
import { botOf, BOTS, timeTile, type BotId } from './bots';
import { Frame } from './Frame';
import { beaten, lookUp, nextUp } from './ladder';
import { paths } from './paths';
import { whoPlayed } from './who';

type OpenGame = ClassicSummary & ClassicReserved;
type Rival = { kind: 'link' } | { kind: 'friend'; id: string } | { kind: 'bot'; id: BotId };
interface Wish { rival: Rival; friendTime: TimeId; botTime: TimeId; color: ColorWish }
const KEY = 'klasik-secim';
function remembered(): Wish {
  const start: Wish = { rival: { kind: 'link' }, friendTime: DEFAULT_TIME, botTime: DEFAULT_TIME, color: 'random' };
  try {
    const w = { ...start, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Wish>) };
    return FRIEND_TIMES.includes(w.friendTime) && BOT_TIMES.includes(w.botTime) && (w.rival.kind !== 'bot' || botOf(w.rival.id)) ? w : start;
  } catch { return start; }
}
const wish = signal<Wish>(remembered());
const choose = (w: Partial<Wish>) => {
  wish.value = { ...wish.value, ...w };
  try { localStorage.setItem(KEY, JSON.stringify(wish.value)); } catch { /* private mode */ }
};

export function ClassicLobby({ games }: { /** Open games between friends, from the lobby. */ games: OpenGame[] }) {
  useEffect(() => { void deliver(); }, []);
  const link = lobbyLink.state.value;
  return (
    <Frame title="Klasik" icon="ev" back={() => go('/')} backLabel="Kahvehaneye dön">
      <div class="k-lobi">
        {link !== 'open' && link !== 'idle' && link !== 'connecting' && <p class="kagit k-hat" role="status">{link === 'down' ? 'Sunucu cevap vermiyor, denemeye devam ediyoruz.' : 'Bağlantı koptu, yeniden bağlanıyor…'}</p>}
        <div class="k-lobi-sol">
          <Unfinished />
          <OpenGames games={games} />
          <NewGame />
          <MyGames />
        </div>
        <div class="k-lobi-sag">
          <Standings />
          <Tools />
        </div>
      </div>
    </Frame>
  );
}

function Unfinished() {
  const m = match.value;
  if (!m || m.result || !m.moves.length) return null;
  return (
    <section class="kagit k-yarim">
      <Portrait cast={m.bot} size={48} />
      <p><b>{botOf(m.bot)!.name} ile oyunun yarım.</b> {Math.ceil(m.moves.length / 2)}. hamledesin.</p>
      <Button onClick={() => go(paths.bot)}>Devam et</Button>
    </section>
  );
}

function OpenGames({ games }: { games: OpenGame[] }) {
  const shown = games.filter((g) => g.status !== 'over');
  if (!shown.length) return null;
  const mine = me.value?.id;
  return (
    <section class="k-acik" aria-labelledby="k-acik">
      <h2 id="k-acik">Açık oyunlar</h2>
      <ul>
        {shown.map((g) => {
          const inside = [g.white?.id, g.black?.id, g.host.id].includes(mine);
          return (
            <li key={g.code}>
              <button type="button" class="tepsi" onClick={() => go(paths.live(g.code))}>
                <span class="k-sure-tasi tas"><b>{timeTile(g.time).big}</b><small>{timeTile(g.time).small}</small></span>
                <span class="k-yuzler">{(g.white && g.black ? [g.white, g.black] : [g.host]).map((p) => <Portrait key={p.id} {...whoPlayed(p)} size={38} />)}</span>
                <span class="tepsi-yazi">
                  <b>{g.white && g.black ? `${g.white.name} – ${g.black.name}` : inside ? (g.reserved ? `${g.reserved.name} ile oyunun` : 'Senin oyunun') : g.reserved ? `${g.host.name} seni bekliyor` : `${g.host.name} rakip arıyor`}</b>
                  <span>{g.status === 'waiting' ? (inside ? 'Rakip bekleniyor' : g.color === 'random' ? 'Renkler kurayla' : `Sen ${g.color === 'w' ? 'siyah' : 'beyaz'} oynarsın`) : 'Oyun sürüyor'}</span>
                </span>
                <span class="cagri">{inside ? 'Oyuna dön' : g.status === 'waiting' ? 'Otur' : 'İzle'}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NewGame() {
  const { rival, friendTime, botTime, color } = wish.value;
  const [busy, setBusy] = useState(false);
  // Everyone keeps the colour they have on the rack at the door.
  const friends = (lobby.value?.players ?? []).map((p, i) => ({ ...p, ink: `var(--yazi-${i % 6})` })).filter((p) => p.id !== me.value?.id);
  const friend = rival.kind === 'friend' ? friends.find((p) => p.id === rival.id) : undefined;
  const bot = rival.kind === 'bot' ? botOf(rival.id)! : undefined;
  const time = bot ? botTime : friendTime;
  const online = lobbyLink.state.value === 'open';

  const id = me.value?.id, done = beaten.value, next = nextUp(done);
  useEffect(() => { if (id) lookUp(id).catch(() => undefined); }, [id]);

  const start = () => {
    if (bot) {
      const m = match.value;
      if (m && !m.result && m.moves.length > 1 && !confirmed(m.key)) return;
      if (m && !m.result) forget();
      begin(bot.id, color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color, time);
      go(paths.bot);
      return;
    }
    setBusy(true);
    setTimeout(() => setBusy(false), 4000);
    createClassic(time, color, (code) => {
      go(paths.live(code));
      // The server lets me call only from inside the game, so give the door a moment.
      if (friend?.online) setTimeout(() => { if (location.pathname === paths.live(code)) callFriend(friend.id); }, 900);
    }, friend?.id);
  };
  // Starting over throws an unfinished game away, so it asks once.
  const [asked, setAsked] = useState('');
  const confirmed = (key: string) => { if (asked === key) return true; setAsked(key); return false; };
  const dropping = bot && match.value && asked === match.value.key;

  const text = bot ? (dropping ? 'Yarım oyunu bırak, yeniden başla' : `${bot.name} ile oyna`) : friend ? (friend.online ? `${accusative(friend.name)} oyuna çağır` : 'Oyunu kur, linki gönder') : 'Oyunu kur, linki gönder';
  return (
    <section class="k-yeni" aria-labelledby="k-yeni">
      <h2 id="k-yeni">Kiminle oynayacaksın?</h2>
      <ul class="istaka isim-istakasi k-isimler">
        {friends.map((p) => (
          <li key={p.id} style={{ '--yazi': p.ink }} class={cx('tas', 'isim-tasi', 'buyuk', !p.online && friend?.id !== p.id && 'yatik', friend?.id === p.id && 'secili')}>
            <span class={cx('isim', fit(p.name))} title={p.name}>{p.name}</span><Portrait player={p.id} name={p.name} size={42} color="var(--yazi)" />
            <button type="button" class="k-ustu" aria-pressed={friend?.id === p.id} aria-label={`${p.name}, ${p.online ? 'burada' : 'burada değil'}`} onClick={() => choose({ rival: friend?.id === p.id ? { kind: 'link' } : { kind: 'friend', id: p.id } })} />
          </li>
        ))}
      </ul>
      <ul class="k-mudavim">
        {BOTS.map((b) => (
          <li key={b.id}>
            <button type="button" class={cx('tas', bot?.id === b.id && 'secili')} aria-pressed={bot?.id === b.id} aria-label={`${b.name}, ${b.sight ? `yaklaşık ${b.rating}` : 'tam güç'}${done.has(b.id) ? ', yendin' : b.id === next ? ', sıradaki rakibin' : ''}`} title={b.text} onClick={() => choose({ rival: { kind: 'bot', id: b.id } })}>
              <Portrait cast={b.id} size={62} /><b>{castOf(b.id).short}</b><small>{b.sight ? `~${b.rating}` : 'tam güç'}</small>
              {done.has(b.id) ? <span class="k-yendin" title="Yendin"><Icon name="tamam" /></span> : b.id === next && <span class="k-siradaki-rakip">Sıradaki</span>}
            </button>
          </li>
        ))}
      </ul>
      <p class="k-rakip-soz">{bot ? <><b>{bot.name}.</b> {bot.text}{done.has(bot.id) ? ' Onu yendin.' : bot.id === next && done.size ? ' Sıradaki rakibin.' : ''}</> : friend ? <><b>{friend.name}</b> {friend.online ? 'burada. Çağrın ekranına düşer.' : 'şu an sitede değil. Linki açınca doğrudan oyuna gelir.'}</> : 'Bir arkadaşını ya da kahvenin müdavimlerinden birini seç. Kimseyi seçmezsen oyunu kurar, linkini istediğine gönderirsin.'}</p>
      <div class="k-ayarlar">
        <div class="ayar" role="group" aria-label="Süre">
          <span class="ayar-ad">{bot ? 'Süre' : 'Kişi başı süre'}</span>
          <div class="secenekler">
            {(bot ? BOT_TIMES : FRIEND_TIMES).map((t) => {
              const { big, small } = timeTile(t);
              return <button key={t} type="button" class={cx('tas', 'secenek', 'k-sure-sec', time === t && 'secili')} aria-pressed={time === t} aria-label={TIME_LABELS[t]} onClick={() => choose(bot ? { botTime: t } : { friendTime: t })}><b>{big}</b><small>{small}</small></button>;
            })}
          </div>
        </div>
        <div class="ayar" role="group" aria-label="Rengin">
          <span class="ayar-ad">Rengin</span>
          <div class="secenekler">
            {([['w', 'Beyaz'], ['random', 'Kura'], ['b', 'Siyah']] as const).map(([c, name]) => (
              <button key={c} type="button" class={cx('tas', 'secenek', 'k-renk-sec', color === c && 'secili')} aria-pressed={color === c} onClick={() => choose({ color: c })}><i class={`k-top ${c}`} aria-hidden="true" />{name}</button>
            ))}
          </div>
        </div>
        <Button class="k-basla" disabled={busy || (!bot && !online)} onClick={start}>{text}</Button>
      </div>
    </section>
  );
}

// ---- the archive ----

const FILTERS = [['mine', 'Benimkiler'], ['friend', 'Arkadaşlarla'], ['bot', 'Botla'], ['import', 'Yüklenenler'], ['all', 'Herkes']] as const;
type Filter = (typeof FILTERS)[number][0];

function MyGames() {
  const [filter, setFilter] = useState<Filter>('mine');
  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState('');
  const id = me.value!.id;
  const load = (before?: string) => archive.list({
    limit: '12', ...(before ? { before } : {}), ...(filter === 'all' ? {} : { player: id }), ...(filter === 'friend' || filter === 'bot' || filter === 'import' ? { source: filter } : {}),
  });
  useEffect(() => {
    let mine = true;
    setGames(null);
    setError('');
    load().then((p) => { if (mine) { setGames(p.games); setNext(p.next); } }, (e: unknown) => { if (mine) setError(whyNot(e)); });
    return () => { mine = false; };
  }, [filter, id]);
  const more = () => load(next!).then((p) => { setGames([...(games ?? []), ...p.games]); setNext(p.next); }, (e: unknown) => say(whyNot(e)));

  return (
    <section class="kagit k-maclar" aria-labelledby="k-maclar">
      <header>
        <h2 id="k-maclar">Maçlar</h2>
        <div class="k-suz" role="group" aria-label="Hangi maçlar">
          {FILTERS.map(([f, name]) => <button key={f} type="button" class={cx(filter === f && 'secili')} aria-pressed={filter === f} onClick={() => setFilter(f)}>{name}</button>)}
        </div>
      </header>
      {error ? <p>{error} <button type="button" class="metin-dugme" onClick={() => setFilter((f) => f)}>Sonra yeniden aç</button></p>
        : !games ? <p class="k-bekle">Defter açılıyor…</p>
          : !games.length ? <p class="k-bos-defter">{filter === 'friend' ? 'Arkadaşlarınla daha oynamadın. Yukarıdan birini çağır.' : filter === 'bot' ? 'Botlarla daha oynamadın. Yukarıdan bir müdavim seç.' : filter === 'import' ? 'Başka yerde oynadığın bir maçın PGN’ini yandaki kâğıda yapıştır, burada durur.' : 'Biten her maç buraya yazılır ve istediğin zaman incelenir.'}</p>
            : <ol>{games.map((g) => <Row key={g.id} g={g} me={id} />)}</ol>}
      {next && games && <button type="button" class="metin-dugme" onClick={() => void more()}>Daha eskiler</button>}
    </section>
  );
}

const day = (g: GameSummary) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(new Date(g.date && g.source !== 'import' ? (g.date.length > 10 ? g.date : `${g.date}T12:00`) : g.savedAt));
function Row({ g, me: id }: { g: GameSummary; me: string }) {
  const side: Color | null = g.white.id === id ? 'w' : g.black.id === id ? 'b' : g.owner?.id === id ? g.side : null;
  const won = side && g.result !== '*' && g.result !== '1/2-1/2' ? (g.result === '1-0') === (side === 'w') : null;
  const mark = g.result === '*' ? '…' : g.result === '1/2-1/2' ? '½' : side ? (won ? '1' : '0') : g.result.replace('-', '–');
  const word = g.result === '*' ? 'yarım' : g.result === '1/2-1/2' ? 'berabere' : side ? (won ? 'kazandın' : 'kaybettin') : g.result === '1-0' ? 'beyaz kazandı' : 'siyah kazandı';
  const rival = side === 'w' ? g.black : g.white;
  const clock = timeText(g.timeControl);
  const acc = g.accuracy && (side ? [g.accuracy[side]] : [g.accuracy.w, g.accuracy.b]);
  return (
    <li>
      <button type="button" onClick={() => go(paths.review(g.id))}>
        <b class={cx('k-not', won === true && 'iyi', won === false && 'kotu')}>{mark}<span class="gizli-yazi"> {word}</span></b>
        <span class="k-yuzler">{(side ? [rival] : [g.white, g.black]).map((p, i) => <Portrait key={i} {...whoPlayed(p)} color={p.id ? undefined : '#7f705a'} size={34} />)}</span>
        <span class="k-mac-ad">
          <b>{side ? rival.name : `${g.white.name} – ${g.black.name}`}</b>
          <small>{[day(g), g.source === 'import' && !g.timeControl ? null : clock, `${Math.ceil(g.plies / 2)} hamle`].filter(Boolean).join(' · ')}</small>
        </span>
        <span class="k-mac-isabet">{acc ? <><b>{acc.map((a) => Math.round(a)).join(' / ')}</b><small>isabet</small></> : <small>incelenmedi</small>}</span>
        <span class="cagri">{acc ? 'Aç' : 'İncele'}</span>
      </button>
    </li>
  );
}

// ---- who stands where ----

function Standings() {
  const [table, setTable] = useState<ClassicTable | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { archive.table().then(setTable, (e: unknown) => setError(whyNot(e))); }, []);
  const id = me.value!.id;
  const duels = useMemo(() => new Map((table?.duels ?? []).flatMap((d) => {
    if (d.a !== id && d.b !== id) return [];
    const mine = d.a === id;
    return [[mine ? d.b : d.a, { won: mine ? d.aWins : d.bWins, lost: mine ? d.bWins : d.aWins, drawn: d.draws }] as const];
  })), [table, id]);
  const played = table?.players.some((p) => p.games);
  return (
    <section class="kagit k-siralama" aria-labelledby="k-siralama">
      <h2 id="k-siralama">Sıralama</h2>
      {error ? <p>{error}</p> : !table ? <p class="k-bekle">Hesaplanıyor…</p> : (
        <>
          <table>
            <thead><tr><td /><th scope="col">Puan</th><th scope="col">Oyun</th><th scope="col">Seninle</th></tr></thead>
            <tbody>
              {[...table.players].sort((a, b) => Number(!a.games) - Number(!b.games) || b.elo - a.elo).map((p, i) => {
                const d = duels.get(p.id);
                return (
                  <tr key={p.id} class={cx(p.id === id && 'ben-satir', !p.games && 'k-hic')}>
                    <th scope="row"><div><span>{p.games ? i + 1 : ''}</span><Portrait {...whoPlayed(p)} size={28} />{p.name}</div></th><td><b>{p.elo}</b></td><td>{p.games}</td>
                    <td>{p.id === id ? '' : d ? <span title={`${d.won} galibiyet, ${d.lost} mağlubiyet, ${d.drawn} beraberlik`}>{d.won}–{d.lost}{d.drawn ? <small> +{d.drawn}½</small> : null}</span> : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p class="k-dipnot">{played ? 'Yalnız arkadaşlar arası süreli oyunlar sayılır. “Seninle”: önce senin galibiyetlerin.' : 'Herkes 1200’den başlıyor. İlk süreli oyun sıralamayı açar.'}</p>
        </>
      )}
    </section>
  );
}

// ---- PGN, free board, report ----

function Tools() {
  const [text, setText] = useState('');
  const [side, setSide] = useState<Color | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reviewed, setReviewed] = useState<number | null>(null);
  const id = me.value!.id;
  useEffect(() => { archive.list({ player: id, reviewed: '1', limit: String(REPORT_FROM) }).then((p) => setReviewed(p.games.length), () => undefined); }, [id]);
  const parsed = useMemo(() => (text.trim() ? parsePgn(text) : null), [text]);
  const names = parsed?.ok ? [parsed.game.headers.White, parsed.game.headers.Black].map((n) => (n && n !== '?' ? n : null)) : null;

  const send = async (e: Event) => {
    e.preventDefault();
    if (!parsed) { setError('Önce maçın PGN’ini yapıştır.'); return; }
    if (!parsed.ok) { setError(parsed.error); return; }
    setBusy(true);
    try {
      const { id: game } = await archive.add({ source: 'import', pgn: text, ...(side ? { side } : {}) });
      go(paths.review(game));
    } catch (err) { setError(whyNot(err)); setBusy(false); }
  };
  return (
    <>
      <section class="k-rapor-kapisi">
        <button type="button" class="tepsi" onClick={() => go(paths.report)}>
          <span class="tepsi-yazi">
            <b>Senin raporun</b>
            <span>{reviewed === null ? 'Tekrar eden hataların, açılışların, isabetin' : reviewed >= REPORT_FROM ? 'Hangi hataları tekrarladığına bak' : `${REPORT_FROM - reviewed} maç daha incelet, raporun açılsın`}</span>
          </span>
          <span class="cagri">Aç</span>
        </button>
        <button type="button" class="tepsi" onClick={() => go(paths.board)}>
          <span class="tepsi-yazi"><b>Serbest tahta</b><span>Konum kur, motorla birlikte bak</span></span><span class="cagri">Aç</span>
        </button>
      </section>
      <form class="kagit k-pgn" onSubmit={(e) => void send(e)}>
        <h2>Başka yerde mi oynadın?</h2>
        <label for="k-pgn">Maçın PGN’ini yapıştır, burada inceleyelim.</label>
        <textarea id="k-pgn" value={text} spellcheck={false} placeholder={'1. e4 e5 2. Nf3 Nc6 …'} onInput={(e) => { setText(e.currentTarget.value); setError(''); }} />
        {names && (
          <div class="k-hangisi" role="group" aria-label="Sen hangisisin?">
            <span>Sen hangisisin?</span>
            {(['w', 'b'] as const).map((c, i) => <button key={c} type="button" class={cx(side === c && 'secili')} aria-pressed={side === c} onClick={() => setSide(side === c ? null : c)}><i class={`k-top ${c}`} aria-hidden="true" />{names[i] ?? (c === 'w' ? 'Beyaz' : 'Siyah')}</button>)}
          </div>
        )}
        {error && <p class="k-hata" role="alert">{error}</p>}
        <Button type="submit" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Maçı incele'}</Button>
      </form>
    </>
  );
}
