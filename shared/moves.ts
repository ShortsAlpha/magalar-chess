import { around, bishopLines, kingCells, knightCells, pawnCells, rookLines } from './board';
import { MODES } from './modes';
import { onBackRow, ownHalf } from './setup';
import type { Blast, Board, Castling, CellId, GameState, GameView, MoveProblem, Owner, Piece, PieceType, Plan, Seat } from './types';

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
  // In Zar a double may be used with one piece alone.
  if (p.cell === null || p.owner === -1 || p.frozen > 0 || (v.movedThisTurn.includes(p.id) && v.config.mode !== 'zar')) return [];
  const plans = plansOf(v, p.owner).filter((x) => x.piece !== p.id);
  if (plans.some((x) => x.rook?.piece === p.id)) return [];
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
  claimed.push(...targetsOf(plans));
  return claimed.length ? cells.filter((c) => !claimed.includes(c)) : cells;
}

/** Plans this seat has already made; on a view only the viewer's own are known. */
function plansOf(v: GameView | GameState, seat: Owner): Plan[] {
  if (v.phase !== 'plan' || seat < 0) return [];
  if ('hidden' in v) return v.hidden.planned[seat]!;
  return v.plans.filter((x) => v.pieces.find((p) => p.id === x.piece)?.owner === seat);
}

/** Every cell these plans lead to, the rook of a castling included. */
export const targetsOf = (plans: readonly Plan[]): CellId[] => plans.flatMap((x) => (x.rook ? [x.to, x.rook.to] : [x.to]));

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
  return diceForbid(v, p) ? [] : anyMoves(t, v, p, now);
}

/** Zar: the seat to move has rolled something else. */
const diceForbid = (v: GameView, p: Piece): boolean => !!v.dice && p.owner === v.turn && !v.dice.includes(p.type);

/** Legal moves whatever the dice say. */
export function anyMoves(t: Terrain, v: GameView, p: Piece, now: number): CellId[] {
  const cells = reach(t, v, p, now);
  const legal = cells.length ? cells.filter(kingTest(t, v, p)) : cells;
  return p.type === 'K' && !p.moved ? [...legal, ...castlesOn(t, v, p, now).map((x) => x.to)] : legal;
}

/**
 * The castlings this king can make now, as in ordinary chess: neither piece has moved, nothing stands between them, and
 * the king is not in check, crosses no attacked cell and reaches none. The hexagon has no back rank to castle on.
 */
export function castlesOn(t: Terrain, v: GameView, king: Piece, now: number): Castling[] {
  const { board, shut, at } = t;
  const home = king.cell;
  const fresh = (p: Piece) =>
    !p.moved && p.cell === p.home && p.frozen === 0 && p.readyAt <= now && !v.movedThisTurn.includes(p.id);
  if (king.type !== 'K' || king.owner < 0 || home === null || board.kind === 'hex' || !fresh(king)) return [];
  const rooks = v.pieces.filter((p) => p.type === 'R' && p.owner === king.owner && fresh(p));
  if (!rooks.length || attackersOn(t, v, home, king.owner).length) return [];

  const plans = plansOf(v, king.owner).filter((x) => x.piece !== king.id);
  const claimed = [...v.pieces.flatMap((p) => (p.flight ? [p.flight.to] : [])), ...targetsOf(plans)];
  const { t: later } = withPlans(t, v, plans, king);
  const safe = (cell: CellId, men: [CellId, Piece | undefined][]) => {
    const before = men.map(([c]) => [c, later.at[c]] as const);
    for (const [c, p] of men) later.at[c] = p;
    const ok = attackersOn(later, v, cell, king.owner).length === 0;
    for (const [c, p] of before) later.at[c] = p;
    return ok;
  };
  return rooks.flatMap((rook): Castling[] => {
    if (plans.some((x) => x.piece === rook.id)) return [];
    const line = rookLines(board, home).find((l) => l.includes(rook.cell!));
    const gap = line?.slice(0, line.indexOf(rook.cell!)) ?? [];
    const [over, to] = gap;
    if (over === undefined || to === undefined || gap.some((c) => shut[c] || at[c]) || claimed.includes(over) || claimed.includes(to)) return [];
    if (!safe(over, [[home, undefined]]) || !safe(to, [[home, undefined], [rook.cell!, undefined], [over, rook], [to, king]])) return [];
    return [{ king: king.id, to, rook: rook.id, rookFrom: rook.cell!, rookTo: over }];
  });
}

/** For the player's hand: which castling is meant by moving the king to this cell, the castling cell or that of the rook. */
export function castlingAt(v: GameView, kingId: number, cell: CellId, now: number): Castling | null {
  return castlings(v, kingId, now).find((x) => x.to === cell || x.rookFrom === cell) ?? null;
}
export function castlings(v: GameView, kingId: number, now: number): Castling[] {
  const king = v.pieces.find((p) => p.id === kingId);
  return king?.type === 'K' && !king.moved ? castlesOn(terrainOf(v), v, king, now) : [];
}

/** The board once these plans are carried out, and where the king is then. */
function withPlans(now: Terrain, v: GameView, plans: readonly Plan[], king: Piece): { t: Terrain; home: CellId } {
  if (!plans.length) return { t: now, home: king.cell! };
  const t = { ...now, at: [...now.at] };
  const moving = plans.flatMap((x) => (x.rook ? [x, x.rook] : [x])).map((x) => ({ to: x.to, piece: v.pieces.find((y) => y.id === x.piece)! }));
  for (const m of moving) t.at[m.piece.cell!] = undefined;
  for (const m of moving) t.at[m.to] = m.piece;
  return { t, home: moving.find((m) => m.piece === king)?.to ?? king.cell! };
}

