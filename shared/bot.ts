import { distance } from './board';
import { castOf, type CastStyle } from './cast';
import { attackersOn, blownUp, castlesOn, dropsOn, hasMove, heldTypes, movesOn, sameSide, strikes, terrainOf, type Terrain } from './moves';
import { random } from './rng';
import { isOver, tempoOf } from './rules';
import { tileError, tilePickCount, tileRescue, tileTargets } from './tiles';
import { BOT_MS, POT_DAMAGE, SECRET } from './tuning';
import type { Action, CellId, GameState, HandTile, Piece, PieceType, Seat } from './types';

const VALUE: Record<PieceType, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 60 };
const MATE = 100;

/** `loud`: it takes something or gives check. */
interface Scored { p: Piece; to: CellId; score: number; loud: boolean }

/** Everything a bot looks at, worked out once per decision. */
interface Mind {
  s: GameState;
  /** The same position without anyone's secret plans, for looking at what the others can do. */
  open: GameState;
  seat: Seat;
  now: number;
  t: Terrain;
  own: Piece[];
  enemies: Piece[];
  /** Value of the cheapest enemy that could capture on a cell; Infinity when none can. */
  threat: number[];
  /** How many of our side's pieces could recapture on a cell. */
  support: number[];
  king: Piece | undefined;
  enemyKings: Piece[];
  /** The enemy king with the fewest pieces around it, how many cells it can go to, and how keen we are on it (0..1). */
  prey: Piece | undefined;
  preyExits: number;
  hunt: number;
  cracked: Set<CellId>;
  /** Çaydanlık: what a human has just aimed at; not ours to take. */
  reserved: Set<CellId>;
  /** The rim falls or soon will: time to move in. */
  falling: boolean;
  /** 0..1: how close the cracked ring is to falling. */
  urgency: number;
  rng: { rng: number };
  /** How this one likes to play, see cast.ts. It bends the weights, it does not make anybody stronger. */
  style: CastStyle;
  /** Who took something from us last. */
  foe: Seat | null;
}

const PLAIN: CastStyle = { attack: 1, caution: 1, greed: 1, revenge: 0 };

function think(s: GameState, seat: Seat, now: number): Mind {
  const open: GameState = s.phase === 'plan' ? { ...s, phase: 'play' } : s;
  const t = terrainOf(s);
  const onBoard = s.pieces.filter((p) => p.cell !== null && p.owner !== -1);
  const own = onBoard.filter((p) => p.owner === seat);
  const enemies = onBoard.filter((p) => !sameSide(s, p.owner, seat));
  const threat = new Array<number>(t.at.length).fill(Infinity);
  const support = new Array<number>(t.at.length).fill(0);
  for (const p of onBoard) {
    if (p.frozen > 0) continue;
    const friend = sameSide(s, p.owner, seat);
    for (const c of strikes(t, p)) {
      if (friend) support[c]!++;
      else threat[c] = Math.min(threat[c]!, VALUE[p.type]);
    }
  }
  for (const b of s.bombs) {
    for (const { id } of s.board.cells) if (distance(s.board, b.cell, id) <= 1) threat[id] = 0;
  }
  const king = own.find((p) => p.type === 'K');
  const enemyKings = enemies.filter((p) => p.type === 'K');
  const guard = (k: Piece) => enemies.reduce((sum, p) => sum + (p.owner === k.owner && p !== k ? VALUE[p.type] : 0), 0);
  const [prey] = [...enemyKings].sort((a, b) => guard(a) - guard(b) || a.id - b.id);
  const strength = own.reduce((sum, p) => sum + (p === king ? 0 : VALUE[p.type]), 0);
  const left = s.crackFallsAt === null ? Infinity : s.crackFallsAt - (tempoOf(s) === 'realtime' ? now : s.round);
  const soon = tempoOf(s) === 'realtime' ? left / 4_000 : left;
  return {
    s, open, seat, now, t, own, enemies, threat, support,
    king, enemyKings, prey,
    preyExits: prey ? movesOn(t, open, prey, Infinity).length : 0,
    hunt: prey ? Math.max(0, Math.min(1, (strength - guard(prey)) / (4 + guard(prey)))) : 0,
    cracked: new Set(s.cracked),
    reserved: tempoOf(s) === 'coop' ? aimedAt(s, t) : new Set(),
    falling: s.config.mode === 'cokus' || s.rim?.state === 'breaking' ||
      (s.rim?.state === 'set' && s.rim.at! - (tempoOf(s) === 'realtime' ? now : s.round) <= (tempoOf(s) === 'realtime' ? 30_000 : 6)),
    urgency: soon === Infinity ? 0 : Math.min(1, 1 / Math.max(1, soon)),
    rng: { rng: (s.hidden.rng ^ Math.imul(now | 0, 31) ^ (s.round << 12) ^ (seat << 4) ^ s.pieces.length) | 0 },
    style: s.seats[seat]!.cast ? castOf(s.seats[seat]!.cast!).style : PLAIN,
    foe: s.recent.findLast((r) => r.took?.owner === seat)?.seat ?? null,
  };
}

