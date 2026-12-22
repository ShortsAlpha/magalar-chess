import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { TargetedKeyboardEvent, TargetedPointerEvent } from 'preact';
import type { BoardArrow, BoardMark, BoardMove, BoardProps, Color, PieceType, PromotionType, Square } from '@shared/classic/types';
import { piece as pieceName } from '@shared/classic/tr';
import { castles, rights } from './castle';
import { ClassMark } from './marks';
import { follow, readFen, type Men } from './men';
import { PieceSvg } from './pieces';
import './board.css';

const FILES = 'abcdefgh';
const xy = (s: Square, turned: boolean) => {
  const f = FILES.indexOf(s[0]!), r = Number(s[1]) - 1;
  return turned ? { x: 7 - f, y: r } : { x: f, y: 7 - r };
};
const squareAt = (x: number, y: number, turned: boolean): Square | null =>
  x < 0 || y < 0 || x > 7 || y > 7 ? null : `${FILES[turned ? 7 - x : x]}${turned ? y + 1 : 8 - y}` as Square;
const ALL = Array.from({ length: 64 }, (_, i) => `${FILES[i % 8]}${8 - (i >> 3)}` as Square);

/** Where a piece could ever go, for premoves: blockers do not count, they may be gone by then. */
function reach(s: Square, t: PieceType, c: Color, fen: string): Square[] {
  const a = xy(s, false);
  return ALL.filter((q) => {
    const b = xy(q, false), dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    if (!dx && !dy) return false;
    const up = (a.y - b.y) * (c === 'w' ? 1 : -1);
    switch (t) {
      case 'n': return dx * dy === 2;
      case 'b': return dx === dy;
      case 'r': return !dx || !dy;
      case 'q': return dx === dy || !dx || !dy;
      case 'k': return Math.max(dx, dy) === 1 || rights(fen, c).includes(q);
      case 'p': return (up === 1 && dx <= 1) || (up === 2 && !dx && a.y === (c === 'w' ? 6 : 1));
    }
  });
}

interface Drag { square: Square; id: number; pointer: number; x: number; y: number; moved: boolean; was: boolean; touch: boolean }

/**
 * An ordinary chess board: drag, tap-tap or keyboard. It shows the position it is given and reports moves;
 * the owner answers with a new `fen`. Pieces glide to wherever the next position has them, also over several moves.
 */
