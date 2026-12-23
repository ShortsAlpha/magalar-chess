import type { EmoteId, ModeId, PieceType, TileId } from '@shared';
import type { ComponentChildren, SVGAttributes } from 'preact';

type SvgProps = Omit<SVGAttributes<SVGSVGElement>, 'children'>;
const Svg = ({ box = 24, children, ...rest }: SvgProps & { box?: number; children: ComponentChildren }) => (
  <svg viewBox={`0 0 ${box} ${box}`} aria-hidden="true" focusable="false" {...rest}>{children}</svg>
);

// ---- seat symbols, in seat order: ▲ ● ■ ◆ ★ ✚ ----

const SYMBOLS = [
  'M12 3.2 21.6 20.4H2.4Z',
  'M12 2.8a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 0 0 0-18.4Z',
  'M3.8 3.8h16.4v16.4H3.8Z',
  'M12 1.8 21.4 12 12 22.2 2.6 12Z',
  'm12 1.8 3 6.9 7.4.7-5.6 4.9 1.7 7.3L12 17.7l-6.5 3.9 1.7-7.3L1.6 9.4 9 8.7Z',
  'M8.4 2.6h7.2v5.8h5.8v7.2h-5.8v5.8H8.4v-5.8H2.6V8.4h5.8Z',
];
export const SEAT_NAMES = ['kırmızı', 'mavi', 'sarı', 'siyah', 'pembe', 'turkuaz'];

export const Symbol = ({ seat }: { seat: number }) => (
  <Svg class="sembol"><path d={SYMBOLS[seat]} fill={`var(--koltuk-${seat})`} stroke-width="1.2" stroke-linejoin="round" /></Svg>
);

// ---- pieces ----

const PIECES: Record<PieceType, string> = {
  P: 'M12 4a3.6 3.6 0 0 0-2 6.6c-1 .5-1.7 1.2-1.7 2h1.9c-.2 2.4-1.1 4-3 5.4V20.5h9.6V18c-1.9-1.4-2.8-3-3-5.4h1.9c0-.8-.7-1.5-1.7-2A3.6 3.6 0 0 0 12 4Z',
  R: 'M6.5 3.5v5l2 1.5-.6 7L6 18.6v1.9h12v-1.9L16.1 17l-.6-7 2-1.5v-5h-2.7v2h-1.5v-2h-2.6v2H9.2v-2Z',
  N: 'M9 3.2 8.7 5.4C6 7 4.7 9.7 4.3 12.5c-.1 1 .8 1.9 1.9 1.7l3.2-1.1c.5 1.7-2.3 2.7-2.4 5.4H6v2h12.5v-2h-.8C18.6 11 17 5.6 11 4.9ZM9.3 8.2a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Z',
  B: 'M12 2.2a1.5 1.5 0 0 0-1 2.6C8.5 6.5 7.3 8.9 7.3 11c0 1.5.7 2.7 1.8 3.4-.2 1.4-1.1 2.6-2.9 3.7v2.4h11.6v-2.4c-1.8-1.1-2.7-2.3-2.9-3.7 1.1-.7 1.8-1.9 1.8-3.4 0-.9-.2-1.8-.6-2.7l-3 3.5-1.2-1 3.2-3.8C14.5 6.1 13.8 5.4 13 4.8a1.5 1.5 0 0 0-1-2.6Z',
  Q: 'M12 2.3a1.6 1.6 0 0 0-.9 2.9L9.3 9.6 6.4 6.7a1.5 1.5 0 1 0-1.7.8l2 8.3L5.9 18v2.5h12.2V18l-.8-2.2 2-8.3a1.5 1.5 0 1 0-1.7-.8l-2.9 2.9-1.8-4.4a1.6 1.6 0 0 0-.9-2.9Z',
  K: 'M11 1.7v1.7H9.3v2H11v1.7c-.5.3-1 .8-1.3 1.4-2.7-1.1-5.5.7-5.5 3.4 0 1.8 1.3 3.3 2.7 4.3L6.3 18v2.5h11.4V18l-.6-1.8c1.4-1 2.7-2.5 2.7-4.3 0-2.7-2.8-4.5-5.5-3.4-.3-.6-.8-1.1-1.3-1.4V5.4h1.7v-2H13V1.7Z',
};
export const PIECE_NAMES: Record<PieceType, string> = { P: 'piyon', N: 'at', B: 'fil', R: 'kale', Q: 'vezir', K: 'şah' };
export const pieceShape = (type: PieceType) => PIECES[type];
export const PieceIcon = ({ type, seat }: { type: PieceType; seat?: number }) => (
  <Svg class="tas-resmi">
    <path d={PIECES[type]} fill={seat === undefined ? 'currentColor' : `var(--koltuk-${seat})`} stroke="#2a1a10" stroke-opacity={seat === undefined ? 0 : 0.6} stroke-width=".9" fill-rule="evenodd" stroke-linejoin="round" />
  </Svg>
);

