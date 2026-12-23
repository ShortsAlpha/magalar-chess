import { around, distance, outerRing, pastMiddle } from './board';
import { MODES } from './modes';
import { attackersOn, blownUp, kingOf, sameSide, terrainOf } from './moves';
import { COLLAPSE, HILL, POINTS, RACK, REALTIME, SUDDEN_DEATH } from './tuning';
import type { Castling, CellId, GameEvent, GameResult, GameState, GameView, Piece, Seat } from './types';

/** One engine call in progress: what happened so far, and kings lost but not yet dealt with. */
export interface Ctx {
  s: GameState;
  now: number;
  ev: GameEvent[];
  fallen: { seat: Seat; by: Seat | null }[];
}

/** How many moves `recent` holds. */
const RECENT = 12;

export const context = (s: GameState, now: number): Ctx => ({ s, now, ev: [], fallen: [] });

export const isOver = (s: GameState): boolean => s.phase === 'over';
export const tempoOf = (s: GameState) => MODES[s.config.mode].tempo;
export const aliveSeats = (s: GameState): Seat[] => s.seats.filter((x) => x.alive).map((x) => x.seat);
export const piecesOf = (s: GameState, seat: Seat): Piece[] => s.pieces.filter((p) => p.owner === seat);

export function removePiece(s: GameState, id: number): void {
  s.pieces = s.pieces.filter((p) => p.id !== id);
}

/** Remembers a move to `p.cell`, for the players, for the credit of a mate and for the bots. */
export function noteMove(s: GameState, p: Piece, from: CellId, taken?: Piece, castle?: 'king' | 'rook', drop = false): void {
  const { hidden } = s;
  hidden.moveOrder = hidden.moveOrder.filter((id) => id !== p.id);
  hidden.moveOrder.push(p.id);
  // A castling is the king's move; the rook only counts for the credit of a mate.
  if (p.owner < 0 || castle === 'rook') return;
  hidden.trail[p.owner] = [...hidden.trail[p.owner]!.slice(-7), { piece: p.id, from }];
  s.recent = [...s.recent.slice(1 - RECENT), {
    n: (s.recent.at(-1)?.n ?? 0) + 1, seat: p.owner, piece: p.id, type: p.type, from, to: p.cell!,
    took: taken ? { type: taken.type, owner: taken.owner } : null, round: s.round, ...(castle ? { castle: true as const } : {}), ...(drop ? { drop: true as const } : {}),
  }];
}

/** Takes a piece off the board and notes what follows from it. Emits nothing. */
export function lose(c: Ctx, p: Piece, by: Seat | null): void {
  const { s } = c;
  if (s.config.mode === 'taht' && p.owner >= 0) {
    p.cell = null;
    p.flight = null;
    p.respawnAt = c.now + HILL.respawnMs;
    return;
  }
  removePiece(s, p.id);
  if (p.owner < 0) return;
  if (s.config.mode === 'caydanlik') s.hidden.lost.push(p);
  else if (p.type === 'K') c.fallen.push({ seat: p.owner, by });
}

export function worth(s: GameState, p: Piece): number {
  if (p.owner === -1) return 0;
  if (s.config.mode === 'taht') return p.type === 'K' ? HILL.kingPoints : 0;
  return POINTS[p.type];
}

export function capture(c: Ctx, target: Piece, by: Piece): void {
  const seat = by.owner >= 0 ? by.owner : null;
  const points = seat === null ? 0 : worth(c.s, target);
  c.ev.push({ e: 'capture', piece: target.id, by: by.id, seat, cell: target.cell!, points });
  if (seat !== null) c.s.seats[seat]!.score += points;
  lose(c, target, seat);
  if (seat !== null && target.owner >= 0 && c.s.config.mode === 'esir') imprison(c, seat, target);
}

/** Esir: to the captor's rack, in teams to that of the partner who sits next clockwise. A queen that was a pawn is one again. */
function imprison(c: Ctx, captor: Seat, p: Piece): void {
  const { s } = c;
  const n = s.seats.length;
  const partner = Array.from({ length: n - 1 }, (_, i) => (captor + 1 + i) % n).find((x) => s.seats[x]!.alive && sameSide(s, x, captor));
  const seat = partner ?? captor;
  const rack = s.racks![seat]!;
  if (rack.length >= RACK) return;
  const type = s.hidden.promoted.includes(p.id) ? 'P' : p.type;
  rack.push({ type, from: p.owner });
  c.ev.push({ e: 'prisoner', seat, type, from: p.owner });
}

