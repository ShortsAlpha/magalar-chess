import { useEffect, useState } from 'preact/hooks';
import { castOf } from '@shared';
import { SETTLED } from '@shared/classic/elo';
import type { SchoolState } from '@shared/classic/school/net';
import { GRADES, type Grade } from '@shared/classic/school/plan';
import { go } from '../../net/route';
import { Icon } from '../../ui/art';
import { cx } from '../../ui/bits';
import { accusative, genitive } from '../../ui/ek';
import { Portrait } from '../../ui/Portrait';
import { PieceSvg } from '../board/pieces';
import { match } from '../play/botgame';
import type { BotId } from '../play/bots';
import { paths } from '../play/paths';
import { lessonGame, setLessonGame } from './game';
import { GameDialog } from './GameDialog';
import { recall } from './memory';
import { Main, pieceOfLesson, RedMark, School, StarRow } from './parts';
import { gameLater, nextStop, stopsOf, type Next, type Stop } from './path';
import { useWeakSpot } from './WeakScreen';
import { ways } from './ways';

/** Perihan's blackboard: the classes, the way through the present one, and one obvious next step. */
export function PathScreen({ school }: { school: SchoolState }) {
  const next = nextStop(GRADES, school);
  const [open, setOpen] = useState(school.grade ?? 1);
  useEffect(() => setOpen(school.grade ?? 1), [school.grade]);
  const [rival, setRival] = useState<{ grade: number; bot: BotId } | null>(null);
  const { weak } = useWeakSpot();
  const shown = GRADES.find((g) => g.n === open)!;
  const run = (node: Next['node'], grade: number): void => {
    // On with the next thing: the last game has been talked about.
    if (match.peek()?.result) setLessonGame(null);
    if (node.t === 'lesson') go(ways.lesson(node.id)); else if (node.t === 'exam') go(ways.exam); else setRival({ grade, bot: node.bot as BotId });
  };
  return (
    <School title="Perihan’ın sınıfı" back={() => go(paths.lobby)} backLabel="Klasik’e dön">
      <div class="o-sinif">
        <Teacher school={school} next={next} onNext={() => { if (next) run(next.node, next.grade); else go(school.grade === null ? ways.test : ways.daily); }} />
        <section class="o-tahta" aria-label="Sınıfın tahtası">
          <div class="o-kara">
            <Classes school={school} open={open} onOpen={setOpen} />
            <div class="o-baslik">
              <h2><span>{shown.n}. sınıf</span> {shown.title}</h2>
              <p>{shown.text}</p>
              {school.grade !== null && shown.n > school.grade && <p class="o-kapali-not">Kapalı. {shown.n === school.grade + 1 ? 'Bu sınıfın sınavını geçince açılır.' : `Önce ${shown.n - 1}. sınıfın sınavı.`}</p>}
            </div>
            <Way stops={stopsOf(shown, school, next)} onPick={run} />
          </div>
        </section>
        <aside class="o-yan">
          {weak && school.grade !== null && (
            <button type="button" class="kagit o-pusula" onClick={() => go(ways.weak)}><b>Senin için not aldım</b><span>{weak.text} Beş bulmacayla üstüne gidelim mi?</span></button>
          )}
          {school.grade !== null && <Report school={school} grade={GRADES.find((g) => g.n === school.grade)!} />}
        </aside>
      </div>
      <GameDialog rival={rival} school={school} onClose={() => setRival(null)} />
    </School>
  );
}

// ---- the teacher ----

function Teacher({ school, next, onNext }: { school: SchoolState; next: Next | null; onNext: () => void }) {
  const game = lessonGame.value, m = match.value;
  const played = game && m && m.key === game.key && game.seen !== m.key && m.result ? m : null;
  const running = next?.node.t === 'game' && m && !m.result && m.moves.length > 0 && m.bot === next.node.bot;
  const words = speech(school, next, played && { bot: played.bot, won: played.result!.result === (played.side === 'w' ? '1-0' : '0-1'), draw: played.result!.result === '1/2-1/2' });
  const label = school.grade === null ? (recall('test') ? 'Teste devam et' : 'Seviye testine başla') : !next ? 'Günün bulmacasına git'
    : next.node.t === 'lesson' ? (recall('ders')?.[next.node.id] ? 'Derse devam et' : 'Derse başla') : next.node.t === 'game' ? (running ? 'Maça dön' : 'Maça otur') : recall('sinav') ? 'Sınava devam et' : 'Sınava gir';
  return (
    <section class="o-hoca">
      <Portrait cast="ogretmen" size={132} />
      <div class="kagit k-balon" aria-live="polite">
        {words.map((w, i) => <p key={i}>{w}</p>)}
        {played?.saved && <p><button type="button" class="metin-dugme" onClick={() => go(paths.review(played.saved!))}>Maçı incele</button></p>}
      </div>
      <div class="o-siradaki">
        {next && <p><small>{next.left ? 'Geride kalan' : 'Sıradaki'}</small> <b>{next.node.t === 'lesson' ? next.node.title : next.node.t === 'game' ? `${castOf(next.node.bot).name} ile maç` : `${next.grade}. sınıf sınavı`}</b></p>}
        <Main onClick={onNext}>{label}</Main>
      </div>
    </section>
  );
}