// ---- mode emblems, 48 box, drawn like the coloured prints on okey tiles ----

const RED = '#a92b1b', BLUE = '#1c4fa8', BLACK = '#26231f', GOLD = '#c98a1f', GREEN = '#0f6a50';

const MODE_ART: Record<ModeId, ComponentChildren> = {
  meydan: <>
    <circle cx="24" cy="25" r="19" fill="none" stroke={GREEN} stroke-width="2.5" stroke-dasharray="6.2 3.750" />
    <g transform="translate(9.6 9.8) scale(1.2)"><path d={PIECES.K} fill={RED} /></g>
  </>,
  simsek: <>
    <path d="M28 2 9 27h12l-4 19 22-27H26Z" fill={GOLD} stroke={BLACK} stroke-width="2.2" stroke-linejoin="round" />
    <path d="M27 9 15.5 24h9l-2 10" fill="none" stroke="#fff3cf" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  </>,
  cokus: <>
    <path d="m24 3 18 10.5v9.5l-9 4-5-5-6 6-7-3-9 3V13.5Z" fill={GREEN} />
    <path d="m24 3-3 9 5 4-3 7" fill="none" stroke="#f3e9d2" stroke-width="1.8" stroke-linejoin="round" />
    <path d="m9 32 6-2 5 4-3 6-7-2Zm15 1 5-4 3 3-2 6-5 1Zm11-5 6-2-1 7-4 1Z" fill={BLACK} />
    <path d="M14 43v2m13-3v3m10-6v4" stroke={BLACK} stroke-width="2" stroke-linecap="round" />
  </>,
  istaka: <>
    {[[5, -5, RED], [17.5, 0, BLUE], [30, 5, BLACK]].map(([x, r, c]) => (
      <g transform={`rotate(${r} ${Number(x) + 6.5} 20)`}>
        <rect x={x} y="6" width="13" height="26" rx="2.5" fill="#fffaf0" stroke={BLACK} stroke-width="2" />
        <circle cx={Number(x) + 6.5} cy="15" r="3.4" fill={c as string} />
        <path d={`M${Number(x) + 4} 24h5`} stroke={c as string} stroke-width="2" stroke-linecap="round" />
      </g>
    ))}
    <path d="M2 32h44l-3 11H5Z" fill="#7a4a2b" stroke={BLACK} stroke-width="2" stroke-linejoin="round" />
  </>,
  gizli: <>
    <path d="M4 22c6 9 13 12 20 12s14-3 20-12" fill="none" stroke={BLUE} stroke-width="4" stroke-linecap="round" />
    <path d="m9 29-4 5m12-1-2 6.5M31 33l2 6.5M39 29l4 5M24 34v7" stroke={BLUE} stroke-width="3" stroke-linecap="round" />
    <path d="M10 13c4-4 9-5.5 14-5.5S34 9 38 13" fill="none" stroke={BLACK} stroke-width="3" stroke-linecap="round" />
  </>,
  taht: <>
    <path d="M12 44V17l3-12 6 6 3-8 3 8 6-6 3 12v27h-6v-9H18v9Z" fill={RED} stroke={BLACK} stroke-width="2.2" stroke-linejoin="round" />
    <path d="M18 18h12v11H18Z" fill={GOLD} />
    <path d="M8 27h6v8H8Zm26 0h6v8h-6Z" fill={GOLD} stroke={BLACK} stroke-width="2" stroke-linejoin="round" />
  </>,
  caydanlik: <>
    <path d="M18 4h12l1 3H17Zm-2 4h16l2 9H14Z" fill={RED} stroke={BLACK} stroke-width="1.8" stroke-linejoin="round" />
    <path d="M12 19h24c4 4 5 9 5 13 0 7-6 12-17 12S7 39 7 32c0-4 1-9 5-13Z" fill={GOLD} stroke={BLACK} stroke-width="2.2" />
    <path d="M8 27 2 21M40 24c6-2 7 9 0 11" fill="none" stroke={BLACK} stroke-width="3" stroke-linecap="round" />
    <path d="M14 25c-2 4-2 8 0 11" fill="none" stroke="#ffe9b5" stroke-width="2.5" stroke-linecap="round" />
  </>,
  zar: <>
    {([[4, 17, -12, 'N', RED], [23, 5, 10, 'Q', BLACK]] as const).map(([x, y, turn, type, c]) => (
      <g key={type} transform={`rotate(${turn} ${x + 10.5} ${y + 10.5})`}>
        <rect x={x} y={y} width="21" height="21" rx="4.5" fill="#fffaf0" stroke={GOLD} stroke-width="2.6" />
        <g transform={`translate(${x + 2} ${y + 1.8}) scale(0.71)`}><path d={PIECES[type]} fill={c} /></g>
      </g>
    ))}
  </>,
  esir: <>
    <path d="M7 6h34v32H7Z" fill="#f3e4bd" stroke={BLACK} stroke-width="2.4" stroke-linejoin="round" />
    <g transform="translate(12.500 9) scale(0.96)"><path d={PIECES.P} fill={BLUE} /></g>
    <path d="M14 6v32M20.700 6v32M27.300 6v32M34 6v32" stroke={BLACK} stroke-width="2.4" />
    <path d="M2 37h44l-3 8H5Z" fill="#7a4a2b" stroke={BLACK} stroke-width="2" stroke-linejoin="round" />
  </>,
  barut: <>
    <path d="M9 16h28c3 8 3 18 0 28H9c-3-10-3-20 0-28Z" fill="#8a5230" stroke={BLACK} stroke-width="2.4" stroke-linejoin="round" />
    <path d="M7.500 23h31M7.500 36h31" stroke={BLACK} stroke-width="3.4" /><path d="M16 17c-2 9-2 17 0 26M30 17c2 9 2 17 0 26" fill="none" stroke="#5c3219" stroke-width="1.6" />
    <path d="M23 16c0-7 4-9 11-8" fill="none" stroke={BLACK} stroke-width="2.6" stroke-linecap="round" />
    <path d="m39 1 1.600 4.400L45 7l-4.400 1.600L39 13l-1.600-4.400L33 7l4.400-1.600Z" fill={RED} stroke={GOLD} stroke-width="1.400" stroke-linejoin="round" />
  </>,
};
export const ModeArt = ({ mode }: { mode: ModeId }) => <Svg box={48} class="amblem">{MODE_ART[mode]}</Svg>;

