import { between, fileOf, other, type Move, type Piece, type Played, Pos, rankOf, slides, VALUE } from './pos';
import type { Color, PieceType } from './types';

/**
 * What really happens on the board. Every fact here is proven in the position or in the engine's line;
 * nothing is said about a motif that does not win something in that line.
 */

export interface Man { s: number; piece: Piece }
const man = (pos: Pos, s: number): Man => ({ s, piece: pos.board[s]! });

// ---- material ----

/**
 * What the captures of a line come to, from one side's view. Followed move by move, not read off two boards: a pawn that
 * queens on the way is still a pawn when it is taken, and an enemy promotion is not a "lost queen".
 * Equal trades cancel out, a knight and a bishop count as equal.
 */
export interface Net {
  /** All of it, promotions included. */
  value: number;
  /** Captures alone; this is what `won` and `lost` add up to. */
  taken: number;
  won: PieceType[];
  lost: PieceType[];
  /** New queens and other promoted pieces still standing at the end. */
  made: PieceType[];
  theirs: PieceType[];
}
export function netOf(line: readonly Played[], side: Color): Net {
  const gain = { p: 0, n: 0, b: 0, r: 0, q: 0 };
  const fresh = new Map<number, Piece>();
  for (const { move } of line) {
    if (move.captured) {
      const pawn = fresh.delete(move.capturedAt!);
      const t = pawn ? 'p' : move.captured.t as Exclude<PieceType, 'k'>;
      gain[t] += move.piece.c === side ? 1 : -1;
    }
    const moved = fresh.get(move.from);
    if (moved) { fresh.delete(move.from); fresh.set(move.to, moved); }
    if (move.promo) fresh.set(move.to, { c: move.piece.c, t: move.promo });
  }
  // Knight for bishop is an even trade.
  while (gain.n > 0 && gain.b < 0) { gain.n--; gain.b++; }
  while (gain.b > 0 && gain.n < 0) { gain.b--; gain.n++; }
  const won: PieceType[] = [], lost: PieceType[] = [];
  let taken = 0;
  for (const t of ['q', 'r', 'b', 'n', 'p'] as const) {
    taken += gain[t] * VALUE[t];
    for (let i = 0; i < Math.abs(gain[t]); i++) (gain[t] > 0 ? won : lost).push(t);
  }
  const made: PieceType[] = [], theirs: PieceType[] = [];
  for (const x of fresh.values()) (x.c === side ? made : theirs).push(x.t);
  const up = (ts: PieceType[]) => ts.reduce((sum, t) => sum + VALUE[t] - 1, 0);
  return { value: taken + up(made) - up(theirs), taken, won, lost, made, theirs };
}

/** Everything on the board, in pawns, from one side's view. */
export function balance(pos: Pos, side: Color): number {
  return pos.board.reduce((sum, p) => sum + (p && p.t !== 'k' ? (p.c === side ? VALUE[p.t] : -VALUE[p.t]) : 0), 0);
}

/** Nobody to move can win material at once, nobody stands in check, and the line itself is not in the middle of an exchange. */
export function quiet(pos: Pos, next?: Move): boolean {
  return !pos.checked() && !next?.captured && !next?.promo && !pos.bestCapture();
}

export interface Outcome { /** Half-moves until the dust has settled. */ plies: number; net: Net }
/**
 * The material result of a line, at the first calm point where it is final. null when it never calms down.
 * `within`: look no further than that many half-moves; what comes later is not what the first move was about.
 */
export function outcome(line: readonly Played[], side: Color, within = Infinity): Outcome | null {
  const calm: Outcome[] = [];
  line.forEach((s, i) => { if (quiet(s.after, line[i + 1]?.move)) calm.push({ plies: i + 1, net: netOf(line.slice(0, i + 1), side) }); });
  const last = calm.at(-1);
  if (!last) return null;
  const sign = Math.sign(last.net.value);
  const enough = Math.max(1, 0.6 * Math.abs(last.net.value));
  const found = sign
    ? calm.find((c, i) => sign * c.net.value >= enough && calm.slice(i).every((x) => sign * x.net.value >= sign * c.net.value - 1)) ?? last
    : calm.find((_, i) => calm.slice(i).every((x) => x.net.value === 0)) ?? last;
  return found.plies <= within ? found : null;
}

