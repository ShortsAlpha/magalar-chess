import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { scoreText } from '@shared/classic/maths';
import { Pos, uciOf, walk } from '@shared/classic/pos';
import { plyNumber } from '@shared/classic/review';
import { checkSquare, gameStatus, legalTargets, tryMove, turnOf, writePgn, type PlayedMove } from '@shared/classic/rules';
import type { BoardArrow, Color, EngineLine, Square, Uci } from '@shared/classic/types';
import { Button, cx } from '../../ui/bits';
import * as hear from '../sounds';
import { Board } from '../board/Board';
import { Engine, engineState } from '../engine';
import { EvalBar } from './EvalBar';
import { San } from './Text';

export interface FreeStart { /** Half-moves of the game already played. */ at: number }

interface Node { move: PlayedMove | null; fen: string; ply: number; parent: Node | null; kids: Node[] }
const root = (fen: string): Node => ({ move: null, fen, ply: 0, parent: null, kids: [] });
function add(to: Node, move: PlayedMove): Node {
  const had = to.kids.find((k) => k.move!.uci === move.uci);
  if (had) return had;
  const node: Node = { move, fen: move.after, ply: to.ply + 1, parent: to, kids: [] };
  to.kids.push(node);
  return node;
}
const path = (n: Node): Node[] => { const out: Node[] = []; for (let x: Node | null = n; x?.move; x = x.parent) out.unshift(x); return out; };
/** The tree outlives a visit to another tab. */
const kept = new WeakMap<object, Node>();
const ends = (uci: Uci) => ({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square });

/** The position with the other side to move, or null when that makes no sense (in check). */
function passed(fen: string): string | null {
  if (checkSquare(fen)) return null;
  const [board, turn, castling, , half, full] = fen.split(' ');
  return [board, turn === 'w' ? 'b' : 'w', castling, '-', half, full].join(' ');
}