// ---- power tile emblems ----

const line = (d: string, color: string, width = 4) => (
  <path d={d} fill="none" stroke={color} stroke-width={width} stroke-linecap="round" stroke-linejoin="round" />
);
const TILE_ART: Record<TileId, ComponentChildren> = {
  buz: line('M24 5v38M7.5 14.5l33 19M40.5 14.5l-33 19M18 8l6 5 6-5M18 40l6-5 6 5M8 22l6-3.5L13 11M40 26l-6 3.5 1 7.5M8 26l6 3.5-1 7.5M40 22l-6-3.5 1-7.5', BLUE, 3),
  bomba: <>
    <circle cx="21" cy="29" r="15" fill={BLACK} />
    <path d="m29 13 4 4-4 4-4-5Z" fill={BLACK} />
    {line('M32 15c2-6 6-6 8-4', '#8a6a3c', 3)}
    <path d="m41 4 1.2 4L46 9l-3.5 2 .5 4-3-2.7L36.5 14l1.5-3.6L35.5 7l4 .2Z" fill={RED} />
    {line('M12 27c1-4 4-6 7-6', '#fff', 2.5)}
  </>,
  isinlan: <>
    {line('M24 24c0-3 5-3 5 1 0 6-10 7-11-1-1-10 14-13 18-2 4 13-14 21-25 11', '#0f6a50', 3.6)}
    <circle cx="9" cy="12" r="3" fill={RED} /><circle cx="40" cy="41" r="3" fill={RED} />
  </>,
  kalkan: <>
    <path d="M24 4 41 10v12c0 11-7 18-17 22C14 40 7 33 7 22V10Z" fill={BLUE} />
    <path d="M24 10v28c-7-3-11.5-8.5-11.5-16v-8Z" fill="#fffaf0" opacity=".85" />
  </>,
  cift: <>
    <path d="M6 8 22 24 6 40V28l4-4-4-4Zm18 0 18 16-18 16V28l4-4-4-4Z" fill={RED} />
  </>,
  takas: <>
    {line('M8 17h28m-9-9 9 9-9 9', RED)}
    {line('M40 33H12m9-9-9 9 9 9', BLUE)}
  </>,
  ajan: <>
    <path d="M14 7c3-3 6 0 10 0s7-3 10 0l3 11H11Z" fill={BLACK} />
    <path d="M3 19c13-3 29-3 42 0v4H3Z" fill={BLACK} />
    <path d="M7 27h15v5a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6Zm19 0h15v5a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6Z" fill={RED} />
    {line('M21 29h6', RED, 3)}
  </>,
  terfi: <>
    {line('M10 22 24 9l14 13', '#0f6a50', 5)}
    {line('M10 33 24 20l14 13', '#0f6a50', 5)}
    {line('M14 42h20', RED, 4)}
  </>,
  cukur: <>
    <path d="m24 7 19 11v13L24 42 5 31V18Z" fill="#8a5a36" />
    <path d="m24 13 13 7.5v8L24 36l-13-7.5v-8Z" fill={BLACK} />
    {line('M24 17v11m-4-4 4 5 4-5', '#f3e9d2', 2.5)}
  </>,
  asir: <>
    <rect x="22" y="4" width="17" height="23" rx="3" fill="#fffaf0" stroke={BLACK} stroke-width="2.4" />
    <circle cx="30.5" cy="13" r="3.5" fill={RED} />
    <path d="M4 33c5-4 9-4 13-2l9-7c3-2 6 1 4 4l-3 4h13c4 0 4 5 0 5H28c-2 5-7 8-13 7L4 43Z" fill={GOLD} stroke={BLACK} stroke-width="2" stroke-linejoin="round" />
  </>,
};
export const TileArt = ({ tile }: { tile: TileId }) => <Svg box={48} class="amblem">{TILE_ART[tile]}</Svg>;

