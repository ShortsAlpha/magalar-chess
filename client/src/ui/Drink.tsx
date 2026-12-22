import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { DrinkKind } from '@shared';
import { sound } from '../audio';
import { serverNow } from '../net/clock';
import { cx } from './bits';

/**
 * Tea or Turkish coffee, and at the same time a clock. Knows nothing about a game: the caller says how full it is,
 * either with `deadline` and `total` (it then runs down by itself) or with `level` from 0 to 1.
 */
export interface DrinkLook {
  kind: DrinkKind;
  deadline?: number | null;
  total?: number;
  level?: number;
  /** Without a clock. */
  idle?: 'full' | 'empty';
  /** That player is out: the spoon lies across the glass, the saucer on top of the cup. */
  out?: boolean;
  /** Upside down on the saucer, for the fortune. */
  turned?: boolean;
  /** Goes up by one with every sip; each step plays it once. */
  sips?: number;
}

export const DRINK_NAMES: Record<DrinkKind, string> = { cay: 'Çay', kahve: 'Türk kahvesi' };

const GLASS = 'M9 4C10 13 14.5 17 14 23 13.6 29 9.5 31 10 38 10.4 44 13 47 15 48H25C27 47 29.6 44 30 38 30.5 31 26.4 29 26 23 25.5 17 30 13 31 4Z';
const CUP = 'M4.5 19.5C4.5 32 8 41 13.5 47H26.5C32 41 35.5 32 35.5 19.5Z';
const CUP_INSIDE = 'M7.4 21C7.6 30 10 36.4 13.6 41H26.4C30 36.4 32.4 30 32.6 21Z';

/** Lifted, tilted, held for a moment and set down. `sound.sip` keeps to the same times. */
const SIP_MS = 1400;
const SIP: Keyframe[] = [
  { transform: 'none', easing: 'cubic-bezier(.3,0,.3,1)' },
  { transform: 'translateY(-9px)', offset: 0.24, easing: 'ease-in-out' },
  { transform: 'translateY(-10px) rotate(-19deg)', offset: 0.42 },
  { transform: 'translateY(-10px) rotate(-21deg)', offset: 0.6, easing: 'ease-in-out' },
  { transform: 'translateY(-7px)', offset: 0.78, easing: 'cubic-bezier(.5,0,.8,.6)' },
  { transform: 'none' },
];

export function Drink({ kind, deadline, total, level, idle, out, turned, sips = 0 }: DrinkLook) {
  const vessel = useRef<SVGGElement>(null);
  const had = useRef(sips);
  useEffect(() => {
    if (sips === had.current) return;
    had.current = sips;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) vessel.current?.animate(SIP, SIP_MS);
  }, [sips]);

  const flow = useMemo(() => {
    if (!deadline || !total) return undefined;
    const left = Math.max(0, deadline - serverNow());
    return { '--sure': `${total}ms`, '--gecen': `${Math.round(left - total)}ms` };
  }, [deadline, total, kind]);
  const id = useMemo(() => `c${Math.random().toString(36).slice(2, 8)}`, []);
  const coffee = kind === 'kahve';
  const state = level !== undefined ? 'seviye' : flow ? 'akar' : out || idle === 'empty' ? 'bos' : 'dolu';
  const style = level !== undefined ? { '--bos': String(1 - Math.min(1, Math.max(0, level))) } : flow;
  return (
    <svg class={cx('bardak', coffee && 'fincan', turned && 'ters', out && 'bitti')} viewBox="0 0 40 56" aria-hidden="true">
      <ellipse cx="20" cy="50.5" rx="18" ry="4.2" class="tabak-golge" />
      <ellipse cx="20" cy="49.5" rx="17" ry="3.8" class="tabak" />
      <ellipse cx="20" cy="49" rx="11" ry="2.2" class="tabak-ic" />
      <g ref={vessel} class="kap">
        <clipPath id={id}>{coffee ? <path d={CUP_INSIDE} /> : <path d={GLASS} transform="translate(1.1 1) scale(.945 .965)" />}</clipPath>
        {coffee && <path d="M34.6 23.5c5.6-.6 5.4 11-3.4 11.2" class="kulp" />}
        <path d={coffee ? CUP : GLASS} class={coffee ? 'porselen' : 'cam'} />
        {!turned && (
          <g clip-path={`url(#${id})`}>
            {coffee && <rect x="6" y="20" width="28" height="22" class="fincan-ic" />}
            {coffee && <path d="M7 38c4-1.6 7 .6 11-.6s9-.8 15 .4v6H7Z" class="telve" />}
            <g key={`${kind}${deadline ?? 'dur'}`} class={cx('dem', state)} style={style}>
              {coffee
                ? <><rect x="6" y="23" width="28" height="22" class="kahve-govde" /><ellipse cx="20" cy="23" rx="14" ry="2" class="kopuk-ust" /></>
                : <><rect x="6" y="9" width="28" height="44" class="dem-govde" /><ellipse cx="20" cy="9" rx="12" ry="1.6" class="dem-ust" /></>}
            </g>
          </g>
        )}
        {coffee
          ? <><path d="M12.8 44.6h14.4" class="desen" />{turned && <path d="M8.6 28h22.8M11.4 34h17.2" class="desen" />}<path d="M5.2 20.2h29.6" class="agiz" /></>
          : <><path d={GLASS} class="cam-kenar" /><path d="M13 7c.8 6 4 9.5 4 15.5S13.2 31 13.2 38" class="cam-isik" /></>}
        {out && !turned && (coffee
          ? <><ellipse cx="20" cy="18.6" rx="17" ry="3.4" class="tabak" /><ellipse cx="20" cy="17.6" rx="8" ry="1.4" class="tabak-ic" /></>
          : <><path d="M4 5.5 30 2.8" class="kasik" /><ellipse cx="33" cy="2.6" rx="4" ry="1.8" class="kasik-uc" /></>)}
      </g>
    </svg>
  );
}

