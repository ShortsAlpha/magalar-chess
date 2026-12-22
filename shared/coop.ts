import { outerRing } from './board';
import { movesOn, terrainOf } from './moves';
import { pick, random } from './rng';
import { aliveSeats, comeBack, finishCoop, freeCellNear, movePiece, removePiece, type Ctx } from './rules';
import { canMove, countMiss } from './turn';
import { COOP, POINTS, POT_DAMAGE } from './tuning';
import type { Action, CellId, GameState, Piece, PieceType, Seat } from './types';

const HORDE = -2;
export const horde = (s: GameState): Piece[] => s.pieces.filter((p) => p.owner === HORDE);

export function coopAction(c: Ctx, seat: Seat, action: Action): string | null {
  const { s } = c;
  const info = s.seats[seat]!;
  if (info.ready) return 'Bu tur işin bitti, sıra düşmanda.';

  if (action.type === 'move') {
    const p = s.pieces.find((x) => x.id === action.piece);
    if (!p || p.owner !== seat) return 'Bu taş senin değil.';
    if (!movesOn(terrainOf(s), s, p, c.now).includes(action.to)) return 'Bu taş oraya gidemez.';
    movePiece(c, p, action.to);
    if (--s.hidden.seatMoves[seat]! === 0) info.ready = true;
  } else if (action.type === 'ready') {
    info.ready = true;
  } else return 'Bu modda böyle bir hamle yok.';

  s.hidden.missed[seat] = 0;
  hordeIfReady(c);
  return null;
}

/** Runs the horde as soon as everyone is done, or straight away when nothing is left to fight. */
export function hordeIfReady(c: Ctx): void {
  const { s } = c;
  if (horde(s).length === 0 || aliveSeats(s).every((x) => s.seats[x]!.ready)) hordePhase(c);
}

export function playersTimeout(c: Ctx): void {
  const { s } = c;
  for (const seat of aliveSeats(s)) {
    if (!s.seats[seat]!.ready && s.hidden.seatMoves[seat] === COOP.movesPerSeat) countMiss(c, seat);
  }
  hordePhase(c);
}

function hordePhase(c: Ctx): void {
  const { s, ev } = c;
  const steps = (cell: CellId) => s.board.cells[cell]!.ring;
  const before = ev.length;
  ev.push({ e: 'phase', phase: 'horde', deadline: null });

  const marching = horde(s).sort((a, b) => steps(a.cell!) - steps(b.cell!) || a.id - b.id);
  for (const p of marching) {
    if (steps(p.cell!) === 1) {
      s.potHp = Math.max(0, s.potHp - POT_DAMAGE[p.type]);
      removePiece(s, p.id);
      ev.push({ e: 'pot', hp: s.potHp, by: p.id });
      if (s.potHp === 0) return finishCoop(c, false);
      continue;
    }
    const to = hordeMove(c, p);
    if (to !== null) movePiece(c, p, to);
  }

  const { hidden } = s;
  hidden.waveRounds++;
  if (hidden.queue.length && (horde(s).length === 0 || hidden.waveRounds % COOP.groupEveryRounds === 0)) {
    ev.push({ e: 'spawn', pieces: spawnGroup(s) });
  } else if (!hidden.queue.length && (horde(s).length === 0 || hidden.waveRounds >= COOP.maxWaveRounds)) {
    if (s.wave === s.waves) return finishCoop(c, true);
    returnPieces(c);
    s.wave++;
    ev.push({ e: 'wave', n: s.wave });
    ev.push({ e: 'spawn', pieces: startWave(s) });
  }
  s.round++;
  ev.push({ e: 'round', n: s.round });
  startPlayers(c, Math.min(COOP.hordeMaxMs, (ev.length - before) * COOP.hordeEventMs));
}

function startPlayers(c: Ctx, extraMs: number): void {
  const { s } = c;
  s.phase = 'players';
  s.hidden.seatMoves = s.seats.map(() => COOP.movesPerSeat);
  const stuck = aliveSeats(s).filter((x) => !canMove(s, x, c.now));
  const allStuck = stuck.length === aliveSeats(s).length;
  for (const x of s.seats) x.ready = !allStuck && stuck.includes(x.seat);
  s.deadline = c.now + extraMs + (allStuck ? 2_000 : COOP.playerMs);
  c.ev.push({ e: 'phase', phase: 'players', deadline: s.deadline });
}

