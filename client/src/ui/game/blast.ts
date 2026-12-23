import type { Blast, GameView, Piece, PieceType, Seat } from '@shared';
import { sameSide } from '@shared/moves';
import { PIECE_NAMES } from '../art';
import { ablative, andList, genitive } from '../ek';

const ORDER: readonly PieceType[] = ['Q', 'R', 'B', 'N', 'P'];
const named = (pieces: Piece[]): string => andList(ORDER.flatMap((type) => {
  const n = pieces.filter((p) => p.type === type).length;
  return n ? [n > 1 ? `${n} ${PIECE_NAMES[type]}` : PIECE_NAMES[type]] : [];
}));

/** Barut: those on my side who would be left with nothing but their king, me first. A king alone is out. */
export const leftAlone = (v: GameView, blast: Blast, me: Seat): Seat[] => v.seats
  .filter((s) => s.alive && sameSide(v, me, s.seat) && v.pieces.every((p) => p.owner !== s.seat || p.type === 'K' || blast.pieces.includes(p.id)))
  .map((s) => s.seat).sort((a, b) => Number(b === me) - Number(a === me));
/** The warning for it; null when nobody is. */
export function aloneText(v: GameView, seats: Seat[], me: Seat): string | null {
  if (!seats.length) return null;
  const partners = seats.filter((s) => s !== me).map((s) => genitive(v.seats[s]!.name));
  if (!partners.length) return 'Son taşın da gider, oyundan çıkarsın!';
  if (partners.length === seats.length) return `Ortağın ${andList(partners)} son taşı da gider, oyundan ${partners.length > 1 ? 'çıkarlar' : 'çıkar'}!`;
  return `Senin de ortağın ${andList(partners)} de son taşı gider, oyundan çıkarsınız!`;
}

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