/** Two tiles, one of them chosen. */
export function DrinkChoice({ value, onPick }: { value: DrinkKind; onPick: (kind: DrinkKind) => void }) {
  return (
    <>
      {(['cay', 'kahve'] as const).map((kind) => (
        <button key={kind} type="button" class={cx('tas', 'icecek', kind === value && 'secili')} aria-pressed={kind === value} onClick={() => { sound.tile(); onPick(kind); }}>
          <Drink kind={kind} /><span>{DRINK_NAMES[kind]}</span>
        </button>
      ))}
    </>
  );
}

const HOLD_MS = 450;

/** My own drink: a tap takes a sip, holding it (or a right click) offers the other one. */
export function MyDrink({ onSip, onPick, children, ...look }: DrinkLook & {
  onSip: () => void;
  onPick: (kind: DrinkKind) => void;
  /** For instance the seconds left, printed over the drink. */
  children?: ComponentChildren;
}) {
  const open = useSignal(false);
  const box = useRef<HTMLDivElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const release = () => clearTimeout(hold.current);
  const offer = () => { release(); held.current = true; open.value = true; };
  useEffect(() => release, []);
  useEffect(() => {
    if (!open.value) return;
    // Only listens: the same tap still reaches the board.
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) open.value = false; };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = false; };
    document.addEventListener('pointerdown', away, true);
    addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); };
  }, [open.value]);
  return (
    <div ref={box} class="icecegim">
      <button
        type="button" class="yudumla" aria-label={`${DRINK_NAMES[look.kind]}, bir yudum al`} title="Dokun, bir yudum al. Değiştirmek için basılı tut."
        onPointerDown={(e) => { held.current = false; release(); if (e.button === 0) hold.current = setTimeout(offer, HOLD_MS); }}
        onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
        onContextMenu={(e) => { e.preventDefault(); offer(); }}
        onClick={(e) => {
          // The click that ends a long press; one from the keyboard has no pointer before it.
          if (held.current && e.detail > 0) { held.current = false; return; }
          open.value = false;
          onSip();
        }}
      >
        <Drink {...look} />
        {children}
      </button>
      {open.value && (
        <div class="icecek-menu istaka" role="group" aria-label="İçeceğin">
          <DrinkChoice value={look.kind} onPick={(kind) => { open.value = false; onPick(kind); }} />
        </div>
      )}
    </div>
  );
}
