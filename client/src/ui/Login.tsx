import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { LoginResponse } from '@shared';
import { sound } from '../audio';
import { askNames, login, Refused, type Key } from '../net/api';
import { dropInvite, invite, roomCode } from '../net/route';
import { loggedIn, sessionExpired } from '../net/store';
import { Icon } from './art';
import { Button, cx, fit, MuteButton } from './bits';
import { Portrait } from './Portrait';
import { HOW_MANY } from './modes';
import { SlowNote } from './SlowNote';

const why = (e: unknown) => (e instanceof Refused ? e.message : 'Sunucuya ulaşamadık. İnternetini kontrol edip yeniden dene.');

export function Login() {
  const code = useSignal('');
  const names = useSignal<LoginResponse['players'] | null>(null);
  const picked = useSignal<string | null>(null);
  const busy = useSignal(false);
  const error = useSignal('');
  const expired = useSignal(false);
  const field = useRef<HTMLInputElement>(null);
  const rack = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (names.value) rack.current?.querySelector('button')?.focus({ preventScroll: true });
    else if (matchMedia('(pointer: fine)').matches) field.current?.focus();
  }, [names.value]);

  const invited = invite.value;
  const key = (): Key => (invite.value ? { invite: invite.value } : { code: code.value.trim() });
  /** Back to the code screen, with one line on why the link did not do. */
  const tooOld = () => { dropInvite(); expired.value = true; names.value = null; error.value = ''; };

  const enter = async () => {
    busy.value = true;
    error.value = '';
    try {
      names.value = await askNames(key());
    } catch (err) {
      if (err instanceof Refused && err.status === 401) tooOld();
      else error.value = why(err);
    }
    busy.value = false;
  };
  useEffect(() => { if (invited) void enter(); }, [invited]);

  const ask = async (e: Event) => {
    e.preventDefault();
    if (busy.value) return;
    if (!code.value.trim()) { error.value = 'Önce grup kodunu yaz.'; field.current?.focus(); return; }
    busy.value = true;
    error.value = '';
    try {
      names.value = await askNames(key());
      sound.tile();
    } catch (err) {
      error.value = why(err);
      sound.no();
      field.current?.select();
    }
    busy.value = false;
  };

  const sit = async (id: string, taken: boolean) => {
    if (busy.value) return;
    sound.tile();
    error.value = '';
    // A face-down tile turns over on the first tap and asks; the second tap means it.
    if (taken && picked.value !== id) { picked.value = id; return; }
    picked.value = id;
    busy.value = true;
    try {
      const who = await login(key(), id);
      setTimeout(() => loggedIn(who), 260);
    } catch (err) {
      if (invite.value && err instanceof Refused && err.status === 401) tooOld();
      else error.value = why(err);
      picked.value = null;
      busy.value = false;
      sound.no();
    }
  };

  const target = roomCode.value;
  const asking = names.value?.find((p) => p.taken && p.id === picked.value && !busy.value);
  return (
    <main class="giris">
      <div class="kose"><MuteButton /></div>
      <header class="tabela">
        <h1>Magalar Chess</h1>
        <p><span>Aynı masada altı kişi, {HOW_MANY}.</span> <span>Kaybeden çayları öder.</span></p>
      </header>
      <SlowNote />

      {!names.value && invited ? (
        <section class="kapi" aria-live="polite">
          {error.value
            ? <><p class="hata">{error.value}</p><Button onClick={() => void enter()}>Yeniden dene</Button></>
            : <p class="bekleme">Davetin açılıyor…</p>}
        </section>
      ) : !names.value ? (
        <form class="kapi" onSubmit={ask} noValidate>
          {expired.value
            ? <p class="not">Bu davetin süresi dolmuş. Arkadaşından yenisini iste ya da grup kodunu gir.</p>
            : sessionExpired.value && <p class="not">Oturumunun süresi doldu. Kodu yeniden gir, kaldığın yerden devam et.</p>}
          {target && !sessionExpired.value && !expired.value && <p class="not">{target} masasına davetlisin. Önce grup kodunu gir.</p>}
          <label for="kod">Grup kodu</label>
          <div class="kod-satiri">
            <input
              ref={field} id="kod" type="text" value={code.value} onInput={(e) => { code.value = e.currentTarget.value; error.value = ''; }}
              autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck={false} enterkeyhint="go" maxLength={64}
              aria-invalid={!!error.value} aria-describedby="kod-hata"
            />
            <Button type="submit" disabled={busy.value}>{busy.value ? 'Bakılıyor…' : 'İçeri gir'}</Button>
          </div>
          <p id="kod-hata" class="hata" role="alert">{error.value}</p>
        </form>
      ) : (
        <section class="kimsin" aria-labelledby="kimsin">
          <h2 id="kimsin">Hangisi sensin?</h2>
          <div ref={rack} class="istaka isim-istakasi">
            {names.value.map((p, i) => {
              const open = !p.taken || picked.value === p.id;
              return (
                <button
                  key={p.id} type="button" style={{ '--i': i }} disabled={busy.value && picked.value !== p.id}
                  class={cx('tas', 'isim-tasi', 'buyuk', !open && 'kapali', picked.value === p.id && 'secili')}
                  aria-label={p.taken ? `${p.name}, şu an içeride` : p.name} onClick={() => void sit(p.id, p.taken)}
                >
                  <span class={cx('isim', fit(p.name))}>{p.name}</span>
                  <Portrait player={p.id} name={p.name} face={p.face ?? null} size={46} color="var(--yazi)" />
                </button>
              );
            })}
          </div>
          <p class="kimsin-alt" role="status">
            {error.value || (asking
              ? `${asking.name} şu an başka bir cihazda içeride. Sensen taşa bir daha bas.`
              : names.value.some((p) => p.taken) ? 'Ters duran taşlar şu an içeride.' : 'Taşına bas, masaya otur.')}
          </p>
          {!invited && <button type="button" class="metin-dugme" onClick={() => { names.value = null; picked.value = null; error.value = ''; }}>
            <Icon name="geri" /> Kodu değiştir
          </button>}
        </section>
      )}
    </main>
  );
}
