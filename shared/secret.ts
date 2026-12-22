import { botAction } from './bot';
import { castlingAt, hasMove, kingOf, kingSafe, movesOn, refusal, targetsOf, terrainOf } from './moves';
import {
  aliveSeats, capture, collapse, freeCellNear, isHuman, lose, mate, noteMove, promote, refreshChecks, settle, type Ctx,
} from './rules';
import { canMove, countMiss } from './turn';
import { SECRET } from './tuning';
import type { Action, CellId, GameState, Piece, Plan, Seat } from './types';

/** Whether the king is out of check on the current board once these plans are carried out. */
function plansHold(s: GameState, seat: Seat, plans: Plan[]): boolean {
  const steps = plans.flatMap((x) => (x.rook ? [x, x.rook] : [x]));
  const pieces = s.pieces
    .filter((p) => !steps.some((x) => x.to === p.cell))
    .map((p) => ({ ...p, cell: steps.find((x) => x.piece === p.id)?.to ?? p.cell }));
  const after = { ...s, pieces };
  return kingSafe(terrainOf(after), after, seat);
}

/** A move that is legal now as a plan; for a castling the rook goes along. */
function planFor(s: GameState, piece: number, to: CellId, now: number): Plan {
  const x = castlingAt(s, piece, to, now);
  return x ? { piece, to, rook: { piece: x.rook, to: x.rookTo } } : { piece, to };
}

export function secretAction(c: Ctx, seat: Seat, action: Action): string | null {
  const { s } = c;
  const plans = s.hidden.planned[seat]!;
  const info = s.seats[seat]!;

  if (action.type === 'move') {
    const p = s.pieces.find((x) => x.id === action.piece);
    if (!p || p.owner !== seat) return 'Bu taş senin değil.';
    const others = plans.filter((x) => x.piece !== p.id);
    if (others.some((x) => x.rook?.piece === p.id)) return 'Bu kale rokta. Önce roku geri al.';
    if (targetsOf(others).includes(action.to)) return 'İki taşın aynı kareye inemez.';
    if (!movesOn(terrainOf(s), s, p, c.now).includes(action.to)) return refusal(s, p, action.to, c.now);
    if (others.length >= SECRET.movesPerRound) return `En çok ${SECRET.movesPerRound} hamle seçebilirsin.`;
    s.hidden.planned[seat] = [...others, planFor(s, p.id, action.to, c.now)];
    info.ready = false;
  } else if (action.type === 'unplan') {
    if (!plans.some((x) => x.piece === action.piece)) return 'Bu taş için hamle seçmedin.';
    const rest = plans.filter((x) => x.piece !== action.piece);
    // The other plan may have been legal only because of this one.
    s.hidden.planned[seat] = plansHold(s, seat, rest) ? rest : [];
    info.ready = false;
  } else if (action.type === 'ready') {
    info.ready = true;
  } else return 'Bu modda böyle bir hamle yok.';

  s.hidden.missed[seat] = 0;
  revealIfReady(c);
  return null;
}

/** Once every human is ready it goes on; bots that are not finished choose at once, so nobody waits for them. */
export function revealIfReady(c: Ctx): void {
  const { s } = c;
  const alive = aliveSeats(s);
  const humans = alive.filter((x) => isHuman(s, x) && !s.seats[x]!.auto);
  if (!(humans.length ? humans : alive).every((x) => s.seats[x]!.ready)) return;
  for (const seat of alive) while (!s.seats[seat]!.ready) {
    const action = botAction(s, seat, c.now)?.action;
    if (action?.type !== 'move') break;
    s.hidden.planned[seat]!.push(planFor(s, action.piece, action.to, c.now));
  }
  reveal(c);
}

export function planTimeout(c: Ctx): void {
  for (const seat of aliveSeats(c.s)) {
    if (!c.s.seats[seat]!.ready && c.s.hidden.planned[seat]!.length === 0) countMiss(c, seat);
  }
  reveal(c);
}

/** Everything lifts off and lands together, so who captures whom does not depend on any order. */
function reveal(c: Ctx): void {
  const { s, ev } = c;
  refreshChecks(c);
  // In check and nothing planned: the engine plans the escape.
  for (const { seat } of s.checks) {
    if (s.hidden.planned[seat]!.length) continue;
    s.seats[seat]!.ready = false;
    const idea = botAction(s, seat, c.now);
    if (idea?.action.type === 'move') s.hidden.planned[seat] = [{ piece: idea.action.piece, to: idea.action.to }];
  }
  const flights = aliveSeats(s).flatMap((seat) =>
    s.hidden.planned[seat]!.flatMap(({ rook, ...king }) => {
      const flight = ({ piece, to }: Plan, castle?: 'king' | 'rook') => {
        const p = s.pieces.find((x) => x.id === piece)!;
        return { seat, p, from: p.cell!, to, castle };
      };
      return rook ? [flight(king, 'king'), flight(rook, 'rook')] : [flight(king)];
    }),
  );
  s.hidden.planned = s.seats.map(() => []);
  ev.push({ e: 'reveal', plans: flights.map(({ seat, p, from, to, castle }) => ({ seat, piece: p.id, from, to, ...(castle ? { castle } : {}) })) });

  for (const f of flights) f.p.cell = null;
  const landings = new Map<CellId, Piece[]>();
  for (const f of flights) landings.set(f.to, [...(landings.get(f.to) ?? []), f.p]);

  for (const [cell, pieces] of landings) {
    if (pieces.length < 2) continue;
    const kings = pieces.filter((p) => p.type === 'K');
    const broken = pieces.filter((p) => p.type !== 'K');
    ev.push({ e: 'clash', cell, pieces: broken.map((p) => p.id) });
    for (const p of broken) lose(c, p, null);
    // One king keeps the cell and lands like any other piece; two both go back.
    landings.set(cell, kings.length === 1 ? kings : []);
  }
  const landed = new Map<Piece, Piece | undefined>();
  for (const [cell, [p, ...more]] of landings) {
    if (!p || more.length) continue;
    const stayed = s.pieces.find((x) => x.cell === cell);
    if (stayed) capture(c, stayed, p);
    p.cell = cell;
    p.moved = true;
    landed.set(p, stayed);
  }
  for (const { p, from, to, castle } of flights) {
    if (landed.has(p)) noteMove(s, p, from, landed.get(p), castle);
    else if (p.type === 'K') {
      p.cell = freeCellNear(s, from)!;
      ev.push({ e: 'bounce', piece: p.id, at: to, back: p.cell });
    }
  }
  for (const p of landed.keys()) promote(c, p);
  if (settle(c)) return;

  s.round++;
  ev.push({ e: 'round', n: s.round });
  collapse(c, s.round);
  if (s.phase === 'over') return;
  refreshChecks(c);
  // Judged together on one board, before anyone turns to stone.
  const t = terrainOf(s);
  for (const { seat } of s.checks.filter((x) => !hasMove(t, s, x.seat, c.now))) if (kingOf(s, seat)) mate(c, seat);
  if (settle(c)) return;
  s.deadline = c.now + SECRET.revealMs + SECRET.planMs;
  const stuck = aliveSeats(s).filter((x) => !canMove(s, x, c.now));
  const allStuck = stuck.length === aliveSeats(s).length;
  for (const x of s.seats) x.ready = !allStuck && stuck.includes(x.seat);
  ev.push({ e: 'phase', phase: 'plan', deadline: s.deadline });
}
