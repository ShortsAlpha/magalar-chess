import { botAction } from './bot';
import { anyMoves, castlingAt, dropCells, hasMove, kingOf, kingSafe, movesOn, refusal, terrainOf } from './moves';
import { pick } from './rng';
import { castle, collapse, isHuman, mate, movePiece, noteMove, piecesOf, refreshChecks, settle, type Ctx } from './rules';
import { explodeBombs, playTile, tileError, tileRescue } from './tiles';
import { TILES } from './modes';
import { HAND, MISSES_TO_AUTO, TILE_IDS } from './tuning';
import type { Action, CellId, GameState, Piece, PieceType, Seat } from './types';

export function canMove(s: GameState, seat: Seat, now: number): boolean {
  return hasMove(terrainOf(s), s, seat, now);
}

/** Counts a turn nobody used. After a few in a row a bot plays for that human. */
export function countMiss(c: Ctx, seat: Seat): void {
  const { s } = c;
  const info = s.seats[seat]!;
  const missed = ++s.hidden.missed[seat]!;
  if (missed < MISSES_TO_AUTO || info.auto || !isHuman(s, seat)) return;
  info.auto = true;
  c.ev.push({ e: 'auto', seat, on: true });
}

/**
 * Zar: two dice for the seat to move, fair among the types it still has. They are rolled again, before anyone sees them,
 * until one of the types can move. In check they do not count and stay in the cup.
 */
export function rollDice(c: Ctx, seat: Seat): void {
  const { s } = c;
  s.dice = null;
  if (s.config.mode !== 'zar' || s.checks.some((x) => x.seat === seat)) return;
  const t = terrainOf(s);
  const mine = piecesOf(s, seat).filter((p) => p.cell !== null);
  const types = [...new Set(mine.map((p) => p.type))];
  const able = new Set(mine.filter((p) => anyMoves(t, s, p, c.now).length).map((p) => p.type));
  if (!able.size) return;
  let faces: [PieceType, PieceType];
  do faces = [pick(s.hidden, types), pick(s.hidden, types)];
  while (!faces.some((x) => able.has(x)));
  s.dice = faces;
  if (faces[0] === faces[1]) s.movesLeft = 2;
  c.ev.push({ e: 'dice', seat, faces });
}

/** Esir: puts a prisoner on the board. */
function drop(c: Ctx, seat: Seat, type: PieceType, cell: CellId): string | null {
  const { s } = c;
  const rack = s.racks![seat]!;
  const i = rack.findIndex((x) => x.type === type);
  if (i < 0) return 'Istakanda böyle bir esir yok.';
  if (!dropCells(s, seat, type).includes(cell)) {
    return s.checks.some((x) => x.seat === seat) ? 'Bu, şahını kurtarmıyor.'
      : 'Esir kendi yarındaki boş bir kareye konur ve iner inmez şah çekemez.';
  }
  rack.splice(i, 1);
  const p: Piece = {
    id: s.hidden.nextId++, type, owner: seat, cell, home: cell, moved: true, forward: kingOf(s, seat)!.forward,
    hp: 1, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null,
  };
  s.pieces.push(p);
  c.ev.push({ e: 'drop', seat, piece: p.id, type, cell });
  noteMove(s, p, cell, undefined, undefined, true);
  return null;
}

/** Ends the current turn and starts the next one that has a legal move. */
export function nextTurn(c: Ctx): void {
  const { s, ev } = c;
  s.dice = null;
  for (;;) {
    for (const p of piecesOf(s, s.turn!)) {
      if (p.frozen > 0 && --p.frozen === 0) ev.push({ e: 'thaw', piece: p.id });
    }
    let seat = s.turn!;
    do {
      seat++;
      if (seat === s.seats.length) {
        seat = 0;
        s.round++;
        ev.push({ e: 'round', n: s.round });
        collapse(c, s.round);
        if (s.phase === 'over') return;
      }
      if (!s.seats[seat]!.alive) {
        explodeBombs(c, seat);
        if (settle(c)) return;
      }
    } while (!s.seats[seat]!.alive);

    s.turn = seat;
    s.deadline = c.now + s.config.turnMs;
    s.movesLeft = 1;
    s.tileUsed = false;
    s.movedThisTurn = [];
    const nth = ++s.hidden.turnsTaken[seat]!;
    ev.push({ e: 'turn', seat, deadline: s.deadline });

    explodeBombs(c, seat);
    if (settle(c)) return;
    if (!s.seats[seat]!.alive) continue;

    const hand = s.hidden.hands[seat]!;
    if (s.config.mode === 'istaka' && nth % HAND.drawEveryTurns === 0 && hand.length < HAND.max) {
      hand.push({ uid: s.hidden.nextId++, tile: pick(s.hidden, TILE_IDS) });
      ev.push({ e: 'draw', seat });
    }
    refreshChecks(c);
    if (canMove(s, seat, c.now)) return rollDice(c, seat);
    if (s.checks.some((x) => x.seat === seat)) {
      if (tileRescue(s, seat)) return;
      mate(c, seat);
      if (settle(c)) return;
      continue;
    }
    // If nobody can move any more, this runs on until the board has collapsed and points decide.
    ev.push({ e: 'pass', seat, why: 'stuck' });
  }
}

