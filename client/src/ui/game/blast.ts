import type { Blast, GameView, Owner, Piece, PieceType, Seat } from '@shared';
import { sameSide } from '@shared/moves';
import { PIECE_NAMES } from '../art';
import { ablative, andList } from '../ek';

const ORDER: readonly PieceType[] = ['Q', 'R', 'B', 'N', 'P'];
const named = (pieces: Piece[]): string => andList(ORDER.flatMap((type) => {
  const n = pieces.filter((p) => p.type === type).length;
  return n ? [n > 1 ? `${n} ${PIECE_NAMES[type]}` : PIECE_NAMES[type]] : [];
}));

/** Barut: nothing but my king would be left, and a king alone is out. */
export const lastOnes = (v: GameView, blast: Blast, me: Owner): boolean =>
  v.pieces.every((p) => p.owner !== me || p.type === 'K' || blast.pieces.includes(p.id));

/** Barut: who loses what if this capture goes through, mine first. "Senden at, Kalfa'dan vezir ve at gider." */
export function blastText(v: GameView, blast: Blast, me: Seat): string {
  const gone = v.pieces.filter((p) => blast.pieces.includes(p.id));
  const groups: [string, Piece[]][] = [
    ['Senden', gone.filter((p) => p.owner === me)],
    ...v.seats.filter((s) => s.seat !== me).map((s): [string, Piece[]] => [`${sameSide(v, me, s.seat) ? 'ortağın ' : ''}${ablative(s.name)}`, gone.filter((p) => p.owner === s.seat)]),
    ['taş kesmişlerden', gone.filter((p) => p.owner === -1)],
  ];
  return `${groups.filter(([, pieces]) => pieces.length).map(([from, pieces]) => `${from} ${named(pieces)}`).join(', ')} gider.`;
}
