import { distance } from './board';
import { TILES } from './modes';
import { hasMove, kingSafe, sameSide, terrainOf } from './moves';
import { pick, random } from './rng';
import { lose, noteMove, promote, removePiece, worth, type Ctx } from './rules';
import { FREEZE_TURNS, TILE_RANGE } from './tuning';
import type { Bomb, CellId, GameState, GameView, HandTile, Piece, PieceType, Seat, TileId } from './types';

export function tilePickCount(tile: TileId): number {
  return TILES[tile].picks;
}

/** Opponents holding the most tiles; empty when nobody holds any. */
function richest(v: GameView, seat: Seat): Seat[] {
  const rivals = v.seats.filter((x) => x.alive && x.tileCount > 0 && !sameSide(v, x.seat, seat));
  const most = Math.max(0, ...rivals.map((x) => x.tileCount));
  return rivals.filter((x) => x.tileCount === most).map((x) => x.seat);
}

/**
 * Legal cells for the next pick of a tile; [] when it needs none, or when there is no legal one.
 * A tile that ends the turn must leave the king safe, any other must leave a legal move.
 */
export function tileTargets(v: GameView, seat: Seat, tile: TileId, picks: CellId[]): CellId[] {
  const cells = reach(v, seat, tile, picks);
  // These change nothing about anybody's moves, so one answer fits all cells.
  if (cells.length && (tile === 'bomba' || tile === 'kalkan')) return hasMove(terrainOf(v), v, seat, 0) ? cells : [];
  return cells.filter((c) => works(v, seat, tile, [...picks, c]));
}

function works(v: GameView, seat: Seat, tile: TileId, picks: CellId[]): boolean {
  if (picks.length < tilePickCount(tile)) return reach(v, seat, tile, picks).some((c) => works(v, seat, tile, [...picks, c]));
  const [first, second] = picks;
  const holes = tile === 'cukur' ? [...v.holes, first!] : v.holes;
  const allows = (change: (p: Piece) => Partial<Piece>) => {
    const pieces = v.pieces.map((p) => (p.cell !== null && picks.includes(p.cell) ? { ...p, ...change(p) } : p));
    const after = { ...v, holes, pieces };
    const t = terrainOf(after);
    return TILES[tile].endsTurn ? kingSafe(t, after, seat) : hasMove(t, after, seat, 0);
  };
  switch (tile) {
    case 'buz': return allows(() => ({ frozen: FREEZE_TURNS }));
    case 'isinlan': return allows(() => ({ cell: second! }));
    case 'takas': return allows((p) => ({ cell: p.cell === first ? second! : first! }));
    case 'ajan': return allows(() => ({ owner: seat }));
    // Whatever it turns into.
    case 'terfi': return TERFI.every((type) => allows(() => ({ type })));
    default: return allows(() => ({}));
  }
}

const TERFI: PieceType[] = ['N', 'B', 'R'];

/** A tile that gets the king out of mate, with its picks. */
export function tileRescue(s: GameState, seat: Seat): { tile: HandTile; picks: CellId[] } | null {
  if (s.tileUsed || s.movedThisTurn.length) return null;
  for (const held of s.hidden.hands[seat]!) {
    const picks: CellId[] = [];
    while (picks.length < tilePickCount(held.tile)) {
      const [cell] = tileTargets(s, seat, held.tile, picks);
      if (cell === undefined) break;
      picks.push(cell);
    }
    if (picks.length && picks.length === tilePickCount(held.tile)) return { tile: held, picks };
  }
  return null;
}

/** Cells the tile itself allows, before asking what it means for the king. */
function reach(v: GameView, seat: Seat, tile: TileId, picks: CellId[]): CellId[] {
  if (picks.length >= tilePickCount(tile)) return [];
  const { board } = v;
  const onBoard = v.pieces.filter((p): p is Piece & { cell: CellId } => p.cell !== null);
  const own = onBoard.filter((p) => p.owner === seat);
  const enemies = onBoard.filter((p) => p.owner !== -1 && !sameSide(v, p.owner, seat));
  const cells = (list: { cell: CellId }[]) => list.map((p) => p.cell);
  const empty = () => {
    const t = terrainOf(v);
    for (const b of v.bombs) t.shut[b.cell] = true;
    return board.cells.map((c) => c.id).filter((c) => !t.shut[c] && !t.at[c]);
  };

  switch (tile) {
    case 'buz':
      return cells(enemies.filter((p) => p.type !== 'K' && p.frozen === 0));
    case 'bomba':
      return empty().filter((c) => own.some((p) => distance(board, p.cell, c) <= TILE_RANGE.bomba));
    case 'isinlan':
      return picks.length === 0
        ? cells(own.filter((p) => p.frozen === 0))
        : empty().filter((c) => distance(board, picks[0]!, c) <= TILE_RANGE.isinlan);
    case 'kalkan':
      return cells(own.filter((p) => p.type !== 'K' && !p.shield));
    case 'takas':
      return cells(own.filter((p) => p.frozen === 0 && p.cell !== picks[0]));
    case 'ajan':
      return cells(enemies.filter((p) => p.type === 'P' && own.some((o) => distance(board, o.cell, p.cell) === 1)));
    case 'terfi':
      return cells(own.filter((p) => p.type === 'P'));
    case 'cukur':
      return empty();
    case 'cift':
    case 'asir':
      return [];
  }
}