// ---- single facts ----

/** Pieces of `side` the enemy could win right now by plain exchange, dearest first. */
export function loose(pos: Pos, side: Color): (Man & { gain: number })[] {
  const view = pos.turn === side ? pos.pass() : pos;
  if (view.checked(side)) return [];
  return view.squares(side)
    .filter((s) => view.board[s]!.t !== 'k')
    .map((s) => ({ ...man(view, s), gain: view.exchange(s) }))
    .filter((x) => x.gain > 0)
    .sort((a, b) => b.gain - a.gain);
}

/** Enemy pieces the piece on `s` attacks and could profitably take: the king, dearer pieces, or badly protected ones. */
export function targets(pos: Pos, s: number): Man[] {
  const me = pos.board[s]!;
  const view = pos.turn === me.c ? pos : pos.pass();
  return pos.attacks(s).filter((t) => {
    const p = pos.board[t];
    if (!p || p.c === me.c) return false;
    if (p.t === 'k') return true;
    // In check the passed position is not a real one, but the exchange on another square still tells the truth.
    const m = view.takers(t).find((x) => x.from === s);
    return !!m && view.gain(m) > 0;
  }).map((t) => man(pos, t));
}

/** Nobody can take the piece on `s` without losing by it; an even trade is not safe. The owner has just moved. */
const safeAt = (after: Pos, s: number): boolean => after.takers(s).every((m) => after.gain(m) < 0);

export interface Fork { by: Man; prey: Man[] }
/** The piece that just moved attacks two or more things worth taking and cannot simply be taken itself. */
export function forkBy(after: Pos, s: number): Fork | null {
  const prey = targets(after, s).sort((a, b) => VALUE[b.piece.t] - VALUE[a.piece.t]);
  // A pawn on the list is not what anybody calls a fork.
  const real = prey.filter((p) => p.piece.t !== 'p');
  if (real.length < 2 || !safeAt(after, s)) return null;
  return { by: man(after, s), prey: real };
}

export interface Pin { by: Man; pinned: Man; behind: Man }
/** Sliders of `side` that nail an enemy piece to its king, or to a dearer unprotected piece. */
export function pinsBy(pos: Pos, s: number): Pin[] {
  const by = pos.board[s];
  if (!by || !slides(by.t)) return [];
  const out: Pin[] = [];
  for (const t of pos.attacks(s)) {
    const front = pos.board[t];
    if (!front || front.c === by.c || front.t === 'k') continue;
    const bare = pos.copy();
    bare.board[t] = null;
    const back = bare.attacks(s).find((x) => { const cells = between(s, x); return cells?.includes(t) && bare.board[x]; });
    const behind = back === undefined ? null : bare.board[back]!;
    if (!behind || behind.c === by.c) continue;
    if (behind.t === 'k' || (VALUE[behind.t] > VALUE[by.t] && VALUE[behind.t] > VALUE[front.t])) out.push({ by: man(pos, s), pinned: man(pos, t), behind: { s: back!, piece: behind } });
  }
  return out;
}

export interface Skewer { by: Man; front: Man; behind: Man }
/** The dear piece stands in front and has to go; what is behind it falls. */
export function skewersBy(pos: Pos, s: number): Skewer[] {
  const by = pos.board[s];
  if (!by || !slides(by.t)) return [];
  const out: Skewer[] = [];
  for (const t of pos.attacks(s)) {
    const front = pos.board[t];
    if (!front || front.c === by.c || front.t === 'p' || (front.t !== 'k' && VALUE[front.t] <= VALUE[by.t])) continue;
    const bare = pos.copy();
    bare.board[t] = null;
    const back = bare.attacks(s).find((x) => between(s, x)?.includes(t) && bare.board[x]);
    const behind = back === undefined ? null : bare.board[back]!;
    if (!behind || behind.c === by.c || behind.t === 'p' || behind.t === 'k') continue;
    if (front.t === 'k' || VALUE[front.t] >= VALUE[behind.t]) out.push({ by: man(pos, s), front: man(pos, t), behind: { s: back!, piece: behind } });
  }
  return out;
}

