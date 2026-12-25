import type { ClassicSummary } from '@shared/classic/net';
import type { PieceType } from '@shared/classic/types';
import { go } from '../../net/route';
import { leaveSession, lobby, lobbyLink } from '../../net/store';
import { andList } from '../../ui/ek';
import { MuteButton, RoundButton } from '../../ui/bits';
import { DailySlip } from '../../ui/DailySlip';
import { HOW_MANY } from '../../ui/modes';
import { SHAPES } from '../board/pieces';
import { Friends, InviteButton } from './borrowed';
import './doors.css';

/**
 * The coffeehouse after coming in: the big round table under the lamp is the arcade, the small one by the window is
 * Klasik. One room, two places to sit down.
 */
export function Doors({ classic }: { classic: ClassicSummary[] }) {
  const data = lobby.value;
  const link = lobbyLink.state.value;
  const tables = data?.rooms ?? [];
  const atArcade = (data?.players ?? []).filter((p) => p.online && p.room && tables.some((r) => r.code === p.room)).map((p) => p.name);
  const live = classic.filter((g) => g.status !== 'over');
  const atClassic = [...new Set(live.flatMap((g) => (g.white && g.black ? [g.white.name, g.black.name] : [g.host.name])))];
  const free = tables.filter((r) => r.status === 'waiting').length, wanted = live.filter((g) => g.status === 'waiting').length;
  return (
    <main class="kahve">
      <header class="ust-serit">
        <h1 class="kucuk-tabela">Magalar Chess</h1>
        <InviteButton />
        <MuteButton />
        <RoundButton icon="cik" label="Çıkış yap" onClick={() => void leaveSession()} />
      </header>
      {link !== 'open' && link !== 'idle' && <p class="kagit serit-not" role="status">{link === 'connecting' ? 'Kahveye giriliyor…' : 'Bağlantı koptu, yeniden bağlanıyor…'}</p>}
      <div class="kahve-ust">
        <div class="kahve-ahali">{data && <Friends />}</div>
        <DailySlip />
      </div>
      <div class="kahve-oda">
        <Place
          to="/arcade" cls="orta" name="Arcade" text={`${HOW_MANY[0]!.toLocaleUpperCase('tr')}${HOW_MANY.slice(1)}, iki ila altı kişi. Tahta her elde başka.`}
          who={atArcade} empty="Masa boş, taşlar hazır." call={free ? `${free} masa oyuncu bekliyor` : ''} art={<RoundTable />}
        />
        <Place
          to="/klasik" cls="cam" name="Klasik" text="Bire bir satranç, bota karşı oyun ve maç incelemesi."
          who={atClassic} empty="Cam kenarı boş." call={wanted ? `${wanted} kişi rakip bekliyor` : ''} art={<WindowTable />}
        />
      </div>
    </main>
  );
}

function Place({ to, cls, name, text, who, empty, call, art }: { to: string; cls: string; name: string; text: string; who: string[]; empty: string; call: string; art: preact.ComponentChildren }) {
  return (
    <a class={`yer ${cls}`} href={to} onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); }}>
      {art}
      <span class="yer-yazi">
        <span class="yer-ad">{name}</span>
        <span class="yer-soz">{text}</span>
        <span class="yer-kim">{who.length ? `${andList(who)} ${who.length > 1 ? 'oturuyor' : 'burada'}` : empty}{call && <b>{call}</b>}</span>
      </span>
    </a>
  );
}

// ---- drawings, both 720 x 620 with the same floor line, so the room goes on from one to the other ----