/** Barut: the captor, already on the cell, goes up with what stands around. */
function blowUp(c: Ctx, p: Piece): void {
  const { s } = c;
  const cell = p.cell!;
  const t = terrainOf(s);
  const hit = blownUp(t, cell);
  c.ev.push({ e: 'explode', cell, cells: [cell, ...around(s.board, cell)].filter((x) => !t.shut[x]), pieces: [p.id, ...hit.map((x) => x.id)] });
  for (const x of hit) {
    if (x.owner >= 0 && !sameSide(s, x.owner, p.owner)) s.seats[p.owner]!.score += worth(s, x);
    lose(c, x, x.owner === p.owner ? null : p.owner);
  }
  lose(c, p, null);
}

/** Moves a piece at once (turn and coop), resolving whatever stands on the target cell. */
export function movePiece(c: Ctx, p: Piece, to: CellId): void {
  const from = p.cell!;
  const target = c.s.pieces.find((x) => x.cell === to);
  c.ev.push({ e: 'move', piece: p.id, from, to, how: p.type === 'N' ? 'hop' : 'slide' });
  if (target?.shield) {
    target.shield = false;
    c.ev.push({ e: 'shield', piece: target.id, on: false }, { e: 'bounce', piece: p.id, at: to, back: from });
    return;
  }
  if (target && target.hp > 1) {
    target.hp--;
    c.ev.push({ e: 'hit', piece: target.id, by: p.id, hp: target.hp }, { e: 'bounce', piece: p.id, at: to, back: from });
    return;
  }
  if (target) capture(c, target, p);
  p.cell = to;
  p.moved = true;
  noteMove(c.s, p, from, target);
  if (target && p.type !== 'K' && c.s.config.mode === 'barut') blowUp(c, p);
  else promote(c, p);
}

/** King and rook at once, for the turn modes. */
export function castle(c: Ctx, x: Castling): void {
  const { s } = c;
  const man = (id: number) => s.pieces.find((p) => p.id === id)!;
  const [king, rook] = [man(x.king), man(x.rook)];
  const from = king.cell!;
  king.cell = x.to;
  rook.cell = x.rookTo;
  king.moved = rook.moved = true;
  c.ev.push({ e: 'castle', seat: king.owner, from, ...x, startAt: null, arriveAt: null });
  noteMove(s, king, from, undefined, 'king');
  noteMove(s, rook, x.rookFrom, undefined, 'rook');
}

/** Pawns become queens just past the middle, on the square at its far end; in Çaydanlık on the rim. */
export function promote(c: Ctx, p: Piece): void {
  const { board, config, hidden } = c.s;
  if (p.type !== 'P' || p.owner < 0 || p.cell === null) return;
  const deep =
    config.mode === 'caydanlik'
      ? board.cells[p.cell]!.ring === outerRing(board)
      : pastMiddle(board, p.cell, p.forward);
  if (!deep) return;
  p.type = 'Q';
  hidden.promoted.push(p.id);
  c.ev.push({ e: 'promote', piece: p.id, to: 'Q' });
}

/** Nearest cell to `home` that is free and that nobody is flying to. */
export function freeCellNear(s: GameState, home: CellId): CellId | null {
  const t = terrainOf(s);
  for (const p of s.pieces) if (p.flight) t.shut[p.flight.to] = true;
  let best: CellId | null = null;
  let bestAt = Infinity;
  for (const { id } of s.board.cells) {
    if (t.shut[id] || t.at[id]) continue;
    const d = distance(s.board, home, id);
    if (d < bestAt) {
      best = id;
      bestAt = d;
    }
  }
  return best;
}

/** Brings a lost piece back to its home cell, as the pawn it once was if it had been promoted. */
export function comeBack(s: GameState, p: Piece, cell: CellId): void {
  const i = s.hidden.promoted.indexOf(p.id);
  if (i >= 0) {
    s.hidden.promoted.splice(i, 1);
    p.type = 'P';
  }
  // Only a pawn begins anew: a king or rook that comes back may not castle.
  Object.assign(p, { cell, moved: cell !== p.home || p.type !== 'P', respawnAt: null, readyAt: 0, flight: null });
}

/**
 * Brings `checks` up to date and announces every new attacker. In realtime each attacker has its own
 * clock, and the oldest one still there decides; when that changes, the new time is announced too.
 */