export function FreeBoard({ start, startFen, moves, orientation, title, onFlip, onBack }: {
  start: FreeStart; startFen: string; moves: PlayedMove[]; orientation: Color; title: string; onFlip: () => void; onBack?: (at: number) => void;
}) {
  const [tree, setTree] = useState<Node>(() => {
    let r = kept.get(moves);
    if (!r) { r = root(startFen); let n = r; for (const m of moves) n = add(n, m); kept.set(moves, r); }
    return r;
  });
  const [now, setNow] = useState<Node>(() => { let n = tree; for (let i = 0; i < start.at && n.kids[0]; i++) n = n.kids[0]; return n; });
  const [on, setOn] = useState(true);
  const [count, setCount] = useState(3);
  const [threat, setThreat] = useState(false);
  const [said, setSaid] = useState('');
  const [entry, setEntry] = useState('');
  const line = path(now);
  const status = useMemo(() => gameStatus(tree.fen, line.map((n) => n.move!.uci)), [now, tree]);
  // Repetition and fifty moves end a game, not an analysis.
  const over = status.reason === 'mate' || status.reason === 'stalemate' || status.reason === 'material';
  const empty = threat ? passed(now.fen) : null;
  const { lines, depth, failed } = useLive(on && !over, empty ?? tree.fen, empty ? [] : line.map((n) => n.move!.uci), empty ? 1 : count);
  const legal = useMemo(() => legalTargets(now.fen), [now]);

  const go = (n: Node | undefined | null) => { if (!n) return; if (n.move && n !== now) hear.move(n.move.san); setNow(n); setThreat(false); };
  const play = (ucis: Uci[]) => { let n = now; for (const u of ucis) { const m = tryMove(n.fen, u); if (!m) break; n = add(n, m); } go(n); };
  const end = () => { let n = now; while (n.kids[0]) n = n.kids[0]; go(n); };
  const remove = () => { const p = now.parent; if (!p) return; p.kids = p.kids.filter((k) => k !== now); go(p); };
  const mainline = useMemo(() => { const s = new Set<Node>(); for (let n: Node | undefined = tree; n && n.ply <= moves.length; n = n.kids[0]) s.add(n); return s; }, [tree, moves]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || (e.target as Element).closest?.('input, textarea, dialog')) return;
      if (e.key === 'ArrowLeft') go(now.parent); else if (e.key === 'ArrowRight') go(now.kids[0]);
      else if (e.key === 'Home') go(tree); else if (e.key === 'End') end();
      else if (e.key.toLowerCase() === 'f') onFlip(); else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setSaid(`${what} kopyalandı.`); } catch { setSaid('Tarayıcı kopyalamaya izin vermedi.'); }
  };
  const load = () => {
    const text = entry.trim();
    let fen: string;
    try { fen = Pos.from(text.split(/\s+/).length === 1 ? `${text} w - - 0 1` : text).fen(); if (!legalTargets(fen).size && !checkSquare(fen)) throw new Error('empty'); } catch { setSaid('Bu FEN okunamadı.'); return; }
    const r = root(fen);
    setTree(r); setNow(r); setThreat(false); setEntry(''); setSaid('');
  };

  const arrows: BoardArrow[] = lines.slice(0, empty ? 1 : 3).flatMap((l, i): BoardArrow[] => (l.pv[0] ? [{ ...ends(l.pv[0]), tone: empty ? 'threat' : i ? 'alt' : 'best', weight: i ? 0.35 : 0.9 }] : []));
  const atGame = [...line].reverse().find((n) => mainline.has(n))?.ply ?? 0;

  return (
    <div class="k-masa">
      <div class="k-tahta-yani">
        <div class="k-tahta">
          <EvalBar score={empty ? null : lines[0]?.score ?? null} over={over ? status.result : null} orientation={orientation} />
          <Board
            fen={now.fen} orientation={orientation} legal={legal} check={checkSquare(now.fen)} arrows={arrows}
            onMove={(m) => { const p = tryMove(now.fen, m); if (p) go(add(now, p)); }}
            lastMove={now.move ? { from: now.move.from, to: now.move.to } : null} label="Serbest tahta"
          />
        </div>
      </div>
      <div class="k-yan">
        <section class="kagit k-koc k-motor">
          <div class="k-sozler">
            <div class="k-baslik">
              <h2>{over ? (status.reason === 'mate' ? 'Mat' : status.reason === 'stalemate' ? 'Pat' : 'Mat edecek taş kalmadı') : empty ? 'Tehdit' : 'Motor'}</h2>
              {on && !over && !failed && lines[0]?.score.mate === undefined && <span class="k-adim">derinlik {depth || '…'}</span>}
              <button type="button" class="metin-dugme" aria-pressed={on} onClick={() => setOn(!on)}>{on ? 'Kapat' : 'Aç'}</button>
            </div>
            {failed && <p>Motor bu tarayıcıda çalışmadı. Hamleleri yine de deneyebilirsin.</p>}
            {on && !over && !failed && !lines.length && <p class="k-bekle">{engineState.value.phase === 'loading' ? 'Motor yükleniyor…' : 'Bakıyor…'}</p>}
            {empty && lines[0] && <p>Sıra {turnOf(empty) === 'w' ? 'beyazda' : 'siyahta'} olsaydı şunu oynardı:</p>}
            <ol class="k-hatlar">
              {!over && lines.map((l) => <Variation key={l.pv[0]} fen={empty ?? now.fen} line={l} onPlay={empty ? undefined : play} />)}
            </ol>
          </div>
          <div class="k-koc-tuslar">
            <Button kind={threat ? 'ana' : 'ikincil'} aria-pressed={threat} disabled={over || !on || (!threat && !passed(now.fen))} onClick={() => setThreat(!threat)}>Ne tehdit ediyor?</Button>
            <span class="k-hat-sayisi" role="group" aria-label="Hat sayısı">
              {[1, 2, 3].map((n) => <button key={n} type="button" class={cx(count === n && 'secili')} aria-pressed={count === n} onClick={() => setCount(n)}>{n}</button>)}
              <small>hat</small>
            </span>
          </div>
        </section>
        <div class="k-dizin">
          <div class="k-agac" aria-label="Hamleler ve varyantlar">
            {tree.kids.length ? <Line from={tree} now={now} startFen={tree.fen} onGo={go} /> : <p>Tahtada bir hamle yap; varyantların burada birikir.</p>}
          </div>
          <div class="k-kopya">
            <button type="button" class="metin-dugme" onClick={() => void copy('FEN', now.fen)}>FEN kopyala</button>
            <button type="button" class="metin-dugme" onClick={() => void copy('PGN', toPgn(tree, title))}>PGN kopyala</button>
            {now.move && !mainline.has(now) && <button type="button" class="metin-dugme" onClick={remove}>Bu hamleyi sil</button>}
            <form onSubmit={(e) => { e.preventDefault(); load(); }}>
              <input value={entry} onInput={(e) => setEntry(e.currentTarget.value)} placeholder="FEN yapıştır" aria-label="FEN yapıştır" spellcheck={false} autocomplete="off" />
              <button type="submit" class="metin-dugme" disabled={!entry.trim()}>Kur</button>
            </form>
            <p role="status">{said}</p>
          </div>
        </div>
        <nav class="k-gezinti" aria-label="Hamleler arasında gezin">
          <button type="button" class="k-tus" aria-label="Önceki hamle" disabled={!now.parent} onClick={() => go(now.parent)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5l-9 7 9 7Z" /></svg></button>
          <button type="button" class="k-tus" aria-label="Sonraki hamle" disabled={!now.kids[0]} onClick={() => go(now.kids[0])}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l9 7-9 7Z" /></svg></button>
          {onBack && <button type="button" class="dugme k-siradaki" onClick={() => onBack(atGame)}>Oyuna dön</button>}
          <button type="button" class="k-tus" aria-label="Tahtayı çevir" title="Tahtayı çevir" onClick={onFlip}><svg viewBox="0 0 24 24" class="cizgili" aria-hidden="true"><path d="M7 4v13m0 0-3.500-3.500M7 17l3.500-3.500M17 20V7m0 0-3.500 3.500M17 7l3.500 3.500" /></svg></button>
        </nav>
      </div>
    </div>
  );
}