export function Board(props: BoardProps) {
  const { fen, orientation, lastMove, check, legal, onMove, premove, onPremove, arrows = [], marks = [], badge, coordinates = true, animate = true, label } = props;
  const turned = orientation === 'b';
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  const [picked, setPicked] = useState<Square | null>(null);
  const [over, setOver] = useState<Square | null>(null);
  const [promoting, setPromoting] = useState<BoardMove | null>(null);
  const [cursor, setCursor] = useState<Square | null>(null);
  const [drawn, setDrawn] = useState<{ arrows: BoardArrow[]; marks: BoardMark[] }>({ arrows: [], marks: [] });
  const drag = useRef<Drag | null>(null);
  const drawing = useRef<{ from: Square; pointer: number } | null>(null);
  /** The piece just dropped by hand is already where it belongs. */
  const dropped = useRef<Square | null>(null);

  // Whole pixels per square, so edges stay sharp.
  useLayoutEffect(() => {
    const el = frame.current!;
    const fit = () => { const dpr = devicePixelRatio || 1; setSize(Math.floor((el.clientWidth * dpr) / 8) * 8 / dpr); };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const men = useRef<Men>({ fen: '', list: [], gone: [] });
  if (men.current.fen !== fen) men.current = follow(men.current, fen, lastMove ?? null);
  const list = men.current.list;
  const at = useMemo(() => new Map(list.map((m) => [m.square, m])), [list]);

  useEffect(() => { setPicked(null); setPromoting(null); setOver(null); setDrawn({ arrows: [], marks: [] }); dropped.current = null; }, [fen]);

  const waiting = !legal?.size && !!onPremove;
  const movable = !!legal?.size || waiting;
  const targets = (s: Square): Square[] => {
    if (legal?.size) return legal.get(s) ?? [];
    const m = at.get(s);
    return waiting && m?.c === orientation ? reach(s, m.t, m.c, fen) : [];
  };
  const holds = (s: Square) => (legal?.size ? legal.has(s) : waiting && at.get(s)?.c === orientation);
  const options = picked ? targets(picked) : [];
  const rok = picked ? castles(picked, options, at) : [];
  /** The square a man really goes to when let go on `to`: a king dropped on his own rook castles. */
  const aim = (from: Square, to: Square): Square | null => {
    const all = targets(from);
    return all.includes(to) ? to : castles(from, all, at).find((c) => c.onto && c.rook === to)?.to ?? null;
  };

  function commit(from: Square, onto: Square): boolean {
    const to = aim(from, onto);
    if (!to) return false;
    setPicked(null);
    if (waiting) { onPremove?.({ from, to }); return true; }
    const m = at.get(from);
    if (m?.t === 'p' && (to[1] === '8' || to[1] === '1')) { setPromoting({ from, to }); return true; }
    onMove?.({ from, to });
    return true;
  }

  // ---- pointer ----

  const place = (e: { clientX: number; clientY: number }) => {
    // The board itself: up to seven pixels of the frame may be left over at its sides.
    const box = frame.current!.firstElementChild!.getBoundingClientRect();
    const cell = size / 8;
    return { square: squareAt(Math.floor((e.clientX - box.left) / cell), Math.floor((e.clientY - box.top) / cell), turned), x: e.clientX - box.left, y: e.clientY - box.top, cell };
  };
  const node = (id: number) => frame.current!.querySelector<HTMLElement>(`[data-tas="${id}"]`);

  function down(e: TargetedPointerEvent<HTMLDivElement>): void {
    if (promoting) return;
    const { square } = place(e);
    if (!square) return;
    if (e.button === 2) { drawing.current = { from: square, pointer: e.pointerId }; frame.current!.setPointerCapture(e.pointerId); return; }
    if (e.button !== 0 || !e.isPrimary) return;
    setCursor(null);
    if (drawn.arrows.length || drawn.marks.length) setDrawn({ arrows: [], marks: [] });
    if (premove && onPremove) onPremove(null);
    if (picked && picked !== square && commit(picked, square)) { e.preventDefault(); return; }
    if (!movable || !holds(square)) { setPicked(null); return; }
    e.preventDefault();
    const m = at.get(square)!;
    drag.current = { square, id: m.id, pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false, was: picked === square, touch: e.pointerType === 'touch' };
    frame.current!.setPointerCapture(e.pointerId);
    setPicked(square);
  }
  function move(e: TargetedPointerEvent<HTMLDivElement>): void {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < (d.touch ? 8 : 4)) return;
    d.moved = true;
    const { square, x, y, cell } = place(e);
    const el = node(d.id);
    if (el) {
      el.classList.add('elde');
      // Under a finger the piece grows and rises, or nobody could see where it lands.
      el.style.transform = `translate(${x - cell / 2}px, ${y - cell / 2 - (d.touch ? cell * 0.75 : 0)}px) scale(${d.touch ? 1.55 : 1.12})`;
    }
    setOver(square && square !== d.square && aim(d.square, square) ? square : null);
  }
  function up(e: TargetedPointerEvent<HTMLDivElement>): void {
    const pen = drawing.current;
    if (pen && pen.pointer === e.pointerId) {
      drawing.current = null;
      const { square } = place(e);
      if (square) draw(pen.from, square);
      return;
    }
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    setOver(null);
    const el = node(d.id);
    const rest = () => { if (el) { el.classList.remove('elde'); el.style.transform = spot(d.square); } };
    if (!d.moved) { if (d.was) setPicked(null); return; }
    const on = place(e).square;
    const square = on && on !== d.square ? aim(d.square, on) : null;
    if (e.type === 'pointerup' && square) {
      const promo = !waiting && at.get(d.square)?.t === 'p' && /[18]/.test(square[1]!);
      if (!waiting && !promo) dropped.current = square;
      el?.classList.remove('elde');
      if (el && !waiting && !promo) { el.classList.add('hemen'); el.style.transform = spot(square); } else rest();
      commit(d.square, square);
      // Nobody took the move: put the piece back.
      if (!waiting && !promo) requestAnimationFrame(() => requestAnimationFrame(() => { if (men.current.list.some((m) => m.id === d.id && m.square === d.square)) rest(); el?.classList.remove('hemen'); }));
      return;
    }
    rest();
    setPicked(null);
  }
  function draw(from: Square, to: Square): void {
    setDrawn((old) => {
      if (from === to) {
        const had = old.marks.some((m) => m.square === from);
        return { ...old, marks: had ? old.marks.filter((m) => m.square !== from) : [...old.marks, { square: from, tone: 'user' }] };
      }
      const had = old.arrows.some((a) => a.from === from && a.to === to);
      return { ...old, arrows: had ? old.arrows.filter((a) => a.from !== from || a.to !== to) : [...old.arrows, { from, to, tone: 'user' }] };
    });
  }

  // ---- keyboard ----

  function key(e: TargetedKeyboardEvent<HTMLDivElement>): void {
    if (!movable || promoting || e.ctrlKey || e.metaKey || e.altKey) return;
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const here = cursor ?? picked ?? lastMove?.to ?? (turned ? 'e7' : 'e2');
    if (step[e.key]) {
      const { x, y } = xy(here, turned);
      const next = squareAt(x + step[e.key]![0], y + step[e.key]![1], turned);
      setCursor(cursor ? next ?? here : here);
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (!cursor) setCursor(here);
      else if (picked && picked !== cursor && commit(picked, cursor)) { /* played */ } else setPicked(picked === cursor || !holds(cursor) ? null : cursor);
    } else if (e.key === 'Escape') {
      if (!picked && !cursor && !premove) return;
      setPicked(null); setCursor(null); onPremove?.(null);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  const spoken = cursor ? `${cursor}${at.has(cursor) ? `, ${at.get(cursor)!.c === 'w' ? 'beyaz' : 'siyah'} ${pieceName(at.get(cursor)!.t)}` : ', boş'}${picked === cursor ? ', seçili' : rok.some((c) => c.to === cursor || (c.onto && c.rook === cursor)) ? ', rok' : options.includes(cursor) ? ', buraya oynanabilir' : ''}` : '';

  // ---- drawing ----

  const spot = (s: Square) => { const { x, y } = xy(s, turned); return `translate(${x * 100}%, ${y * 100}%)`; };
  const cellStyle = (s: Square) => ({ transform: spot(s) });
  const shown = [...arrows, ...drawn.arrows];

  return (
    <div
      class={`kt${movable ? ' oynanir' : ''}`} ref={frame} role={movable ? 'application' : 'img'} aria-label={label ?? 'Satranç tahtası'} tabIndex={movable ? 0 : -1}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} onBlur={() => setCursor(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div class="kt-ic" style={{ width: `${size}px`, height: `${size}px` }}>
        <div class="kt-kareler" />
        {lastMove && [lastMove.from, lastMove.to].map((s) => <i key={s} class="kt-kare son" style={cellStyle(s)} />)}
        {marks.concat(drawn.marks).map((m) => <i key={m.square + m.tone} class={`kt-kare isaret ${m.tone}`} style={cellStyle(m.square)} />)}
        {premove && [premove.from, premove.to].map((s) => <i key={s} class="kt-kare onhamle" style={cellStyle(s)} />)}
        {check && <i class="kt-kare sah" style={cellStyle(check)} />}
        {picked && <i class="kt-kare secili" style={cellStyle(picked)} />}
        {over && <i class="kt-kare ustunde" style={cellStyle(over)} />}
        {options.map((s) => (rok.some((c) => c.to === s) && !at.has(s) ? null : <i key={s} class={`kt-kare ${at.has(s) ? 'alir' : 'gider'}`} style={cellStyle(s)} />))}
        {rok.map((c) => !at.has(c.to) && <i key={`r${c.to}`} class="kt-kare rok" style={cellStyle(c.to)}><PieceSvg c={at.get(picked!)!.c} t="r" /></i>)}
        {rok.map((c) => c.onto && <i key={`r${c.rook}`} class="kt-kare rok-kale" style={cellStyle(c.rook)} />)}
        {coordinates && size > 0 && <Coordinates turned={turned} />}

        {men.current.gone.map((m) => <span key={`g${m.id}`} class={`kt-tas giden${animate ? '' : ' hemen'}`} style={cellStyle(m.square)}><PieceSvg c={m.c} t={m.t} /></span>)}
        {list.map((m) => (
          <span
            key={m.id} data-tas={m.id} style={cellStyle(m.square)}
            class={`kt-tas${m.fresh ? ' gelen' : ''}${!animate || dropped.current === m.square ? ' hemen' : ''}`}
          >
            <PieceSvg c={m.c} t={m.t} />
          </span>
        ))}

        {shown.length > 0 && <Arrows list={shown} turned={turned} />}
        {badge && <span key={badge.square + badge.cls} class="kt-rozet" style={cellStyle(badge.square)}><ClassMark cls={badge.cls} /></span>}
        {cursor && <i class="kt-kare imlec" style={cellStyle(cursor)} />}
        {promoting && (
          <Promotion
            move={promoting} turned={turned}
            onPick={(promotion) => { setPromoting(null); if (promotion) onMove?.({ ...promoting, promotion }); }}
          />
        )}
      </div>
      {movable && <span class="gizli-yazi" aria-live="polite">{spoken}</span>}
    </div>
  );
}

/** A still, small board for cards and lists. */
export function MiniBoard({ fen, orientation, lastMove, arrows, badge }: Pick<BoardProps, 'fen' | 'orientation' | 'lastMove' | 'arrows' | 'badge'>) {
  const turned = orientation === 'b';
  const list = useMemo(() => readFen(fen), [fen]);
  const spot = (s: Square) => { const { x, y } = xy(s, turned); return { transform: `translate(${x * 100}%, ${y * 100}%)` }; };
  return (
    <div class="kt kucuk" aria-hidden="true">
      <div class="kt-ic">
        <div class="kt-kareler" />
        {lastMove && [lastMove.from, lastMove.to].map((s) => <i key={s} class="kt-kare son" style={spot(s)} />)}
        {list.map((m) => <span key={m.square} class="kt-tas hemen" style={spot(m.square)}><PieceSvg c={m.c} t={m.t} /></span>)}
        {arrows && arrows.length > 0 && <Arrows list={arrows} turned={turned} />}
        {badge && <span class="kt-rozet" style={spot(badge.square)}><ClassMark cls={badge.cls} /></span>}
      </div>
    </div>
  );
}

function Coordinates({ turned }: { turned: boolean }) {
  return (
    <div class="kt-koordinat" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <>
          <span key={`f${i}`} class={i % 2 ? 'acikta' : 'koyuda'} style={{ left: `${i * 12.5}%`, bottom: 0 }}>{FILES[turned ? 7 - i : i]}</span>
          <span key={`r${i}`} class={`sira ${i % 2 ? 'acikta' : 'koyuda'}`} style={{ top: `${i * 12.5}%`, right: 0 }}>{turned ? i + 1 : 8 - i}</span>
        </>
      ))}
    </div>
  );
}

function Arrows({ list, turned }: { list: readonly BoardArrow[]; turned: boolean }) {
  return (
    <svg class="kt-oklar" viewBox="0 0 8 8" aria-hidden="true">
      {list.map((a) => {
        const p = xy(a.from, turned), q = xy(a.to, turned);
        const dx = q.x - p.x, dy = q.y - p.y, long = Math.hypot(dx, dy) || 1;
        const w = 0.07 + 0.09 * Math.min(1, Math.max(0, a.weight ?? 1));
        const head = w * 2.6;
        const tail = 0.32, body = long - tail - head - 0.06;
        // Drawn along the x axis, then turned into place.
        const d = `M0 ${-w / 2 * 1.1}H${body}V${-head * 0.72}L${body + head * 1.15} 0 ${body} ${head * 0.72}V${w / 2 * 1.1}H0Z`;
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        return <path key={a.from + a.to + a.tone} class={`ok ${a.tone}`} d={d} transform={`translate(${p.x + 0.5 + (dx / long) * tail} ${p.y + 0.5 + (dy / long) * tail}) rotate(${angle})`} />;
      })}
    </svg>
  );
}

function Promotion({ move, turned, onPick }: { move: BoardMove; turned: boolean; onPick: (t: PromotionType | null) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  const c: Color = move.to[1] === '8' ? 'w' : 'b';
  const { x, y } = xy(move.to, turned);
  return (
    <div class="kt-terfi" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onPick(null); }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onPick(null); }}>
      <div class="kt-terfi-secim" role="group" aria-label="Piyon neye dönüşsün?" style={{ left: `${x * 12.5}%`, ...(y === 0 ? { top: 0 } : { bottom: 0 }), flexDirection: y === 0 ? 'column' : 'column-reverse' }}>
        {(['q', 'n', 'r', 'b'] as const).map((t, i) => (
          <button key={t} type="button" ref={i ? undefined : first} aria-label={pieceName(t)} onClick={() => onPick(t)}><PieceSvg c={c} t={t} /></button>
        ))}
      </div>
    </div>
  );
}
