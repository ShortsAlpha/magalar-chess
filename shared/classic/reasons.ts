import { balance, causeOf, discoveries, forkBy, netOf, passed, pinsBy, targets, type Man } from './motifs';
import { fileOf, other, type Move, type Piece, type Played, type Pos, rankOf, sq, VALUE } from './pos';
import * as tr from './tr';
import type { Color, Motif } from './types';
import { mv, sanOf, type Say, type Voice } from './voice';

/**
 * Why a move is strong when it wins nothing on the spot. Each reason is a plain fact about the board right after the move,
 * or about the next few moves of the engine's line. None of them promises material: that is the business of `tacticIn`.
 */
export interface Reason { head?: string; motif?: Motif; say: Say }
/** "it will come" for the opponent's answer, "it would have" for the better move. */
type Tense = 'will' | 'would';

/** The move does not simply lose the piece that makes it. */
const sound = (s: Played) => s.before.gain(s.move) >= 0;
const stays = (line: readonly Played[], s: number, piece: Piece | null, moves: number) => line.slice(0, moves).every((x) => x.after.board[s] === piece);

/** The mate that comes next if the other side does nothing about it: at once, or by a check that leaves no way out. */
export function mateThreat(s: Played): { move: Move; moves: 1 | 2 } | null {
  // Out of check the threat was there before, or came by the way: that is not what the move is for.
  if (s.before.checked() || s.after.checked() || !sound(s)) return null;
  const again = s.after.pass();
  const checks = again.moves().map((move) => ({ move, pos: again.play(move) })).filter((x) => x.pos.checked());
  const now = checks.find((x) => !x.pos.moves().length);
  if (now) return { move: now.move, moves: 1 };
  const forced = checks.find((x) => x.pos.moves().every((out) => { const free = x.pos.play(out); return free.moves().some((m) => free.play(m).mated()); }));
  return forced ? { move: forced.move, moves: 2 } : null;
}

/**
 * The first move takes something for nothing, and it is still ahead by that over the next moves. What can be taken back at
 * once counts as taken back. `prior`: the move before it, so that a trade is not mistaken for a gift.
 */
export function freeTake(line: readonly Played[], prior: Played | undefined): boolean {
  const first = line[0]!, side = first.move.piece.c;
  if (!first.move.captured || first.move.promo || first.after.takers(first.move.to).length) return false;
  const from = prior ? [prior] : [];
  const worth = VALUE[first.move.captured.t];
  if (line.length < 5) return false;
  return line.slice(0, 7).every((x, i) => {
    if (line[i + 1]?.move.captured) return true;
    const net = netOf([...from, ...line.slice(0, i + 1)], side);
    const lost = line.slice(0, i + 1).filter((y) => y.move.captured && y.move.piece.c !== side).at(-1)?.move.to;
    let due = 0;
    if (lost !== undefined && !x.after.checked() && x.after.board[lost]?.c === other(side)) due = (x.after.turn === side ? x.after : x.after.pass()).exchange(lost);
    return net.taken + due >= worth && !net.theirs.length;
  });
}

/** Half-moves the pawn on `s` needs to queen on a free way, or null. */
function run(pos: Pos, s: number): { goal: number; steps: number } | null {
  const p = pos.board[s]!, up = p.c === 'w' ? 8 : -8;
  for (let x = s + up; x >= 0 && x < 64; x += up) if (pos.board[x]) return null;
  const goal = (p.c === 'w' ? 56 : 0) + fileOf(s), far = Math.abs(rankOf(goal) - rankOf(s));
  return { goal, steps: far === 6 ? 5 : far };
}
/** Nothing but kings and pawns. */
export const pawnEnding = (pos: Pos): boolean => pos.board.every((p) => !p || p.t === 'k' || p.t === 'p');
const apart = (a: number, b: number) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)));
/**
 * Pawn ending: a passed pawn of the other side that the king could still catch before this king move and cannot catch now.
 * The rule of the square, so it needs no engine.
 */
export function outrun(s: Played): Man | null {
  const side = s.move.piece.c, foe = other(side);
  if (s.move.piece.t !== 'k') return null;
  if (!pawnEnding(s.before)) return null;
  for (const p of s.after.squares(foe)) {
    if (s.after.board[p]!.t !== 'p' || !passed(s.after, p)) continue;
    const now = run(s.after, p), then = run(s.before, p);
    if (!now || !then) continue;
    if (apart(s.move.to, now.goal) > now.steps && apart(s.move.from, then.goal) <= then.steps + 1) return { s: p, piece: s.after.board[p]! };
  }
  return null;
}