/** The horde pieces attacked by whatever a human has moved this round. Next to the pot it is now or never, unless that human can still act. */
function aimedAt(s: GameState, t: Terrain): Set<CellId> {
  const out = new Set<CellId>();
  for (const { seat, piece, round } of s.recent) {
    const info = s.seats[seat]!;
    const p = s.pieces.find((x) => x.id === piece);
    if (round !== s.round || info.bot || info.auto || !p || p.cell === null) continue;
    for (const c of strikes(t, p)) if (t.at[c]?.owner === -2 && (!info.ready || s.board.cells[c]!.ring > 1)) out.add(c);
  }
  return out;
}

function valueOf(m: Mind, p: Piece): number {
  if (m.s.config.mode === 'taht') return p.type === 'K' ? 5 : 1 + VALUE[p.type] * 0.3;
  if (m.s.config.mode === 'caydanlik') return VALUE[p.type] * 0.6;
  return VALUE[p.type];
}

function prize(m: Mind, p: Piece): number {
  if (p.owner === -1) return 0.1;
  if (p.owner === -2) {
    const steps = m.s.board.cells[p.cell!]!.ring;
    return POT_DAMAGE[p.type] * 2 + (steps === 1 ? 12 : steps === 2 ? 5 : 2);
  }
  return valueOf(m, p) * m.style.greed + (m.s.hill.includes(p.cell!) ? 2 : 0) + (p.owner === m.foe ? m.style.revenge : 0);
}

/** What we expect to lose by having `p` stand on `cell` until our next move. */
function risk(m: Mind, p: Piece, cell: CellId, supporters: number): number {
  const threat = m.threat[cell]!;
  const barut = m.s.config.mode === 'barut';
  // The last piece beside the king is worth the whole game there.
  const value = barut && m.own.length === 2 && p.type !== 'K' ? 15 : valueOf(m, p);
  // Whoever takes it goes up with it, guarded or not; only a king does not.
  const paid = supporters > 0 || (barut && threat < VALUE.K);
  let loss = 0;
  // The rules keep the king out of danger, only the board can still fall away under it.
  if (threat < Infinity && p.type !== 'K') loss = (paid ? Math.max(0, value - threat * 0.8) * 0.7 : value * 0.8) * m.style.caution;
  if (m.cracked.has(cell)) loss = Math.max(loss, value * m.urgency);
  return loss;
}

/** How much we like a piece on a cell, apart from captures and danger. */
function comfort(m: Mind, p: Piece, cell: CellId): number {
  const { s } = m;
  const ring = s.board.cells[cell]!.ring;
  if (s.config.mode === 'caydanlik') return -0.5 * Math.abs(ring - 2);
  if (s.config.mode === 'taht') return (s.hill.includes(cell) ? 3 : 0) - 0.35 * ring;
  const falling = m.falling;
  const pull = p.type === 'K' ? (falling ? 0.5 : 0.1 * m.hunt) : falling ? 0.25 : 0.06;
  let out = -pull * ring;
  if (p.type !== 'P' && m.prey) {
    out -= (p.type === 'K' ? 0.3 * m.hunt : 0.05 + 0.15 * m.hunt) * distance(s.board, cell, m.prey.cell!);
  }
  return out;
}

/** Whether the king, standing on a ring that is about to go, can step to a safe cell further in. */
function hasExit(m: Mind, king: Piece): boolean {
  const { board, movedThisTurn } = m.s;
  const ring = board.cells[king.cell!]!.ring;
  return movedThisTurn.length > 0 || movesOn(m.t, m.s, king, m.now)
    .some((c) => board.cells[c]!.ring < ring && !m.cracked.has(c) && m.threat[c] === Infinity);
}

