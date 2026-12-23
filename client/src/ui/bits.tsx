import { useEffect, useRef } from 'preact/hooks';
import type { ButtonHTMLAttributes, ComponentChildren, RefObject } from 'preact';
import { serverNow, tick } from '../net/clock';
import { notice } from '../net/store';
import type { CastId } from '@shared';
import { sound, toggleMute, muted } from '../audio';
import { toggleVoices, voicesOff } from '../audio/voices';
import { Icon, Symbol, type IconName } from './art';
import { Portrait } from './Portrait';

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/** Names go up to 24 characters; the font steps down before anything is cut. */
export function fit(name: string): string {
  const n = [...name].length;
  return n > 15 ? 'cok-uzun' : n > 11 ? 'uzun' : n > 8 ? 'orta' : '';
}

/** The picture of whoever sits on a chair: a bot, a person, or nobody anyone knows by face. */
export function SeatFace({ cast, player, name, seat, size, lost }: {
  cast: CastId | undefined; player: string | null; name: string; seat: number; size: number; lost?: boolean;
}) {
  const ring = `var(--koltuk-${seat})`;
  if (cast) return <Portrait cast={cast} size={size} ring={ring} lost={lost ?? false} />;
  return player ? <Portrait player={player} name={name} size={size} ring={ring} color={`var(--yazi-${seat})`} /> : null;
}

/** A name on an ivory tile, with the seat's symbol when it has one. `face` goes before the name. */
export function NameTile({ name, seat, face, children, class: cls }: {
  name: string; seat?: number | null; face?: ComponentChildren; children?: ComponentChildren; class?: string;
}) {
  return (
    <span class={cx('tas', 'isim-tasi', cls)} style={seat == null ? undefined : { '--yazi': `var(--yazi-${seat})` }}>
      {face}
      {seat != null && <Symbol seat={seat} />}
      <span class={cx('isim', fit(name))} title={name}>{name}</span>
      {children}
    </span>
  );
}

/** Whole seconds until a server time; null when there is no deadline. */
export function secondsLeft(until: number | null | undefined): number | null {
  void tick.value;
  return until ? Math.max(0, Math.ceil((until - serverNow()) / 1000)) : null;
}
export const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function RoundButton({ icon, label, pressed, onClick, buttonRef, expanded, disabled }: {
  icon: IconName; label: string; pressed?: boolean; expanded?: boolean; disabled?: boolean; onClick: () => void; buttonRef?: RefObject<HTMLButtonElement>;
}) {
  return (
    <button ref={buttonRef} type="button" class="yuvarlak" aria-label={label} title={label} aria-pressed={pressed} aria-expanded={expanded} disabled={disabled} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

export function MuteButton() {
  return <RoundButton icon={muted.value ? 'sessiz' : 'ses'} label={muted.value ? 'Sesi aç' : 'Sesi kapat'} onClick={toggleMute} />;
}

/** "Bot sesleri": belongs beside the sound button wherever bots talk. Without any sound there is nothing left to switch. */
export function VoiceButton() {
  const off = voicesOff.value;
  return <RoundButton icon={off || muted.value ? 'suskun' : 'sesli'} label={muted.value ? 'Bot sesleri, ses kapalı' : off ? 'Bot seslerini aç' : 'Bot seslerini kapat'} disabled={muted.value} onClick={toggleVoices} />;
}

export function Button({ kind = 'ana', children, onClick, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  kind?: 'ana' | 'ikincil' | 'sade'; onClick?: () => void; children?: ComponentChildren;
}) {
  return (
    <button type="button" {...rest} class={cx('dugme', kind, rest.class as string | undefined)} onClick={() => { sound.tile(); onClick?.(); }}>
      {children}
    </button>
  );
}

/** A native modal: focus trap, Escape and the inert background come with it. */
export function Dialog({ open, onClose, label, children }: {
  open: boolean; onClose: () => void; label: string; children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog ref={ref} class="kagit pusula" aria-label={label} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div class="pusula-ic">{open && children}</div>
    </dialog>
  );
}

/** One line at a time, on a slip of paper; gone after a few seconds. */
export function Notice() {
  const now = notice.value;
  useEffect(() => {
    if (!now) return;
    const timer = setTimeout(() => { if (notice.value === now) notice.value = null; }, 3600);
    return () => clearTimeout(timer);
  }, [now]);
  return (
    <div class="bildirim-yeri" role="status" aria-live="polite">
      {now && <p key={now.n} class="kagit bildirim">{now.text}</p>}
    </div>
  );
}

/** A full stop: what happened, and the one thing to do about it. */
export function Stop({ icon, title, text, children }: { icon: IconName; title: string; text: string; children?: ComponentChildren }) {
  return (
    <main class="durak">
      <section class="kagit durak-kagit" role="alert">
        <span class="durak-ikon"><Icon name={icon} /></span>
        <h1>{title}</h1>
        <p>{text}</p>
        <div class="dugmeler">{children}</div>
      </section>
    </main>
  );
}
