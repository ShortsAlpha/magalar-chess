import { fileOf, other, rankOf, VALUE, type Move, type Pos } from '@shared/classic/pos';
import type { Color } from '@shared/classic/types';
import type { Manner } from './bots';

/** What the regulars like. All of it is a small push on the scales, in centipawns, so nobody plays a bad move for the sake of a joke. */

const forward = (m: Move) => (rankOf(m.to) - rankOf(m.from)) * (m.piece.c === 'w' ? 1 : -1);
const apart = (a: number, b: number) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)));
const scales = (pos: Pos, c: Color) => pos.board.reduce((n, p) => n + (p && p.t !== 'k' ? (p.c === c ? VALUE[p.t] : -VALUE[p.t]) : 0), 0);

export function liking(manner: Manner | undefined, pos: Pos, m: Move): number {
  if (!manner) return 0;
  const me = m.piece.c, foe = other(me), took = m.captured ? VALUE[m.captured.t] : 0, even = m.captured && VALUE[m.captured.t] === VALUE[m.piece.t];
  switch (manner) {
    // Whatever can be pushed off the table is pushed off the table, and a cat walks forward.
    case 'cat': return (took ? 45 : 0) + forward(m) * 10 + (m.piece.t === 'q' || m.piece.t === 'n' ? 15 : 0);
    case 'grab': return took * 14;
    // Everything towards the other king, the sooner the better.
    case 'rush': {
      const near = apart(m.from, pos.king(foe)) - apart(m.to, pos.king(foe));
      return m.piece.t === 'k' ? -10 : near * 7 + (m.piece.t === 'q' ? 10 : 0) + (pos.play(m).checked() ? 18 : 0);
    }
    // Ahead: swap everything. Behind: keep what there is.
    case 'ledger': { const n = scales(pos, me); return even ? (n >= 2 ? 45 : n <= -2 ? -30 : 0) : took * 4; }
    case 'wait': return took ? 0 : m.piece.t === 'p' && forward(m) > 1 ? -4 : 9;
    // Nothing beyond the middle that does not have to be there.
    case 'sit': return took ? -3 : (rankOf(m.to) > 3) === (me === 'w') && forward(m) > 0 ? -9 : 7;
    // A stitch holds when a pawn is behind it.
    case 'neat': return pos.attackers(m.to, me).some((s) => s !== m.from && pos.board[s]!.t === 'p') ? 9 : 0;
    case 'press': return scales(pos, me) >= 1 && even ? 6 : forward(m) > 0 ? 2 : 0;
  }
}

/** A cat asleep: a small move that touches nothing, if there is one. */
export function nap(pos: Pos, moves: readonly Move[], random: () => number): Move | null {
  if (pos.checked()) return null;
  const lazy = moves.filter((m) => !m.captured && !m.promo && ((m.piece.t === 'p' && Math.abs(forward(m)) === 1) || (m.piece.t !== 'q' && apart(m.from, m.to) === 1)));
  return lazy[Math.floor(random() * lazy.length)] ?? null;
}