/** Closest to the pot first, then captures; pawns only ever step towards the pot. */
function hordeMove(c: Ctx, p: Piece): CellId | null {
  const { s } = c;
  const t = terrainOf(s);
  const steps = (cell: CellId) => s.board.cells[cell]!.ring;
  const here = steps(p.cell!);
  let best: CellId | null = null;
  let bestScore = -Infinity;
  for (const to of movesOn(t, s, p, c.now)) {
    const there = steps(to);
    const target = t.at[to];
    if (there >= here && (p.type === 'P' || !target)) continue;
    const score = -2 * there + (target ? 1 + POINTS[target.type] / 20 : 0) + random(s.hidden) * 0.1;
    if (score > bestScore) {
      best = to;
      bestScore = score;
    }
  }
  return best;
}

function returnPieces(c: Ctx): void {
  const { s } = c;
  const back: number[] = [];
  for (const seat of aliveSeats(s)) {
    const mine = s.hidden.lost.filter((p) => p.owner === seat).sort((a, b) => POINTS[b.type] - POINTS[a.type]);
    for (const p of mine.slice(0, COOP.returned)) {
      const cell = freeCellNear(s, p.home);
      if (cell === null) continue;
      s.hidden.lost = s.hidden.lost.filter((x) => x.id !== p.id);
      comeBack(s, p, cell);
      s.pieces.push(p);
      back.push(p.id);
    }
  }
  if (back.length) c.ev.push({ e: 'spawn', pieces: back });
}

/** Later waves bring heavier pieces. */
const WAVE_MIX: PieceType[][] = [
  ['P'],
  ['P', 'P', 'P', 'N'],
  ['P', 'P', 'N', 'B'],
  ['P', 'P', 'N', 'B'],
  ['P', 'P', 'N', 'B', 'R'],
  ['P', 'N', 'B', 'R'],
  ['P', 'P', 'N', 'B', 'R', 'R'],
  ['P', 'N', 'B', 'R', 'Q'],
];

/** Draws up the current wave, puts its first group on the rim and returns the new piece ids. */
export function startWave(s: GameState): number[] {
  const { hidden, wave } = s;
  const { base, perWave, bySeats } = COOP.horde;
  const count = Math.round((base + perWave * wave) * bySeats[s.seats.length]!);
  const mix = WAVE_MIX[Math.min(wave, WAVE_MIX.length) - 1]!;
  const types: { type: PieceType; hp: number }[] = Array.from({ length: count }, () => ({ type: pick(hidden, mix), hp: 1 }));
  if (COOP.bossWaves.includes(wave)) types.unshift({ type: 'Q', hp: COOP.bossHp });

  hidden.waveRounds = 0;
  const size = Math.ceil(types.length / COOP.groups);
  hidden.queue = [];
  for (let i = 0; i < types.length; i += size) hidden.queue.push(types.slice(i, i + size));
  return spawnGroup(s);
}

function spawnGroup(s: GameState): number[] {
  const { hidden, board } = s;
  const t = terrainOf(s);
  const rim = board.cells.filter((x) => x.ring === outerRing(board) && !t.at[x.id]);
  const ids: number[] = [];
  for (const { type, hp } of hidden.queue.shift() ?? []) {
    // On hex bishops stay on one shade, and no cell next to the pot has the pot's own shade 0.
    const free = rim.filter((x) => type !== 'B' || board.kind !== 'hex' || x.shade !== 0);
    if (!free.length) continue;
    const cell = pick(hidden, free);
    rim.splice(rim.indexOf(cell), 1);
    ids.push(hidden.nextId);
    s.pieces.push({
      id: hidden.nextId++, type, owner: HORDE, cell: cell.id, home: cell.id, moved: true, forward: 0,
      hp, shield: false, frozen: 0, readyAt: 0, flight: null, respawnAt: null,
    });
  }
  return ids;
}