const FLOOR = 432;
const Man = ({ t, x, y, size, fill, line }: { t: PieceType; x: number; y: number; size: number; fill: string; line: string }) => (
  // The base of every piece sits at 39.5 of 45.
  <g transform={`translate(${x - size / 2} ${y - size * 0.86}) scale(${size / 45})`}>
    <path d={SHAPES[t].body} fill={fill} stroke={line} stroke-width="1.6" stroke-linejoin="round" />
    {SHAPES[t].lines && <path d={SHAPES[t].lines} fill="none" stroke={line} stroke-width="1.3" stroke-linecap="round" opacity="0.7" />}
  </g>
);
const Tea = ({ x, y, s = 1 }: { x: number; y: number; s?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <ellipse cx="0" cy="2" rx="21" ry="6.500" fill="#f3ead6" stroke="#a3222c" stroke-width="1.6" />
    <path d="M-10-34h20c0 10-6 11-6 18s6 8 6 14c0 4-4 5-10 5s-10-1-10-5c0-6 6-7 6-14s-6-8-6-18Z" fill="#c24a1c" />
    <path d="M-10-34h20l-1 5h-18Z" fill="#f2d9b8" opacity="0.75" /><path d="M-6-28c1 6 3 9 3 13" stroke="#ffd9b0" stroke-width="1.8" fill="none" opacity="0.8" />
  </g>
);
/** The wall and floor shared by both halves. */
function Room() {
  return (
    <>
      <rect width="720" height={FLOOR} fill="#24604d" />
      <rect y="292" width="720" height={FLOOR - 292} fill="#5b3420" />
      <rect y="286" width="720" height="10" fill="#7d4b2d" /><rect y="296" width="720" height="3" fill="#38200f" />
      {Array.from({ length: 6 }, (_, i) => <rect key={i} x={i * 120 + 16} y="314" width="88" height="96" rx="2" fill="#4c2a18" stroke="#6f4227" stroke-width="3" />)}
      <rect y={FLOOR - 10} width="720" height="10" fill="#38200f" />
      <rect y={FLOOR} width="720" height={620 - FLOOR} fill="#8d7657" />
      {/* Old cement tiles, running towards us. */}
      {[0, 1, 2, 3].map((r) => {
        const y0 = FLOOR + [0, 26, 64, 118][r]!, y1 = FLOOR + [26, 64, 118, 200][r]!;
        const spread = (y: number) => 1 + (y - FLOOR) / 190;
        return Array.from({ length: 26 }, (_, i) => ((i + r) % 2 ? null : (
          <path key={`${r}-${i}`} fill="#6d5840" d={`M${360 + (i - 13) * 60 * spread(y0)} ${y0}h${60 * spread(y0)}L${360 + (i - 12) * 60 * spread(y1)} ${y1}h${-60 * spread(y1)}Z`} />
        )));
      })}
    </>
  );
}
/** A bent-wood chair seen from the front, its back towards the wall. */
const Chair = ({ x, y, flip }: { x: number; y: number; flip?: boolean }) => (
  <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`} fill="none" stroke="#2c170b" stroke-width="9" stroke-linecap="round">
    <path d="M-38 0c-6-60-4-128 38-128S44-60 38 0" /><path d="M-19-6c-3-46-2-92 19-92s22 46 19 92" stroke-width="6" />
    <path d="M-40 4-50 116M40 4l10 112M-22 10l-4 90M22 10l4 90" stroke-width="8" /><ellipse cx="0" cy="2" rx="50" ry="14" fill="#7a4a2b" stroke-width="6" />
  </g>
);

const SEATS = ['#d62839', '#2563eb', '#f5b700', '#2a2d35', '#f472b6', '#14b8a6'];
function RoundTable() {
  const hex: preact.JSX.Element[] = [];
  const TONES = ['#efdcb8', '#8a5230', '#c08a56'];
  for (let q = -4; q <= 4; q++) for (let r = Math.max(-4, -q - 4); r <= Math.min(4, 4 - q); r++) {
    const x = 360 + 25 * (q + r / 2) * 1.732, y = 424 + 25 * 1.5 * r * 0.46;
    const pts = [30, 90, 150, 210, 270, 330].map((a) => `${(x + 25.4 * Math.cos((a * Math.PI) / 180)).toFixed(1)},${(y + 25.4 * 0.46 * Math.sin((a * Math.PI) / 180)).toFixed(1)}`).join(' ');
    hex.push(<polygon key={`${q},${r}`} points={pts} fill={TONES[((q - r) % 3 + 3) % 3]} />);
  }
  const men: [PieceType, number, number, number][] = [
    ['k', 250, 372, 3], ['p', 282, 392, 3], ['q', 470, 374, 1], ['p', 436, 394, 1], ['n', 198, 424, 4], ['p', 246, 428, 4], ['r', 522, 424, 2], ['p', 474, 428, 2],
    ['b', 262, 474, 5], ['p', 304, 458, 5], ['k', 446, 478, 0], ['p', 408, 460, 0], ['n', 358, 430, 0],
  ];
  return (
    <svg class="yer-resim" viewBox="0 0 720 620" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="isik" cx="0.5" cy="0.36" r="0.62"><stop offset="0" stop-color="#ffd98a" stop-opacity="0.62" /><stop offset="0.45" stop-color="#ffc561" stop-opacity="0.2" /><stop offset="1" stop-color="#04140f" stop-opacity="0.62" /></radialGradient>
      </defs>
      <Room />
      <Chair x={132} y={436} /><Chair x={588} y={436} flip /><Chair x={262} y={372} /><Chair x={458} y={372} flip />
      <path d="M330 480h60l18 124h-96Z" fill="#38200f" /><ellipse cx="360" cy="604" rx="104" ry="13" fill="#2c170b" />
      <ellipse cx="360" cy="442" rx="290" ry="122" fill="#2c170b" /><ellipse cx="360" cy="428" rx="290" ry="122" fill="#8a5432" /><ellipse cx="360" cy="425" rx="268" ry="110" fill="#15705a" />
      <ellipse cx="360" cy="434" rx="206" ry="96" fill="#38200f" opacity="0.55" />
      {hex}
      {[...men].sort((a, b) => a[2] - b[2]).map(([t, x, y, seat]) => <Man key={`${x}`} t={t} x={x} y={y} size={t === 'p' ? 46 : 60} fill={SEATS[seat]!} line="#1d0f07" />)}
      <Tea x={132} y={400} /><Tea x={588} y={402} /><Tea x={196} y={500} s={1.15} /><Tea x={532} y={498} s={1.15} />
      {/* The lamp over the table */}
      <path d="M360 0v112" stroke="#1c0f07" stroke-width="5" /><path d="M284 176c6-44 38-66 76-66s70 22 76 66Z" fill="#a7301b" stroke="#4d130a" stroke-width="4" stroke-linejoin="round" />
      <path d="M284 176h152" stroke="#e0b456" stroke-width="6" stroke-linecap="round" /><ellipse cx="360" cy="181" rx="54" ry="9" fill="#ffe9b0" />
      <rect width="720" height="620" fill="url(#isik)" />
    </svg>
  );
}

function WindowTable() {
  // The board lies on the table: rows get shorter towards the window.
  const left = (v: number) => 262 - 50 * v, right = (v: number) => 458 + 50 * v, depth = (v: number) => 400 + 74 * v ** 1.18;
  const at = (u: number, v: number) => `${(left(v) + (right(v) - left(v)) * u).toFixed(1)} ${depth(v).toFixed(1)}`;
  const cells: preact.JSX.Element[] = [];
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    cells.push(<path key={`${r}${f}`} fill={(r + f) % 2 ? '#a87b55' : '#f0e3c6'} d={`M${at(f / 8, r / 8)}L${at((f + 1) / 8, r / 8)}L${at((f + 1) / 8, (r + 1) / 8)}L${at(f / 8, (r + 1) / 8)}Z`} />);
  }
  // A position from an open game, thin enough to stay readable.
  const men: [PieceType, 'w' | 'b', number, number][] = [
    ['r', 'b', 0, 0], ['k', 'b', 6, 0], ['r', 'b', 5, 0], ['p', 'b', 1, 1], ['p', 'b', 5, 1], ['p', 'b', 6, 1], ['q', 'b', 3, 2], ['n', 'b', 2, 2], ['p', 'b', 4, 3],
    ['p', 'w', 4, 4], ['b', 'w', 2, 4], ['n', 'w', 5, 5], ['p', 'w', 1, 6], ['p', 'w', 6, 6], ['q', 'w', 3, 6], ['r', 'w', 0, 7], ['k', 'w', 6, 7],
  ];
  return (
    <svg class="yer-resim" viewBox="0 0 720 620" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="gok" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#27406b" /><stop offset="0.6" stop-color="#8a6f8d" /><stop offset="1" stop-color="#f0a86c" /></linearGradient>
        <radialGradient id="aksam" cx="0.5" cy="0.3" r="0.72"><stop offset="0" stop-color="#ffcf9c" stop-opacity="0.2" /><stop offset="0.55" stop-color="#0b2a24" stop-opacity="0.1" /><stop offset="1" stop-color="#04140f" stop-opacity="0.66" /></radialGradient>
      </defs>
      <Room />
      <rect x="136" y="26" width="448" height="286" rx="4" fill="#3a1f10" /><rect x="152" y="42" width="416" height="254" fill="url(#gok)" />
      {/* Roofs across the street */}
      <path fill="#2b2f4a" d="M152 296v-86l34-22 40 24v-40h52v30l34-20 44 28v-54h16v-20h8v20h14v52l40-22 36 22v-34h46v40l52-26V296H152Z" />
      {[[192, 226], [246, 196], [300, 234], [384, 214], [430, 236], [484, 206], [536, 240]].map(([x, y]) => <rect key={x} x={x} y={y} width="13" height="17" fill="#ffce78" />)}
      <path d="M360 42v254M152 128h416" stroke="#3a1f10" stroke-width="11" /><path d="M152 296h416" stroke="#6f4227" stroke-width="10" />
      <text x="256" y="101" text-anchor="middle" font-size="42" class="cam-yazi">Çay</text><text x="464" y="101" text-anchor="middle" font-size="42" class="cam-yazi">Kahve</text>
      {/* Half curtain on a brass rod */}
      <path d="M150 208h420" stroke="#d9a441" stroke-width="5" stroke-linecap="round" />
      <path fill="#f3e9d2" opacity="0.9" d="M154 210h92c-4 30-2 60-12 88h-80Z" /><path fill="#f3e9d2" opacity="0.9" d="M566 210h-92c4 30 2 60 12 88h80Z" />
      <path fill="none" stroke="#cdbb93" stroke-width="2.5" d="M176 212c0 28-4 56-6 84M200 212c0 28-2 56-4 84M224 212c0 28-2 56-6 84M544 212c0 28 4 56 6 84M520 212c0 28 2 56 4 84M496 212c0 28 2 56 6 84" />
      {/* Geranium on the sill */}
      <path fill="#b4552d" stroke="#5e2510" stroke-width="3" d="M276 268h40l-6 32h-28Z" />
      <path fill="#2f7d4b" d="M296 270c-26 2-30-16-18-20-10-14 8-24 16-12 6-14 26-8 20 6 16 2 10 24-6 20Z" /><path fill="#d6303d" d="M280 244a7 7 0 1 1 1 0ZM298 234a7.500 7.500 0 1 1 1 0ZM314 246a6.500 6.500 0 1 1 1 0Z" />
      <Chair x={150} y={444} /><Chair x={570} y={444} flip />
      <path d="M344 500h32l8 100h-48Z" fill="#241208" /><path d="M280 606c20-16 50-14 80-14s60-2 80 14" stroke="#241208" stroke-width="13" fill="none" stroke-linecap="round" />
      <path d="M196 402h328l56 98H140Z" fill="#8a5432" /><path d="M140 500h440v15H140Z" fill="#4c2a18" /><path d="M196 402h328l3 5H193Z" fill="#b57a4e" />
      <path fill="#38200f" d="M255 396h210l54 84H201Z" />{cells}
      {men.map(([t, c, f, r]) => {
        const v = (r + 0.72) / 8, x = left(v) + (right(v) - left(v)) * ((f + 0.5) / 8);
        return <Man key={`${f}${r}`} t={t} x={x} y={depth(v)} size={(t === 'p' ? 27 : 36) * (1 + 0.42 * v)} fill={c === 'w' ? '#fdf6e4' : '#33231a'} line={c === 'w' ? '#3a2415' : '#0f0805'} />;
      })}
      <Tea x={186} y={476} s={1.05} /><Tea x={540} y={444} s={0.9} />
      <rect width="720" height="620" fill="url(#aksam)" />
    </svg>
  );
}
