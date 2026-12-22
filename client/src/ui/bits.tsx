import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { ButtonHTMLAttributes, ComponentChildren, RefObject } from 'preact';
import { serverNow, tick } from '../net/clock';
import { notice } from '../net/store';
import { sound, toggleMute, muted } from '../audio';
import { Icon, Symbol, type IconName } from './art';

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/** Names go up to 24 characters; the font steps down before anything is cut. */
export function fit(name: string): string {
  const n = [...name].length;
  return n > 15 ? 'cok-uzun' : n > 11 ? 'uzun' : n > 8 ? 'orta' : '';
}

/** A name on an ivory tile, with the seat's symbol when it has one. */
export function NameTile({ name, seat, children, class: cls }: {
  name: string; seat?: number | null; children?: ComponentChildren; class?: string;
}) {
  return (
    <span class={cx('tas', 'isim-tasi', cls)} style={seat == null ? undefined : { '--yazi': `var(--yazi-${seat})` }}>
      {seat != null && <Symbol seat={seat} />}
      <span class={cx('isim', fit(name))} title={name}>{name}</span>
      {children}
    </span>
  );
}

const RIM = 'M9 4C10 13 14.5 17 14 23 13.6 29 9.5 31 10 38 10.4 44 13 47 15 48H25C27 47 29.6 44 30 38 30.5 31 26.4 29 26 23 25.5 17 30 13 31 4Z'.replace(/(\.\d)00/g, '$1');

/**
 * The tea glass is the clock: full at the start of a turn, empty when it is over.
 * A spoon laid across the rim means "no more tea": that player is out.
 */
export function TeaGlass({ deadline, total, out, idle }: {
  deadline?: number | null; total?: number; out?: boolean; idle?: 'full' | 'empty';
}) {
  const flow = useMemo(() => {
    if (!deadline || !total) return undefined;
    const left = Math.max(0, deadline - serverNow());
    return { '--sure': `${total}ms`, '--gecen': `${Math.round(left - total)}ms` };
  }, [deadline, total]);
  const id = useMemo(() => `c${Math.random().toString(36).slice(2, 8)}`, []);
  return (
    <svg class={cx('bardak', out && 'bitti')} viewBox="0 0 40 56" aria-hidden="true">
      <ellipse cx="20" cy="50.5" rx="18" ry="4.2" class="tabak-golge" />
      <ellipse cx="20" cy="49.5" rx="17" ry="3.8" class="tabak" />
      <ellipse cx="20" cy="49" rx="11" ry="2.2" class="tabak-ic" />
      <clipPath id={id}><path d={RIM} transform="translate(1.1 1) scale(.945 .965)" /></clipPath>
      <path d={RIM} class="cam" />
      <g clip-path={`url(#${id})`}>
        <g key={deadline ?? 'dur'} class={cx('dem', flow ? 'akar' : out || idle === 'empty' ? 'bos' : 'dolu')} style={flow}>
          <rect x="6" y="9" width="28" height="44" class="dem-govde" />
          <ellipse cx="20" cy="9" rx="12" ry="1.6" class="dem-ust" />
        </g>
      </g>
      <path d={RIM} class="cam-kenar" />
      <path d="M13 7c.8 6 4 9.5 4 15.5S13.2 31 13.2 38" class="cam-isik" />
      {out && <path d="M4 5.5 30 2.8" class="kasik" />}
      {out && <ellipse cx="33" cy="2.6" rx="4" ry="1.8" class="kasik-uc" />}
    </svg>
  );
}

/** Whole seconds until a server time; null when there is no deadline. */
export function secondsLeft(until: number | null | undefined): number | null {
  void tick.value;
  return until ? Math.max(0, Math.ceil((until - serverNow()) / 1000)) : null;
}
export const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export function RoundButton({ icon, label, pressed, onClick, buttonRef, expanded }: {
  icon: IconName; label: string; pressed?: boolean; expanded?: boolean; onClick: () => void; buttonRef?: RefObject<HTMLButtonElement>;
}) {
  return (
    <button ref={buttonRef} type="button" class="yuvarlak" aria-label={label} title={label} aria-pressed={pressed} aria-expanded={expanded} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

export function MuteButton() {
  return <RoundButton icon={muted.value ? 'sessiz' : 'ses'} label={muted.value ? 'Sesi aç' : 'Sesi kapat'} onClick={toggleMute} />;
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
