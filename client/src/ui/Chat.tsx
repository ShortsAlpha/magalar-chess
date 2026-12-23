import { signal, useSignal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { sound } from '../audio';
import { Icon } from './art';
import { cx, RoundButton } from './bits';
import { Portrait } from './Portrait';
import { BOTS, MAX_TEXT, mute, muted, QUICK, type Chat, type Said } from './talk';
import './chat.css';

/*
 * One chat for every table. To place it somewhere, for instance in Klasik:
 *
 *   const chat = new Chat();                      // talk.ts; one per table, kept outside the component
 *   on `{ t: 'chat', lines, fresh }`:             // fresh: chat.hear(line) for each new id; otherwise chat.recall(lines),
 *                                                 // or chat.clear() when it is empty (a new game)
 *   <ChatButton chat={chat} />                    // where the other round buttons are; hides itself beside an open slip
 *   <ChatPanel chat people onSend note alert />   // anywhere in the page; `onSend` returns false when it was not sent
 *   <Says said={chat.bubbles.value[playerId]} />  // inside the player's row, which needs `position: relative`
 *
 * - From 1200 px on the panel is a normal block that fills its parent (`.sohbet`): give the parent a height and leave the
 *   room when `slipShown()`. Below that it is fixed to the bottom edge and lifts itself over the keyboard.
 * - `note` is for "Yazdıkların oyun bitene kadar yalnız izleyenlere görünür.", `alert` for "Sıra sende".
 * - Keys typed in the panel do not reach the page. Enter on the page starts writing.
 * - A `line` needs `id`, `name`, `text`, `color`; `mine` for my own; `aside` marks what only some can read ("izleyenlere").
 *   ui/social.ts shows all of it for the arcade.
 */

/** Room for a slip beside the table. Everywhere else the chat comes up from below when it is asked for. */
const roomy = matchMedia('(min-width: 1200px) and (min-height: 541px)');
const slip = signal(roomy.matches);
roomy.addEventListener('change', () => { slip.value = roomy.matches; });
/** Writing starts with a click only where that does not bring up a keyboard. */
const fine = matchMedia('(pointer: fine)');
const FOLDED = 'sohbet-kapali';
const folded = signal((() => { try { return localStorage.getItem(FOLDED) === '1'; } catch { return false; } })());
function fold(on: boolean): void {
  folded.value = on;
  try { localStorage.setItem(FOLDED, on ? '1' : '0'); } catch { /* private mode */ }
}
/** The slip lies beside the table right now: whoever lays out the screen leaves room for it. */
export const slipShown = () => slip.value && !folded.value;

export interface ChatProps {
  chat: Chat;
  /** False: not sent (no connection, too fast); the text then stays in the field. */
  onSend: (text: string, aside: boolean) => boolean;
  /** Everybody at the table who can write, without me. */
  people: { id: string; name: string }[];
  bots?: boolean;
  /** Names the smaller circle, for instance "Takım"; without it there is no switch. */
  aside?: string | false;
  /** One line above the field, for instance who can read this now. */
  note?: string | false;
  /** Something that must not be missed while writing, for instance "Sıra sende". */
  alert?: string | false;
}

/** The button with the counter. Not there where the slip lies open. */
export function ChatButton({ chat }: { chat: Chat }) {
  return slipShown() ? null : <Toggle chat={chat} />;
}
function Toggle({ chat }: { chat: Chat }) {
  const n = chat.unread.value;
  const box = useRef<HTMLSpanElement>(null);
  const toggle = () => {
    if (slip.value || !chat.open.value) chat.summon(box.current?.querySelector('button') ?? null, fine.matches);
    if (slip.value) fold(false); else chat.open.value = !chat.open.value;
  };
  return (
    <span ref={box} class="sohbet-dugme">
      <RoundButton icon="yaz" label={n ? `Sohbet, ${n} yeni` : 'Sohbet'} expanded={!slip.value && chat.open.value} onClick={toggle} />
      {n > 0 && <b aria-hidden="true">{n > 9 ? '9+' : n}</b>}
    </span>
  );
}

export function ChatPanel(props: ChatProps) {
  const { chat } = props;
  const shown = slip.value ? !folded.value : chat.open.value;
  const field = useRef<HTMLInputElement>(null);

  // Enter starts writing, wherever I am, unless something else is waiting for that key.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || e.repeat || (e.target !== document.body && e.target !== document.documentElement)) return;
      e.preventDefault();
      if (field.current) { field.current.focus(); return; }
      chat.summon(null, true);
      if (slip.value) fold(false); else chat.open.value = true;
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [chat]);
  useEffect(() => {
    if (!shown) return;
    chat.watched = true;
    const look = () => { if (!document.hidden) chat.unread.value = 0; };
    look();
    document.addEventListener('visibilitychange', look);
    if (chat.takeFocus()) field.current?.focus();
    return () => { chat.watched = false; document.removeEventListener('visibilitychange', look); };
  }, [shown, chat]);

  if (!shown) return null;
  return <Panel {...props} field={field} />;
}

