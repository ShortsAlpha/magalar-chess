import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { SECRET, type GameView } from '@shared';
import { sound } from '../../audio';
import { serverNow } from '../../net/clock';
import { mySeat, view } from '../../net/store';
import { Icon, Symbol } from '../art';
import { Button, cx } from '../bits';
import { nudge, recall, tableBusy, tableState } from '../table';
import { answerNotes, callTurn, offerNotes } from '../turn';
import { legal, stance, turnTotal } from './control';
import { diceText } from './dice';
import { missed, moveText } from './moves';

/** Runs once the table has stopped moving, or after `max` ms. Returns a canceller. */
export function whenSettled(max: number, run: () => void): () => void {
  const start = performance.now();
  let timer: ReturnType<typeof setTimeout>;
  const look = () => {
    if (tableBusy() && performance.now() - start < max) timer = setTimeout(look, 80);
    else run();
  };
  timer = setTimeout(look, 60);
  return () => clearTimeout(timer);
}

/** I have to do something now: my turn, planning in secret, or the players' phase around the teapot. */
export const myMove = () => stance.value === 'mine' || stance.value === 'plan' || stance.value === 'coop';

const TILE_MS = 1700;
let count = 0;

/** Everything that says "it is your turn", once per turn, when the board has settled. */
export function MyTurn({ v }: { v: GameView }) {
  const seat = mySeat.value;
  const active = myMove() && seat !== null;
  const tile = useSignal<{ text: string; sub: string; n: number } | null>(null);
  const done = useRef('');
  useEffect(() => {
    if (!active || seat === null) return;
    // Taking back "Hazır" is not a new turn.
    const key = `${v.startedAt}:${v.round}:${v.turn}`;
    if (done.current === key) return;
    let end: (() => void) | undefined;
    let gone: ReturnType<typeof setTimeout> | undefined;
    let waiting: (() => void) | undefined;
    // Dice want to be seen first.
    const stop = whenSettled(v.dice ? 2600 : 1500, () => {
      done.current = key;
      const now = view.peek()!;
      const moves = now.movesLeft;
      const left = () => {
        const at = view.peek()?.seats[seat]?.deadline ?? view.peek()?.deadline;
        return at == null ? null : at - serverNow();
      };
      const kind = stance.peek();
      const text = kind === 'plan' ? 'Şimdi planla' : kind === 'coop' ? 'Sıra bizde' : 'Sıra sende';
      const say = () => {
        const seconds = Math.max(1, Math.round(Math.min(left() ?? Infinity, turnTotal(now)) / 1000));
        return kind === 'plan' ? `En çok ${SECRET.movesPerRound} gizli hamle, ${seconds} saniye` : kind === 'coop' ? `${moves} hamlen var, ${seconds} saniye` : now.dice ? diceText(now.dice) : `${seconds} saniyen var`;
      };
      const lately = missed(now, seat);
      end = callTurn({
        title: text, left, total: turnTotal(now),
        // What I lost says more than who moved last.
        body: lately.length ? moveText(now, lately.findLast((m) => m.took?.owner === seat) ?? lately.at(-1)!, seat) : 'Masada seni bekliyorlar.',
        acted: () => (view.peek()?.plans.length ?? 0) > 0 || (view.peek()?.movesLeft ?? moves) < moves,
      });
      // Nobody looks at a hidden page or an empty table: the picture waits until the player is back and the pieces stand.
      let shown = false;
      const back = () => {
        if (shown || document.hidden || tableState.peek() === 'loading') return;
        shown = true;
        tile.value = { text, sub: say(), n: ++count };
        gone = setTimeout(() => { tile.value = null; }, TILE_MS);
        // What was put down from a rack has come from nowhere.
        recall(lately.filter((m) => !m.drop).map((m) => ({ seat: m.seat, from: m.from, to: m.to, captured: m.took !== null })));
        nudge(now.pieces.filter((p) => p.owner === seat && p.cell !== null && legal(now, p).length).map((p) => p.id));
      };
      document.addEventListener('visibilitychange', back);
      const loaded = tableState.subscribe(back);
      waiting = () => { document.removeEventListener('visibilitychange', back); loaded(); };
    });
    return () => {
      stop();
      end?.();
      clearTimeout(gone);
      waiting?.();
      tile.value = null;
    };
  }, [active, v.round, v.turn, v.startedAt]);

  const t = tile.value;
  return (
    <>
      {active && <div class="isik" aria-hidden="true" style={{ '--isik': `var(--isik-${seat})` }}><i /><i /><i /><i /></div>}
      {t && (
        <div key={t.n} class="sira-tasi tas" aria-hidden="true" style={{ '--yazi': `var(--yazi-${seat})` }}>
          <b><Symbol seat={seat!} />{t.text}</b><span>{t.sub}</span>
        </div>
      )}
      {offerNotes.value && (
        <div class="kagit haber-sor" role="group" aria-label="Bildirim">
          <p>Az önce başka sekmedeyken sıra sana geldi. Bir dahakine haber verelim mi?</p>
          <div class="dugmeler">
            <Button onClick={() => answerNotes(true)}>Haber ver</Button>
            <Button kind="sade" onClick={() => answerNotes(false)}>Gerek yok</Button>
          </div>
        </div>
      )}
    </>
  );
}

/** The last moves in words, newest first. On a phone it opens from its button. */
export function LastMoves({ v }: { v: GameView }) {
  const open = useSignal(false);
  if (!v.recent.length) return null;
  return (
    <section class={cx('son-hamleler', open.value && 'acik')} aria-label="Son hamleler">
      <button type="button" class="son-dugme" aria-expanded={open.value} onClick={() => { sound.tile(); open.value = !open.value; }}>
        <Icon name="liste" />Son hamleler
      </button>
      <ol>
        {[...v.recent].reverse().map((m) => (
          <li key={m.n} class={cx(m.took && 'yedi', m.took?.owner === mySeat.value && 'canimi-yakti')}>
            <Symbol seat={m.seat} /><span>{moveText(v, m, mySeat.value)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
