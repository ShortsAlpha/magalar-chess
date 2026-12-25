import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { checkSquare, legalTargets, tryMove, type PlayedMove } from '@shared/classic/rules';
import { START_FEN, type BoardMove, type Color, type PieceType, type Square, type Uci } from '@shared/classic/types';
import { castOf, type DrinkKind } from '@shared';
import { fit, cx } from '../../ui/bits';
import { Portrait } from '../../ui/Portrait';
import { Drink, MyDrink } from '../../ui/Drink';
import { Says } from '../../ui/Chat';
import type { Said } from '../../ui/talk';
import { Board } from '../board/Board';
import { Figurine } from '../board/pieces';
import { MoveList } from '../review/MoveList';
import { sips } from './cups';
import { botFate, botTalk, whoSits } from './who';
import { hurry } from '../sounds';

export interface Player {
  name: string; side: Color; /** As it is shown, see `eloText`. */ rating?: string | undefined; you?: boolean;
  /** Short state beside the name: "bağlantısı koptu", "düşünüyor". */
  note?: string; away?: boolean;
  /** Milliseconds left, asked again and again; null without a clock. */
  left: (() => number | null) | null; running: boolean;
  /** What stands next to the clock. Mine can be sipped and changed. */
  /** Just said in the chat; shows for a few seconds. */
  said?: Said | undefined;
  drink?: { kind: DrinkKind; sip?: () => void; pick?: (kind: DrinkKind) => void };
}

/** The game so far as positions. Only what is new is worked out. */
export function useMoves(ucis: readonly Uci[]): PlayedMove[] {
  const kept = useRef<PlayedMove[]>([]);
  return useMemo(() => {
    let same = 0;
    while (same < ucis.length && kept.current[same]?.uci === ucis[same]) same++;
    const out = kept.current.slice(0, same);
    for (const u of ucis.slice(same)) out.push(tryMove(out.at(-1)?.after ?? START_FEN, u)!);
    kept.current = out;
    return out;
  }, [ucis]);
}