function speech(school: SchoolState, next: Next | null, game: { bot: BotId; won: boolean; draw: boolean } | null): string[] {
  if (school.grade === null) return ['Hoş geldin, ben Perihan. Bu tahtayı buraya ben astım, satrancı sınıf sınıf çalışırız.', 'Önce on iki konumluk bir test yapalım, sana doğru sınıfı bulayım.'];
  if (game) {
    const { short } = castOf(game.bot);
    if (game.won) return [`${accusative(short)} yendin, aferin. Ama kazanılan maçta da hata olur, bir göz at.`];
    if (gameLater(game.bot, school.bots)) return [`Takılma, ${short} yerinde duruyor, sonra döneriz. Sen devam et.`];
    return [game.draw ? `${short} ile berabere. Kazanç bir yerde duruyordu, maça bakınca görürsün.` : `Bu el ${genitive(short)}. Maç nerede döndü, önce ona bak, sonra rövanşı al.`];
  }
  if (!next) return ['Müfredat bitti. Bundan sonrası tekrar, bir de günün bulmacası.'];
  if (next.left) return ['Okulu bitirdin. Yolda bıraktıklarımızı da toplayalım.'];
  if (next.node.t === 'lesson') return [Object.keys(school.done).length ? 'Kaldığımız yerden devam ediyoruz.' : 'Hazırsan ilk dersle başlayalım.'];
  if (next.node.t === 'game') return [next.node.text];
  return ['Dersler tamam. Sekiz soru, altı doğru; sonra bir üst sınıfa geçiyoruz.'];
}

// ---- the board ----

function Classes({ school, open, onOpen }: { school: SchoolState; open: number; onOpen: (n: number) => void }) {
  const mine = school.grade ?? 0;
  return (
    <nav class="o-siniflar" aria-label="Sınıflar">
      {GRADES.map((g) => {
        const state = g.n > mine ? 'kapali' : g.n === mine ? 'benim' : 'gecti';
        return (
          <button key={g.n} type="button" class={cx(state, g.n === open && 'secili')} aria-pressed={g.n === open} title={g.title} aria-label={`${g.n}. sınıf, ${g.title}${state === 'kapali' ? ', kapalı' : state === 'benim' ? ', senin sınıfın' : ''}`} onClick={() => onOpen(g.n)}>
            {g.n}
            {state === 'benim' && <svg viewBox="0 0 48 44" preserveAspectRatio="none" aria-hidden="true"><path d="M29 4.500C14 2 4 11 4.500 23 5 35 15 41 26 40c12-1 18-10 17-20C42 9 32 4 20 6" /></svg>}
          </button>
        );
      })}
    </nav>
  );
}

const COLS = 5;
/** Heights as in school.css, `--satir` and the middle of what stands in a row. */
const ROW = 164, MID = 44, LOW_ROW = 82, LOW_MID = 34;
/** Row by row, every other one from right to left. */
const place = (i: number) => { const row = Math.floor(i / COLS), c = i % COLS; return { row, col: row % 2 ? COLS - 1 - c : c }; };

/** The chalk line through the first `n` stops, on a grid of 100 units per column. */
function wide(n: number): string {
  let d = '';
  for (let i = 0; i < n; i++) {
    const { row, col } = place(i), x = col * 100 + 50, y = row * ROW + MID;
    if (!i) { d = `M${x} ${y}`; continue; }
    const was = place(i - 1), px = was.col * 100 + 50, py = was.row * ROW + MID;
    const out = row % 2 ? -62 : 62;
    d += was.row === row ? `C${px + (x - px) * 0.35} ${py - 11} ${px + (x - px) * 0.65} ${y + 11} ${x} ${y}` : `C${px - out} ${py + 34} ${x - out} ${y - 34} ${x} ${y}`;
  }
  return d;
}
function narrow(n: number): string {
  let d = '';
  for (let i = 0; i < n; i++) { const y = i * LOW_ROW + LOW_MID; d += i ? `C${i % 2 ? 62 : 38} ${y - 56} ${i % 2 ? 62 : 38} ${y - 26} 50 ${y}` : `M50 ${y}`; }
  return d;
}

