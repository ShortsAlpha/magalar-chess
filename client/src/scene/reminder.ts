import type { Recalled } from './types';

/** Recalled moves stay this long and then fade; pieces go up and down one shortly after the other. */
const STAY_MS = 2300;
const FADE_MS = 800;
const UP_MS = 460;
const STAGGER_MS = 22;

/** What both tables show at the start of my turn: the moves I may have missed, and which of my pieces can move. */
export class Reminder {
  private moves: readonly Recalled[] = [];
  private movesSince = 0;
  private readonly order = new Map<number, number>();
  private piecesSince = 0;

  recall(moves: readonly Recalled[]): void {
    this.moves = moves;
    this.movesSince = performance.now();
  }

  nudge(pieces: readonly number[]): void {
    this.order.clear();
    pieces.forEach((id, i) => this.order.set(id, i));
    this.piecesSince = performance.now();
  }

  clear(): void {
    this.moves = [];
    this.order.clear();
  }

  /** The moves to draw right now, and how clearly. */
  arrows(): { moves: readonly Recalled[]; alpha: number } {
    const late = performance.now() - this.movesSince - STAY_MS;
    if (late > FADE_MS) this.moves = [];
    return { moves: this.moves, alpha: Math.min(1, Math.max(0, 1 - late / FADE_MS)) };
  }

  /** How high a piece is, 0 to 1. */
  lift(id: number): number {
    const turn = this.order.get(id);
    if (turn === undefined) return 0;
    const k = (performance.now() - this.piecesSince - turn * STAGGER_MS) / UP_MS;
    return k > 0 && k < 1 ? Math.sin(k * Math.PI) : 0;
  }

  get lifting(): boolean {
    if (this.order.size && performance.now() - this.piecesSince > UP_MS + this.order.size * STAGGER_MS) this.order.clear();
    return this.order.size > 0;
  }

  get fading(): boolean {
    return this.arrows().moves.length > 0 && performance.now() - this.movesSince > STAY_MS;
  }

  /** Time until the arrows begin to fade, null without arrows. */
  get rest(): number | null {
    return this.moves.length ? Math.max(0, this.movesSince + STAY_MS - performance.now()) : null;
  }
}
