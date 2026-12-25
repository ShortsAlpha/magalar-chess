import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cap } from '@shared/classic/tr';
import { tryMove, type PlayedMove } from '@shared/classic/rules';
import { FIRST_DAY } from '@shared/classic/school/daily';
import type { DailyMonth, DailyRequest, DailyResult, DailyView } from '@shared/classic/school/net';
import { THEME_NAMES, type Puzzle } from '@shared/classic/school/puzzle';
import type { Color } from '@shared/classic/types';
import { go } from '../../net/route';
import { say } from '../../net/store';
import { Icon } from '../../ui/art';
import { Button } from '../../ui/bits';
import { deliverDaily, leaveDaily, learn } from '../../ui/daily';
import { andList } from '../../ui/ek';
import { Portrait } from '../../ui/Portrait';
import { waiting, withKept } from '../../ui/unsent';
import { whyNot } from '../play/archive';
import { Frame } from '../play/Frame';
import { paths } from '../play/paths';
import { FreeBoard } from '../review/FreeBoard';
import { school } from '../school/api';
import { Calendar } from './Calendar';
import { dayText, otherDay } from './days';
import { Desk } from './Desk';
import { IDEAS } from './ideas';
import { askMonth, known, note } from './months';
import { oneMore } from './more';
import { usePuzzle, type PuzzleEnd } from './usePuzzle';

/** Tries to send a result, in ms after the first one. After that it waits on the device for the next visit. */
const AGAIN = [2000, 6000];

export function DailyScreen({ day }: { /** null: today's. */ day: string | null }) {
  const [view, setView] = useState<DailyView | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const [month, setMonth] = useState<DailyMonth | null>(null);
  /** My result of this visit; the server's `mine` may be an earlier one. */
  const [result, setResult] = useState<DailyResult | null>(null);
  const [unsent, setUnsent] = useState(false);
  const [stand, setStand] = useState<'solve' | 'done' | 'look'>('solve');
  /** Counts how often the same puzzle was begun. */
  const [attempt, setAttempt] = useState(0);
  const [searching, setSearching] = useState(false);
  const shown = useRef('');

  useEffect(() => {
    let here = true;
    setError('');
    // What is still waiting goes first, so that the answer knows of it.
    const before = waiting().length ? deliverDaily() : Promise.resolve();
    before.then(() => school.daily(day ?? undefined)).then((got) => {
      if (!here) return;
      const v = withKept(got);
      // From the calendar or the buttons below, the board has to come back into sight.
      if (shown.current && shown.current !== v.day) scrollTo(0, 0);
      shown.current = v.day;
      setView(v); setResult(null); setUnsent(!got.mine && !!v.mine); setStand(v.mine ? 'done' : 'solve');
      learn(v);
      openMonth(v.day.slice(0, 7));
    }, (e: unknown) => { if (here) setError(whyNot(e)); });
    return () => { here = false; };
  }, [day, round]);

  const wanted = useRef('');
  const openMonth = (m: string) => {
    wanted.current = m;
    const before = known().get(m);
    if (before) setMonth(before);
    askMonth(m).then((got) => { if (wanted.current === m) setMonth(got); }, () => { if (wanted.current === m && !before) setMonth({ month: m, days: {} }); });
  };

  const send = (of: string, result?: DailyRequest, waits = AGAIN): void => {
    setUnsent(false);
    void deliverDaily(result).then(({ views, left }) => {
      const v = views.get(of);
      if (shown.current === of && v) { setView(v); openMonth(of.slice(0, 7)); }
      if (!left) return;
      if (waits.length) setTimeout(() => send(of, undefined, waits.slice(1)), waits[0]);
      else if (shown.current === of) setUnsent(true);
    });
  };
  const over = (end: PuzzleEnd): void => {
    const now: DailyResult = { solved: end.ok, wrong: end.wrong, hints: end.hints, ms: end.ms };
    // The first result of a day stays.
    if (view!.mine || result) return;
    setResult(now);
    note(view!.day, !now.solved ? 'seen' : view!.day !== view!.today ? 'late' : now.wrong || now.hints ? 'solved' : 'clean');
    send(view!.day, { day: view!.day, ...now });
  };

  const open = (d: string) => go(paths.daily(d === view!.today ? undefined : d));
  const more = async () => {
    if (searching) return;
    setSearching(true);
    const from = view!.day;
    try {
      const found = await oneMore(from, view!.today, known(), askMonth);
      // Meanwhile somebody may have gone elsewhere.
      if (shown.current === from && location.pathname.startsWith('/bulmaca')) { if (found) open(found); else say('Bütün bulmacaları bitirdin. Yarın yenisi geliyor.'); }
    } catch (e) { say(whyNot(e)); }
    setSearching(false);
  };

  if (error || !view) {
    return (
      <Frame title="Günlük bulmaca" back={leaveDaily} backLabel="Geri dön">
        {error ? (
          <section class="kagit k-uyari" role="alert">
            <h2>Bulmaca açılamadı</h2>
            <p>{error}</p>
            <div class="dugmeler">
              <Button onClick={() => setRound(round + 1)}>Yeniden dene</Button>
              {day && <Button kind="ikincil" onClick={() => go(paths.daily())}>Bugünkünü aç</Button>}
            </div>
          </section>
        ) : <p class="bekleme k-ders-bekle" role="status">Bulmaca diziliyor…</p>}
      </Frame>
    );
  }
  const { puzzle } = view;
  const mine = view.mine ?? result;
  const again = () => { setAttempt(attempt + 1); setStand('solve'); };
  const look = () => { setStand('look'); scrollTo(0, 0); };
  if (stand === 'look') return <Look puzzle={puzzle} onBack={() => { setStand('done'); scrollTo(0, 0); }} />;
  const beside = (
    <>
      {unsent && <p class="k-gonderilmedi" role="alert">Sonucun bu cihazda duruyor, bağlantı gelince gidecek. <button type="button" class="metin-dugme" onClick={() => send(view.day)}>Şimdi gönder</button></p>}
      <Solvers view={view} />
      {month && <Calendar month={month} today={view.today} day={view.day} onMonth={openMonth} onDay={open} />}
    </>
  );
  const parts = { view, beside, date: <Day view={view} onDay={open} />, onAgain: again, onLook: look, onMore: () => void more(), searching };
  return (
    <Frame title="Günlük bulmaca" back={leaveDaily} backLabel="Geri dön" wide also="k-gunluk">
      {mine && stand === 'done'
        ? <Done key={view.day} {...parts} mine={mine} />
        : <Solve key={`${view.day} ${attempt}`} {...parts} onEnd={over} />}
    </Frame>
  );
}