/** Why this tile cannot be played like this, or null when it can. Nothing is changed. */
export function tileError(v: GameView, seat: Seat, tile: TileId, picks: CellId[]): string | null {
  if (picks.length !== tilePickCount(tile)) return 'Önce hedefini seç.';
  for (let i = 0; i < picks.length; i++) {
    if (!reach(v, seat, tile, picks.slice(0, i)).includes(picks[i]!)) return `${TILES[tile].name} oraya oynanmaz.`;
  }
  if (!works(v, seat, tile, picks)) {
    return v.checks.some((x) => x.seat === seat) ? 'Bu güç taşı şahını kurtarmıyor.' : 'Böyle oynarsan şahın açıkta kalır.';
  }
  if (tile === 'asir' && richest(v, seat).length === 0) return 'Rakiplerinde aşıracak taş yok.';
  return null;
}

/** Applies a tile that passed `tileError`. */
export function playTile(c: Ctx, seat: Seat, tile: TileId, picks: CellId[]): void {
  const { s, ev } = c;
  const [first, second] = picks as [CellId, CellId];
  const at = (cell: CellId) => s.pieces.find((p) => p.cell === cell)!;
  ev.push({ e: 'tile', seat, tile, cells: [...picks] });

  switch (tile) {
    case 'buz': {
      const p = at(first);
      p.frozen = FREEZE_TURNS;
      ev.push({ e: 'freeze', piece: p.id });
      return;
    }
    case 'bomba': {
      const bomb: Bomb = { id: s.hidden.nextId++, cell: first, seat, turnsLeft: 1 };
      s.bombs.push(bomb);
      ev.push({ e: 'bomb', bomb: { ...bomb } });
      return;
    }
    case 'isinlan': {
      const p = at(first);
      p.cell = second;
      p.moved = true;
      noteMove(s, p, first);
      ev.push({ e: 'teleport', piece: p.id, from: first, to: second });
      promote(c, p);
      return;
    }
    case 'kalkan': {
      const p = at(first);
      p.shield = true;
      ev.push({ e: 'shield', piece: p.id, on: true });
      return;
    }
    case 'cift':
      s.movesLeft = 2;
      return;
    case 'takas': {
      const a = at(first);
      const b = at(second);
      a.cell = second;
      b.cell = first;
      a.moved = b.moved = true;
      noteMove(s, a, first);
      noteMove(s, b, second);
      ev.push({ e: 'swap', a: a.id, b: b.id });
      promote(c, a);
      promote(c, b);
      return;
    }
    case 'ajan': {
      const p = at(first);
      p.owner = seat;
      p.forward = s.pieces.find((x) => x.owner === seat && x.type === 'K')!.forward;
      p.moved = true;
      p.frozen = 0;
      p.shield = false;
      ev.push({ e: 'convert', piece: p.id, to: seat });
      return;
    }
    case 'terfi': {
      const p = at(first);
      p.type = pick(s.hidden, TERFI);
      ev.push({ e: 'promote', piece: p.id, to: p.type });
      return;
    }
    case 'cukur':
      s.holes.push(first);
      s.cracked = s.cracked.filter((x) => x !== first);
      ev.push({ e: 'collapse', cells: [first], pieces: [] });
      return;
    case 'asir': {
      const { hands } = s.hidden;
      const from = hands[pick(s.hidden, richest(s, seat))]!;
      const [stolen] = from.splice(Math.floor(random(s.hidden) * from.length), 1);
      hands[seat]!.push(stolen!);
      return;
    }
  }
}

/** Explodes the bombs a seat laid on its previous turn: everything within one step is gone, except kings. */
export function explodeBombs(c: Ctx, seat: Seat): void {
  const { s } = c;
  for (const bomb of s.bombs.filter((b) => b.seat === seat)) {
    s.bombs = s.bombs.filter((b) => b.id !== bomb.id);
    const holes = new Set(s.holes);
    const cells = s.board.cells
      .map((x) => x.id)
      .filter((x) => !holes.has(x) && distance(s.board, bomb.cell, x) <= 1);
    const hit = s.pieces.filter((p) => p.cell !== null && p.type !== 'K' && cells.includes(p.cell));
    c.ev.push({ e: 'explode', cell: bomb.cell, cells, pieces: hit.map((p) => p.id) });
    for (const p of hit) {
      if (p.owner === -1) {
        removePiece(s, p.id);
        continue;
      }
      if (!sameSide(s, p.owner, seat)) s.seats[seat]!.score += worth(s, p);
      lose(c, p, p.owner === seat ? null : seat);
    }
  }
}
