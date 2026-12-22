import { signal } from '@preact/signals';
import { cellToWorld, type CellId, type GameView, type Seat } from '@shared';
import type { GestureId } from '../art';
import type { Ordered } from '../social';

/** Something in my hand that is meant for somebody: to throw, or to order. The next tap on a name or on their side says whom. */
export type Aim = { what: 'throw'; id: GestureId } | { what: 'order'; kind: Ordered };
export const aim = signal<Aim | null>(null);

/** Whose side of the table a cell lies on: the seat whose direction from the middle is nearest. Mine never counts. */
export function sideOf(v: GameView, cell: CellId, me: Seat | null): Seat | null {
  const { x, z } = cellToWorld(v.board, cell);
  if (Math.hypot(x, z) < 0.6) return null;
  const at = Math.atan2(z, x);
  const off = (angle: number) => Math.abs(Math.atan2(Math.sin(angle - at), Math.cos(angle - at)));
  const near = v.seats.reduce((a, b) => (off(b.angle) < off(a.angle) ? b : a));
  return near.seat === me ? null : near.seat;
}