/** The other way round: the own pawn that nobody could have caught, had it run at once. */
export function letCatch(played: Played, best: Played | undefined): Man | null {
  if (!best || !pawnEnding(played.before) || best.move.piece.t !== 'p' || best.move.captured || played.move.from === best.move.from) return null;
  const { before, after } = played, p = best.move.from, king = before.king(other(best.move.piece.c));
  const then = run(before, p), now = run(after, p);
  if (!then || !now || !passed(before, p) || !passed(after, p)) return null;
  return apart(king, then.goal) > then.steps && apart(king, now.goal) <= now.steps + 1 ? { s: p, piece: best.move.piece } : null;
}
/** Steps from the four squares in the middle. */
const fromCentre = (s: number) => Math.max(Math.abs(fileOf(s) - 3.5), Math.abs(rankOf(s) - 3.5)) - 0.5;
/** In a pawn ending the king walks away from the middle although the way there was the right one. */
export const strayed = (played: Played, best: Played | undefined): boolean =>
  !!best && pawnEnding(played.before) && !played.move.captured && !played.before.checked() && played.move.piece.t === 'k' && best.move.piece.t === 'k'
  && fromCentre(played.move.to) > fromCentre(played.move.from) && fromCentre(best.move.to) < fromCentre(best.move.from);
/** In the opening a knight goes to the rim of its own free will. */
export const rimKnight = ({ move: m, before }: Played): boolean =>
  m.piece.t === 'n' && !m.captured && before.full <= 12 && !before.checked() && (fileOf(m.to) === 0 || fileOf(m.to) === 7) && before.pass().exchange(m.from) <= 0;
/** A passed pawn of `c` with a free way and at most two steps to go, when few pieces are left. */
export function nearlyQueen(pos: Pos, c: Color): { pawn: Man; left: number } | null {
  if (pos.board.filter((p) => p && p.t !== 'k' && p.t !== 'p').length > 4) return null;
  for (const s of pos.squares(c)) {
    if (pos.board[s]!.t !== 'p' || !passed(pos, s)) continue;
    const left = run(pos, s)?.steps;
    if (left && left <= 2) return { pawn: { s, piece: pos.board[s]! }, left };
  }
  return null;
}

const HOME: Partial<Record<string, readonly number[]>> = { n: [1, 6], b: [2, 5] };
/** A knight or bishop goes back to where the game began, and nothing forced it to. */
export function wentHome(s: Played): boolean {
  const { move: m, before } = s;
  if (before.full > 15 || m.captured || before.checked()) return false;
  const row = m.piece.c === 'w' ? 0 : 56;
  return !!HOME[m.piece.t]?.includes(m.to - row) && rankOf(m.from) !== rankOf(m.to) && before.pass().exchange(m.from) <= 0;
}

