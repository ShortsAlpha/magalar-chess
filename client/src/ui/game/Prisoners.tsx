import { heldTypes, type GameView, type PieceType, type SeatInfo } from '@shared';
import { sound } from '../../audio';
import { PieceIcon, PIECE_NAMES } from '../art';
import { cx } from '../bits';
import { andList, genitive } from '../ek';
import { myCheck, rescuers } from './check';
import { hold, placing, stance } from './control';
import './modes.css';

const ORDER: readonly PieceType[] = ['Q', 'R', 'B', 'N', 'P'];
const count = (v: GameView, seat: number, type: PieceType) => (v.racks?.[seat] ?? []).filter((x) => x.type === type).length;
const upper = (s: string) => s[0]!.toLocaleUpperCase('tr') + s.slice(1);

/** Esir: my prisoners, already in my colour. Every kind has its fixed place on the rack. */
export function Prisoners({ v, me }: { v: GameView; me: SeatInfo }) {
  const empty = !heldTypes(v, me.seat).length;
  const mine = stance.value === 'mine';
  return (
    <div class="elim esirlerim">
      {ORDER.map((type) => {
        const n = count(v, me.seat, type);
        if (!n) return <span key={type} class="yuva" aria-hidden="true"><PieceIcon type={type} /></span>;
        const saves = mine && !!myCheck.value && rescuers.value.includes(type);
        return (
          <button
            key={type} type="button" aria-pressed={placing.value === type} aria-label={`Esir ${PIECE_NAMES[type]}, ${n} tane`}
            class={cx('tas', 'guc-tasi', !mine && 'dinlenen', placing.value === type && 'secili', saves && 'kurtarir')} onClick={() => { sound.tile(); hold(type); }}
          >
            <PieceIcon type={type} seat={me.seat} /><span class="isim">{upper(PIECE_NAMES[type])}</span>
            {n > 1 && <b class="kac-tane" aria-hidden="true">{n}</b>}
          </button>
        );
      })}
      {empty && me.alive && <p>{v.config.teams === 'ffa' ? 'Yediğin taş buraya gelir' : 'Ortağının yediği buraya gelir'}</p>}
    </div>
  );
}

/** The rack of somebody else, open to everybody. Its place is there from the start, so nothing jumps with the first prisoner. */
export function SmallRack({ v, s }: { v: GameView; s: SeatInfo }) {
  const held = ORDER.map((type) => ({ type, n: count(v, s.seat, type) })).filter((x) => x.n);
  return (
    <span class="esir-rafi" role="img" aria-label={held.length ? `${genitive(s.name)} esirleri: ${andList(held.map((x) => `${x.n} ${PIECE_NAMES[x.type]}`))}` : `${genitive(s.name)} esiri yok`}>
      {held.map((x) => <i key={x.type}><PieceIcon type={x.type} seat={s.seat} />{x.n > 1 && <b>{x.n}</b>}</i>)}
    </span>
  );
}
