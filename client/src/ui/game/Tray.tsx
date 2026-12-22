import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { GameView } from '@shared';
import { sound } from '../../audio';
import { mySeat, tell } from '../../net/store';
import { EmoteArt, EMOTES, FOR_ALL, GestureArt, THROWN, type GestureId } from '../art';
import { cx, RoundButton } from '../bits';
import { cooling, gesture, gesturesOff, lively, setGesturesOff } from '../social';
import { aim } from './aim';

/** "Laf at": six things to say, six to throw at somebody, three for the whole table. */
export function Tray({ v }: { v: GameView }) {
  const open = useSignal(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open.value) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) open.value = false; };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = false; };
    document.addEventListener('pointerdown', away, true);
    addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); };
  }, [open.value]);
  const seat = mySeat.value;
  const off = gesturesOff.value;
  const rest = off || cooling.value || seat === null;
  const throwIt = (id: GestureId) => {
    sound.tile();
    open.value = false;
    const others = v.seats.filter((s) => s.seat !== seat);
    // With only one other player there is nothing to ask.
    if (others.length === 1) gesture(id, others[0]!.seat);
    else aim.value = { what: 'throw', id };
  };
  return (
    <div ref={box} class="soz-yeri">
      <RoundButton icon="soz" label="Laf at" expanded={open.value} onClick={() => { open.value = !open.value; }} />
      {open.value && (
        <div class="soz-menu istaka" role="group" aria-label="Laf at">
          {EMOTES.map((e) => (
            <button key={e.id} type="button" class="tas soz-tasi" onClick={() => { sound.pop(); tell({ t: 'emote', id: e.id }); open.value = false; }}><EmoteArt id={e.id} /><span>{e.text}</span></button>
          ))}
          {lively.value && <>{THROWN.map((g) => (
            <button key={g.id} type="button" class="tas soz-tasi" disabled={rest} onClick={() => throwIt(g.id)}><GestureArt id={g.id} /><span>{g.text}</span></button>
          ))}
          {FOR_ALL.map((g) => (
            <button key={g.id} type="button" class="tas soz-tasi genis" disabled={rest} onClick={() => { sound.tile(); gesture(g.id, null); open.value = false; }}><GestureArt id={g.id} /><span>{g.text}</span></button>
          ))}
          <p>
            <span>{off ? 'Hareketler kapalı, sana da gösterilmiyor.' : cooling.value ? 'Bir soluklan…' : seat === null ? 'Hareket için masada olman gerek.' : 'Alttakileri masaya, ortadakileri birine.'}</span>
            <button type="button" class={cx('metin-dugme')} aria-pressed={off} onClick={() => setGesturesOff(!off)}>{off ? 'Hareketleri aç' : 'Hareketleri kapat'}</button>
          </p></>}
        </div>
      )}
    </div>
  );
}