function Panel({ chat, onSend, people, bots, aside, note, alert, field }: ChatProps & { field: { current: HTMLInputElement | null } }) {
  const text = useSignal('');
  const toAside = useSignal(false);
  const who = useSignal(false);
  const box = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const below = useRef(true);
  const { lines } = chat;
  const small = !slip.value;

  // Follows the newest line, unless somebody is reading further up.
  useLayoutEffect(() => { if (below.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [lines.at(-1)?.n, who.value]);

  // On a phone the keyboard lies over the page. Only the slip moves up; the board stays where it is.
  useEffect(() => {
    const seen = window.visualViewport;
    if (!small || !seen) return;
    const lift = () => {
      const keyboard = Math.max(0, innerHeight - seen.height - seen.offsetTop);
      box.current?.style.setProperty('--klavye', `${Math.round(keyboard)}px`);
      box.current?.style.setProperty('--gorunen', `${Math.round(seen.height)}px`);
    };
    lift();
    seen.addEventListener('resize', lift);
    seen.addEventListener('scroll', lift);
    return () => { seen.removeEventListener('resize', lift); seen.removeEventListener('scroll', lift); };
  }, [small]);

  const close = (away = small) => {
    field.current?.blur();
    if (!away) return;
    if (small) chat.open.value = false; else fold(true);
    // Beside an open slip the button is gone; it comes back with the closing.
    const before = chat.giveBack();
    if (before) setTimeout(() => (before.isConnected ? before : document.querySelector<HTMLElement>('.sohbet-dugme button'))?.focus());
  };
  const send = (what: string) => {
    const clean = what.trim().slice(0, MAX_TEXT);
    if (!clean || !onSend(clean, !!aside && toAside.value)) return false;
    below.current = true;
    return true;
  };
  return (
    <aside
      ref={box} class={cx('kagit', 'sohbet', small && 'alttan')} aria-label="Sohbet"
      // Nothing typed here is a key of the game.
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); }}
    >
      <header>
        <h2>Sohbet</h2>
        <button type="button" class="metin-dugme" aria-expanded={who.value} onClick={() => { who.value = !who.value; }}>{who.value ? 'Yazılanlar' : 'Kimler'}</button>
        <button type="button" class="sohbet-kapat" aria-label="Sohbeti kapat" onClick={() => close(true)}><Icon name="kapat" /></button>
      </header>
      {alert && <p class="sohbet-sira" role="status">{alert}</p>}
      {who.value ? (
        <ul class="sohbet-kimler">
          {[...people, ...(bots ? [{ id: BOTS, name: 'Botlar' }] : [])].map((p) => {
            const off = muted.value.includes(p.id);
            return (
              <li key={p.id}><span class={cx(off && 'susuyor')}>{p.name}</span>
                <button type="button" class="metin-dugme" aria-pressed={off} onClick={() => { sound.tile(); mute(p.id, !off); }}>{off ? 'Sesini aç' : 'Sustur'}</button></li>
            );
          })}
          {!people.length && !bots && <li>Masada başka kimse yok.</li>}
        </ul>
      ) : (
        <ol ref={list} class="sohbet-satirlar" aria-label="Yazılanlar" tabIndex={0} onScroll={(e) => { const l = e.currentTarget; below.current = l.scrollHeight - l.scrollTop - l.clientHeight < 24; }}>
          {!lines.length && <li class="sohbet-bos">Henüz kimse bir şey demedi.</li>}
          {lines.map((l) => <li key={l.n} class={cx(l.bot && 'bot')}><Face of={l} size={22} /><b style={{ color: l.color }}>{l.mine ? 'Sen' : l.name}{l.aside && <small> {l.aside}</small>}</b> {l.text}</li>)}
        </ol>
      )}
      <div class="sohbet-hazir" role="group" aria-label="Hazır sözler">
        {QUICK.map((q) => <button key={q} type="button" onClick={() => { if (send(q)) sound.tile(); }}>{q}</button>)}
      </div>
      {note && <p class="sohbet-not">{note}</p>}
      <form onSubmit={(e) => { e.preventDefault(); if (send(text.value)) text.value = ''; }}>
        {aside && (
          <button type="button" class={cx('sohbet-kime', toAside.value && 'dar')} aria-pressed={toAside.value} aria-label={`Yazdığımı ${toAside.value ? aside : 'herkes'} görür, değiştir`} onClick={() => { toAside.value = !toAside.value; field.current?.focus(); }}>
            {toAside.value ? aside : 'Herkes'}
          </button>
        )}
        <input
          ref={field} type="text" value={text.value} maxLength={MAX_TEXT} enterkeyhint="send" autocomplete="off" aria-label="Mesajın"
          placeholder={small ? 'Bir şey yaz' : 'Yazmak için Enter'} onInput={(e) => { text.value = e.currentTarget.value; }}
        />
        <button type="submit" class="sohbet-gonder" disabled={!text.value.trim()}>Gönder</button>
      </form>
    </aside>
  );
}

/** Who said it. A bot that did not say which one it is has none. */
function Face({ of, size }: { of: Said; size: number }) {
  if (of.cast) return <Portrait cast={of.cast} size={size} />;
  return of.bot ? null : <Portrait player={of.id} name={of.name} size={size} color={of.color} />;
}

/** The last words of somebody, at their name. */
export function Says({ said, class: cls }: { said: Said | undefined; class?: string }) {
  if (!said) return null;
  return <span key={said.n} class={cx('kagit', 'soyledi', cls)} role="status" style={{ '--renk': said.color }}><Face of={said} size={36} /><span>{said.text}</span></span>;
}
