import type { Color, Square } from '@shared/classic/types';
import type { Man } from './men';

/** A way to castle: where the king goes, and his rook, which people drop him on just as often. */
export interface Castle { to: Square; rook: Square; /** The rook counts as a target too. */ onto: boolean }

/** The king squares the castling rights in the FEN still allow. Premoves only: whether it is legal shows later. */
export function rights(fen: string, c: Color): Square[] {
  const have = fen.split(' ')[2] ?? '-', row = c === 'w' ? 1 : 8;
  return ([['k', 'g'], ['q', 'c']] as const).flatMap(([r, f]) => (have.includes(c === 'w' ? r.toUpperCase() : r) ? [`${f}${row}` as Square] : []));
}

/** The castlings among `targets` of the man on `from`. A king who goes two squares always castles. */
export function castles(from: Square, targets: readonly Square[], at: ReadonlyMap<Square, Man>): Castle[] {
  const king = at.get(from);
  if (king?.t !== 'k' || from[0] !== 'e') return [];
  return targets.flatMap((to): Castle[] => {
    if (to[1] !== from[1] || (to[0] !== 'g' && to[0] !== 'c')) return [];
    const short = to[0] === 'g', rook = `${short ? 'h' : 'a'}${from[1]}` as Square;
    // While own men stand between (premove), a tap on the rook means the rook.
    const free = (short ? 'fg' : 'bcd').split('').every((f) => at.get(`${f}${from[1]}` as Square)?.c !== king.c);
    const own = at.get(rook);
    return [{ to, rook, onto: free && own?.t === 'r' && own.c === king.c }];
  });
}
