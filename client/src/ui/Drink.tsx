import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import type { DrinkKind } from '@shared';
import { sound } from '../audio';
import { serverNow, tick } from '../net/clock';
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

/** Everything on the menu. */
export const DRINKS: readonly DrinkKind[] = [
  'cay', 'kahve', 'oralet', 'kivi', 'muz',
  'salep', 'ayran', 'gazoz', 'limonata', 'su',
];
export const DRINK_NAMES: Record<DrinkKind, string> = {
  cay: 'Çay', kahve: 'Türk kahvesi', oralet: 'Oralet', kivi: 'Kivi', muz: 'Muz', salep: 'Salep', ayran: 'Ayran', gazoz: 'Gazoz', limonata: 'Limonata', su: 'Su',
};

const SLIM = 'M9 4C10 13 14.5 17 14 23 13.6 29 9.5 31 10 38 10.4 44 13 47 15 48H25C27 47 29.6 44 30 38 30.5 31 26.4 29 26 23 25.5 17 30 13 31 4Z';
const CUP = 'M4.5 19.5C4.5 32 8 41 13.5 47H26.5C32 41 35.5 32 35.5 19.5Z';
const CUP_INSIDE = 'M7.4 21C7.6 30 10 36.4 13.6 41H26.4C30 36.4 32.4 30 32.6 21Z';
const TUMBLER = 'M8.5 9H31.5L29 45.6C28.9 47.2 28 48 26.6 48H13.4C12 48 11.1 47.2 11 45.6Z';
const LOW = 'M9 17H31L29.2 45.6C29.1 47.2 28.2 48 26.8 48H13.2C11.8 48 10.9 47.2 10.8 45.6Z';
const MUG = 'M7 14H29V44C29 46.6 27.6 48 25 48H11C8.4 48 7 46.6 7 44Z';
const BOTTLE = 'M15.5 3H24.5V12C24.5 17 30 19.5 30 27V44C30 46.6 28.6 48 26 48H14C11.4 48 10 46.6 10 44V27C10 19.5 15.5 17 15.5 12Z';