export function refreshChecks(c: Ctx): void {
  const { s } = c;
  if (isOver(s) || s.config.mode === 'caydanlik') return;
  const t = terrainOf(s);
  const realtime = tempoOf(s) === 'realtime';
  const { attacks, rescue } = s.hidden;
  const before = s.checks;
  s.checks = [];
  for (const { seat, alive } of s.seats) {
    const king = alive ? kingOf(s, seat) : undefined;
    const safe = !king || king.cell === null || s.hidden.immuneUntil[seat]! > c.now;
    const by = safe ? [] : attackersOn(t, s, king.cell!, seat).map((p) => p.id);
    if (realtime) attacks[seat] = by.map((piece) => attacks[seat]!.find((x) => x.piece === piece) ?? { piece, since: c.now });
    if (!by.length) continue;
    const old = before.find((x) => x.seat === seat);
    let until: number | null = null;
    if (realtime) {
      const due = mateDue(s, seat);
      const wait = rescue[seat];
      until = wait?.due === due ? wait.until : due;
    }
    s.checks.push({ seat, by, until });
    if (by.some((id) => !old?.by.includes(id)) || until !== old!.until) c.ev.push({ e: 'check', seat, by: [...by], until });
  }
}

const mateDue = (s: GameState, seat: Seat): number => Math.min(...s.hidden.attacks[seat]!.map((x) => x.since)) + REALTIME.checkMs;

/**
 * Realtime: the seats that are mated now. A move made in time counts even if it lands a moment later:
 * then the mate waits for that landing, once, and nothing launched after the deadline can put it off again.
 */
export function timeUp(c: Ctx): Seat[] {
  const { s, now } = c;
  const mated: Seat[] = [];
  for (const x of s.checks) {
    if (x.until! > now) continue;
    const due = mateDue(s, x.seat);
    const landings = s.pieces.flatMap(({ owner, flight }) =>
      owner === x.seat && flight && flight.startAt < due && flight.arriveAt > now ? [flight.arriveAt] : []);
    if (!landings.length) {
      mated.push(x.seat);
      continue;
    }
    x.until = Math.max(...landings);
    s.hidden.rescue[x.seat] = { due, until: x.until };
    c.ev.push({ e: 'check', seat: x.seat, by: [...x.by], until: x.until });
  }
  return mated;
}

/** The king topples; of several attackers the one that moved last gets the points. `settle` does the rest. */
export function mate(c: Ctx, seat: Seat): void {
  const { s } = c;
  const king = kingOf(s, seat)!;
  const attackers = attackersOn(terrainOf(s), s, king.cell!, seat);
  if (!attackers.length) return;
  const when = (p: Piece) => s.hidden.moveOrder.indexOf(p.id);
  const by = attackers.reduce((x, y) => (when(y) > when(x) ? y : x)).owner;
  s.seats[by]!.score += worth(s, king);
  c.ev.push({ e: 'mate', seat, king: king.id, by });
  // Esir: the winner takes over the prisoners, the best first.
  if (s.racks?.[seat]?.length) {
    const both = [...s.racks[seat]!].sort((a, b) => POINTS[b.type] - POINTS[a.type]);
    s.racks[by]!.push(...both.slice(0, RACK - s.racks[by]!.length));
    s.racks[seat] = [];
  }
  if (s.config.mode !== 'taht') {
    c.fallen.push({ seat, by });
    return;
  }
  king.cell = null;
  comeBack(s, king, freeCellNear(s, king.home)!);
  s.hidden.immuneUntil[seat] = c.now + HILL.immuneMs;
  c.ev.push({ e: 'spawn', pieces: [king.id] });
}

/**
 * Deals with every king lost since the last call. Kings lost together count as eliminated together.
 * Returns true when the game is over.
 */