export interface Discovery { by: Man; prey: Man; double: boolean }
/** A slider behind the moving piece sees something new. */
export function discoveries(step: Played): Discovery[] {
  const { before, after, move } = step;
  const side = move.piece.c;
  const castled = move.piece.t === 'k' && Math.abs(move.to - move.from) === 2;
  if (castled) return [];
  const king = after.king(other(side));
  const out: Discovery[] = [];
  for (const s of after.squares(side)) {
    if (s === move.to || !slides(after.board[s]!.t)) continue;
    const seen = before.attacks(s);
    for (const t of after.attacks(s)) {
      if (seen.includes(t) || !between(s, t)?.includes(move.from)) continue;
      const p = after.board[t];
      if (!p || p.c === side) continue;
      if (p.t !== 'k' && !targets(after, s).some((x) => x.s === t)) continue;
      out.push({ by: man(after, s), prey: man(after, t), double: t === king && after.attackers(king, side).includes(move.to) });
    }
  }
  return out;
}

/** Attacked, and every way out loses material too. The side to move is the owner. */
export function trapped(pos: Pos, s: number): boolean {
  const p = pos.board[s];
  if (!p || p.t === 'p' || p.t === 'k' || pos.turn !== p.c || pos.checked()) return false;
  if (pos.pass().exchange(s) <= 0) return false;
  return pos.movesFrom(s).every((m) => {
    const won = m.captured ? VALUE[m.captured.t] : 0;
    return pos.play(m).exchange(m.to) - won > 0;
  });
}

export type MatePattern = 'backRank' | 'smothered' | 'plain';
export function matePattern(pos: Pos): MatePattern {
  const c = pos.turn, k = pos.king(c), foe = other(c);
  const checkers = pos.attackers(k, foe);
  const near = (d: number) => [-1, 0, 1].map((f) => ({ f: fileOf(k) + f, r: rankOf(k) + d })).filter(({ f, r }) => f >= 0 && f < 8 && r >= 0 && r < 8).map(({ f, r }) => r * 8 + f);
  if (checkers.length === 1 && pos.board[checkers[0]!]!.t === 'n') {
    const around = [...near(-1), ...near(0), ...near(1)].filter((s) => s !== k);
    if (around.every((s) => pos.board[s]?.c === c)) return 'smothered';
  }
  const home = c === 'w' ? 0 : 7;
  if (rankOf(k) === home && checkers.some((s) => rankOf(s) === home && 'rq'.includes(pos.board[s]!.t))) {
    const front = near(c === 'w' ? 1 : -1);
    if (front.filter((s) => pos.board[s]?.c === c).length >= Math.min(2, front.length)) return 'backRank';
  }
  return 'plain';
}

export function passed(pos: Pos, s: number): boolean {
  const p = pos.board[s];
  if (p?.t !== 'p') return false;
  const step = p.c === 'w' ? 1 : -1;
  for (let r = rankOf(s) + step; r >= 0 && r < 8; r += step) {
    for (let f = fileOf(s) - 1; f <= fileOf(s) + 1; f++) {
      const q = f >= 0 && f < 8 ? pos.board[r * 8 + f] : null;
      if (q?.t === 'p' && q.c !== p.c) return false;
    }
  }
  return true;
}

// ---- a tactic in a line ----