// ---- small line icons for buttons ----

const ICONS = {
  ust: 'M12 3v9m-4-3.5L12 12l4-3.5M4 16l8-4 8 4-8 4.5Z',
  egik: 'M4 9l8-4 8 4-8 4ZM4 9v6l8 4 8-4V9M12 13v6',
  ses: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  sessiz: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4ZM16 9.5l5 5m0-5-5 5',
  sesli: 'M4 5h16v11h-8l-4.5 4v-4H4ZM8.5 9.5v2m3.5-3.5v5m3.5-3.5v2',
  suskun: 'M4 5h16v11h-8l-4.5 4v-4H4ZM10 8.5l4 4m0-4-4 4',
  cik: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  soz: 'M4 5h16v11h-8l-4.5 4v-4H4ZM8.5 9.3v.4m7-.4v.4M9 12c2 1.6 4 1.6 6 0',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  tamam: 'm5 12.5 4.5 4.5L19 7',
  kapat: 'm6 6 12 12M18 6 6 18',
  bot: 'M6 9h12v9H6ZM12 9V5.5M10 5h4M9.5 13v.5m5-.5v.5M3.5 12v3m17-3v3',
  arti: 'M12 5v14M5 12h14',
  goz: 'M2.5 12c3-5 6-7 9.5-7s6.5 2 9.5 7c-3 5-6 7-9.5 7s-6.5-2-9.5-7ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z',
  geri: 'M10 6 4 12l6 6M4 12h16',
  ileri: 'M14 6l6 6-6 6M20 12H4',
  zar: 'M5 5h14v14H5ZM9 9v.3m6-.3v.3M12 12v.3M9 15v.3m6-.3v.3',
  ev: 'M3 9h18M6 9v10M18 9v10M9 13h6v6H9Z',
  liste: 'M9 6h11M9 12h11M9 18h11M4.5 6h.5m-.5 6h.5m-.5 6h.5',
  yaz: 'M4 5h16v11h-8l-4.5 4v-4H4ZM8 9h8M8 12.5h5',
  kopuk: 'M4 9c5-4.5 11-4.5 16 0M7 12.5c3-2.7 7-2.7 10 0M12 17v.5M4 20 20 4',
} as const;
export type IconName = keyof typeof ICONS;
export const Icon = ({ name }: { name: IconName }) => (
  <Svg class="ikon"><path d={ICONS[name]} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></Svg>
);
export const Crown = () => (
  <Svg class="tac" role="img" aria-hidden={undefined} aria-label="Masa sahibi"><path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5Z" fill="var(--pirinc)" stroke="#5b3a08" stroke-width="1.5" stroke-linejoin="round" /></Svg>
);

