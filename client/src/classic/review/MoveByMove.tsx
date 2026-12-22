import { useEffect, useMemo, useState } from 'preact/hooks';
import { className, explain, isError, type Coach, type Demo, type Scene } from '@shared/classic/coach';
import { scoreText } from '@shared/classic/maths';
import { colorOf, plyNumber } from '@shared/classic/review';
import { checkSquare, timeSpent, type ParsedGame } from '@shared/classic/rules';
import type { BoardArrow, ClassicGame, Color, GameResult, Score, Square } from '@shared/classic/types';
import { Button, cx } from '../../ui/bits';
import * as hear from '../sounds';
import { Board } from '../board/Board';
import { ClassMark } from '../board/marks';
import { EvalBar } from './EvalBar';
import { Graph, spentText } from './Graph';
import { MoveList } from './MoveList';
import { San, Text } from './Text';

const ends = (uci: string) => ({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square });
export const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600); return `${h ? `${h}:` : ''}${h ? String(Math.floor((s % 3600) / 60)).padStart(2, '0') : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function MoveByMove({ game, parsed, scene, done, curve, at, orientation, reader, onGo, onFlip, onTry, onFree }: {
  game: ClassicGame; parsed: ParsedGame; scene: Scene | null; done: boolean; curve: (number | null)[]; at: number; orientation: Color; reader: Color;
  onGo: (at: number) => void; onFlip: () => void; onTry: (ply: number) => void; onFree: () => void;
}) {
  const review = scene?.review ?? null;
  const total = parsed.moves.length;
  const ply = at - 1;
  const p = ply >= 0 ? review?.plies[ply] : undefined;
  const coach = useMemo(() => (scene && p ? explain(scene, ply, reader) : null), [scene, ply, reader, !!p]);
  const [show, setShow] = useState<{ demo: Demo; kind: 'why' | 'best'; step: number } | null>(null);
  useEffect(() => setShow(null), [at]);
  const times = useMemo(() => timeSpent(game), [game]);
  const moments = review && done ? review.moments : [];
  const nextMoment = moments.find((i) => i + 1 > at) ?? moments[0];

  const stepTo = (step: number) => {
    if (!show) return;
    if (step > show.demo.steps.length) return;
    if (step < 0) { setShow(null); return; }
    if (step > show.step && show.demo.steps[step - 1]) hear.move(show.demo.steps[step - 1]!.san);
    setShow({ ...show, step });
  };
  const start = (kind: 'why' | 'best', demo: Demo | undefined) => {
    if (!demo) return;
    setShow({ kind, demo, step: 0 });
    // On a phone the button may be a scroll away from the board it plays on.
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    setTimeout(() => setShow((s) => (s && s.demo === demo && s.step === 0 ? { ...s, step: 1 } : s)), 380);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.('input, textarea, dialog')) return;
      const jump = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (jump) { if (show) stepTo(show.step + jump); else onGo(at + jump); } else if (e.key === 'Home') onGo(0);
      else if (e.key === 'End') onGo(total);
      else if (e.key.toLowerCase() === 'f') onFlip();
      else if (e.key === 'Escape' && show) setShow(null);
      else if (e.key === ' ' && !(e.target as Element).closest?.('button') && nextMoment !== undefined) onGo(nextMoment + 1);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  // What the board shows: the game, or a line being played through.
  const demoStep = show && show.step > 0 ? show.demo.steps[show.step - 1]! : null;
  const fen = show ? (demoStep?.fen ?? show.demo.startFen) : at ? parsed.moves[at - 1]!.after : parsed.startFen;
  const last = show ? (demoStep ? ends(demoStep.uci) : null) : at ? ends(parsed.moves[at - 1]!.uci) : null;
  const check = useMemo(() => checkSquare(fen), [fen]);
  const arrows: BoardArrow[] = [];
  if (show) {
    const next = show.demo.steps[show.step];
    if (next) arrows.push({ ...ends(next.uci), tone: show.kind === 'best' ? 'best' : 'threat', weight: 0.6 });
  } else if (p && coach && isError(p.cls)) {
    const best = review!.lines[ply]?.[0]?.pv[0];
    if (best && best !== p.uci) arrows.push({ ...ends(best), tone: 'best' });
    arrows.push({ ...ends(p.uci), tone: 'played', weight: 0.55 });
  }
  const over: GameResult | null = !show && at === total ? game.result : null;
  const score: Score | null = show ? null : review?.lines[at]?.[0]?.score ?? null;
  const shownScore = score ?? (show ? (show.kind === 'best' ? review?.lines[ply]?.[0]?.score : review?.lines[at]?.[0]?.score) ?? null : null);
  const top: Color = orientation === 'w' ? 'b' : 'w';

  return (
    <div class="k-masa">
      <div class="k-tahta-yani">
        <Strip game={game} side={top} at={at} first={parsed.startFen.split(' ')[1] === 'b' ? 'b' : 'w'} />
        <div class="k-tahta">
          <EvalBar score={shownScore} over={game.reason === 'mate' ? over : null} orientation={orientation} />
          <Board
            fen={fen} orientation={orientation} lastMove={last} check={check} arrows={arrows}
            badge={!show && p && last ? { square: last.to, cls: p.cls } : null}
            label={at ? `${plyNumber({ startFen: parsed.startFen }, ply)} ${parsed.moves[ply]!.san} sonrası` : 'Başlangıç konumu'}
          />
        </div>
        <Strip game={game} side={orientation} at={at} first={parsed.startFen.split(' ')[1] === 'b' ? 'b' : 'w'} />
      </div>

      <div class="k-yan">
        <section class="kagit k-koc" aria-live="polite">
          {show ? <Demonstration show={show} onStep={stepTo} onClose={() => setShow(null)} /> : (
            <Verdict
              coach={coach} at={at} parsed={parsed} scene={scene} time={times[ply] ?? null} mine={ply >= 0 && !!review && colorOf(review, ply) === reader} game={game}
              onWhy={() => start('why', coach?.why)} onBest={() => start('best', coach?.best)} onTry={() => onTry(ply)}
            />
          )}
        </section>
        <div class="k-dizin">
          <Graph review={review} chances={curve} total={total} at={at} onGo={onGo} times={game.clocks ? times : null} />
          <MoveList moves={parsed.moves} startFen={parsed.startFen} review={review} at={at} onGo={onGo} />
        </div>
        <nav class="k-gezinti" aria-label="Oyunda gezin">
          <Step label="Başa dön" d="M6 5v14M19 5l-9 7 9 7Z" off={!at} onClick={() => onGo(0)} />
          <Step label="Önceki hamle" d="M16 5l-9 7 9 7Z" off={!at && !show} onClick={() => (show ? stepTo(show.step - 1) : onGo(at - 1))} />
          <Step label="Sonraki hamle" d="M8 5l9 7-9 7Z" off={show ? show.step >= show.demo.steps.length : at === total} onClick={() => (show ? stepTo(show.step + 1) : onGo(at + 1))} />
          <Step label="Sona git" d="M18 5v14M5 5l9 7-9 7Z" off={at === total} onClick={() => onGo(total)} />
          <button type="button" class="dugme k-siradaki" disabled={nextMoment === undefined} onClick={() => nextMoment !== undefined && onGo(nextMoment + 1)}>
            <span class="uzun-ad">Sıradaki önemli an</span><span class="kisa-ad">Önemli an</span>
          </button>
          <Step label="Tahtayı çevir" d="M7 4v13m0 0-3.500-3.500M7 17l3.500-3.500M17 20V7m0 0-3.500 3.500M17 7l3.500 3.500" line onClick={onFlip} />
          <Step label="Serbest tahtada aç" d="M4 4h16v16H4ZM4 12h16M12 4v16" line onClick={onFree} />
        </nav>
      </div>
    </div>
  );
}

function Step({ label, d, off, line, onClick }: { label: string; d: string; off?: boolean; line?: boolean; onClick: () => void }) {
  return (
    <button type="button" class="k-tus" aria-label={label} title={label} disabled={off} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true" class={line ? 'cizgili' : undefined}><path d={d} /></svg>
    </button>
  );
}

/** Name and clock beside the board. */
function Strip({ game, side, at, first }: { game: ClassicGame; side: Color; at: number; first: Color }) {
  const player = side === 'w' ? game.white : game.black;
  // The last half-move of this side at or before the shown position.
  let i = at - 1;
  if (i >= 0 && ((i % 2 === 0) === (first === side)) === false) i--;
  const left = game.clocks ? (i >= 0 ? game.clocks[i] : game.timeControl ? game.timeControl.base * 1000 : null) : null;
  return (
    <div class={`k-serit ${side}`}>
      <i class="k-renk" />
      <b class="isim">{player.name}</b>
      {player.rating && <small>{player.rating}</small>}
      {left != null && <time>{clock(left)}</time>}
    </div>
  );
}

function Verdict({ coach, at, parsed, scene, time, mine, game, onWhy, onBest, onTry }: {
  coach: Coach | null; at: number; parsed: ParsedGame; scene: Scene | null; time: number | null; mine: boolean; game: ClassicGame;
  onWhy: () => void; onBest: () => void; onTry: () => void;
}) {
  if (!at) {
    return (
      <div class="k-sozler">
        <h2>Oyunun başı</h2>
        <p>İlerlemek için oklara bas ya da grafikte bir ana dokun. <span class="yalniz-klavye">Boşluk tuşu seni sıradaki önemli ana götürür, F tahtayı çevirir.</span></p>
      </div>
    );
  }
  const move = parsed.moves[at - 1]!;
  const title = <p class="k-hamle-adi">{plyNumber({ startFen: parsed.startFen }, at - 1)} <San san={move.san} /></p>;
  const p = scene?.review.plies[at - 1];
  if (!coach || !p) return <div class="k-sozler">{title}<p class="k-bekle">Motor bu hamleye henüz gelmedi.</p></div>;
  const lines = scene!.review.lines;
  const score = lines[at]?.[0]?.score, before = lines[at - 1]?.[0]?.score;
  const bad = isError(coach.cls);
  const quiet = !coach.body.length && !bad;
  const who = mine ? 'Senin kazanma şansın' : `${(at - 1) % 2 === (parsed.startFen.split(' ')[1] === 'b' ? 1 : 0) ? game.white.name : game.black.name} için kazanma şansı`;
  return (
    <>
      <div class="k-sozler" key={at}>
        <div class="k-baslik">
          <ClassMark cls={coach.cls} />
          <div>
            {title}
            <p class={`k-sinif-adi ${coach.cls}`}>{className(coach.cls)}</p>
          </div>
          {score && <span class="k-puan" title={before ? `Hamleden önce ${scoreText(before)}` : undefined}>{scoreText(score)}</span>}
        </div>
        {coach.head !== className(coach.cls) && <h2>{coach.head}</h2>}
        {coach.body.map((s) => <p key={s.text}><Text text={s.text} /></p>)}
        {quiet && <p class="k-sessiz">{coach.cls === 'book' ? 'Bilinen bir açılış hamlesi.' : coach.cls === 'best' ? 'Motorun da ilk tercihi.' : 'Sağlam bir hamle.'}</p>}
        {(coach.cost || coach.better) && (
          <dl>
            {coach.cost && <div class="k-bedel"><dt>Bedeli</dt><dd><Text text={coach.cost.text} /></dd></div>}
            {coach.better && <div class="k-dogrusu"><dt>Daha iyisi</dt><dd><Text text={coach.better.text} /></dd></div>}
          </dl>
        )}
        {bad && p.loss >= 1 && <Fall before={p.before} after={p.after} who={who} />}
        {coach.lesson && <p class="k-ders"><b>Aklında kalsın</b> {coach.lesson}</p>}
        {time !== null && time > 0 && <p class="k-sure">Bu hamleye {spentText(time)} ayrıldı.</p>}
      </div>
      {(coach.why || coach.best) && (
        <div class="k-koc-tuslar">
          {coach.why && <Button onClick={onWhy}>{bad ? 'Neden?' : coach.cls === 'brilliant' ? 'Alırsa ne olur?' : 'Fikri göster'}</Button>}
          {coach.best && <Button kind="ikincil" onClick={onBest}>Daha iyisi</Button>}
          {bad && coach.best && <Button kind="ikincil" onClick={onTry}>Dene</Button>}
        </div>
      )}
    </>
  );
}

/** The drop in winning chance as one bar: what was there, what is left. */
export function Fall({ before, after, who }: { before: number; after: number; who: string }) {
  return (
    <div class="k-dusus" role="img" aria-label={`${who} yüzde ${Math.round(before)} iken ${Math.round(after)} oldu`}>
      <span>{who}</span>
      <i><u style={{ width: `${before}%` }} /><b style={{ width: `${after}%` }} /></i>
      <span class="k-dusus-sayi">%{Math.round(before)} → <b>%{Math.round(after)}</b></span>
    </div>
  );
}

function Demonstration({ show, onStep, onClose }: { show: { demo: Demo; kind: 'why' | 'best'; step: number }; onStep: (n: number) => void; onClose: () => void }) {
  const { demo, kind, step } = show;
  const end = step >= demo.steps.length;
  return (
    <>
      <div class="k-sozler k-gosteri">
        <div class="k-baslik"><h2>{kind === 'best' ? 'Daha iyisi' : 'Şöyle olurdu'}</h2><span class="k-adim">{Math.min(step, demo.steps.length)} / {demo.steps.length}</span></div>
        <ol>
          {demo.steps.map((s, i) => (
            <li key={i} class={i + 1 === step ? 'simdi' : i + 1 > step ? 'sonra' : undefined}>
              <button type="button" onClick={() => onStep(i + 1)} aria-current={i + 1 === step ? 'step' : undefined}>
                <b>{plyNumber({ startFen: demo.startFen }, i)} <San san={s.san} /></b><span>{i + 1 <= step ? <Text text={s.caption} /> : ''}</span>
              </button>
            </li>
          ))}
        </ol>
        {end && demo.end && <p class="k-sonunda"><Text text={demo.end} /></p>}
      </div>
      <div class="k-koc-tuslar">
        <Button onClick={() => (end ? onStep(1) : onStep(step + 1))}>{end ? 'Baştan izle' : 'Sonraki adım'}</Button>
        <button type="button" class={cx('dugme', 'ikincil')} onClick={onClose}>Oyuna dön</button>
      </div>
    </>
  );
}