interface Vessel {
  shape: string; inside?: string;
  /** Where the drink stands when full, and how far it sinks. */
  top: number; way: number;
  body: string; surface: string; foam?: number;
  /** Behind and in front of the glass, for instance a handle, a straw, a slice of lemon. */
  behind?: ComponentChildren; front?: ComponentChildren;
  /** Floats in the drink and sinks with it. */
  inIt?: ComponentChildren;
  /** Not see-through, with a gold rim, like the coffee cup. */
  china?: boolean;
}
const bubbles = [[14, 24, 1.3], [24, 21, 1], [19, 31, 1.6], [26, 35, 1.2], [15, 38, 1], [22, 27, 0.9], [18, 43, 1.2]] as const;
const STEAM = <path d="M17 1.5c-2-2 2-3 0-5M23 1.5c-2-2 2-3 0-5" class="buhar" />;
const VESSELS: Record<DrinkKind, Vessel> = {
  cay: { shape: SLIM, top: 9, way: 39, body: '#b3401c', surface: '#e07a3c' },
  kahve: { shape: CUP, inside: CUP_INSIDE, top: 23, way: 16, body: '#3d1f10', surface: '#b27a45', china: true, behind: <path d="M34.6 23.5c5.6-.6 5.4 11-3.4 11.2" class="kulp" /> },
  oralet: { shape: SLIM, top: 9, way: 39, body: '#f07d12', surface: '#ffb347', front: STEAM },
  kivi: { shape: SLIM, top: 9, way: 39, body: '#7fb526', surface: '#c3e46b', front: STEAM },
  muz: { shape: SLIM, top: 9, way: 39, body: '#f1d468', surface: '#fcf0ad', foam: 2.2, front: STEAM },
  salep: {
    shape: MUG, top: 18, way: 30, body: '#f4e6c8', surface: '#fff7e2', foam: 2.4, behind: <path d="M28.5 20c9-1.5 9 17 0 16" class="kulp cam-kulp" />,
    inIt: <path d="M11 18.5h1.5m3-1.2h1m3 1.8h1.5m2-1.7h1.2m-9 2.4h1" stroke="#9a5322" stroke-width="1.5" stroke-linecap="round" />,
  },
  ayran: { shape: TUMBLER, top: 15, way: 33, body: '#f6f3e8', surface: '#ffffff', foam: 3.6, inIt: <><circle cx="14" cy="13" r="2.2" fill="#fff" /><circle cx="20" cy="12" r="2.8" fill="#fff" /><circle cx="26" cy="13.2" r="2" fill="#fff" /></> },
  gazoz: {
    shape: BOTTLE, top: 14, way: 34, body: '#cfe6b0', surface: '#eaf7d2', behind: <path d="M21 10 26-6" stroke="#d62839" stroke-width="2.2" stroke-linecap="round" />,
    inIt: <>{bubbles.map(([x, y, r]) => <circle key={y} cx={x} cy={y} r={r} fill="#fff" opacity=".85" />)}</>, front: <path d="M10.5 31h19v7h-19Z" fill="#fffaf0" stroke="#d62839" stroke-width="1" />,
  },
  limonata: {
    shape: TUMBLER, top: 14, way: 34, body: '#f8d84a', surface: '#fdeb8f', behind: <path d="M17 12 12-4" stroke="#0f8a6a" stroke-width="2.2" stroke-linecap="round" />,
    front: <><circle cx="30.5" cy="9" r="6" fill="#ffe25a" stroke="#d9a400" stroke-width="1.2" /><path d="M30.5 4.5v9M26 9h9M27.3 5.8l6.4 6.4M33.7 5.8l-6.4 6.4" stroke="#fff6c4" stroke-width="1" /></>,
  },
  su: { shape: LOW, top: 21, way: 27, body: '#8fd0ea', surface: '#c9ecf8' },
};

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

  // Four small steps a second, about half a pixel each. An animation would have the page painted at every refresh.
  if (deadline && total) {
    void tick.value;
    level ??= (deadline - serverNow()) / total;
  }
  const id = useMemo(() => `c${Math.random().toString(36).slice(2, 8)}`, []);
  const v = VESSELS[kind] ?? VESSELS.cay;
  const { china } = v;
  const state = level !== undefined ? 'seviye' : out || idle === 'empty' ? 'bos' : 'dolu';
  const style = { '--yol': `${v.way}px`, ...(level === undefined ? {} : { '--bos': (1 - Math.min(1, Math.max(0, level))).toFixed(3) }) };
  return (
    <svg class={cx('bardak', china && 'fincan', turned && 'ters', out && 'bitti')} viewBox="0 0 40 56" aria-hidden="true">
      <ellipse cx="20" cy="50.5" rx="18" ry="4.2" class="tabak-golge" />
      <ellipse cx="20" cy="49.5" rx="17" ry="3.8" class="tabak" />
      <ellipse cx="20" cy="49" rx="11" ry="2.2" class="tabak-ic" />
      <g ref={vessel} class="kap">
        <clipPath id={id}>{v.inside ? <path d={v.inside} /> : <path d={v.shape} transform="translate(1.1 1) scale(.945 .965)" />}</clipPath>
        {v.behind}
        <path d={v.shape} class={china ? 'porselen' : 'cam'} />
        {!turned && (
          <g clip-path={`url(#${id})`}>
            {china && <rect x="6" y="20" width="28" height="22" class="fincan-ic" />}
            {china && <path d="M7 38c4-1.6 7 .6 11-.6s9-.8 15 .4v6H7Z" class="telve" />}
            <g class={cx('dem', state)} style={style}>
              <rect x="4" y={v.top} width="32" height={50 - v.top} fill={v.body} />
              <ellipse cx="20" cy={v.top} rx="16" ry={v.foam ?? 1.7} fill={v.surface} />
              {v.inIt}
            </g>
          </g>
        )}
        {china
          ? <><path d="M12.8 44.6h14.4" class="desen" />{turned && <path d="M8.6 28h22.8M11.4 34h17.2" class="desen" />}<path d="M5.2 20.2h29.6" class="agiz" /></>
          : <><path d={v.shape} class="cam-kenar" />{v.shape === SLIM ? <path d="M13 7c.8 6 4 9.5 4 15.5S13.2 31 13.2 38" class="cam-isik" /> : <path d="M13.5 23v17" class="cam-isik" />}</>}
        {v.front}
        {out && !turned && (kind === 'cay'
          ? <><path d="M4 5.5 30 2.8" class="kasik" /><ellipse cx="33" cy="2.6" rx="4" ry="1.8" class="kasik-uc" /></>
          : <><ellipse cx="20" cy={v.top - 4.4} rx="17" ry="3.4" class="tabak" /><ellipse cx="20" cy={v.top - 5.4} rx="8" ry="1.4" class="tabak-ic" /></>)}
      </g>
    </svg>
  );
}