function Way({ stops, onPick }: { stops: Stop[]; onPick: (node: Stop['node'], grade: number) => void }) {
  const rows = Math.ceil(stops.length / COLS);
  // The line is firm as far as I have come.
  const firm = stops.findLastIndex((s) => s.state === 'done' || s.state === 'next') + 1;
  return (
    <div class="o-yol" style={{ '--sira': rows }}>
      <svg class="genis" viewBox={`0 0 ${COLS * 100} ${rows * ROW}`} preserveAspectRatio="none" aria-hidden="true"><path class="soluk" d={wide(stops.length)} /><path d={wide(firm)} /></svg>
      <svg class="dar" viewBox={`0 0 100 ${stops.length * LOW_ROW}`} preserveAspectRatio="none" aria-hidden="true"><path class="soluk" d={narrow(stops.length)} /><path d={narrow(firm)} /></svg>
      <ol>
        {stops.map((s, i) => { const { row, col } = place(i); return <li key={s.key} style={{ '--sutun': col + 1, '--satirda': row + 1 }}><StopButton stop={s} onPick={() => onPick(s.node, s.grade)} /></li>; })}
      </ol>
    </div>
  );
}

function StopButton({ stop: { node, state, stars, later, skipped }, onPick }: { stop: Stop; onPick: () => void }) {
  const name = node.t === 'lesson' ? node.title : node.t === 'game' ? `${castOf(node.bot).short} ile maç` : 'Sınav';
  const note = state === 'closed' ? 'kapalı' : state === 'next' ? 'sıradaki' : later ? 'sonra döneriz' : node.t === 'exam' && state === 'open' ? 'istediğin zaman' : node.t !== 'lesson' && state === 'done' ? (node.t !== 'exam' ? 'tamam' : skipped ? 'gerek kalmadı' : 'geçildi') : '';
  // An exam of a class I have left is behind me for good.
  const idle = state === 'closed' || (node.t === 'exam' && state === 'done');
  return (
    <button type="button" class={cx('o-durak', state)} disabled={idle} aria-current={state === 'next' ? 'step' : undefined} onClick={onPick}>
      <span class="o-sey">
        {node.t === 'lesson' ? <span class="tas o-tas"><PieceSvg c="b" t={pieceOfLesson(node.id)} /></span>
          : node.t === 'game' ? <Portrait cast={node.bot} size={70} ring="var(--pirinc)" />
            : <span class="kagit o-sinav-kagidi"><i /><i /><i />{state === 'done' && !skipped && <RedMark right />}</span>}
        {node.t === 'game' && state === 'done' && <span class="o-tamam"><Icon name="tamam" /></span>}
      </span>
      <span class="o-ad">
        <b>{name}</b>
        {stars > 0 && <StarRow stars={stars} />}
        {note && <small>{note}</small>}
      </span>
    </button>
  );
}

// ---- Elo and class at a glance ----

function Report({ school, grade }: { school: SchoolState; grade: Grade }) {
  const elo = Math.round(school.elo);
  const at = Math.min(1, Math.max(0, (elo - grade.from) / (grade.to - grade.from)));
  return (
    <section class="kagit o-karne" aria-label="Karnen">
      <p class="o-elo"><b>{school.results < SETTLED && <span title="Yirmi maça kadar oturmamış sayılır">≈ </span>}{elo}</b> Elo</p>
      <div class="o-bant" aria-hidden="true"><i style={{ left: `${at * 100}%` }} /><span>{grade.from}</span><span>{grade.to}</span></div>
      <p>{elo < grade.from ? `${grade.n}. sınıfın gücü ${grade.from} Elo’dan başlıyor. Dersler ve maçlar seni oraya taşır.` : elo > grade.to ? `Gücün ${grade.n}. sınıfı aşmış. Sınavı erken verebilirsin.` : `${grade.n}. sınıf, ${grade.from} ile ${grade.to} arası.`}</p>
      <button type="button" class="metin-dugme" onClick={() => go(ways.test)}>Seviye testini yeniden yap</button>
    </section>
  );
}