/** Why a piece can be taken: nobody protects it, its protector is pinned, the taker is cheaper, or there are simply more attackers. */
export type Why = 'free' | 'pinnedGuard' | 'cheaper' | 'outnumbered';
export interface Tactic {
  kind: 'take' | 'fork' | 'pin' | 'skewer' | 'discovered' | 'trapped' | 'guardTaken' | 'guardLured';
  /** Index of the key move in the line; the prey falls at `falls`. */
  key: number;
  falls: number;
  /** All men named here stand like this right after the key move (for `take`: right before it). */
  prey: Man;
  by: Man;
  /** Second target of a fork, the piece behind a pin, the piece in front of a skewer. */
  second?: Man;
  /** The protector that was taken, lured away or is pinned. */
  guard?: Man;
  why?: Why;
  /** The key move uncovers check, or checks twice. */
  check?: 'discovered' | 'double';
  /** What it brings once the exchange is over, and after how many half-moves of the line that is. The move before the line counts too. */
  net: Net;
  /** The same balance right after the exchange, before anything came back. */
  first: number;
  plies: number;
  /** What the attacker pays inside the line itself. */
  given: PieceType[];
}
type Found = Omit<Tactic, 'net' | 'first' | 'plies' | 'given'>;

/** Why this capture works. The position is the one before it. */
export function whyLoose(pos: Pos, m: Move): { why: Why; guard?: Man } {
  const after = pos.play(m);
  if (!after.takers(m.to).length) {
    const nailed = after.attackers(m.to, after.turn).find((s) => { const by = after.pinnedBy(s); return by !== null && by !== m.to; });
    return nailed === undefined ? { why: 'free' } : { why: 'pinnedGuard', guard: man(after, nailed) };
  }
  return { why: VALUE[m.piece.t] < VALUE[m.captured!.t] ? 'cheaper' : 'outnumbered' };
}

/** The key move of a tactic worth naming comes with the first or the third half-move; the prey falls right after. */
const KEY_BY = 2;
/** An exchange that goes on longer than this belongs to another story. */
const SETTLES_IN = 4;
/** And whatever is not over by then came too late to be what the first move was about. */
const SOON = 6;
const FAR = 10;
/**
 * This exchange is over: nobody takes back next, and the losing side cannot win half of it back at once.
 * Loose pawns elsewhere on the board do not matter, unlike in `quiet`.
 */
function over(line: readonly Played[], i: number, loser: Color, taken: number): boolean {
  const { after, move } = line[i]!, next = line[i + 1]?.move;
  if (next?.captured && (next.to === move.to || VALUE[next.captured.t] * 3 > taken)) return false;
  return after.turn !== loser || (after.bestCapture()?.gain ?? 0) * 2 < taken;
}

/**
 * The tactic with which the side that begins the line wins material in it, at once. `prior` is the move before the line:
 * if that took something, taking back is only the second half of a trade. Whatever falls later in the line, or comes back
 * later, is not named: an engine line that long shows good play, not what the move was about.
 */
