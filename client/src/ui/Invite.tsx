import { useSignal } from '@preact/signals';
import { MODES } from '@shared';
import { TIME_LABELS } from '@shared/classic/net';
import { accepted } from '../classic/play/quiet';
import { call, clearNews, news } from '../net/arrivals';
import { go, inviteUrl } from '../net/route';
import { asked, callFriend, inviteToken, lobby, lobbyLink, me, room, say } from '../net/store';
import { Icon } from './art';
import { Button, cx, fit } from './bits';
import { andList } from './ek';
import { modeName } from './modes';
import { Portrait } from './Portrait';

/** Shares this page with the invite in it: whoever opens the link only picks their name. */
export function InviteButton() {
  const done = useSignal(false);
  const share = async () => {
    const r = room.value;
    const name = me.value?.name ?? '';
    const text = r ? `${name} masada, ${MODES[r.config.mode].name} oynuyoruz. Gel:` : `${name} seni satranca çağırıyor. Gel:`;
    const url = inviteUrl(r?.code ?? null, inviteToken.value);
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        return await navigator.share({ text, url });
      } catch (e) {
        // Closing the share sheet is an answer, not a failure.
        if ((e as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      done.value = true;
      setTimeout(() => { done.value = false; }, 2600);
    } catch {
      say('Davet kopyalanamadı. Adres çubuğundaki linki gönder, grup koduyla girsinler.');
    }
  };
  return (
    <Button kind="ikincil" class="cagir" onClick={() => void share()}>
      <Icon name={done.value ? 'tamam' : 'link'} /><span aria-live="polite">{done.value ? 'Davet kopyalandı' : 'Arkadaşlarını çağır'}</span>
    </Button>
  );
}

/** Friends who are on the site but not at this table. A tap calls them over. */
export function CallOver() {
  const data = lobby.value;
  const here = room.value!;
  if (!data || lobbyLink.state.value !== 'open') return null;
  const around = data.players.filter((p) => p.online && p.id !== me.value?.id && p.room !== here.code);
  if (!around.length) return null;
  return (
    <section class="cagri-yeri" aria-labelledby="cagri-yeri">
      <h2 id="cagri-yeri">Masaya çağır</h2>
      <ul>
        {around.map((p) => {
          const busy = data.rooms.some((r) => r.code === p.room && r.status !== 'waiting');
          const sent = asked.value.includes(p.id);
          return (
            <li key={p.id}>
              <button type="button" class={cx('tas', 'isim-tasi')} disabled={busy || sent} onClick={() => callFriend(p.id)}>
                <Portrait player={p.id} name={p.name} size={34} />
                <span class={cx('isim', fit(p.name))} title={p.name}>{p.name}</span>
                <small>{busy ? 'oyunda' : sent ? 'çağrıldı' : 'çağır'}</small>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A slip of paper at the top: a friend calls, opened a table or came in. A call goes before the rest. */
export function Visitors() {
  const c = call.value;
  const n = news.value;
  const join = (path: string) => { clearNews(); accepted.value = path; go(path); };
  return (
    <div class="haberci" role="status" aria-live="polite">
      {c ? (
        <div key={`c${c.from.id}${c.path}`} class="kagit haberci-kagit">
          <p><b>{c.from.name}</b> seni masaya çağırıyor: {c.mode ? modeName(c.mode) : `Klasik, ${TIME_LABELS[c.time!]}`}</p>
          <Button onClick={() => join(c.path)}>Katıl</Button>
          <Button kind="sade" onClick={() => { call.value = null; }}>Şimdi olmaz</Button>
        </div>
      ) : n?.kind === 'table' ? (
        <div key={n.code} class="kagit haberci-kagit">
          <p><b>{n.host}</b> masa kurdu: {modeName(n.mode)}</p>
          <Button onClick={() => join(`/masa/${n.code}`)}>Katıl</Button>
        </div>
      ) : n?.kind === 'classic' ? (
        <div key={n.code} class="kagit haberci-kagit">
          <p><b>{n.host}</b> satranca rakip arıyor: {TIME_LABELS[n.time]}</p>
          <Button onClick={() => join(`/klasik/oyun/${n.code}`)}>Katıl</Button>
        </div>
      ) : n && <div key="geldi" class="kagit haberci-kagit"><p><b>{andList(n.names)}</b> geldi</p></div>}
    </div>
  );
}