const sideName = (me: Color) => (me === 'w' ? 'Beyaz' : 'Siyah');
/** What both halves of a puzzle's life have in common. */
interface Parts { view: DailyView; beside: ComponentChildren; date: ComponentChildren; onAgain: () => void; onLook: () => void; onMore: () => void; searching: boolean }

function Day({ view: { day, today }, onDay }: { view: DailyView; onDay: (day: string) => void }) {
  const arrow = (step: 1 | -1, name: string) => {
    const to = otherDay(day, step), closed = to < FIRST_DAY || to > today;
    return <button type="button" aria-label={closed ? name : `${name}, ${dayText(to, today)}`} title={name} disabled={closed} onClick={() => onDay(to)}><Icon name={step > 0 ? 'ileri' : 'geri'} /></button>;
  };
  return <div class="k-gun"><span>{dayText(day, today)}{day === today && <b>Bugün</b>}</span>{arrow(-1, 'Önceki gün')}{arrow(1, 'Sonraki gün')}</div>;
}
function Idea({ puzzle }: { puzzle: Puzzle }) {
  const theme = puzzle.themes[0];
  return theme ? <p><b>{cap(THEME_NAMES[theme])}.</b> {IDEAS[theme]}</p> : null;
}
function howItWent({ solved, wrong, hints }: DailyResult): string {
  if (!solved) return 'Çözümüne baktın.';
  if (!wrong && !hints) return 'İlk denemede, ipucu almadan.';
  return `${[wrong && `${wrong} yanlış hamle`, hints && `${hints} ipucu`].filter(Boolean).join(' ve ')} ile çözdün.`;
}