export function tacticIn(steps: readonly Played[], prior?: Played): Tactic | null {
  const first = steps[0];
  if (!first) return null;
  const side = first.move.piece.c;
  const from = prior ? [prior] : [];
  let best: Tactic | null = null;
  for (let falls = 0; falls <= KEY_BY + 2 && falls < steps.length; falls += 2) {
    if (!steps[falls]!.move.captured) continue;
    const at = (i: number) => netOf([...from, ...steps.slice(0, i + 1)], side);
    let end = falls;
    while (end < steps.length && end <= falls + SETTLES_IN && !over(steps, end, other(side), Math.max(1, at(end).taken))) end++;
    if (end >= steps.length || end > falls + SETTLES_IN || end > SOON) continue;
    const first = at(end);
    if (first.taken < 1 || first.theirs.length) continue;
    // Something may come back over the next moves; that belongs to the price. If more than half does, it was no win.
    let net = first, stays = true, borne = false;
    for (let i = end + 1; i < steps.length; i++) {
      if (steps[i]!.move.captured || steps[i + 1]?.move.captured) continue;
      const later = at(i);
      // Far down the line other things have happened too; there it only must not have turned round, if an earlier calm moment bore it out.
      if (later.taken < (i < FAR || !borne ? Math.max(1, first.taken * 0.5) : 1)) stays = false;
      borne = true;
      if (i <= Math.min(end + 4, SOON + 1) && later.taken < net.taken && !later.theirs.length) net = later;
    }
    if (!stays) continue;
    const hit = steps[falls]!.move.captured!;
    // What falls must also be what is missing in the end, else it was only one half of a trade.
    const kindOf = (t: PieceType) => (t === 'b' ? 'n' : t);
    if (!net.won.some((t) => kindOf(t) === kindOf(hit.t))) continue;
    const found = named(steps, falls, prior);
    if (!found) continue;
    // A capture on the spot speaks for itself, unless a clearly dearer piece falls next; what falls first is never cheaper.
    if (!best || (best.kind === 'take' && found.kind === 'take' ? VALUE[found.prey.piece.t] > VALUE[best.prey.piece.t] + 1 : net.taken > best.net.taken && VALUE[found.prey.piece.t] >= VALUE[best.prey.piece.t])) best = { ...found, net, first: first.taken, plies: end + 1, given: netOf(steps.slice(0, end + 1), side).lost };
  }
  return best;
}

/** By what the capture at `falls` was brought about. */
function named(steps: readonly Played[], falls: number, prior: Played | undefined): Found | null {
  const hit = steps[falls]!;
  const now = steps[0]!.before;
  const victim: Man = { s: hit.move.capturedAt!, piece: hit.move.captured! };
  if (falls >= 2) {
    const key = steps[falls - 2]!, reply = steps[falls - 1]!;
    const { after, before, move } = key;
    const stood = after.board[victim.s] === victim.piece;
    // A pinned piece may still take what pins it, and is taken in turn.
    if (reply.move.captured && reply.move.to === move.to && hit.move.to === move.to) {
      const pin = pinsBy(after, move.to).find((p) => p.pinned.s === reply.move.from && p.behind.piece.t === 'k');
      if (pin) return { kind: 'pin', key: falls - 2, falls, prey: pin.pinned, by: pin.by, second: pin.behind };
    }
    // The prey may also have been moved by the reply; then this was no forced loss of that piece where it stood.
    if (stood && reply.move.to !== victim.s) {
      const base = { key: falls - 2, falls, prey: victim };
      const uncovered = discoveries(key);
      const bared = uncovered.find((d) => d.prey.piece.t === 'k');
      const check = bared ? (bared.double ? 'double' as const : 'discovered' as const) : undefined;
      const own = uncovered.find((d) => d.prey.s === victim.s && d.by.s === hit.move.from);
      if (own) return { ...base, kind: 'discovered', by: own.by, ...(check ? { check } : {}) };
      if (bared && hit.move.from === move.to) return { ...base, kind: 'discovered', by: bared.by, second: bared.prey, check: check! };
      if (hit.move.from === move.to) {
        const fork = forkBy(after, move.to);
        const second = fork?.prey.find((p) => p.s !== victim.s);
        if (fork && second && fork.prey.some((p) => p.s === victim.s)) return { ...base, kind: 'fork', by: fork.by, second };
        const skewer = skewersBy(after, move.to).find((k) => k.behind.s === victim.s && reply.move.from === k.front.s);
        if (skewer && after.exchange(move.to) <= 0) return { ...base, kind: 'skewer', by: skewer.by, second: skewer.front };
      }
      const pin = pinsBy(after, move.to).find((p) => p.pinned.s === victim.s);
      if (pin && !pinsBy(before, move.from).some((p) => p.pinned.s === victim.s)) return { ...base, kind: 'pin', by: pin.by, second: pin.behind };
      if (!before.attackers(victim.s, move.piece.c).includes(move.from) && after.attacks(move.to).includes(victim.s) && trapped(after, victim.s)) return { ...base, kind: 'trapped', by: man(after, move.to) };
      // The protector went first.
      const taken = move.captured ? move.capturedAt! : -1;
      const wasSafe = hit.before.gain(hit.move) > 0 && (before.turn === move.piece.c ? before : before.pass()).exchange(victim.s) <= 0;
      if (wasSafe && taken >= 0 && before.attacks(taken).includes(victim.s)) return { ...base, kind: 'guardTaken', by: man(after, move.to), guard: man(before, taken) };
      if (wasSafe && after.attacks(reply.move.from).includes(victim.s) && !reply.after.attacks(reply.move.to).includes(victim.s) && ((reply.move.captured && reply.move.to === move.to) || after.checked())) {
        return { ...base, kind: 'guardLured', by: man(after, move.to), guard: man(after, reply.move.from) };
      }
    }
  }
  // A plain capture: at once, or as the second move if the piece already stands there now and is really loose by then.
  if (falls > KEY_BY || (falls > 0 && now.board[victim.s] !== victim.piece) || hit.before.gain(hit.move) <= 0) return null;
  if (falls === 0 && prior?.move.captured && prior.move.to === victim.s && VALUE[prior.move.captured.t] >= VALUE[victim.piece.t]) return null;
  return { kind: 'take', key: falls, falls, prey: victim, by: man(hit.before, hit.move.from), ...whyLoose(hit.before, hit.move) };
}