export function settle(c: Ctx): boolean {
  const { s, fallen } = c;
  if (isOver(s)) return true;
  // Barut: armies grind each other down there, so a king that is left alone is out.
  const alone = s.config.mode === 'barut'
    ? s.seats.filter((x) => x.alive && !fallen.some((f) => f.seat === x.seat) && !s.pieces.some((p) => p.owner === x.seat && p.type !== 'K')).map((x) => x.seat)
    : [];
  if (alone.length) {
    const last = c.ev.findLast((x) => x.e === 'capture' || x.e === 'collapse');
    const by = last?.e === 'capture' ? last.seat : null;
    fallen.push(...alone.map((seat) => ({ seat, by: by === seat ? null : by })));
  }
  if (fallen.length) {
    const order = ++s.hidden.eliminations;
    const out = new Set<number>();
    for (const { seat, by } of fallen) {
      const info = s.seats[seat]!;
      if (!info.alive) continue;
      out.add(seat);
      info.alive = false;
      info.eliminatedAt = order;
      info.ready = false;
      s.hidden.hands[seat] = [];
      if (s.racks?.[seat]) s.racks[seat] = [];
      s.hidden.planned[seat] = [];
      c.ev.push({ e: 'eliminate', seat, by, ...(alone.includes(seat) ? { why: 'alone' as const } : {}) });
    }
    fallen.length = 0;
    const stones = s.pieces.filter((p) => out.has(p.owner));
    // The king leaves the board, and a piece waiting to come back (Taht) never does.
    s.pieces = s.pieces.filter((p) => !out.has(p.owner) || (p.type !== 'K' && p.respawnAt === null));
    for (const p of stones) Object.assign(p, { owner: -1, shield: false, frozen: 0, readyAt: 0 });
    const shown = stones.filter((p) => p.type !== 'K' && p.respawnAt === null).map((p) => p.id);
    if (shown.length) c.ev.push({ e: 'petrify', pieces: shown });
  }
  const teams = new Set(s.seats.filter((x) => x.alive).map((x) => x.team));
  if (s.config.mode === 'caydanlik') {
    if (teams.size === 0) finishCoop(c, false);
  } else if (teams.size <= 1) finish(c, 'last');
  // Kings alone cannot mate each other.
  else if (s.config.mode !== 'taht' && !s.pieces.some((p) => p.owner >= 0 && p.type !== 'K') && !s.racks?.some((x) => x.length)) finish(c, 'points');
  return isOver(s);
}

function close(c: Ctx, result: GameResult): void {
  const { s } = c;
  s.result = result;
  s.phase = 'over';
  s.turn = null;
  s.deadline = null;
  s.checks = [];
  s.hidden.planned = s.seats.map(() => []);
  c.ev.push({ e: 'end', result });
}

/** Ends a versus game: survivors first, then who lasted longer, then points. Ties share the place. */
export function finish(c: Ctx, reason: 'last' | 'points'): void {
  const { seats } = c.s;
  c.s.dice = null;
  const teams = [...new Set(seats.map((x) => x.team))].map((team) => {
    const members = seats.filter((x) => x.team === team);
    return {
      team,
      lasted: members.some((x) => x.alive) ? Infinity : Math.max(...members.map((x) => x.eliminatedAt!)),
      score: members.reduce((sum, x) => sum + x.score, 0),
    };
  });
  const placeOf = (team: number) => {
    const me = teams.find((x) => x.team === team)!;
    return 1 + teams.filter((x) => x.lasted > me.lasted || (x.lasted === me.lasted && x.score > me.score)).length;
  };
  const placements = seats
    .map(({ seat, team, score }) => ({ seat, place: placeOf(team), score }))
    .sort((a, b) => a.place - b.place || b.score - a.score || a.seat - b.seat);
  const humans = placements.filter((x) => isHuman(c.s, x.seat));
  const worst = Math.max(0, ...humans.map((x) => x.place));
  close(c, {
    placements,
    winners: placements.filter((x) => x.place === 1).map((x) => x.seat),
    tea: humans.length >= 2 && worst > 1 ? humans.filter((x) => x.place === worst).map((x) => x.seat) : [],
    coop: null,
    reason,
  });
}

export function finishCoop(c: Ctx, won: boolean): void {
  const { seats, wave } = c.s;
  const placements = seats
    .map(({ seat, score }) => ({ seat, place: 1, score }))
    .sort((a, b) => b.score - a.score || a.seat - b.seat);
  close(c, {
    placements,
    winners: won ? seats.map((x) => x.seat) : [],
    tea: won ? [] : seats.filter((x) => isHuman(c.s, x.seat)).map((x) => x.seat),
    coop: { won, wave },
    reason: 'coop',
  });
}

/** Whether only bots are still in it: no human is alive, or in a team game on a living team. Works on a view too. */
export function humansOut(v: GameView): boolean {
  const living = new Set(v.seats.filter((x) => x.alive).map((x) => x.team));
  const coop = v.config.mode === 'caydanlik';
  return !v.seats.some((x) => x.playerId !== null && !x.bot && (coop ? x.alive : living.has(x.team)));
}

export function isHuman(s: GameState, seat: Seat): boolean {
  return s.seats[seat]!.playerId !== null && !s.seats[seat]!.bot;
}

/** `clock` counts rounds, or ms in realtime. */
const later = (s: GameState, x: number): number => (tempoOf(s) === 'realtime' ? s.startedAt + x : x);

