import { around, bishopLines, kingCells, knightCells, pawnCells, rookLines } from './board';
import { MODES } from './modes';
import type { Board, CellId, GameState, GameView, MoveProblem, Owner, Piece, Plan, Seat } from './types';

export function pieceAt(v: GameView, cell: CellId): Piece | undefined {
  return v.pieces.find((p) => p.cell === cell);
}

/** Same seat, teammates, or two horde pieces. Stone is on nobody's side. */
export function sameSide(v: GameView, a: Owner, b: Owner): boolean {
  if (a < 0 || b < 0) return a === b;
  return a === b || v.seats[a]!.team === v.seats[b]!.team;
}

const LINES = [rookLines, bishopLines];

/** Lookup by cell: `shut` cells cannot be entered or crossed. */
export interface Terrain { board: Board; shut: boolean[]; at: (Piece | undefined)[] }

export function terrainOf(v: GameView): Terrain {
  const shut = new Array<boolean>(v.board.cells.length).fill(false);
  const at = new Array<Piece | undefined>(v.board.cells.length).fill(undefined);
  for (const c of v.holes) shut[c] = true;
  for (const c of v.potCells) shut[c] = true;
  for (const p of v.pieces) if (p.cell !== null) at[p.cell] = p;
  return { board: v.board, shut, at };
}

/** Cells the piece attacks, whether or not anything stands there. */
export function strikes({ board, shut, at }: Terrain, p: Piece): CellId[] {
  const from = p.cell!;
  if (p.type === 'N') return knightCells(board, from).filter((c) => !shut[c]);
  if (p.type === 'K') return kingCells(board, from).filter((c) => !shut[c]);
  if (p.type === 'P') return (p.owner === -2 ? around(board, from) : pawnCells(board, from, p.forward).takes).filter((c) => !shut[c]);

  const out: CellId[] = [];
  for (const lines of LINES) {
    if (p.type === (lines === rookLines ? 'B' : 'R')) continue;
    for (const line of lines(board, from)) {
      for (const c of line) {
        if (shut[c]) break;
        out.push(c);
        if (at[c]) break;
      }
    }
  }
  // Around an odd centre two diagonals can lead to the same cell.
  return p.type === 'R' || board.kind === 'hex' ? out : [...new Set(out)];
}

export function kingOf(v: GameView, seat: Owner): Piece | undefined {
  return v.pieces.find((p) => p.type === 'K' && p.owner === seat);
}

/** Moves by the piece's own rules, before asking what they mean for its king. A king is never a target. */
function reach(t: Terrain, v: GameView, p: Piece, now: number): CellId[] {
  if (p.cell === null || p.owner === -1 || p.frozen > 0 || v.movedThisTurn.includes(p.id)) return [];
  // A king in check may move even while it cools down.
  if (p.readyAt > now && !(p.type === 'K' && v.checks.some((x) => x.seat === p.owner))) return [];

  const pawn = p.type === 'P' && p.owner !== -2;
  const cells = strikes(t, p).filter((c) => {
    const target = t.at[c];
    return target ? target.type !== 'K' && !sameSide(v, p.owner, target.owner) : !pawn;
  });
  if (pawn) {
    const free = (c: CellId | null): c is CellId => c !== null && !t.shut[c] && !t.at[c];
    const one = pawnCells(t.board, p.cell, p.forward).ahead;
    if (free(one)) {
      cells.push(one);
      const two = pawnCells(t.board, one, p.forward).ahead;
      if (!p.moved && free(two)) cells.push(two);
    }
  }
  const claimed = v.pieces
    .filter((x) => x.flight && (p.type === 'K' || sameSide(v, x.owner, p.owner)))
    .map((x) => x.flight!.to);
  for (const x of plansOf(v, p.owner)) if (x.piece !== p.id) claimed.push(x.to);
  return claimed.length ? cells.filter((c) => !claimed.includes(c)) : cells;
}

/** Plans this seat has already made; on a view only the viewer's own are known. */
function plansOf(v: GameView | GameState, seat: Owner): Plan[] {
  if (v.phase !== 'plan' || seat < 0) return [];
  if ('hidden' in v) return v.hidden.planned[seat]!;
  return v.plans.filter((x) => v.pieces.find((p) => p.id === x.piece)?.owner === seat);
}

/** Whether a line runs from the king to this cell with nothing in between. */
function sees({ board, shut, at }: Terrain, king: CellId, cell: CellId): boolean {
  for (const lines of LINES) {
    for (const line of lines(board, king)) {
      for (const c of line) {
        if (shut[c]) break;
        if (c === cell) return true;
        if (at[c]) break;
      }
    }
  }
  return false;
}

/** Where a piece must go to stop this attacker: its own cell, or one on its way to the king. */
function between(board: Board, king: CellId, attacker: Piece): CellId[] {
  const cell = attacker.cell!;
  const out = [cell];
  if (attacker.type !== 'N') {
    for (const lines of LINES) {
      for (const line of lines(board, king)) {
        const i = line.indexOf(cell);
        if (i > 0) out.push(...line.slice(0, i));
      }
    }
  }
  return out;
}

/** Legal moves, for callers that look at many pieces of one position. */
export function movesOn(t: Terrain, v: GameView, p: Piece, now: number): CellId[] {
  const cells = reach(t, v, p, now);
  return cells.length ? cells.filter(kingTest(t, v, p)) : cells;
}