/** The strongest thing to say about the move that opens `line`; null when nothing is proven. */
export function reasonFor(v: Voice, line: readonly Played[], tense: Tense, prior?: Played): Reason | null {
  const s = line[0];
  if (!s) return null;
  const { move: m, after } = s;
  const side = m.piece.c, you = v.mine(side);
  const w = (will: string, would: string) => (tense === 'will' ? will : would);
  const san = sanOf(s);

  // What is taken back at once threatens nothing.
  const mate = line[1]?.move.captured && line[1].move.to === m.to ? null : mateThreat(s);
  if (mate) {
    return { head: 'Mat tehdidi', motif: 'mate', say: v.say(`${san} mat ${w('tehdit eder', 'tehdit ederdi')}: sırada ${mv(after.pass().san(mate.move))} ${mate.moves === 1 ? w('var', 'olurdu') : w('var, sonraki hamle de mat', 'olurdu, sonraki hamle de mat')}.`) };
  }
  if (!sound(s)) return null;

  const cause = tense === 'will' && m.captured && prior && prior.move.piece.c !== side ? causeOf(prior, m.capturedAt!) : null;
  if (cause?.kind === 'leftGuard' && s.before.gain(m) > 0) {
    return { head: 'Koruma kalktı', motif: 'guard', say: v.say(`${v.at(prior!.before, cause.guard, 'nom')} ${tr.the(sq(m.capturedAt!))} koruyordu; oynayınca ${san} mümkün oldu.`) };
  }
  if (cause?.kind === 'openedLine' && s.before.gain(m) > 0) {
    return { head: 'Hat açıldı', motif: 'opened', say: v.say(`${tr.piece(prior!.move.piece.t)} ${tr.from(sq(prior!.move.from))} çekilince ${v.at(s.before, cause.by, 'gen')} yolu açıldı ve ${san} mümkün oldu.`) };
  }
  // The same capture was a mistake as long as the man who has just moved could answer it.
  const guard = tense === 'will' && m.captured && prior && prior.move.piece.c !== side && !prior.before.checked() && prior.before.board[m.capturedAt!] === m.captured
    && prior.before.attacks(prior.move.from).includes(m.to) && !after.attacks(prior.move.to).includes(m.to) ? prior.before.pass() : null;
  const then = guard?.movesFrom(m.from).find((x) => x.to === m.to && x.promo === m.promo);
  if (guard && then && guard.gain(then) < 0 && s.before.gain(m) > 0) {
    return { head: 'Koruma kalktı', motif: 'guard', say: v.say(`${v.at(prior!.before, { s: prior!.move.from, piece: prior!.move.piece }, 'nom')} ${tr.the(sq(m.to))} koruyordu; oynayınca ${san} mümkün oldu.`) };
  }
  const fork = forkBy(after, m.to);
  if (fork) {
    const took = m.captured ? `${v.at(s.before, { s: m.capturedAt!, piece: m.captured }, 'acc')} ${w('alır', 'alırdı')} ve ` : '';
    return { say: v.say(`${san} ${took}hem ${v.man(after, fork.prey[0]!, 'dat')} hem ${v.man(after, fork.prey[1]!, 'dat')} ${w('saldırır', 'saldırırdı')}.`) };
  }
  if (freeTake(line, prior)) {
    const prey: Man = { s: m.capturedAt!, piece: m.captured! };
    return { say: v.say(`${san} ile ${v.at(s.before, prey, 'acc')} bedavaya ${w(you ? 'alırsın' : 'alır', you ? 'alabilirdin' : 'alabilirdi')}.`) };
  }

  const bared = discoveries(s).filter((d) => 'qr'.includes(d.prey.piece.t)).sort((a, b) => VALUE[b.prey.piece.t] - VALUE[a.prey.piece.t])[0];
  if (bared) {
    return { head: 'Açarak saldırı', motif: 'discovered', say: v.say(`${san} ile ${tr.piece(m.piece.t)} yoldan ${w('çekilir', 'çekilirdi')}; ${v.at(after, bared.by, 'nom')} ${v.at(after, bared.prey, 'dat')} ${w('saldırır', 'saldırırdı')}.`) };
  }
  if (!m.captured && !after.checked()) {
    const old = m.piece.t === 'p' ? [] : pinsBy(s.before, m.from).map((p) => p.pinned.s);
    const pin = pinsBy(after, m.to).find((p) => p.pinned.piece.t !== 'p' && p.behind.piece.t === 'k' && !old.includes(p.pinned.s));
    if (pin && stays(line, m.to, after.board[m.to]!, 2)) return { say: v.say(`${san} ${v.at(after, pin.pinned, 'acc')} şaha ${w('bağlar', 'bağlardı')}; ${tr.piece(pin.pinned.piece.t)} o hattan ${w('ayrılamaz', 'ayrılamazdı')}.`) };
  }
  return null;
}