/** From when at the earliest, and from when in any case, the rim breaks up in the end game. */
function lateGame(s: GameState): { from: number; cap: number } {
  const { turn, tile, secret, realtime } = SUDDEN_DEATH;
  const tempo = tempoOf(s);
  if (tempo === 'realtime') return { from: later(s, realtime.from), cap: later(s, realtime.cap) };
  if (tempo === 'secret') return secret;
  const { from, cap } = s.config.mode === 'istaka' ? tile : turn;
  return { from: from[s.seats.length]!, cap: cap[s.seats.length]! };
}

/** Only two sides are left of more, or few men. */
function isLate(s: GameState): boolean {
  const sides = (all: boolean) => new Set(s.seats.filter((x) => all || x.alive).map((x) => x.team)).size;
  const men = s.pieces.filter((p) => p.owner >= 0).length;
  return (sides(true) > 2 && sides(false) <= 2) || men < SUDDEN_DEATH.pieces * 16 * s.seats.length;
}

/** Decides when the rim begins to break up, and tells everyone shortly before. */
export function watchRim(c: Ctx, clock: number): void {
  const { s } = c;
  if (!s.rim || s.rim.state === 'breaking' || isOver(s)) return;
  const lead = tempoOf(s) === 'realtime' ? SUDDEN_DEATH.warnMs : 1;
  if (s.rim.state === 'late') {
    const { from, cap } = lateGame(s);
    if (isLate(s)) s.rim = { state: 'set', at: Math.max(from, clock + lead) };
    else if (clock >= cap - lead) s.rim = { state: 'set', at: Math.max(cap, clock + lead) };
    else return;
  }
  if (!s.hidden.warned && clock >= s.rim.at! - lead) {
    s.hidden.warned = true;
    c.ev.push({ e: 'breaking', at: s.rim.at! });
  }
}

/** When `watchRim` has something to do in realtime, unless something else happens first. */
export function rimWake(s: GameState): number | null {
  if (!s.rim || s.rim.state === 'breaking') return null;
  if (s.rim.state === 'late') return lateGame(s).cap - SUDDEN_DEATH.warnMs;
  return s.hidden.warned ? s.rim.at : s.rim.at! - SUDDEN_DEATH.warnMs;
}

/**
 * Cracks and drops rings that are due, in Çöküş and in sudden death. `clock` is the round, or ms in
 * realtime. Ends the game on points once only the safe rings have been left long enough.
 */
export function collapse(c: Ctx, clock: number): void {
  const { s } = c;
  const { hidden } = s;
  const realtime = tempoOf(s) === 'realtime';
  const { mode } = s.config;
  const normal = mode === 'cokus' ? COLLAPSE.crackRounds[s.seats.length]! : mode === 'istaka' ? SUDDEN_DEATH.tile.fall[s.seats.length]! : SUDDEN_DEATH.crackRounds;
  const step = realtime ? SUDDEN_DEATH.crackMs : normal;
  watchRim(c, clock);
  if (s.rim?.state === 'set' && clock >= s.rim.at!) {
    hidden.crackAt = s.rim.at;
    s.rim = { state: 'breaking', at: null };
  }

  if (s.crackFallsAt !== null && clock >= s.crackFallsAt) {
    const cells = s.cracked;
    const gone = new Set(cells);
    const pieces = s.pieces.filter((p) => p.cell !== null && gone.has(p.cell));
    s.holes.push(...cells);
    s.bombs = s.bombs.filter((b) => !gone.has(b.cell));
    s.cracked = [];
    hidden.outerRing--;
    c.ev.push({ e: 'collapse', cells, pieces: pieces.map((p) => p.id) });
    for (const p of pieces) lose(c, p, null);
    if (hidden.outerRing > COLLAPSE.safeRing) hidden.crackAt = s.crackFallsAt;
    else {
      hidden.finalAt = s.crackFallsAt + (realtime ? SUDDEN_DEATH.endMs : SUDDEN_DEATH.endRounds);
      if (realtime) s.endsAt = hidden.finalAt;
    }
    s.crackFallsAt = null;
    if (settle(c)) return;
  }
  if (hidden.crackAt !== null && clock >= hidden.crackAt) {
    const first = hidden.outerRing === outerRing(s.board);
    s.crackFallsAt =
      s.config.mode === 'cokus' && first ? COLLAPSE.firstFallRound : hidden.crackAt + step;
    hidden.crackAt = null;
    const holes = new Set(s.holes);
    s.cracked = s.board.cells.filter((x) => x.ring === hidden.outerRing && !holes.has(x.id)).map((x) => x.id);
    c.ev.push({ e: 'crack', cells: [...s.cracked] });
  }
  if (hidden.finalAt !== null && clock >= hidden.finalAt) finish(c, 'points');
}