/** The board with a player at each side, and one panel for everything else. Shared by friend and bot games. */
export function Duel({ moves, orientation, white, black, movable, premove, onMove, onPremove, panel, actions, base, beside, unread = null }: {
  moves: PlayedMove[]; orientation: Color; white: Player; black: Player; /** It is my turn. */ movable: boolean;
  premove?: BoardMove | null; onMove?: (m: BoardMove) => void; onPremove?: (m: BoardMove | null) => void;
  /** The chat: to the right of everything, or wherever it puts itself. */ beside?: ComponentChildren;
  /** No room for that: it shares the column with the moves, behind a tab with this counter. */ unread?: number | null;
  panel?: ComponentChildren; actions?: ComponentChildren; /** Seconds each side began with; null without a clock. */ base: number | null;
}) {
  /** Looking back at an earlier position; null: the game as it stands. */
  const [back, setBack] = useState<number | null>(null);
  const [turned, setTurned] = useState(false);
  const total = moves.length;
  useEffect(() => setBack(null), [total]);
  const at = back === null || back >= total ? total : back;
  const now = at === total;
  const fen = at ? moves[at - 1]!.after : START_FEN;
  const last = at ? moves[at - 1]! : null;
  const legal = useMemo(() => (movable && now ? legalTargets(fen) : new Map<Square, Square[]>()), [fen, movable, now]);
  const check = useMemo(() => checkSquare(fen), [fen]);
  const [talking, setTalking] = useState(false);
  const shared = unread !== null, chatHere = shared && talking;
  // Enter starts writing, as it does where the chat is always in sight.
  useEffect(() => {
    if (!shared || talking) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.defaultPrevented || (e.target !== document.body && e.target !== document.documentElement)) return;
      e.preventDefault();
      setTalking(true);
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.k-yan .sohbet input')?.focus());
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [shared, talking]);
  const side: Color = turned ? (orientation === 'w' ? 'b' : 'w') : orientation;
  const go = (n: number) => setBack(n >= total ? null : Math.max(0, n));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || (e.target as Element).closest?.('input, textarea, dialog, .kt')) return;
      if (e.key === 'ArrowLeft') go(at - 1); else if (e.key === 'ArrowRight') go(at + 1);
      else if (e.key === 'Home') go(0); else if (e.key === 'End') go(total);
      else if (e.key.toLowerCase() === 'f') setTurned((v) => !v); else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const foe = [white, black].find((p) => !p.you), them = foe && whoSits(foe.name, false);
  const fate = foe && them && 'cast' in them ? botFate(them.cast, foe.side) : null;
  const seat = (c: Color) => <Seat player={c === 'w' ? white : black} fen={fen} base={base} />;
  return (
    <div class="k-masa k-oyun">
      <div class="k-tahta-yani">
        {seat(side === 'w' ? 'b' : 'w')}
        <div class="k-tahta duz">
          <Board
            fen={fen} orientation={side} legal={legal} check={check} lastMove={last && { from: last.from, to: last.to }}
            {...(onMove ? { onMove } : {})} premove={now && premove ? premove : null} {...(onPremove && now ? { onPremove } : {})}
            label={now ? 'Oyun tahtası' : `${at}. yarım hamleden sonraki konum`}
          />
        </div>
        {seat(side)}
      </div>
      <div class="k-yan">
        {fate && them && <Portrait {...them} size={76} lost={fate === 'lost'} class="k-son-yuz" />}
        {panel}
        {shared && (
          <div class="k-yan-sekme" role="group" aria-label="Yan sütun">
            <button type="button" aria-pressed={!talking} onClick={() => setTalking(false)}>Hamleler</button>
            <button type="button" aria-pressed={talking} onClick={() => setTalking(true)}>Sohbet{unread > 0 && !talking && <b class="k-sayi">{unread}</b>}</button>
          </div>
        )}
        {chatHere ? beside : <div class="k-dizin">
          {total ? <MoveList moves={moves} startFen={START_FEN} review={null} at={at} onGo={go} /> : <p class="k-ilk">Hamleler burada birikecek.</p>}
        </div>}
        <nav class="k-gezinti" aria-label="Oyun">
          <button type="button" class="k-tus" aria-label="Önceki hamle" disabled={!at} onClick={() => go(at - 1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5l-9 7 9 7Z" /></svg></button>
          <button type="button" class={cx('k-tus', !now && 'k-geride')} aria-label={now ? 'Sonraki hamle' : 'Oyuna dön'} title={now ? undefined : 'Oyuna dön'} disabled={now} onClick={() => go(total)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 5v14M5 5l9 7-9 7Z" /></svg></button>
          {actions}
          <button type="button" class="k-tus k-cevir" aria-label="Tahtayı çevir" title="Tahtayı çevir" onClick={() => setTurned((v) => !v)}><svg viewBox="0 0 24 24" class="cizgili" aria-hidden="true"><path d="M7 4v13m0 0-3.500-3.500M7 17l3.500-3.500M17 20V7m0 0-3.500 3.500M17 7l3.500 3.500" /></svg></button>
        </nav>
      </div>
      {!shared && beside}
    </div>
  );
}

const FULL: Record<Exclude<PieceType, 'k'>, number> = { q: 1, r: 2, b: 2, n: 2, p: 8 };
const WORTH: Record<Exclude<PieceType, 'k'>, number> = { q: 9, r: 5, b: 3, n: 3, p: 1 };
/** What this side has taken, and by how much it leads. Promoted pieces are not mistaken for taken ones. */
export function booty(fen: string, side: Color): { taken: PieceType[]; lead: number } {
  const men = fen.split(' ')[0]!;
  const count = (t: string) => men.split(t).length - 1;
  const taken: PieceType[] = [];
  let lead = 0;
  for (const t of ['q', 'r', 'b', 'n', 'p'] as const) {
    const theirs = count(side === 'w' ? t : t.toUpperCase()), mine = count(side === 'w' ? t.toUpperCase() : t);
    for (let i = theirs; i < FULL[t]; i++) taken.push(t);
    lead += (mine - theirs) * WORTH[t];
  }
  return { taken, lead };
}

function Seat({ player, fen, base }: { player: Player; fen: string; base: number | null }) {
  const { taken, lead } = useMemo(() => booty(fen, player.side), [fen, player.side]);
  const who = whoSits(player.name, !!player.you);
  const cast = 'cast' in who ? who.cast : null;
  return (
    <div class={cx('k-yer', player.side, player.running && 'sirada', player.away && 'uzakta')}>
      <i class="k-renk" role="img" aria-label={player.side === 'w' ? 'Beyaz' : 'Siyah'} />
      <Portrait {...who} size={42} color={player.side === 'w' ? '#8a5a12' : '#2b1c14'} lost={!!cast && botFate(cast, player.side) === 'lost'} />
      <div class="k-yer-ad">
        <b class={cx('isim', fit(player.name))} title={player.name}>{cast ? <><span class="k-lakap">{player.name.slice(0, -castOf(cast).short.length)}</span>{castOf(cast).short}</> : player.name}</b>
        <small>{player.note ?? (player.you ? <><span class={cx(!!player.rating && 'k-sen')}>sen</span>{player.rating}</> : player.rating ?? '')}</small>
      </div>
      <span class={`k-alinan ${player.side === 'w' ? 's' : 'b'}`} aria-label={taken.length ? `Aldığı taş sayısı ${taken.length}` : undefined}>
        {taken.map((t, i) => <i key={i} class={i && taken[i - 1] !== t ? 'yeni' : undefined}><Figurine t={t} /></i>)}
        {lead > 0 && <b>+{lead}</b>}
      </span>
      {player.drink && (
        <span class="k-icecek">
          {player.drink.sip && player.drink.pick
            ? <MyDrink kind={player.drink.kind} idle="full" sips={sips.value[player.side]} onSip={player.drink.sip} onPick={player.drink.pick} />
            : <Drink kind={player.drink.kind} idle="full" sips={sips.value[player.side]} />}
        </span>
      )}
      {player.left && <Clock left={player.left} running={player.running} base={base ?? 0} mine={!!player.you} />}
      <Says said={player.said ?? (cast ? botTalk.bubbles.value[cast] : undefined)} />
    </div>
  );
}

/** Hours when there are any, tenths in the last twenty seconds. */
export function clockText(ms: number): string {
  if (ms < 20_000) { const t = Math.floor(ms / 100); return `0:${String(Math.floor(t / 10)).padStart(2, '0')}.${t % 10}`; }
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
function Clock({ left, running, base, mine }: { left: () => number | null; running: boolean; base: number; mine: boolean }) {
  const [, redraw] = useState(0);
  const warned = useRef(false);
  const ms = left() ?? 0;
  const text = clockText(ms);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => redraw((n) => n + 1), 100);
    return () => clearInterval(timer);
  }, [running]);
  const short = ms < Math.min(60, Math.max(20, base / 10)) * 1000;
  useEffect(() => {
    // One quiet knock when my own time gets short, not a countdown.
    if (short && running && mine && !warned.current) { warned.current = true; hurry(); }
    if (!short) warned.current = false;
  }, [short, running, mine]);
  // Every digit in a cell of its own, and room for the longest text of this game, so nothing moves while it runs.
  return (
    <time class={cx('k-saat', base >= 3600 && 'uzun-saat', running && 'isler', short && 'az')} role="timer" aria-label={`${mine ? 'Senin' : 'Rakibin'} süresi ${text}`}>
      {[...text].map((c, i) => <i key={text.length - i} class={/\d/.test(c) ? undefined : 'ince'}>{c}</i>)}
    </time>
  );
}

/** A button that asks once more before it acts. */
export function Sure({ children, again, onSure, disabled }: { children: ComponentChildren; again: string; onSure: () => void; disabled?: boolean }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(false), 3500);
    return () => clearTimeout(timer);
  }, [asking]);
  return (
    <button type="button" class={cx('dugme', asking ? 'k-emin' : 'ikincil')} disabled={disabled} onClick={() => { if (asking) { setAsking(false); onSure(); } else setAsking(true); }}>
      {asking ? again : children}
    </button>
  );
}
