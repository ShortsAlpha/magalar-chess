import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { className, explain, hints, type Scene } from '@shared/classic/coach';
import { chanceFor } from '@shared/classic/maths';
import { plyNumber } from '@shared/classic/review';
import { checkSquare, legalTargets, tryMove, type PlayedMove } from '@shared/classic/rules';
import type { BoardArrow, BoardMark, BoardMove, Color, GamePlayer, Square } from '@shared/classic/types';
import { Button } from '../../ui/bits';
import * as hear from '../sounds';
import { Board } from '../board/Board';
import { ClassMark } from '../board/marks';
import { Engine } from '../engine';
import { San, Text } from './Text';

/** A try this close to the engine's best counts as found. */
const NEAR = 5;
type Outcome = 'found' | 'helped' | 'shown';
type Stage =
  | { at: 'ask' }
  | { at: 'thinking'; move: PlayedMove }
  | { at: 'wrong'; move: PlayedMove; reply: string | null; same: boolean }
  | { at: 'solved'; move: PlayedMove; exact: boolean; shown: boolean };

const ends = (uci: string) => ({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square });

/** Your own mistakes as puzzles. Several answers can be right; the engine is asked about moves the review did not look at. */
export function Retry({ scene, done, plies, reader, names, single, onOpen, onReader }: {
  scene: Scene | null; done: boolean; plies: number[]; reader: Color; names: { white: GamePlayer; black: GamePlayer }; single: boolean;
  onOpen: (at: number) => void; onReader?: (() => void) | undefined;
}) {
  const [index, setIndex] = useState(0);
  const [stage, setStage] = useState<Stage>({ at: 'ask' });
  const [hint, setHint] = useState(0);
  const [tries, setTries] = useState(0);
  const [results, setResults] = useState<Record<number, Outcome>>({});
  const engine = useRef<Promise<Engine> | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => { stop.current?.abort(); void engine.current?.then((e) => e.close(), () => undefined); }, []);

  const other = reader === 'w' ? names.black.name : names.white.name;
  const ply = plies[index];
  const ready = !!scene && done && ply !== undefined;
  const side: Color = ready ? scene.positions[ply]!.turn : reader;
  const fen = ready ? scene.positions[ply]!.fen() : '';
  const coach = useMemo(() => (ready ? explain(scene, ply, side) : null), [scene, ply, side, ready]);
  const legal = useMemo(() => (ready && (stage.at === 'ask' || stage.at === 'wrong') ? legalTargets(fen) : new Map<Square, Square[]>()), [fen, stage.at, ready]);

  if (!scene || !done) return <Slip title="Birazdan hazır">İnceleme bitince hataların burada soru olarak karşına çıkacak.</Slip>;
  if (!plies.length) {
    return (
      <Slip title="Düzeltecek hata yok" actions={onReader && <Button onClick={onReader}>{other} için bak</Button>}>
        Bu oyunda üzerinde durmaya değer bir hata bulunmadı.
      </Slip>
    );
  }
  if (ply === undefined) {
    const count = (o: Outcome) => plies.filter((p) => results[p] === o).length;
    const found = count('found'), helped = count('helped'), shown = count('shown');
    return (
      <Slip
        title={found === plies.length ? 'Hepsini kendin buldun' : 'Tur bitti'}
        actions={<><Button onClick={() => { setIndex(0); setResults({}); reset(); }}>Baştan çöz</Button><Button kind="ikincil" onClick={() => onOpen(plies[0]! + 1)}>Oyuna dön</Button></>}
      >
        <p>{[found && `${found} hamleyi kendin buldun`, helped && `${helped} hamleyi yardımla buldun`, shown && `${shown} hamlenin cevabına baktın`].filter(Boolean).join(', ')}.</p>
        <ul class="k-tur">
          {plies.map((p) => (
            <li key={p}>
              <button type="button" onClick={() => onOpen(p + 1)}>
                <ClassMark cls={scene.review.plies[p]!.cls} /> {plyNumber(scene.review, p)} <San san={scene.review.plies[p]!.san} />
                <span>{results[p] === 'found' ? 'buldun' : results[p] === 'helped' ? 'yardımla' : 'baktın'}</span>
              </button>
            </li>
          ))}
        </ul>
      </Slip>
    );
  }

  const review = scene.review, played = review.plies[ply]!;
  const lines = review.lines[ply]!;
  const best = lines[0]!;
  function reset(): void { stop.current?.abort(); setStage({ at: 'ask' }); setHint(0); setTries(0); }
  const next = () => { setIndex(index + 1); reset(); };
  const solve = (move: PlayedMove, shown = false) => {
    const exact = move.uci === best.pv[0];
    setStage({ at: 'solved', move, exact, shown });
    setResults((r) => ({ ...r, [ply]: shown ? 'shown' : hint || tries ? 'helped' : 'found' }));
  };
  const fail = (move: PlayedMove, reply: string | null) => { setTries((n) => n + 1); setStage({ at: 'wrong', move, reply, same: move.uci === played.uci }); };

  async function attempt(m: BoardMove): Promise<void> {
    const move = tryMove(fen, m);
    if (!move) return;
    hear.move(move.san);
    const top = chanceFor(best.score, side);
    if (move.uci === best.pv[0] || move.san.endsWith('#')) return solve(move);
    const replyTo = (pv: string[] | undefined) => (pv?.[1] ? tryMove(move.after, pv[1])?.san ?? null : null);
    if (move.uci === played.uci) return fail(move, replyTo([played.uci, review.lines[ply! + 1]?.[0]?.pv[0] ?? '']));
    const known = lines.find((l) => l.pv[0] === move.uci);
    if (known && top - chanceFor(known.score, side) <= NEAR) return solve(move);
    if (known) return fail(move, replyTo(known.pv));
    // The review never looked at this move, so ask now.
    setStage({ at: 'thinking', move });
    const abort = new AbortController();
    stop.current = abort;
    try {
      engine.current ??= Engine.start('one');
      const found = await (await engine.current).search({ startFen: review.startFen, moves: review.plies.slice(0, ply).map((p) => p.uci), only: [move.uci], nodes: 500_000, ms: 3000 }, abort.signal);
      if (abort.signal.aborted) return;
      const line = found.lines[0];
      if (line && top - chanceFor(line.score, side) <= NEAR) solve(move); else fail(move, replyTo(line?.pv));
    } catch {
      if (abort.signal.aborted) return;
      engine.current = null;
      fail(move, null);
    }
  }
  const show = () => { const move = tryMove(fen, best.pv[0]!); if (move) solve(move, true); };

  const moved = stage.at === 'ask' ? null : stage.move;
  const position = moved ? moved.after : fen;
  const arrows: BoardArrow[] = [];
  const marks: BoardMark[] = [];
  if (stage.at === 'ask') arrows.push({ ...ends(played.uci), tone: 'played', weight: 0.35 });
  if (stage.at === 'solved' && !stage.exact) arrows.push({ ...ends(best.pv[0]!), tone: 'best', weight: 0.5 });
  if (stage.at === 'ask' && hint > 0) marks.push({ square: ends(best.pv[0]!).from, tone: 'best' });
  if (stage.at === 'ask' && hint > 1) marks.push({ square: ends(best.pv[0]!).to, tone: 'best' });
  const [first, second] = hints(scene, ply);

  return (
    <div class="k-masa">
      <div class="k-tahta-yani">
        <div class="k-tahta duz">
          <Board
            fen={position} orientation={side} legal={legal} onMove={(m) => void attempt(m)} check={checkSquare(position)}
            lastMove={moved ? { from: moved.from, to: moved.to } : ply > 0 ? ends(review.plies[ply - 1]!.uci) : null}
            arrows={arrows} marks={marks}
            badge={stage.at === 'solved' ? { square: stage.move.to, cls: stage.exact ? 'best' : 'excellent' } : stage.at === 'wrong' ? { square: stage.move.to, cls: stage.same ? played.cls : 'mistake' } : null}
            label="Daha iyi hamleyi bul"
          />
        </div>
      </div>
      <div class="k-yan">
        <section class="kagit k-koc k-soru" aria-live="polite">
          <div class="k-sozler">
            {!single && <p class="k-sirasi">{index + 1} / {plies.length}</p>}
            {stage.at === 'ask' && (
              <>
                <h2>Daha iyisini bul</h2>
                <p>Burada {plyNumber(review, ply)} <San san={played.san} /> oynandı: {className(played.cls).toLocaleLowerCase('tr')}. {side === 'w' ? 'Beyazla' : 'Siyahla'} sen ne oynardın?</p>
                {hint > 0 && <p class="k-ipucu-soz">{first}</p>}
                {hint > 1 && <p class="k-ipucu-soz">{second}</p>}
              </>
            )}
            {stage.at === 'thinking' && <><h2>Bir bakayım</h2><p><San san={stage.move.san} /> hamlesine motor bakıyor…</p></>}
            {stage.at === 'wrong' && (
              <>
                <h2>{stage.same ? 'Oyundaki hamle bu' : 'Bu değil'}</h2>
                <p>
                  {stage.reply ? <><San san={stage.move.san} /> oynarsan rakibin en iyi cevabı <San san={stage.reply} />.</> : <><San san={stage.move.san} /> yeterince iyi değil.</>}
                  {' '}Başka bir hamle ara.
                </p>
              </>
            )}
            {stage.at === 'solved' && (
              <>
                <h2>{stage.shown ? 'Cevap' : stage.exact ? 'Buldun' : 'Bu da olur'}</h2>
                {!stage.exact && <p><San san={stage.move.san} /> neredeyse aynı değerde. Motorun ilk tercihi <San san={tryMove(fen, best.pv[0]!)?.san ?? ''} />.</p>}
                {coach?.better ? <p><Text text={coach.better.text} /></p> : <p>En iyi hamle <San san={tryMove(fen, best.pv[0]!)?.san ?? ''} />.</p>}
                {coach?.cost && <dl><div class="k-bedel"><dt>Oyundaki hamlenin bedeli</dt><dd><Text text={coach.cost.text} /></dd></div></dl>}
                {coach?.lesson && <p class="k-ders"><b>Aklında kalsın</b> {coach.lesson}</p>}
              </>
            )}
          </div>
          <div class="k-koc-tuslar">
            {stage.at === 'ask' && <>
              {hint < 2 && <Button kind="ikincil" onClick={() => setHint(hint + 1)}>{hint ? 'Bir ipucu daha' : 'İpucu'}</Button>}
              <Button kind="ikincil" onClick={show}>Cevabı göster</Button>
            </>}
            {stage.at === 'wrong' && <>
              <Button onClick={() => setStage({ at: 'ask' })}>Yeniden dene</Button>
              <Button kind="ikincil" onClick={show}>Cevabı göster</Button>
            </>}
            {stage.at === 'solved' && <>
              {!single && <Button onClick={next}>{index + 1 < plies.length ? 'Sıradaki' : 'Turu bitir'}</Button>}
              <Button kind={single ? 'ana' : 'ikincil'} onClick={() => onOpen(ply + 1)}>{single ? 'Oyuna dön' : 'Oyunda gör'}</Button>
            </>}
          </div>
        </section>
      </div>
    </div>
  );
}

function Slip({ title, children, actions }: { title: string; children: preact.ComponentChildren; actions?: preact.ComponentChildren }) {
  return <section class="kagit k-uyari"><h2>{title}</h2><div>{children}</div>{actions && <div class="dugmeler">{actions}</div>}</section>;
}