/** A check first, and what the next move does: takes something that stands there now, threatens mate, or goes on checking. */
export function afterCheck(v: Voice, line: readonly Played[], played?: Played): Say | null {
  const [r, , next] = line;
  if (!r || !next || !r.after.checked()) return null;
  const m = next.move, lead = `${sanOf(r)} şah çeker`;
  // The piece that has just taken one of its kind is only taken back.
  const back = !!played?.move.captured && m.capturedAt === played.move.to && !!m.captured && VALUE[played.move.captured.t] >= VALUE[m.captured.t];
  if (!back && m.captured && m.captured.t !== 'k' && r.before.board[m.capturedAt!] === m.captured && next.before.gain(m) > 0 && !next.after.takers(m.to).length) {
    return v.say(`${lead}, ardından ${sanOf(next)} ${v.at(next.before, { s: m.capturedAt!, piece: m.captured }, 'acc')} alır.`);
  }
  if (mateThreat(next)) return v.say(`${lead}, ardından ${sanOf(next)} mat tehdit eder.`);
  const own = line.filter((_, i) => i % 2 === 0), run = own.findIndex((x) => !x.after.checked());
  const n = run < 0 ? own.length : run;
  return n >= 3 ? v.say(`${sanOf(r)} ile başlayıp art arda ${tr.count(n)} şah çeker${v.mine(r.move.piece.c) ? 'sin' : ''}.`) : null;
}

/** Smaller things, for when nothing else was found. */
export function plainFact(v: Voice, line: readonly Played[], played: Played): Reason | null {
  const r = line[0];
  if (!r) return null;
  const { move: m, after, before } = r;
  const you = v.mine(m.piece.c), side: Color = m.piece.c;
  const san = sanOf(r), y = (theirs: string, yours: string) => (you ? yours : theirs);
  // Queens come off.
  const back = line[1]?.move;
  if (m.captured?.t === 'q' && m.piece.t === 'q' && back?.captured && back.to === m.to) {
    const ahead = balance(before, side);
    return { say: v.say(`${san} vezirleri değiştirir${ahead >= 3 ? `; taşça ${y('önde olan rakibin', 'önde olduğun için senin')} işine gelir` : ''}.`) };
  }
  // The piece that has just taken is taken back: name the trade for what it is.
  if (played.move.captured && m.captured && m.to === played.move.to && !played.move.promo && VALUE[played.move.piece.t] === VALUE[played.move.captured.t]) {
    const one = played.move.piece.t, two = played.move.captured.t;
    return { say: v.say(one === two ? `${san} geri ${y('alır', 'alırsın')} ve ${tr.pair(one).slice(0, -1)} değişilmiş olur.` : `${san} geri ${y('alır', 'alırsın')}: ${tr.piece(one)} ile ${tr.piece(two)} değişilmiş olur.`) };
  }
  // Nothing more than what is seen: it takes something and does not lose by it, or it swaps like for like.
  if (m.captured && !m.promo && before.gain(m) > 0 && !(back?.captured && back.to === m.to)) {
    const next = after.checked() ? undefined : targets(after, m.to).filter((x) => x.piece.t !== 'k' && VALUE[x.piece.t] >= 3).sort((a, b) => VALUE[b.piece.t] - VALUE[a.piece.t])[0];
    return { say: v.say(`${san} ${v.at(before, { s: m.capturedAt!, piece: m.captured }, 'acc')} alır${next ? ` ve ${v.at(after, next, 'dat')} saldırır` : ''}.`) };
  }
  if (m.captured && m.captured.t !== 'p' && back?.captured && back.to === m.to && VALUE[m.piece.t] === VALUE[m.captured.t]) {
    return { say: v.say(`${san} ile ${tr.on(sq(m.to))} ${y('kendi ', '')}${tr.piece(m.piece.t, 'acc', you ? 'yours' : 'theirs')} ${y('senin ', 'rakibin ')}${tr.piece(m.captured.t, 'ins', you ? 'theirs' : 'yours')} ${y('değiştirir', 'değiştirirsin')}.`) };
  }
  if (!sound(r)) return null;
  if (m.piece.t === 'p' && !m.captured && !m.promo && passed(after, m.to) && stays(line, m.to, after.board[m.to]!, 2)) {
    const left = run(after, m.to)?.steps;
    if (left && left <= 3) return { motif: 'promotion', say: v.say(`${san} ile geçer piyon ilerler; vezir çıkmasına ${tr.count(left)} adım kalır.`) };
  }
  // A loose pawn is worth naming only if it really falls.
  const aim = !m.captured && targets(after, m.to).find((x) => x.piece.t === 'p' && [2, 4].some((i) => line[i]?.move.capturedAt === x.s) && line.slice(0, 2).every((l) => l.after.board[x.s] === x.piece));
  if (aim) return { say: v.say(`${san} ${v.at(after, aim, 'dat')} saldırır.`) };
  return null;
}