// ---- emotes ----

const EMOTE_ART: Record<EmoteId, ComponentChildren> = {
  cay: <>
    <path d="M14 10h20c0 8-5 10-5 15s5 7 5 12c0 4-3 6-5 6H19c-2 0-5-2-5-6 0-5 5-7 5-12S14 18 14 10Z" fill="#fdfaf2" stroke={BLACK} stroke-width="2" />
    <path d="M16 16h16c-1 4-4 6-4 10s5 7 5 11c0 3-2 4-4 4H19c-2 0-4-1-4-4 0-4 5-7 5-11s-3-6-4-10Z" fill="#b3401c" />
    {line('M9 45h30', BLACK, 2.5)}{line('M20 6c-2-2 2-3 0-5M28 6c-2-2 2-3 0-5', '#8a7a62', 2)}
  </>,
  eyvah: <>
    <circle cx="24" cy="24" r="19" fill="#f0b429" stroke={BLACK} stroke-width="2.2" />
    <circle cx="17" cy="20" r="3" fill={BLACK} /><circle cx="31" cy="20" r="3" fill={BLACK} />
    <ellipse cx="24" cy="33" rx="4.5" ry="6" fill={BLACK} />
    {line('M11 13l7-3m19 3-7-3', BLACK, 2.5)}
  </>,
  helal: <>
    <path d="M11 24V11c0-4 5-4 5 0v9-13c0-4 5.5-4 5.5 0v12V6.5c0-4 5.5-4 5.5 0V20l1-9c.5-4 5.5-3 5 1l-1.5 14 4-4c3-2.5 6 .5 4 3.5L32 37c-3 5-6 7-11 7-7 0-10-6-10-12Z" fill="#f0b429" stroke={BLACK} stroke-width="2.2" stroke-linejoin="round" />
    {line('M4 8l3 3M41 6l-3 4M3 18h4', RED, 2.5)}
  </>,
  hadi: <>
    <circle cx="24" cy="27" r="17" fill="#fffaf0" stroke={BLACK} stroke-width="2.6" />
    {line('M24 16v11l8 5', RED, 3.5)}{line('M20 4h8M24 4v5M39 10l3 3', BLACK, 3)}
  </>,
  kahkaha: <>
    <circle cx="24" cy="24" r="19" fill="#f0b429" stroke={BLACK} stroke-width="2.2" />
    {line('M12 21c1.5-4 5.5-4 7 0M29 21c1.5-4 5.5-4 7 0', BLACK, 2.8)}
    <path d="M12 27h24c0 7-5 12-12 12s-12-5-12-12Z" fill="#7c1d12" stroke={BLACK} stroke-width="2" stroke-linejoin="round" />
    <path d="M15 28h18v3H15Z" fill="#fff" />
    <path d="M7 25c-4 5-3 8 0 8s4-3 0-8Zm34 0c-4 5-3 8 0 8s4-3 0-8Z" fill="#4aa3df" />
  </>,
  nazar: <>
    <circle cx="24" cy="24" r="20" fill="#123f9c" /><circle cx="24" cy="24" r="13.5" fill="#fdfdfd" />
    <circle cx="24" cy="24" r="9" fill="#58b4ea" /><circle cx="24" cy="24" r="4.8" fill="#0c1022" />
    <circle cx="17" cy="11" r="2.5" fill="#fff" opacity=".5" />
  </>,
};
export const EMOTES: { id: EmoteId; text: string }[] = [
  { id: 'cay', text: 'Çay söyle' }, { id: 'eyvah', text: 'Eyvah!' }, { id: 'helal', text: 'Helal!' },
  { id: 'hadi', text: 'Hadi ama' }, { id: 'kahkaha', text: 'Kah kah' }, { id: 'nazar', text: 'Nazar değmesin' },
];
export const EmoteArt = ({ id }: { id: EmoteId }) => <Svg box={48} class="amblem">{EMOTE_ART[id]}</Svg>;

