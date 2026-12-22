import { useState } from 'preact/hooks';
import { asked, callFriend, inviteToken, lobby, lobbyLink, me, say } from '../../net/store';
import { Icon } from '../../ui/art';
import { Button, cx, fit } from '../../ui/bits';

/** Sends an address with the invite in it, so whoever opens it only has to pick their name. */
export function ShareLink({ path, text, children, kind = 'ikincil', plain }: { path: string; text: string; children: string; kind?: 'ana' | 'ikincil'; /** Only for those already inside, e.g. with a move after the `#`. */ plain?: boolean }) {
  const [done, setDone] = useState(false);
  const share = async () => {
    const url = `${location.origin}${path}${plain ? '' : `#davet=${inviteToken.value}`}`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(plain ? url : `${text} ${url}`);
      setDone(true);
      setTimeout(() => setDone(false), 2600);
    } catch { say('Link kopyalanamadı. Adres çubuğundaki adresi gönder.'); }
  };
  return <Button kind={kind} onClick={() => void share()}><Icon name={done ? 'tamam' : 'link'} /><span aria-live="polite">{done ? 'Kopyalandı' : children}</span></Button>;
}

/** Friends on the site, one tap to call them to this page. */
export function CallFriends({ here, only }: { here: readonly string[]; /** The seat is kept for this one. */ only?: string | undefined }) {
  const data = lobby.value;
  if (!data || lobbyLink.state.value !== 'open') return null;
  const around = data.players.filter((p) => p.online && p.id !== me.value?.id && !here.includes(p.id) && (!only || p.id === only));
  if (!around.length && only) return <p class="k-kimse">Şu an sitede değil. Linki gönder, açınca doğrudan bu oyuna gelir.</p>;
  if (!around.length) return <p class="k-kimse">Şu an sitede başka kimse yok. Linki gönder, açan doğrudan bu oyuna gelir.</p>;
  return (
    <ul class="k-cagir">
      {around.map((p) => {
        const sent = asked.value.includes(p.id);
        return (
          <li key={p.id}>
            <button type="button" class="tas isim-tasi" disabled={sent} onClick={() => callFriend(p.id)}>
              <span class={cx('isim', fit(p.name))} title={p.name}>{p.name}</span><small>{sent ? 'çağrıldı' : 'çağır'}</small>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
