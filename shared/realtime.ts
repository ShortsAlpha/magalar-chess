import { castlingAt, movesOn, refusal, terrainOf } from './moves';
import {
  capture, collapse, comeBack, finish, freeCellNear, lose, mate, noteMove, promote, refreshChecks, removePiece, rimWake, settle, timeUp,
  type Ctx,
} from './rules';
import { HILL, REALTIME } from './tuning';
import type { Action, GameState, Piece, Seat } from './types';

type Flying = Piece & { flight: NonNullable<Piece['flight']> };

export function realtimeAction(c: Ctx, seat: Seat, action: Action): string | null {
  const { s } = c;
  if (action.type !== 'move') return 'Bu modda böyle bir hamle yok.';
  const p = s.pieces.find((x) => x.id === action.piece);
  if (!p || p.owner !== seat) return 'Bu taş senin değil.';
  if (p.flight) return 'Bu taş zaten havada.';
  if (p.respawnAt !== null) return 'Bu taş daha dönmedi.';
  const escaping = p.type === 'K' && s.checks.some((x) => x.seat === seat);
  if (p.readyAt > c.now && !escaping) return 'Bu taş daha soğumadı.';
  if (c.now - s.hidden.lastLaunch[seat]! < REALTIME.launchGapMs) return 'Çok hızlısın, bir nefes al.';
  if (!movesOn(terrainOf(s), s, p, c.now).includes(action.to)) return refusal(s, p, action.to, c.now);

  const from = p.cell!;
  const castling = castlingAt(s, p.id, action.to, c.now);
  const times = { startAt: c.now, arriveAt: c.now + REALTIME.flightMs };
  p.cell = null;
  p.flight = { from, to: action.to, ...times, ...(castling ? { castle: 'king' as const } : {}) };
  p.moved = true;
  if (castling) {
    const rook = s.pieces.find((x) => x.id === castling.rook)!;
    Object.assign(rook, { cell: null, moved: true, flight: { from: castling.rookFrom, to: castling.rookTo, ...times, castle: 'rook' } });
  }
  s.hidden.lastLaunch[seat] = c.now;
  s.hidden.missed[seat] = 0;
  c.ev.push(castling ? { e: 'castle', seat, from, ...castling, ...times } : { e: 'launch', piece: p.id, from, to: action.to, ...times });
  refreshChecks(c);
  return null;
}

export function realtimeWake(s: GameState): number {
  const times = [rimWake(s), s.hidden.hillAt, s.hidden.crackAt, s.crackFallsAt, s.hidden.finalAt, s.endsAt];
  for (const p of s.pieces) times.push(p.flight?.arriveAt ?? null, p.respawnAt);
  for (const x of s.checks) times.push(x.until);
  for (const at of s.hidden.immuneUntil) if (at) times.push(at);
  return Math.min(...times.filter((x) => x !== null));
}

/** Handles everything due at `c.now`, which is exactly the time `realtimeWake` gave. */
export function realtimeStep(c: Ctx): void {
  const { s, now } = c;
  const due = s.pieces
    .filter((p): p is Flying => p.flight !== null && p.flight.arriveAt <= now)
    .sort((a, b) => a.flight.arriveAt - b.flight.arriveAt || a.id - b.id);
  for (const p of due) {
    land(c, p);
    if (settle(c)) return;
  }

  const back: number[] = [];
  for (const p of s.pieces.filter((x) => x.respawnAt !== null && x.respawnAt <= now)) {
    const cell = freeCellNear(s, p.home);
    if (cell === null) p.respawnAt = now + 1_000;
    else {
      comeBack(s, p, cell);
      back.push(p.id);
    }
  }
  if (back.length) c.ev.push({ e: 'spawn', pieces: back });

  if (s.hidden.hillAt !== null && s.hidden.hillAt <= now) {
    scoreHill(c);
    if (s.phase === 'over') return;
  }
  collapse(c, now);
  if (s.phase !== 'over' && s.endsAt !== null && s.endsAt <= now) finish(c, 'points');
  s.hidden.immuneUntil = s.hidden.immuneUntil.map((at) => (at <= now ? 0 : at));
  refreshChecks(c);
  const mated = timeUp(c);
  if (!mated.length) return;
  for (const seat of mated) mate(c, seat);
  if (!settle(c)) refreshChecks(c);
}

function land(c: Ctx, p: Flying): void {
  const { s } = c;
  const { from, to, arriveAt, castle } = p.flight;
  (p as Piece).flight = null;
  c.ev.push({ e: 'land', piece: p.id, cell: to });
  const there = s.pieces.find((x) => x.cell === to);

  if (s.holes.includes(to)) {
    c.ev.push({ e: 'collapse', cells: [to], pieces: [p.id] });
    lose(c, p, null);
    return;
  }
  if (p.owner === -1) {
    // Its owner was eliminated while it was in the air: it drops as stone, or breaks on what is there.
    if (there) {
      c.ev.push({ e: 'capture', piece: p.id, by: null, seat: null, cell: to, points: 0 });
      removePiece(s, p.id);
    } else p.cell = to;
    return;
  }
  p.readyAt = arriveAt + REALTIME.cooldownMs;
  if (there?.type === 'K') {
    // The king stepped in while this piece was in the air.
    p.cell = freeCellNear(s, from);
    if (p.cell === null) lose(c, p, null);
    else c.ev.push({ e: 'bounce', piece: p.id, at: to, back: p.cell });
    return;
  }
  if (there) capture(c, there, p);
  p.cell = to;
  noteMove(s, p, from, there, castle);
  promote(c, p);
}

function scoreHill(c: Ctx): void {
  const { s } = c;
  s.hidden.hillAt! += HILL.pointMs;
  const hill = new Set(s.hill);
  const perSeat = s.seats.map(() => 0);
  const perTeam = new Map<number, number>();
  for (const p of s.pieces) {
    if (p.owner < 0 || p.cell === null || !hill.has(p.cell)) continue;
    perSeat[p.owner]!++;
    const { team } = s.seats[p.owner]!;
    perTeam.set(team, (perTeam.get(team) ?? 0) + 1);
  }
  const most = Math.max(0, ...perTeam.values());
  const leaders = [...perTeam].filter(([, n]) => n === most);
  if (most === 0 || leaders.length > 1) {
    if (s.hidden.hillSeat !== null) c.ev.push({ e: 'hill', seat: null, points: 0 });
    s.hidden.hillSeat = null;
    return;
  }
  const team = leaders[0]![0];
  const members = s.seats.filter((x) => x.team === team);
  // The point goes to the teammate with the most pieces up there.
  const holder = members.reduce((a, b) => (perSeat[b.seat]! > perSeat[a.seat]! ? b : a));
  holder.score++;
  s.hidden.hillSeat = holder.seat;
  c.ev.push({ e: 'hill', seat: holder.seat, points: 1 });
  if (members.reduce((sum, x) => sum + x.score, 0) >= HILL.target) finish(c, 'points');
}