/** One engine that follows the board. It thinks for a while and then rests, so a forgotten tab does not eat the battery. */
function useLive(on: boolean, startFen: string, moves: Uci[], count: number): { lines: EngineLine[]; depth: number; failed: boolean } {
  const engine = useRef<Promise<Engine> | null>(null);
  const id = `${startFen}|${moves.join(' ')}|${count}`;
  const [seen, setSeen] = useState<{ id: string; lines: EngineLine[]; depth: number }>({ id: '', lines: [], depth: 0 });
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { void engine.current?.then((e) => e.close(), () => undefined); engine.current = null; }, []);
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    let latest: { lines: EngineLine[]; depth: number } | null = null;
    const show = () => { if (latest) { setSeen({ id, ...latest }); latest = null; } };
    const timer = setInterval(show, 150);
    void (async () => {
      try {
        engine.current ??= Engine.start('one');
        const e = await engine.current;
        if (stop.signal.aborted) return;
        await e.search({ startFen, moves, lines: count, ms: 30_000 }, stop.signal, (lines, depth) => { latest = { lines: [...lines], depth }; });
        show();
      } catch { if (!stop.signal.aborted) { engine.current = null; setFailed(true); } } finally { clearInterval(timer); }
    })();
    return () => { stop.abort(); clearInterval(timer); };
  }, [id, on]);
  return on && seen.id === id ? { lines: seen.lines, depth: seen.depth, failed } : { lines: [], depth: 0, failed };
}

/** An engine line in print; a tap plays it up to that move. */
function Variation({ fen, line, onPlay }: { fen: string; line: EngineLine; onPlay?: ((ucis: Uci[]) => void) | undefined }) {
  const steps = useMemo(() => walk(Pos.from(fen), line.pv.slice(0, 9)), [fen, line]);
  return (
    <li>
      <b class="k-hat-puan">{scoreText(line.score)}</b>
      <span>
        {steps.map((s, i) => {
          const no = plyNumber({ startFen: fen }, i);
          const text = <>{(!i || !no.endsWith('…')) && <small>{no} </small>}<San san={s.before.san(s.move)} /></>;
          return onPlay ? <button key={i} type="button" onClick={() => onPlay(steps.slice(0, i + 1).map((x) => uciOf(x.move)))}>{text}</button> : <span key={i}>{text}</span>;
        })}
      </span>
    </li>
  );
}

function Line({ from, now, startFen, onGo, lead }: { from: Node; now: Node; startFen: string; onGo: (n: Node) => void; lead?: Node }) {
  const out: ComponentChildren[] = [];
  const box = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = box.current, list = el?.closest<HTMLElement>('.k-agac');
    if (el && list) { const top = el.offsetTop - list.offsetTop; if (top < list.scrollTop || top > list.scrollTop + list.clientHeight - 30) list.scrollTop = top - list.clientHeight / 2; }
  }, [now]);
  const print = (n: Node, numbered: boolean) => {
    const no = plyNumber({ startFen }, n.ply - 1);
    out.push(
      <button key={`${n.ply}${n.move!.uci}`} ref={n === now ? box : undefined} type="button" class={n === now ? 'simdi' : undefined} aria-current={n === now ? 'step' : undefined} onClick={() => onGo(n)}>
        {(numbered || !no.endsWith('…')) && <small>{no} </small>}<San san={n.move!.san} />
      </button>,
    );
  };
  let numbered = true;
  if (lead) { print(lead, true); numbered = false; }
  for (let n = from; n.kids.length;) {
    const [main, ...others] = n.kids;
    print(main!, numbered);
    for (const o of others) out.push(<span key={`v${o.ply}${o.move!.uci}`} class="k-varyant"><Line lead={o} from={o} now={now} startFen={startFen} onGo={onGo} /></span>);
    numbered = others.length > 0;
    n = main!;
  }
  return <>{out}</>;
}

/** The whole tree as PGN, variations in brackets. */
function toPgn(tree: Node, title: string): string {
  const number = (n: Node, forced: boolean) => { const no = plyNumber({ startFen: tree.fen }, n.ply - 1); return no.endsWith('…') ? (forced ? `${no.slice(0, -1)}... ` : '') : `${no} `; };
  const spell = (n: Node): string => {
    const parts = [number(n, true) + n.move!.san];
    let forced = false;
    for (let x = n; x.kids.length; x = x.kids[0]!) {
      const [main, ...others] = x.kids;
      parts.push(number(main!, forced) + main!.move!.san, ...others.map((o) => `(${spell(o)})`));
      forced = others.length > 0;
    }
    return parts.join(' ');
  };
  const sans: string[] = [], after: (string | undefined)[] = [];
  for (let x = tree; x.kids.length; x = x.kids[0]!) {
    const [main, ...others] = x.kids;
    sans.push(main!.move!.san);
    after.push(others.length ? others.map((o) => `(${spell(o)})`).join(' ') : undefined);
  }
  return writePgn({ headers: { Event: title }, startFen: tree.fen, sans, after });
}