/**
 * Tells for each target whether the piece's own king is safe afterwards. In secret tempo that
 * includes what else the seat has planned. In realtime only the king itself is bound by this;
 * anyone else may leave it in check, and the clock runs. In Barut a capture counts with all it blows up.
 */
function kingTest(now: Terrain, v: GameView, p: Piece): (to: CellId) => boolean {
  const plain = plainTest(now, v, p);
  const king = v.config.mode === 'barut' && p.owner >= 0 ? kingOf(v, p.owner) : undefined;
  if (!king || king.cell === null || king === p) return plain;
  return (to) => {
    if (!now.at[to]) return plain(to);
    const gone = [p.cell!, to, ...blownUp(now, to).map((x) => x.cell!)];
    const before = gone.map((c) => now.at[c]);
    for (const c of gone) now.at[c] = undefined;
    const safe = attackersOn(now, v, king.cell!, p.owner).length === 0;
    gone.forEach((c, i) => { now.at[c] = before[i]; });
    return safe;
  };
}

/** Barut: what goes with a capture on this cell besides the two that meet there. Pawns and kings stand it. */
export function blownUp({ board, at }: Terrain, cell: CellId): Piece[] {
  return around(board, cell).flatMap((c) => (at[c] && at[c].type !== 'P' && at[c].type !== 'K' ? [at[c]] : []));
}

/** Barut, for the player's eyes: what this capture would blow up. null when nothing explodes. */
export function blastOf(v: GameView, pieceId: number, to: CellId): Blast | null {
  const p = v.pieces.find((x) => x.id === pieceId);
  const t = terrainOf(v);
  const target = t.at[to];
  if (v.config.mode !== 'barut' || !p || p.cell === null || p.type === 'K' || !target) return null;
  // The captor has left its own cell by then, also if that is next door.
  const others = blownUp(t, to).filter((x) => x !== p);
  return { cells: [to, ...around(v.board, to)].filter((c) => !t.shut[c]), pieces: [p.id, target.id, ...others.map((x) => x.id)] };
}

/**
 * Esir: where a prisoner of this type may be put down now: on empty cells of the own half, a pawn not on the back row,
 * with the own king safe afterwards and without giving check.
 */
export function dropsOn(t: Terrain, v: GameView, seat: Seat, type: PieceType): CellId[] {
  const king = kingOf(v, seat);
  if (!king || king.cell === null || v.movedThisTurn.length) return [];
  const count = v.seats.length;
  const attackers = attackersOn(t, v, king.cell, seat);
  const answers = attackers.length
    ? attackers.map((x) => between(t.board, king.cell!, x)).reduce((x, y) => x.filter((c) => y.includes(c))) : null;
  const kings = v.pieces.filter((p) => p.type === 'K' && p.cell !== null && p.owner >= 0 && !sameSide(v, p.owner, seat)).map((p) => p.cell!);
  const man: Piece = { ...king, id: 0, type };
  return ownHalf(t.board, count, seat).filter((cell) => {
    if (t.shut[cell] || t.at[cell] || (answers && !answers.includes(cell))) return false;
    if (type === 'P' && onBackRow(t.board, count, seat, cell)) return false;
    man.cell = cell;
    if (answers) {
      // On the triangle a straight and a slanted line may join the same two cells: being on one of them is not enough.
      t.at[cell] = man;
      const safe = attackersOn(t, v, king.cell!, seat).length === 0;
      t.at[cell] = undefined;
      if (!safe) return false;
    }
    const hits = strikes(t, man);
    return !kings.some((k) => hits.includes(k));
  });
}
export const dropCells = (v: GameView, seat: Seat, type: PieceType): CellId[] => dropsOn(terrainOf(v), v, seat, type);
/** The types on a rack, each once. */
export const heldTypes = (v: GameView, seat: Seat): PieceType[] => [...new Set((v.racks?.[seat] ?? []).map((x) => x.type))];

function plainTest(now: Terrain, v: GameView, p: Piece): (to: CellId) => boolean {
  const { tempo } = MODES[v.config.mode];
  const king = p.owner >= 0 && tempo !== 'coop' ? kingOf(v, p.owner) : undefined;
  if (!king || king.cell === null || (tempo === 'realtime' && p !== king)) return () => true;

  const { t, home } = withPlans(now, v, plansOf(v, p.owner).filter((x) => x.piece !== p.id), king);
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
  if (diceForbid(v, p) && anyMoves(t, v, p, now).includes(to)) return 'dice';
  if (!reach(t, v, p, now).includes(to) || kingTest(t, v, p)(to)) return null;
  if (p.type === 'K') return 'kingAttacked';
  return v.checks.some((x) => x.seat === p.owner) ? 'inCheck' : 'pinned';
}

export const MOVE_PROBLEMS: Record<MoveProblem, string> = {
  pinned: 'Bu taş oynarsa şahın açıkta kalır.',
  inCheck: 'Şahın tehdit altında. Önce onu kurtar.',
  kingAttacked: 'Orası tehdit altında, şahın oraya gidemez.',
  dice: 'Zarda bu taş yok. Zardaki taşlardan birini oyna.',
};

/** What to tell a player whose move was refused. */
export function refusal(v: GameView, p: Piece, to: CellId, now: number): string {
  if (pieceAt(v, to)?.type === 'K') return 'Şah yenmez, mat edilir.';
  const why = whyNot(v, p.id, to, now);
  return why ? MOVE_PROBLEMS[why] : 'Bu taş oraya gidemez.';
}

export function hasMove(t: Terrain, v: GameView, seat: Seat, now: number): boolean {
  return v.pieces.some((p) => p.owner === seat && movesOn(t, v, p, now).length > 0)
    || heldTypes(v, seat).some((type) => dropsOn(t, v, seat, type).length > 0);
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
