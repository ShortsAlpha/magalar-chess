import { useEffect } from 'preact/hooks';
import { CAST, FACES, type CastId } from '@shared';
import { sound } from '../audio';
import { lobby, me } from '../net/store';
import { Button, cx, Dialog } from './bits';
import { genitive } from './ek';
import { canChoose, chooseFace, choosing, FACE_NAMES, faceOf, rememberAsked, wasAsked } from './faces';
import { Portrait } from './Portrait';

/** Who shall sit on this chair? All the regulars; whoever is at the table already cannot come twice. */
export function BotChoice({ open, now, here, onPick, onClose }: {
  open: boolean; now: CastId | undefined; here: readonly (CastId | undefined)[]; onPick: (cast: CastId) => void; onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} label="Bot seç">
      <h2 tabIndex={-1} autofocus>Buraya kim otursun?</h2>
      <div class="kadro">
        {CAST.map((c) => {
          const mine = c.id === now;
          const busy = !mine && here.includes(c.id);
          const trade = c.name.replace(c.short, '').trim();
          return (
            <button key={c.id} type="button" class={cx(mine && 'secili')} aria-pressed={mine} disabled={busy} onClick={() => { sound.tile(); if (!mine) onPick(c.id); onClose(); }}>
              <Portrait cast={c.id} size={62} /><b>{c.short}</b><small>{busy ? 'masada' : trade || 'Kahvenin kedisi'}</small>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

/** My own character. Asked once after the first login, later by a tap on my own tile. */
export function FaceChoice({ ask }: { /** This is a good moment for the question. */ ask: boolean }) {
  const id = me.value?.id;
  const mine = id ? faceOf(id) : null;
  const can = canChoose.value;
  useEffect(() => { if (ask && can && !mine && !wasAsked()) choosing.value = true; }, [ask, can, id]);
  const close = () => { rememberAsked(); choosing.value = false; };
  const pick = (face: typeof mine) => { sound.tile(); if (face !== mine) chooseFace(face); close(); };
  if (!id) return null;
  return (
    <Dialog open={choosing.value && can} onClose={close} label="Karakterini seç">
      <h2 tabIndex={-1} autofocus>Karakterin hangisi olsun?</h2>
      <p>Masada, sohbette ve defterde isminin yanında durur.</p>
      <div class="kadro">
        {FACES.map((face) => {
          const owner = lobby.value?.players.find((p) => p.face === face && p.id !== id);
          return (
            <button key={face} type="button" class={cx(face === mine && 'secili')} aria-pressed={face === mine} disabled={!!owner} onClick={() => pick(face)}>
              <Portrait player="" name={FACE_NAMES[face]} face={face} color="#a8731f" size={66} /><b>{FACE_NAMES[face]}</b>{owner && <small>{genitive(owner.name)}</small>}
            </button>
          );
        })}
      </div>
      <div class="dugmeler">
        <Button kind="sade" onClick={close}>{mine ? 'Böyle kalsın' : 'Şimdi değil'}</Button>
        {mine && <Button kind="sade" onClick={() => pick(null)}>Karaktersiz oyna</Button>}
      </div>
    </Dialog>
  );
}