/** A simit on its plate, with what is left of it. */
export function Simit({ left, of }: { left: number; of: number }) {
  const round = 2 * Math.PI * 11;
  return (
    <svg class="simit" viewBox="0 0 40 30" aria-hidden="true">
      <ellipse cx="20" cy="18" rx="19" ry="10" class="tabak-golge" /><ellipse cx="20" cy="16" rx="19" ry="10" class="tabak" /><ellipse cx="20" cy="16" rx="13" ry="6.5" class="tabak-ic" />
      {left > 0 ? (
        <g transform="translate(20 14) scale(1 .62)" fill="none" stroke-linecap="round" stroke-dasharray={`${(round * left) / of} ${round}`}>
          <circle r="11" stroke="#7a3d12" stroke-width="7.6" /><circle r="11" stroke="#c9822f" stroke-width="5.2" /><circle r="11" stroke="#fbe7b0" stroke-width="2" stroke-dasharray={left === of ? '1 3.2' : undefined} opacity={left === of ? 1 : 0.35} />
        </g>
      ) : <path d="M14 16h1m4 2h1m5-3h1m-8-2h1" stroke="#a5621f" stroke-width="1.6" stroke-linecap="round" />}
    </svg>
  );
}

/** The whole menu, one of them chosen. */
export function DrinkChoice({ value, onPick, only = DRINKS }: { value: DrinkKind | null; onPick: (kind: DrinkKind) => void; only?: readonly DrinkKind[] }) {
  return (
    <>
      {only.map((kind) => (
        <button key={kind} type="button" class={cx('tas', 'icecek', kind === value && 'secili')} aria-pressed={kind === value} onClick={() => { sound.tile(); onPick(kind); }}>
          <Drink kind={kind} /><span>{DRINK_NAMES[kind]}</span>
        </button>
      ))}
    </>
  );
}

const HOLD_MS = 450;

/** My own drink: a tap takes a sip, holding it (or a right click) offers the other one. */
export function MyDrink({ onSip, onPick, children, only, more, treat, ...look }: DrinkLook & {
  /** What is on the menu here; without it everything. */
  only?: readonly DrinkKind[];
  /** More to order, below the glasses. */
  more?: (close: () => void) => ComponentChildren;
  /** A glass or a simit for somebody else; the menu asks for whom it is afterwards. */
  treat?: ((what: DrinkKind | 'simit') => void) | false;
  onSip: () => void;
  onPick(kind: DrinkKind): void;
  /** For instance the seconds left, printed over the drink. */
  children?: ComponentChildren;
}) {
  const open = useSignal(false);
  /** The same menu a second time, now for somebody else. */
  const treating = useSignal(false);
  const box = useRef<HTMLDivElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const release = () => clearTimeout(hold.current);
  const offer = () => { release(); held.current = true; treating.value = false; open.value = true; };
  const close = () => { open.value = false; };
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
          {treating.value && treat ? (
            <>
              <p>Ne ısmarlıyorsun?</p>
              <DrinkChoice key="ikram" value={null} onPick={(kind) => { close(); treat(kind); }} />
              <button type="button" class="dugme ikincil" onClick={() => { sound.tile(); treating.value = false; }}>Geri</button>
              <button type="button" class="dugme ikincil" onClick={() => { sound.tile(); close(); treat('simit'); }}>Simit</button>
            </>
          ) : (
            <>
              <DrinkChoice value={look.kind} onPick={(kind) => { close(); onPick(kind); }} {...(only ? { only } : {})} />
              {treat && <button type="button" class="dugme ikincil" onClick={() => { sound.tile(); treating.value = true; }}>Birine ısmarla</button>}
              {more?.(close)}
            </>
          )}
        </div>
      )}
    </div>
  );
}