/** What a move does to the enemy kings, looked at with the move already made on the board. */
function pressure(m: Mind, p: Piece): { score: number; check: boolean } {
  const { s, t, seat } = m;
  const tempo = tempoOf(s);
  let out = 0;
  let checks = false;
  for (const k of m.enemyKings) {
    const check = attackersOn(t, s, k.cell!, k.owner).some((x) => sameSide(s, x.owner, seat));
    checks ||= check;
    const exits = check || k === m.prey ? movesOn(t, m.open, k, Infinity).length : 0;
    if (tempo === 'realtime') {
      if (check) out += s.hidden.immuneUntil[k.owner]! > m.now ? 0 : 1.5 + (exits === 0 ? 4 : 1.5 / exits);
    } else if (check) out += hasMove(t, m.open, k.owner, m.now) ? 0.6 : tempo === 'secret' ? MATE * 0.5 : MATE;
    // A side without a move only passes: nothing won, and the hunt has to start again.
    else if (exits === 0 && m.hunt > 0.5 && !hasMove(t, m.open, k.owner, m.now)) out -= 2;
    if (k === m.prey) out += (m.preyExits - exits) * 0.25 * m.hunt;
  }
  return { score: m.threat[p.cell!]! < Infinity && out < MATE / 2 ? out * 0.5 : out, check: checks };
}

