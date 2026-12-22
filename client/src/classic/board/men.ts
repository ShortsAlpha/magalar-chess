import type { Color, PieceType, Square } from '@shared/classic/types';

/** Pieces with an identity, so that a new position moves them instead of redrawing them. */
export interface Man { id: number; c: Color; t: PieceType; square: Square; /** Was not on the board before. */ fresh?: boolean }
export interface Men { fen: string; list: Man[]; /** Just taken: they fade out where they stood. */ gone: Man[] }

let nextId = 1;
export function readFen(fen: string): { c: Color; t: PieceType; square: Square }[] {
  const out: { c: Color; t: PieceType; square: Square }[] = [];
  fen.split(' ')[0]!.split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      out.push({ c: ch === ch.toLowerCase() ? 'b' : 'w', t: ch.toLowerCase() as PieceType, square: `${'abcdefgh'[f++]}${8 - i}` as Square });
    }
  });
  return out;
}
const apart = (a: Square, b: Square) => Math.max(Math.abs(a.charCodeAt(0) - b.charCodeAt(0)), Math.abs(a.charCodeAt(1) - b.charCodeAt(1)));

/** Who stays, who went where, who is gone. Works for one move, a step back, or a jump of twenty moves. */
export function follow(old: Men, fen: string, lastMove: { from: Square; to: Square } | null): Men {
  const first = !old.list.length;
  const left = [...old.list];
  const wanted = readFen(fen).map((w) => ({ ...w, man: undefined as Man | undefined }));
  const take = (match: (m: Man) => boolean, near?: Square): Man | undefined => {
    let best = -1;
    left.forEach((m, i) => { if (match(m) && (best < 0 || (near && apart(m.square, near) < apart(left[best]!.square, near)))) best = i; });
    return best < 0 ? undefined : left.splice(best, 1)[0];
  };
  for (const w of wanted) w.man = take((m) => m.square === w.square && m.c === w.c && m.t === w.t);
  // The move itself comes before any guess by distance; a promoted pawn keeps its identity too.
  for (const w of wanted) if (!w.man && lastMove?.to === w.square) w.man = take((m) => m.square === lastMove.from && m.c === w.c && (m.t === w.t || m.t === 'p'));
  for (const w of wanted) if (!w.man) w.man = take((m) => m.c === w.c && m.t === w.t, w.square);
  for (const w of wanted) if (!w.man && w.t === 'p') w.man = take((m) => m.c === w.c && lastMove === null && apart(m.square, w.square) === 1);
  const list = wanted.map(({ man, ...w }): Man => (man ? { ...w, id: man.id } : { ...w, id: nextId++, ...(first ? {} : { fresh: true }) }));
  // A stable order in the DOM keeps the transitions alive.
  list.sort((a, b) => a.id - b.id);
  return { fen, list, gone: first ? [] : left };
}