/**
 * Tells for each target whether the piece's own king is safe afterwards. In secret tempo that
 * includes what else the seat has planned. In realtime only the king itself is bound by this;
 * anyone else may leave it in check, and the clock runs.
 */
function kingTest(now: Terrain, v: GameView, p: Piece): (to: CellId) => boolean {
  const { tempo } = MODES[v.config.mode];
  const king = p.owner >= 0 && tempo !== 'coop' ? kingOf(v, p.owner) : undefined;
  if (!king || king.cell === null || (tempo === 'realtime' && p !== king)) return () => true;

  let t = now;
  let home = king.cell;
  const others = plansOf(v, p.owner).filter((x) => x.piece !== p.id);
  if (others.length) {
    t = { ...now, at: [...now.at] };
    const moving = others.map((x) => ({ to: x.to, piece: v.pieces.find((y) => y.id === x.piece)! }));
    for (const m of moving) t.at[m.piece.cell!] = undefined;
    for (const m of moving) {
      t.at[m.to] = m.piece;
      if (m.piece === king) home = m.to;
    }
  }
  const attackers = attackersOn(t, v, home, p.owner);
  const safeNow = attackers.length === 0;
  // A piece must take the attacker or stand in its way. Two at once only where their lines meet.
  const answers = p === king || safeNow ? null
    : attackers.map((x) => between(t.board, home, x)).reduce((x, y) => x.filter((c) => y.includes(c)));
  if (answers?.length === 0) return () => false;
  // Only a piece that stands between the king and the world can open a line.
  if (safeNow && p !== king && !sees(t, home, p.cell!)) return () => true;

  return (to) => {
    if (answers && !answers.includes(to)) return false;
    const target = t.at[to];
    // A shield throws the attacker back: nothing changes.
    if (target && (target.shield || target.hp > 1)) return safeNow;
    const from = p.cell!;
    const left = t.at[from];
    t.at[from] = undefined;
    t.at[to] = p;
    const safe = attackersOn(t, v, p === king ? to : home, p.owner).length === 0;
    t.at[to] = target;
    t.at[from] = left;
    return safe;
  };
}

/**
 * Cells this piece may go to right now, with its king safe afterwards. Turn, phase and ownership are
 * not checked, so the client can preview any piece; `applyAction` checks them.
 */
export function legalMoves(v: GameView, pieceId: number, now: number): CellId[] {
  const p = v.pieces.find((x) => x.id === pieceId);
  return p ? movesOn(terrainOf(v), v, p, now) : [];
}

/** Why the piece may not go there although its own rules allow it; null when it may, or never could. */
export function whyNot(v: GameView, pieceId: number, to: CellId, now: number): MoveProblem | null {
  const p = v.pieces.find((x) => x.id === pieceId);
  if (!p) return null;
  const t = terrainOf(v);
  if (!reach(t, v, p, now).includes(to) || kingTest(t, v, p)(to)) return null;
  if (p.type === 'K') return 'kingAttacked';
  return v.checks.some((x) => x.seat === p.owner) ? 'inCheck' : 'pinned';
}

export const MOVE_PROBLEMS: Record<MoveProblem, string> = {
  pinned: 'Bu taş oynarsa şahın açıkta kalır.',
  inCheck: 'Şahın tehdit altında. Önce onu kurtar.',
  kingAttacked: 'Orası tehdit altında, şahın oraya gidemez.',
};

/** What to tell a player whose move was refused. */
export function refusal(v: GameView, p: Piece, to: CellId, now: number): string {
  if (pieceAt(v, to)?.type === 'K') return 'Şah yenmez, mat edilir.';
  const why = whyNot(v, p.id, to, now);
  return why ? MOVE_PROBLEMS[why] : 'Bu taş oraya gidemez.';
}

export function hasMove(t: Terrain, v: GameView, seat: Seat, now: number): boolean {
  return v.pieces.some((p) => p.owner === seat && movesOn(t, v, p, now).length > 0);
}

export function kingSafe(t: Terrain, v: GameView, seat: Seat): boolean {
  const king = kingOf(v, seat);
  return !king || king.cell === null || attackersOn(t, v, king.cell, seat).length === 0;
}

/** Enemy pieces that attack a cell, as seen by `seat`. Frozen ones do not count. */
export function attackersOf(v: GameView, cell: CellId, seat: number): number[] {
  return attackersOn(terrainOf(v), v, cell, seat).map((p) => p.id);
}

/** Looks outwards from the cell, so it costs a few dozen steps however many pieces there are. */
export function attackersOn(t: Terrain, v: GameView, cell: CellId, owner: Owner): Piece[] {
  const { board, shut, at } = t;
  const out: Piece[] = [];
  const isEnemy = (p: Piece) => p.owner !== -1 && p.frozen === 0 && !sameSide(v, p.owner, owner);
  const add = (p: Piece) => {
    if (isEnemy(p) && !out.includes(p)) out.push(p);
  };
  for (const lines of LINES) {
    const slider = lines === rookLines ? 'R' : 'B';
    for (const line of lines(board, cell)) {
      for (const c of line) {
        if (shut[c]) break;
        const p = at[c];
        if (!p) continue;
        if (p.type === 'Q' || p.type === slider) add(p);
        break;
      }
    }
  }
  for (const c of kingCells(board, cell)) {
    const p = at[c];
    if (p?.type === 'K' || (p?.type === 'P' && strikes(t, p).includes(cell))) add(p);
  }
  for (const c of knightCells(board, cell)) {
    const p = at[c];
    if (p?.type === 'N') add(p);
  }
  return out;
}