// ---- what the played move itself changed ----

export type Cause =
  | { kind: 'walkedIn' }                     // the prey is the piece that just moved
  | { kind: 'leftGuard'; guard: Man }        // the moved piece used to protect it
  | { kind: 'openedLine'; by: Man }          // the moved piece used to stand in between
  | { kind: 'ignored' };                     // it was already hanging
/** Why the prey on `s` can be taken after `step` although nobody took it before. */
export function causeOf(step: Played, s: number): Cause | null {
  const { before, after, move } = step;
  if (s === move.to) return { kind: 'walkedIn' };
  const side = move.piece.c;
  const p = after.board[s];
  if (!p || p.c !== side || before.board[s] !== p) return null;
  if (after.exchange(s) <= 0) return null;
  const earlier = before.checked() ? 0 : before.pass().exchange(s);
  if (earlier > 0) return { kind: 'ignored' };
  if (before.attacks(move.from).includes(s) && !after.attacks(move.to).includes(s)) return { kind: 'leftGuard', guard: man(before, move.from) };
  const by = after.attackers(s, other(side)).find((x) => !before.attackers(s, other(side)).includes(x) && between(x, s)?.includes(move.from));
  return by === undefined ? null : { kind: 'openedLine', by: man(after, by) };
}

/** A sound-looking gift: the capture that accepts it, or null when the move offers nothing. */
export function offer(step: Played): { take: Move; piece: Man } | null {
  const { after, move } = step;
  const side = move.piece.c;
  let best: { take: Move; piece: Man; net: number } | null = null;
  for (const take of after.captures()) {
    const t = take.captured!.t;
    if (t === 'p' || (take.promo && take.promo !== 'q')) continue;
    // Follow the plain exchange and see what is left on the scales, pawns aside.
    const line: Played[] = [];
    let pos = after.play(take);
    line.push({ before: after, move: take, after: pos });
    for (;;) {
      const next = pos.takers(take.to)[0];
      if (!next || pos.gain(next) <= 0) break;
      const then = pos.play(next);
      line.push({ before: pos, move: next, after: then });
      pos = then;
    }
    const net = netOf([step, ...line], side);
    const pieces = [...net.won].filter((x) => x !== 'p').reduce((a, x) => a + VALUE[x], 0) - [...net.lost].filter((x) => x !== 'p').reduce((a, x) => a + VALUE[x], 0);
    if (pieces > -3 || net.value > -1) continue;
    if (!best || net.value < best.net) best = { take, piece: { s: take.capturedAt!, piece: take.captured! }, net: net.value };
  }
  return best && { take: best.take, piece: best.piece };
}