// ---- things to throw, and gestures for everyone ----

export type GestureId = 'terlik' | 'gul' | 'domates' | 'seker' | 'nazarlik' | 'ucak' | 'tas' | 'alkis' | 'sapka';
const GESTURE_ART: Record<GestureId, ComponentChildren> = {
  terlik: <>
    <path d="M30 4c7 0 10 6 9 14-1 7-5 9-7 14-2 6-4 12-12 12S9 36 11 29c2-6 6-8 8-14s4-11 11-11Z" fill="#8a4a24" stroke={BLACK} stroke-width="2.2" />
    <path d="M17 17c7-3 16 0 22 5l-3 6c-6-5-14-7-21-5Z" fill="#c98a1f" stroke={BLACK} stroke-width="2" stroke-linejoin="round" />
  </>,
  gul: <>
    {line('M24 24c1 8 0 14-3 21', GREEN, 3)}<path d="M23 35c-6-6-11-4-12-2 3 4 8 5 12 2Zm1-5c5-5 10-3 11-1-3 4-8 4-11 1Z" fill={GREEN} />
    <path d="M24 3c6 0 12 4 12 11s-5 13-12 13-12-6-12-13S18 3 24 3Z" fill="#c4202f" stroke={BLACK} stroke-width="2" />
    {line('M24 20c-5 0-7-4-6-8 5-1 9 1 9 4s-3 4-5 2', '#ffb9bd', 2)}
  </>,
  domates: <>
    <path d="M24 12c12-4 20 3 20 14S35 44 24 44 4 37 4 26s8-18 20-14Z" fill="#d8321f" stroke={BLACK} stroke-width="2.2" />
    <path d="m24 12-8-5 1 6-7 1 7 4-1 5 8-6 8 6-1-5 7-4-7-1 1-6Z" fill="#2c8a3c" stroke={BLACK} stroke-width="1.6" stroke-linejoin="round" />{line('M10 26c0-3 1-5 3-7', '#ffb4a4', 2.4)}
  </>,
  seker: <>
    <path d="m24 6 17 8v19L24 42 7 33V14Z" fill="#fffdf6" stroke={BLACK} stroke-width="2.2" stroke-linejoin="round" />
    {line('M7 14l17 8 17-8M24 22v20', '#b9ab8d', 2)}{line('M13 22v1m4 6v1m-5 2v1m18-9v1m5 1v1m-4 6v1', '#d6c9ab', 2)}
  </>,
  nazarlik: <>
    {line('M24 2v7', '#8a6a3c', 2.4)}<circle cx="24" cy="26" r="18" fill="#123f9c" stroke={BLACK} stroke-width="1.6" /><circle cx="24" cy="26" r="12" fill="#fdfdfd" />
    <circle cx="24" cy="26" r="8" fill="#58b4ea" /><circle cx="24" cy="26" r="4.2" fill="#0c1022" />
  </>,
  ucak: <>
    <path d="M3 24 45 5 33 42 21 31Z" fill="#fffdf6" stroke={BLACK} stroke-width="2.2" stroke-linejoin="round" />
    <path d="M45 5 21 31l-2 12 7-7" fill="#e3d8bd" stroke={BLACK} stroke-width="2" stroke-linejoin="round" />
  </>,
  tas: <>
    <rect x="13" y="4" width="24" height="31" rx="4" fill="#fffaf0" stroke={BLACK} stroke-width="2.2" transform="rotate(12 25 20)" /><circle cx="26" cy="15" r="5" fill={RED} />
    {line('M8 40h32M5 33l5 3M43 33l-5 3M24 41v5M13 43l-2 3M35 43l2 3', BLACK, 2.6)}
  </>,
  alkis: <>
    <path d="M8 27 19 13c2-3 6 0 4 3l-5 7 11-13c3-3 6 0 4 3l-8 10 9-9c3-2 6 1 4 4l-9 11 6-5c3-2 5 1 3 4L27 40c-5 5-12 6-17 1s-6-9-2-14Z" fill="#f0b429" stroke={BLACK} stroke-width="2.2" stroke-linejoin="round" />
    {line('M9 10l3 4M18 4l1 5M4 19l4 1', RED, 2.6)}
  </>,
  sapka: <>
    <path d="M13 28C13 14 16 9 24 9s11 5 11 19Z" fill="#4b3a2b" stroke={BLACK} stroke-width="2.2" /><path d="M13 23h22v6H13Z" fill={RED} />
    <path d="M3 31c4-4 9-3 21-3s17-1 21 3c-3 5-11 7-21 7S6 36 3 31Z" fill="#5b4735" stroke={BLACK} stroke-width="2.2" stroke-linejoin="round" />
  </>,
};
export const GestureArt = ({ id }: { id: GestureId }) => <Svg box={48} class="amblem">{GESTURE_ART[id]}</Svg>;
/** Thrown at somebody. */
export const THROWN: { id: GestureId; text: string }[] = [
  { id: 'terlik', text: 'Terlik' }, { id: 'gul', text: 'Gül' }, { id: 'domates', text: 'Domates' },
  { id: 'seker', text: 'Şeker' }, { id: 'nazarlik', text: 'Boncuk' }, { id: 'ucak', text: 'Uçak' },
];
/** For the whole table. */
export const FOR_ALL: { id: GestureId; text: string }[] = [{ id: 'tas', text: 'Taş vur' }, { id: 'alkis', text: 'Alkışla' }, { id: 'sapka', text: 'Şapka çıkar' }];