/** Scores every legal move by trying it out. */
function rankMoves(m: Mind): Scored[] {
  const { s, t, seat, king } = m;
  const out: Scored[] = [];
  const tempo = tempoOf(s);
  const walledIn = king !== undefined && m.cracked.has(king.cell!) && !hasExit(m, king);
  const trail = s.hidden.trail[seat]!;
  for (const p of m.own) {
    const from = p.cell!;
    const reach = new Set(strikes(t, p));
    const castles = p === king ? castlesOn(t, s, p, m.now) : [];
    for (const to of movesOn(t, s, p, m.now)) {
      const target = t.at[to];
      if (m.reserved.has(to)) continue;
      let loud = target !== undefined;
      // Barut: everything around goes too, and so does the captor.
      const smoke = target && p !== king && s.config.mode === 'barut' ? blownUp(t, to).filter((x) => x !== p) : null;
      const blast = smoke ? smoke.reduce((sum, x) => sum + (x.owner === -1 ? 0.1 : sameSide(s, x.owner, seat) ? -valueOf(m, x) : prize(m, x)), -valueOf(m, p)) : 0;
      const gain = target ? prize(m, target) * (tempo === 'secret' ? 0.7 : 1) + blast : 0;
      let last = 0;
      if (target && s.config.mode === 'barut') {
        const gone = [target, ...(smoke ? [...smoke, p] : [])];
        for (const o of new Set(gone.map((x) => x.owner))) {
          if (o < 0 || s.pieces.some((x) => x.owner === o && x.type !== 'K' && !gone.includes(x))) continue;
          last += sameSide(s, o, seat) ? -MATE : 12;
        }
      }
      const bounced = target !== undefined && (target.shield || target.hp > 1);
      let score = (bounced ? gain * 0.5 : gain) + last;
      if (smoke) score += risk(m, p, from, m.support[from]!) * 0.5;
      else {
        score += (risk(m, p, from, m.support[from]!) - risk(m, p, to, m.support[to]! - (reach.has(to) ? 1 : 0))) * 0.9;
        score += comfort(m, p, to) - comfort(m, p, from);
      }
      if (p.type === 'P' && !target) score += 0.15 + 0.4 * m.hunt;
      // Going back and forth leads nowhere.
      if (!target) score -= 0.7 * trail.filter((x) => x.piece === p.id && x.from === to).length;

      const castling = castles.find((x) => x.to === to);
      const rook = castling && m.own.find((x) => x.id === castling.rook);
      // Out of the middle and the rook into play; pointless once the back rows are about to go.
      if (castling && !m.falling) score += 1.5;

      if (!bounced) {
        if (rook) {
          t.at[castling!.rookFrom] = undefined;
          t.at[castling!.rookTo] = rook;
          rook.cell = castling!.rookTo;
        }
        t.at[from] = undefined;
        t.at[to] = smoke ? undefined : p;
        for (const x of smoke ?? []) t.at[x.cell!] = undefined;
        p.cell = to;
        if (target) target.cell = null;
        // Only realtime allows this at all; there it means losing in a few seconds.
        if (tempo === 'realtime' && king && attackersOn(t, s, king.cell!, seat).length) score -= MATE;
        if (walledIn && p !== king && hasExit(m, king)) score += 8;
        const press = pressure(m, p);
        score += press.score > 0 && press.score < MATE / 2 ? press.score * m.style.attack : press.score;
        loud ||= press.check;
        if (m.threat[to] === Infinity && !smoke) {
          let best = 0;
          for (const c of strikes(t, p)) {
            const next = t.at[c];
            if (!next || next.type === 'K' || next.owner === -1 || sameSide(s, next.owner, seat)) continue;
            best = Math.max(best, valueOf(m, next) - (m.threat[c]! < Infinity ? 1 : 0));
          }
          score += best * 0.12;
        }
        if (target) target.cell = to;
        p.cell = from;
        t.at[from] = p;
        for (const x of smoke ?? []) t.at[x.cell!] = x;
        t.at[to] = target;
        if (rook) {
          t.at[castling!.rookTo] = undefined;
          t.at[castling!.rookFrom] = rook;
          rook.cell = castling!.rookFrom;
        }
      }
      out.push({ p, to, score: score + random(m.rng) * 0.5, loud });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Esir: the best way to put a prisoner down. It is worth a move: a piece on the rack does nothing. */
function rankDrops(m: Mind): { type: PieceType; to: CellId; score: number } | null {
  const { s, t, seat, king } = m;
  let best: { type: PieceType; to: CellId; score: number } | null = null;
  if (!king) return best;
  for (const type of heldTypes(s, seat)) {
    const man: Piece = { ...king, id: 0, type };
    for (const to of dropsOn(t, s, seat, type)) {
      man.cell = to;
      let score = 0.5 + VALUE[type] * 0.22 - risk(m, man, to, m.support[to]!) * 1.1 + comfort(m, man, to);
      let hits = 0;
      let guards = 0;
      for (const c of strikes(t, man)) {
        const p = t.at[c];
        if (!p || p.owner === -1) continue;
        if (sameSide(s, p.owner, seat)) guards += m.threat[c]! < Infinity && p.type !== 'K' ? VALUE[p.type] * 0.12 : 0;
        else if (p.type !== 'K') hits = Math.max(hits, VALUE[p.type] - (m.threat[c]! < Infinity ? VALUE[type] * 0.8 : 0));
      }
      score += hits * 0.15 + Math.min(1, guards) + random(m.rng) * 0.4;
      if (!best || score > best.score) best = { type, to, score };
    }
  }
  return best;
}

function bestTarget(cells: CellId[], score: (c: CellId) => number): { cell: CellId; score: number } | null {
  let best: { cell: CellId; score: number } | null = null;
  for (const cell of cells) {
    const x = score(cell);
    if (!best || x > best.score) best = { cell, score: x };
  }
  return best;
}

/** Picks for a tile and how much we want to play it; null when it is no use now. */
function tileIdea(m: Mind, { tile }: HandTile, moves: Scored[]): { picks: CellId[]; score: number } | null {
  const { s, seat, t, king } = m;
  const targets = (picks: CellId[] = []) => tileTargets(s, seat, tile, picks);
  const at = (c: CellId) => t.at[c]!;
  const bestMove = moves[0]?.score ?? -10;
  const attackers = king ? attackersOn(t, s, king.cell!, seat) : [];
  const single = (score: (c: CellId) => number, needed: number) => {
    const best = bestTarget(targets(), score);
    return best && best.score >= needed ? { picks: [best.cell], score: best.score } : null;
  };

  switch (tile) {
    case 'buz':
      return single((c) => (attackers.includes(at(c)) ? 30 : 0) + (at(c).type === 'Q' ? 3 : VALUE[at(c).type] * 0.3), 3);
    case 'bomba':
      return single((c) => {
        let sum = 0;
        for (const { id } of s.board.cells) {
          const p = t.at[id];
          if (!p || p.owner === -1 || distance(s.board, c, id) > 1) continue;
          const value = p.type === 'K' ? 0 : VALUE[p.type];
          sum += p.owner === seat ? -3 * value : sameSide(s, p.owner, seat) ? -2 * value : value;
        }
        return sum;
      }, 5);
    // Kept for getting out of mate, see `tileRescue`.
    case 'isinlan':
    case 'takas':
      return null;
    case 'kalkan':
      return single((c) => valueOf(m, at(c)) * (m.threat[c]! < Infinity ? 1 : 0.3), 2.5);
    case 'cift': {
      const second = moves.find((x) => x.p !== moves[0]!.p && x.to !== moves[0]!.to);
      return second && bestMove + second.score > 5 ? { picks: [], score: 4 } : null;
    }
    case 'ajan':
      return bestMove < 2 && !attackers.length ? single(() => 2 + random(m.rng), 0) : null;
    case 'terfi':
      return single((c) => 3 - risk(m, at(c), c, m.support[c]!), 1);
    case 'cukur': {
      // Dig next to an enemy king to take away its way out.
      if (!m.enemyKings.length) return null;
      return single((c) => (m.enemyKings.some((k) => distance(s.board, k.cell!, c) === 1) ? 1.5 : 0) + random(m.rng), 1.5);
    }
    case 'asir':
      return tileError(s, seat, tile, []) === null ? { picks: [], score: 2 } : null;
  }
}

function chooseTile(m: Mind, moves: Scored[]): Action | null {
  if (!moves.length) {
    const rescue = tileRescue(m.s, m.seat);
    return rescue && { type: 'tile', uid: rescue.tile.uid, picks: rescue.picks };
  }
  if (moves[0]!.score > MATE / 2) return null;
  let best: { action: Action; score: number } | null = null;
  for (const held of m.s.hidden.hands[m.seat]!) {
    const idea = tileIdea(m, held, moves);
    if (!idea || idea.picks.length !== tilePickCount(held.tile) || (best && idea.score <= best.score)) continue;
    best = { action: { type: 'tile', uid: held.uid, picks: idea.picks }, score: idea.score };
  }
  return best?.action ?? null;
}

/** 0..1: how much there is to think about. */
function trouble(m: Mind, moves: Scored[]): number {
  const [best, second] = moves;
  const close = moves.length > 5 && best!.score - second!.score < 0.4 && best!.score < MATE / 2;
  return (m.s.checks.some((x) => x.seat === m.seat) ? 0.3 : 0) + (best?.loud ? 0.3 : 0) + (close ? 0.2 : 0);
}

/**
 * What a bot would do for this seat, and how long a calm one thinks about it; `Pacer` turns that into a time.
 * Changes nothing. Null when there is nothing
 * to do right now; in realtime ask again after the next event, or a second later.
 */
export function botAction(s: GameState, seat: Seat, now: number): { action: Action; delayMs: number } | null {
  const tempo = tempoOf(s);
  const info = s.seats[seat]!;
  if (isOver(s) || !info.alive || info.ready || (tempo === 'turn' && s.turn !== seat)) return null;

  const m = think(s, seat, now);
  const hurry = tempo === 'realtime' && s.checks.some((x) => x.seat === seat);
  let hard = 0;
  const answer = (action: Action) => {
    if (tempo === 'coop') return { action, delayMs: BOT_MS.coopPause };
    const [min, max] = BOT_MS[hurry ? 'check' : tempo];
    return { action, delayMs: Math.round(min + Math.min(1, hard + random(m.rng) * (tempo === 'turn' ? 0.5 : 1)) * (max - min)) };
  };
  const planned = s.hidden.planned[seat]!;
  if (tempo === 'secret' && planned.length >= SECRET.movesPerRound) return answer({ type: 'ready' });

  const moves = rankMoves(m).filter(({ p, to }) => !planned.some((x) => x.piece === p.id || x.to === to));
  if (tempo === 'turn') hard = trouble(m, moves);
  if (s.config.mode === 'istaka' && !s.tileUsed && s.movedThisTurn.length === 0) {
    const tile = chooseTile(m, moves);
    if (tile) return answer(tile);
  }
  const put = s.racks?.[seat]?.length && !s.movedThisTurn.length ? rankDrops(m) : null;
  if (put && (!moves.length || put.score > moves[0]!.score)) return answer({ type: 'drop', piece: put.type, to: put.to });
  const best = moves[0];
  const enough =
    best !== undefined &&
    (tempo === 'turn' ||
      (tempo === 'coop' ? best.score > 0.4 : tempo === 'secret' ? !planned.length || best.score > 0.3
        // In check anything that ends it will do, however little there is to gain.
        : best.score > (hurry ? -MATE / 2 : 0)));
  if (enough) return answer({ type: 'move', piece: best.p.id, to: best.to });
  return tempo === 'secret' || tempo === 'coop' ? answer({ type: 'ready' }) : null;
}