/**
 * Somebody left on the turn of another seat. The king that went may have opened a line to the one of the seat to move,
 * which then may answer with anything, whatever was rolled or moved before; without an answer it is mate.
 */
export function reconsider(c: Ctx): void {
  const { s } = c;
  const seat = s.turn!;
  refreshChecks(c);
  if (s.checks.some((x) => x.seat === seat)) {
    if (s.dice) s.movesLeft = 1;
    s.dice = null;
    s.movedThisTurn = [];
    if (canMove(s, seat, c.now) || tileRescue(s, seat)) return;
    mate(c, seat);
    if (!settle(c)) nextTurn(c);
    return;
  }
  if (canMove(s, seat, c.now)) return;
  if (!s.movedThisTurn.length) {
    // What was rolled may be pinned now.
    if (s.dice) {
      s.movesLeft = 1;
      rollDice(c, seat);
      if (s.dice) return;
    }
    c.ev.push({ e: 'pass', seat, why: 'stuck' });
  }
  nextTurn(c);
}

export function turnTimeout(c: Ctx): void {
  const { s } = c;
  const seat = s.turn!;
  const turn = s.hidden.turnsTaken[seat]!;
  const same = () => s.phase !== 'over' && s.turn === seat && s.hidden.turnsTaken[seat] === turn;
  if (s.movedThisTurn.length === 0 && !s.tileUsed) countMiss(c, seat);
  // Nobody is left standing in check: the engine plays the escape.
  const missed = s.hidden.missed[seat]!;
  const inCheck = () => same() && !kingSafe(terrainOf(s), s, seat);
  if (inCheck()) reconsider(c);
  while (inCheck()) {
    const idea = botAction(s, seat, c.now);
    // Cannot be, but a table must never hang on it.
    if (!idea || turnAction(c, seat, idea.action) !== null) break;
  }
  s.hidden.missed[seat] = missed;
  if (!same()) return;
  c.ev.push({ e: 'pass', seat, why: 'timeout' });
  nextTurn(c);
}

export function turnAction(c: Ctx, seat: Seat, action: Action): string | null {
  const { s } = c;
  if (s.turn !== seat) return 'Sıra sende değil.';

  if (action.type === 'move') {
    const p = s.pieces.find((x) => x.id === action.piece);
    if (!p || p.owner !== seat) return 'Bu taş senin değil.';
    if (p.frozen > 0) return 'Bu taş donmuş, biraz bekle.';
    if (s.movedThisTurn.includes(p.id) && s.config.mode !== 'zar') return 'Bu taşı az önce oynadın, başka bir taş seç.';
    if (!movesOn(terrainOf(s), s, p, c.now).includes(action.to)) return refusal(s, p, action.to, c.now);
    const castling = castlingAt(s, p.id, action.to, c.now);
    if (castling) castle(c, castling);
    else movePiece(c, p, action.to);
    s.movesLeft--;
    s.movedThisTurn.push(p.id, ...(castling ? [castling.rook] : []));
  } else if (action.type === 'tile') {
    const hand = s.hidden.hands[seat]!;
    const held = hand.find((x) => x.uid === action.uid);
    if (!held) return 'Bu güç taşı ıstakanda yok.';
    if (s.tileUsed) return 'Bu tur bir güç taşı oynadın.';
    if (s.movedThisTurn.length) return 'Güç taşı hamleden önce oynanır.';
    const error = tileError(s, seat, held.tile, action.picks);
    if (error) return error;
    hand.splice(hand.indexOf(held), 1);
    s.tileUsed = true;
    playTile(c, seat, held.tile, action.picks);
    if (TILES[held.tile].endsTurn) s.movesLeft = 0;
  } else if (action.type === 'drop' && s.config.mode === 'esir') {
    const error = drop(c, seat, action.piece, action.to);
    if (error) return error;
    s.movesLeft = 0;
  } else return 'Bu modda böyle bir hamle yok.';

  s.hidden.missed[seat] = 0;
  if (settle(c)) return null;
  refreshChecks(c);
  if (s.movesLeft > 0 && !canMove(s, seat, c.now)) {
    if (!s.movedThisTurn.length) c.ev.push({ e: 'pass', seat, why: 'stuck' });
    s.movesLeft = 0;
  }
  if (s.movesLeft === 0) nextTurn(c);
  return null;
}