// ---- tally marks: four strokes and a slash ----

export function Tally({ count, none = 'temiz' }: { count: number; /** What stands there for zero. */ none?: string }) {
  if (!count) return <span class="cetele-yok">{none}</span>;
  const shown = Math.min(count, 25);
  const groups = Array.from({ length: Math.ceil(shown / 5) }, (_, g) => Math.min(5, shown - g * 5));
  // A hand is not a ruler: each stroke leans and wavers a little, always the same way.
  const wobble = (i: number) => ((i * 7919) % 13) / 13 - 0.5;
  return (
    <span class="cetele">
      {groups.map((n, g) => (
        <svg key={g} viewBox={`0 0 ${n === 5 ? 34 : 6 + n * 6.5} 26`} aria-hidden="true">
          {Array.from({ length: Math.min(n, 4) }, (_, i) => {
            const w = wobble(g * 5 + i + 1);
            return <path key={i} d={`M${6 + i * 6.5 + w * 2} ${3.5 + w * 3}q${w * 2.5} 10 ${-w * 2 - 0.8} ${19 + w * 2}`} />;
          })}
          {n === 5 && <path d="M1.5 19.5 Q16 13 32.5 5" />}
        </svg>
      ))}
      {count > shown && <span class="cetele-fazla">+{count - shown}</span>}
    </span>
  );
}
