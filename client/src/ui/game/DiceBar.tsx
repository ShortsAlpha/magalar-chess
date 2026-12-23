import type { GameView } from '@shared';
import { PieceIcon, PIECE_NAMES } from '../art';
import { cx } from '../bits';
import { rolling, usedDice } from './dice';
import './modes.css';

/** The two dice of whoever has to move, for as long as they count. The one that is used up steps back. */
export function DiceBar({ v }: { v: GameView }) {
  const { dice, turn } = v;
  if (!dice || turn === null) return null;
  const blank = rolling.value;
  // Not by the pieces that have moved: a castling is one move with two of them.
  const used = usedDice(v);
  return (
    <span class={cx('zarlar', blank && 'donen')} role="img" aria-label={blank ? 'Zar atılıyor' : `Zar: ${PIECE_NAMES[dice[0]]} ve ${PIECE_NAMES[dice[1]]}`}>
      {dice.map((type, i) => <i key={i} class={cx('zar', !blank && i < used && 'oynandi')}>{!blank && <PieceIcon type={type} seat={turn} />}</i>)}
    </span>
  );
}