function Solve({ view, beside, date, onEnd, ...after }: Parts & { onEnd: (end: PuzzleEnd) => void }) {
  const [end, setEnd] = useState<PuzzleEnd | null>(null);
  const { board, me, stage, hintsLeft, hint, show } = usePuzzle(view.puzzle, 'learn', (e) => { setEnd(e); onEnd(e); });
  const over = stage === 'solved' || stage === 'shown';
  const asking = stage === 'ask' || stage === 'wrong', hinted = board.marks?.length ?? 0;
  return (
    <Desk
      board={board} mood={stage === 'solved' ? 'happy' : 'calm'}
      says={<>
        {date}
        {stage === 'coming' && <p>Önce rakibin son hamlesine bak.</p>}
        {stage === 'ask' && <p><b>{sideName(me)} oynar.</b> {hinted > 1 ? 'Bu taş, bu kareye.' : hinted ? 'İşaretli taşa bak.' : 'En iyi hamleyi bul.'}</p>}
        {stage === 'wrong' && <p><b>Bu değil.</b> {hinted > 1 ? 'İşaretli taş, işaretli kareye.' : hinted ? 'İşaretli taşa bak.' : `Bir daha bak, ${sideName(me).toLocaleLowerCase('tr')} oynar.`}</p>}
        {stage === 'reply' && <p><b>Doğru.</b> Rakip cevap veriyor, devamı var.</p>}
        {stage === 'solved' && <><h2>Buldun!</h2>{end && <p>{howItWent({ solved: true, wrong: end.wrong, hints: end.hints, ms: end.ms })}</p>}<Idea puzzle={view.puzzle} /></>}
        {stage === 'shown' && <><h2>Çözüm buydu</h2><Idea puzzle={view.puzzle} /></>}
        {over && <Again onAgain={after.onAgain} />}
      </>}
      actions={over ? <Afterwards {...after} /> : <>
        <Button kind="ikincil" disabled={!asking || hintsLeft < 1} onClick={hint}>{hintsLeft === 1 ? 'Son ipucu' : 'İpucu'}</Button>
        <Button kind="ikincil" disabled={!asking} onClick={show}>Çözümü göster</Button>
      </>}
    >{beside}</Desk>
  );
}
const Afterwards = ({ onLook, onMore, searching }: Pick<Parts, 'onLook' | 'onMore' | 'searching'>) => (
  <><Button disabled={searching} onClick={onMore}>Bir tane daha</Button><Button kind="ikincil" onClick={onLook}>Tahtada incele</Button></>
);
const Again = ({ onAgain }: { onAgain: () => void }) => <p><button type="button" class="metin-dugme" onClick={onAgain}>Yeniden çöz</button></p>;

/** One I have finished before: the position as it was asked. */
function Done({ view, mine, beside, date, ...after }: Parts & { mine: DailyResult }) {
  const first = useMemo(() => tryMove(view.puzzle.fen, view.puzzle.moves[0]!)!, [view.puzzle.id]);
  const me: Color = first.after.split(' ')[1] === 'b' ? 'b' : 'w';
  return (
    <Desk
      board={{ fen: first.after, orientation: me, lastMove: { from: first.from, to: first.to }, label: 'Çözülmüş bulmaca' }} mood={mine.solved ? 'happy' : 'calm'}
      says={<>{date}<h2>{mine.solved ? 'Bunu çözdün' : 'Buna baktın'}</h2><p>{howItWent(mine)}</p><Idea puzzle={view.puzzle} /><Again onAgain={after.onAgain} /></>}
      actions={<Afterwards {...after} />}
    >{beside}</Desk>
  );
}

function Look({ puzzle, onBack }: { puzzle: Puzzle; onBack: () => void }) {
  const line = useMemo(() => {
    const out: PlayedMove[] = [];
    for (const uci of puzzle.moves) { const m = tryMove(out.at(-1)?.after ?? puzzle.fen, uci); if (!m) break; out.push(m); }
    return out;
  }, [puzzle.id]);
  const [side, setSide] = useState<Color>(puzzle.fen.split(' ')[1] === 'w' ? 'b' : 'w');
  return (
    <Frame title="Bulmacayı incele" back={onBack} backLabel="Bulmacaya dön">
      <FreeBoard start={{ at: 1 }} startFen={puzzle.fen} moves={line} orientation={side} title="Günlük bulmaca" onFlip={() => setSide(side === 'w' ? 'b' : 'w')} />
    </Frame>
  );
}

/** Who has it, first come first, and never how. */
function Solvers({ view }: { view: DailyView }) {
  const { solvers, streak } = view;
  const names = solvers.map((s) => s.name);
  return (
    <section class="k-cozenler">
      {solvers.length > 0 && <span class="k-yuzler">{solvers.slice(0, 8).map((s) => <Portrait key={s.id} player={s.id} name={s.name} face={s.face} size={34} />)}</span>}
      <p>{names.length ? `${andList(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} kişi daha`] : names)} çözdü.` : view.day === view.today ? 'Bugün daha kimse çözmedi.' : 'Bunu daha kimse çözmedi.'}</p>
      {streak.now > 0 && <p class="k-ust-uste"><Icon name="tamam" /> <b>{streak.now}</b> gün üst üste{streak.best > streak.now && <small>(en uzunu {streak.best})</small>}</p>}
    </section>
  );
}
