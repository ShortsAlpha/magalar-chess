import { Chess, validateFen } from 'chess.js';
import { answerTo, collectMoves, FINISH, type ChooseStep, type CollectStep, type FinishStep, type Lesson, type MoveStep, type Step } from '@shared/classic/school/lesson';
import { chanceFor, mateFor } from '@shared/classic/maths';
import { at, other, Pos, sq, uciOf, walk } from '@shared/classic/pos';
import * as tr from '@shared/classic/tr';
import type { Color, EngineLine, PieceType, Square, Uci } from '@shared/classic/types';
import type { Search, UciEngine } from '../../client/src/classic/engine/uci';
import { openNodeEngine } from './engine';

/**
 * Holds a lesson against the rules, the engine and the board its sentences talk about (docs/SCHOOL.md section 2.2).
 * Everything found is returned as text, with the engine's own list where that helps whoever writes the lesson.
 */

/** Winning chance that counts as "just as good". */
const SAME = 5;
/** Searches are limited by nodes, never by time. `quick` is enough where nothing comes near the limit, `deep` settles the rest. */
const NODES = { quick: 40_000, deep: 300_000, one: 100_000, mate: 1_000_000, mine: 60_000, theirs: 30_000 };
export const LONGEST = 240;

// ---- a few engines side by side ----

export class Engines {
  private free: UciEngine[] = [];
  private waiting: ((e: UciEngine) => void)[] = [];
  private constructor(private all: UciEngine[]) { this.free = [...all]; }
  static async open(n: number): Promise<Engines> { return new Engines(await Promise.all(Array.from({ length: n }, openNodeEngine))); }
  /** Always from an empty memory, so that a run never depends on the one before. */
  async search(job: Search): Promise<EngineLine[]> {
    const engine = this.free.pop() ?? await new Promise<UciEngine>((take) => this.waiting.push(take));
    try {
      await engine.reset();
      return (await engine.search(job)).lines;
    } finally {
      const next = this.waiting.shift();
      if (next) next(engine); else this.free.push(engine);
    }
  }
  close(): void { this.all.forEach((e) => e.close()); }
}

// ---- positions ----

function illegal(fen: string): string[] {
  const out: string[] = [];
  const valid = validateFen(fen);
  if (!valid.ok) return [`FEN: ${valid.error}`];
  const pos = Pos.from(fen);
  for (const c of ['w', 'b'] as const) {
    const n = pos.count(c);
    if (n.k !== 1) out.push(`${n.k} kings for ${c}`);
    const extra = Math.max(0, n.q - 1) + Math.max(0, n.r - 2) + Math.max(0, n.b - 2) + Math.max(0, n.n - 2);
    if (n.p + extra > 8) out.push(`${c} has more men than a game can give`);
    // Each pawn needs captures to change files; all of them together no more than the other side has lost.
    const files = Array.from({ length: 8 }, (_, f) => pos.squares(c).filter((s) => pos.piece(s)!.t === 'p' && (s & 7) === f).length);
    const doubled = files.reduce((sum, x) => sum + Math.max(0, x - 1), 0);
    if (doubled > 16 - pos.squares(other(c)).length) out.push(`${c} has more doubled pawns than captures`);
  }
  if (pos.checked(other(pos.turn))) out.push('the side that has just moved stands in check');
  if (pos.attackers(pos.king(pos.turn), other(pos.turn)).length > 2) out.push('three men give check');
  for (const [right, king, rook] of [['K', 'e1', 'h1'], ['Q', 'e1', 'a1'], ['k', 'e8', 'h8'], ['q', 'e8', 'a8']] as const) {
    if (!pos.castling.includes(right)) continue;
    const c = right < 'a' ? 'w' : 'b', k = pos.piece(at(king)), r = pos.piece(at(rook));
    if (k?.t !== 'k' || k.c !== c || r?.t !== 'r' || r.c !== c) out.push(`castling right ${right} without king and rook at home`);
  }
  return out;
}

/** All boards of a line, the first one included. Complains where a move is not legal. */
function boards(fen: string, line: readonly Uci[], out: string[], what: string): Pos[] {
  const start = Pos.from(fen), steps = walk(start, line);
  if (steps.length < line.length) out.push(`${what}: ${line[steps.length]} is not legal after ${line.slice(0, steps.length).join(' ') || 'the start'}`);
  return [start, ...steps.map((s) => s.after)];
}

// ---- texts ----

const NOUNS: [RegExp, PieceType | 'any'][] = [
  [/^vezir/, 'q'], [/^kale(?!m)/, 'r'], [/^fil/, 'b'], [/^at(?:|ı|ın|ını|ının|ına|ından|ınla|ıyla|a|tan|la|ta|ımız|lar\p{L}*)$/u, 'n'], [/^piyon/, 'p'], [/^şah/, 'k'], [/^taş/, 'any'],
];
const noun = (w: string) => NOUNS.find(([re]) => re.test(w.toLocaleLowerCase('tr')))?.[1];
const FOREIGN = /(?<!\p{L})(check|checkmate|mate|fork|pin|skewer|castle|castling|blunder|opening|knight|bishop|rook|queen|king|pawn|endgame|opposition|opozisyon|deflection|decoy|discovered|stalemate|promotion)(?!\p{L})/iu;
const INSTRUMENTAL = ['', 'le', 'yle', 'le', 'le', 'le', 'yla', 'yle', 'le'];
const endings = (s: Square): Set<string> => new Set([
  ...[tr.on(s), tr.the(s), tr.to(s), tr.from(s), tr.of(s)].map((x) => x.slice(3)), INSTRUMENTAL[Number(s[1])]!,
]);

/** `scene`: the boards somebody sees while this is said. */
export function misspoken(text: string, scene: readonly Pos[], reader: Color, longest = LONGEST): string[] {
  const out: string[] = [];
  const say = (why: string) => out.push(`${why}: "${text}"`);
  if (!text.trim()) return ['an empty text'];
  if (text.length > longest) say(`${text.length} characters, ${longest} allowed`);
  if (text !== text.trim() || / {2}/.test(text)) say('stray spaces');
  if (/[’‘—–]|\p{Extended_Pictographic}/u.test(text)) say('typographic quotes, dashes or emojis');
  if ((text.match(/!/g) ?? []).length > 1) say('more than one exclamation mark');
  const foreign = FOREIGN.exec(text);
  if (foreign) say(`"${foreign[0]}" has a Turkish word`);
  const plain = text.replace(/\[\[.+?\]\]/g, '…');
  for (const [, s, end] of plain.matchAll(/(?<![\p{L}\d])([a-h][1-8])'?(\p{L}+)/gu)) {
    const right = endings(s as Square), place = tr.on(s as Square).slice(3);
    if (!plain.includes(`${s}'${end}`)) say(`${s}${end} without an apostrophe`);
    else if (!right.has(end!) && !end!.startsWith(`${place}ki`)) say(`${s}'${end} is wrong Turkish, one of ${[...right].join(', ')}`);
  }
  for (const [, san] of text.matchAll(/\[\[(.+?)\]\]/g)) {
    if (scene.length && !scene.some((p) => p.moves().some((m) => p.san(m) === san))) say(`${san} is not a legal move here`);
  }
  // ---- men named stand there: "rakibin e5'teki atı", "e4 piyonu"
  const stands = (s: string, t: PieceType | 'any', c?: Color) => scene.some((p) => { const x = p.piece(at(s)); return !!x && (t === 'any' || x.t === t) && (!c || x.c === c); });
  // "f7'deki mat" names no man.
  for (const m of plain.matchAll(/(?:(rakibin|beyazın|siyahın) )?([a-h][1-8])'[td][ea]ki(?! mat)((?: [\p{L}\d']+){1,3})/giu)) {
    const kind = m[3]!.trim().split(' ').map(noun).find(Boolean);
    const whose = m[1]?.toLocaleLowerCase('tr');
    const c = !whose ? undefined : whose === 'rakibin' ? other(reader) : whose === 'beyazın' ? 'w' : 'b';
    if (!kind) say(`what stands on ${m[2]}? Name the piece right after it`);
    else if (!stands(m[2]!, kind, c)) say(`no such man on ${m[2]}`);
  }
  for (const [, s, w] of plain.matchAll(/(?<![\p{L}\d])([a-h][1-8]) (\p{L}+)/gu)) {
    // "e4 piyonu", but not "b1 kalenin yolu".
    const kind = /^(piyon|at|fil|kales|vezir)(u|ı|i)(n[ıiu]|na|ne)?$/u.test(w!) ? noun(w!) : undefined;
    if (kind && !stands(s!, kind)) say(`no such man on ${s}`);
  }
  // ---- "f3'teki at e5'i koruyor", "d4'teki fil h8'deki kaleye saldırıyor", "e5'teki korumasız at"
  for (const [, a, b, verb] of plain.matchAll(/([a-h][1-8])'[td][ea]ki \p{L}+(?: de| da| hem)? ([a-h][1-8])'(?:y?[ıiuü]|y?[ea]|[td][ea]ki \p{L}+) ((?:koru|saldır)\p{L}*)/gu)) {
    if (/^(korum[auıiü]|saldırm)/.test(verb!)) continue;
    if (!scene.some((p) => p.piece(at(a!)) && p.attackers(at(b!), p.piece(at(a!))!.c).includes(at(a!)))) say(`${a} does not reach ${b}`);
  }
  for (const [, s] of plain.matchAll(/([a-h][1-8])'[td][ea]ki (?:korumasız|bedava) /gu)) {
    if (!scene.some((p) => { const x = p.piece(at(s!)); return x && !p.attackers(at(s!), x.c).length; })) say(`${s} is protected`);
  }
  if (/^(Şah mat|Mat)[.,:]/.test(text) && !scene.some((p) => p.mated())) say('nobody is mated');
  if (/^Pat[.,:]/.test(text) && !scene.some((p) => p.stalemated())) say('nobody is stalemated');
  return out;
}

// ---- moves ----

/** A rook or bishop where the queen is accepted may be as good and is still sent back with "Burada vezir ol", see `answerTo`. */
const smaller = (m: Uci, good: readonly Uci[]) => m.length === 5 && 'rb'.includes(m[4]!) && good.includes(`${m.slice(0, 4)}q`);
const key = (us: Iterable<Uci>) => [...us].sort().join(' ');
/** Mate in at most n for the side to move, by trying everything. */
export function forcedMates(pos: Pos, n: number): Uci[] {
  const mates = (p: Pos, left: number): boolean => p.moves().some((m) => leads(p.play(m), left));
  const leads = (next: Pos, left: number): boolean => {
    if (left === 1 && !next.checked()) return false;
    const replies = next.moves();
    if (!replies.length) return next.checked();
    return left > 1 && replies.every((r) => mates(next.play(r), left - 1));
  };
  return pos.moves().filter((m) => leads(pos.play(m), n)).map(uciOf);
}

async function ruleMoves(step: MoveStep, engines: Engines): Promise<Uci[]> {
  const pos = Pos.from(step.fen), moves = pos.moves(), rule = step.rule!;
  const those = (ok: (m: (typeof moves)[number]) => boolean) => moves.filter(ok).map(uciOf);
  if (typeof rule === 'object') {
    if (rule.mate <= 2) return forcedMates(pos, rule.mate);
    const lines = await engines.search({ startFen: step.fen, lines: Math.min(moves.length, Object.keys(step.good).length + 3), nodes: NODES.mate });
    return lines.filter((l) => { const n = mateFor(l.score, pos.turn); return n !== null && n > 0 && n <= rule.mate; }).map((l) => l.pv[0]!);
  }
  switch (rule) {
    case 'check': return those((m) => pos.play(m).checked());
    case 'safeCheck': return those((m) => { const next = pos.play(m); return next.checked() && !next.takers(m.to).length; });
    case 'castle': return those((m) => m.piece.t === 'k' && Math.abs(m.to - m.from) === 2);
    case 'centre': return those((m) => m.piece.t === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(sq(m.to)));
    case 'develop': return those((m) => {
      const home = { n: 'bg', b: 'cf' }[m.piece.t as 'n' | 'b'], from = sq(m.from), to = sq(m.to);
      return !!home?.includes(from[0]!) && from[1] === (pos.turn === 'w' ? '1' : '8') && !'ah'.includes(to[0]!) && !pos.play(m).exchange(m.to);
    });
    case 'escape': return pos.checked() ? moves.map(uciOf) : [];
    case 'capture': return those((m) => !!m.captured);
    case 'promote': return those((m) => m.promo === 'q');
    case 'mate': return those((m) => pos.play(m).mated());
  }
}

const listed = (lines: readonly EngineLine[], c: Color) => lines.map((l) => {
  const n = mateFor(l.score, c);
  return `${l.pv[0]} ${chanceFor(l.score, c).toFixed(0)}%${n === null ? '' : ` #${n}`} (${l.pv.slice(1, 5).join(' ')})`;
}).join(', ');

/** Winning chance of the side to move after one given move. */
async function worth(engines: Engines, fen: string, move: Uci, nodes: number): Promise<number> {
  const [line] = await engines.search({ startFen: fen, only: [move], nodes });
  return line ? chanceFor(line.score, Pos.from(fen).turn) : 50;
}

interface Verdict { move: Uci; good: boolean; value: number; why: string }
/** Asks twice when a verdict is wrong or close: moves far from the limit need no long look. */
async function settle(judge: (nodes: number) => Promise<{ best: number; told: string; verdicts: Verdict[] }>, same = SAME): Promise<string[]> {
  for (const nodes of [NODES.quick, NODES.deep]) {
    const { best, told, verdicts } = await judge(nodes);
    const gap = (v: Verdict) => (v.good ? v.value - (best - same) : best - same - v.value);
    if (nodes === NODES.quick && verdicts.some((v) => gap(v) < (v.good ? 3 : 8))) continue;
    return verdicts.filter((v) => (v.good ? gap(v) < 0 : gap(v) <= 0)).map((v) => `${v.move} ${v.why} (${v.value.toFixed(0)}%); the engine: ${told}`);
  }
  return [];
}

const strongest = (fen: string, good: readonly Uci[], bad: readonly Uci[], engines: Engines) => settle(async (nodes) => {
  const pos = Pos.from(fen), count = pos.moves().length;
  const lines = await engines.search({ startFen: fen, lines: Math.min(count, good.length + 2 + 2 * good.filter((m) => m.endsWith('q')).length), nodes });
  const values = new Map(lines.map((l) => [l.pv[0]!, chanceFor(l.score, pos.turn)]));
  const best = Math.max(...values.values());
  for (const m of [...good, ...bad]) if (!values.has(m)) values.set(m, await worth(engines, fen, m, Math.min(nodes, NODES.one)));
  return {
    best, told: listed(lines, pos.turn),
    verdicts: [...values].filter(([m]) => !smaller(m, good)).map(([move, value]): Verdict => ({
      move, value, good: good.includes(move), why: good.includes(move) ? 'is not good enough' : bad.includes(move) ? 'is called wrong but is not' : 'is just as good',
    })),
  };
});

/** Are these moves as good (or as bad) as somebody says? The best one is looked up. */
const judged = (fen: string, moves: readonly { move: Uci; good: boolean }[], engines: Engines, same = SAME) => settle(async (nodes) => {
  const lines = await engines.search({ startFen: fen, nodes }), turn = Pos.from(fen).turn, best = chanceFor(lines[0]!.score, turn);
  const verdicts: Verdict[] = [];
  for (const m of moves) {
    const value = lines[0]!.pv[0] === m.move ? best : await worth(engines, fen, m.move, Math.min(nodes, NODES.one));
    verdicts.push({ ...m, value, why: m.good ? 'is not good enough' : 'is no mistake' });
  }
  return { best, told: listed(lines, turn), verdicts };
}, same);

/** Wrong moves that end or lose the game at once must not get a general answer that misses it. */
function unanswered(step: MoveStep): string[] {
  const pos = Pos.from(step.fen), out: string[] = [], speaks = (t: string) => /(?<!\p{L})mat(?!e)/iu.test(t);
  for (const m of pos.moves()) {
    const uci = uciOf(m), after = pos.play(m), { ok, text } = answerTo(step, uci);
    if (after.mated() && !ok) out.push(`${uci} mates, but the answer is "${text}"`);
    if (ok || step.bad?.[uci]) continue;
    if (after.stalemated()) { out.push(`${uci} is stalemate and has no answer of its own`); continue; }
    // Where the whole step is about that threat, `otherwise` may say so for all of them.
    const mate = after.moves().find((r) => after.play(r).mated());
    if (mate && !speaks(text) && !text.includes(uciOf(mate).slice(2, 4))) out.push(`${uci} allows mate by ${uciOf(mate)}, but the answer is "${text}"`);
  }
  return out;
}

async function proveMove(step: MoveStep, reader: Color, engines: Engines, grade: number): Promise<string[]> {
  const out: string[] = [];
  const good = Object.keys(step.good), bad = Object.keys(step.bad ?? {}), all = Pos.from(step.fen).moves().map(uciOf);
  if (!good.length) return ['no accepted move'];
  for (const m of [...good, ...bad]) if (!all.includes(m)) out.push(`${m} is not legal here`);
  for (const m of bad) if (good.includes(m)) out.push(`${m} is both right and wrong`);
  if (out.length) return out;

  if (step.rule) {
    const opening = ['centre', 'develop', 'castle'].includes(step.rule as string);
    if (grade > (opening ? 2 : 1) && typeof step.rule !== 'object' && step.rule !== 'mate') out.push(`the rule "${step.rule}" is not for class ${grade}`);
    // Many first moves are playable. None that we praise may be a real mistake.
    if (opening && grade === 2) out.push(...await judged(step.fen, good.map((move) => ({ move, good: true })), engines, 2 * SAME));
    const want = (await ruleMoves(step, engines)).filter((m) => step.rule !== 'promote' || !smaller(m, good));
    if (key(want) !== key(good)) out.push(`the task is ${JSON.stringify(step.rule)}: that is ${key(want) || 'impossible'}, accepted is ${key(good)}`);
  } else out.push(...await strongest(step.fen, good, bad, engines));

  const after = (m: Uci, rest: readonly Uci[] = []) => boards(step.fen, [m, ...rest], out, `after ${m}`);
  good.forEach((m, i) => out.push(...misspoken(step.good[m]!, after(m, i ? [] : step.then), reader)));
  for (const m of bad) out.push(...misspoken(step.bad![m]!, after(m, step.punish?.[m]), reader));
  for (const [m, line] of Object.entries(step.punish ?? {})) {
    if (!bad.includes(m)) { out.push(`${m} is answered on the board, but not in \`bad\``); continue; }
    const next = after(m, line);
    if (!line.length || next.length < 2 + line.length) continue;
    out.push(...(await judged(next[1]!.fen(), [{ move: line[0]!, good: true }], engines)).map((p) => `the answer to ${m}: ${p}`));
  }
  out.push(...unanswered(step));
  out.push(...misspoken(step.otherwise, [Pos.from(step.fen)], reader), ...misspoken(step.hint, [Pos.from(step.fen)], reader));
  return out;
}

/** The fewest moves that pick up everything; null when it cannot be done. */
export function fewest(step: CollectStep): { best: number | null; traps: boolean } {
  const start = { fen: step.fen, at: step.from, left: step.targets };
  const seen = new Set<string>();
  let layer = [start], traps = false;
  for (let n = 1; layer.length && n <= 24; n++) {
    const next: typeof layer = [];
    for (const x of layer) {
      for (const m of collectMoves(x.fen, x.at)) {
        if (step.caught && m.caught) { traps = true; continue; }
        const left = x.left.filter((s) => s !== m.to);
        if (!left.length) return { best: n, traps };
        const id = `${m.fen.split(' ')[0]} ${left.join('')}`;
        if (!seen.has(id)) { seen.add(id); next.push({ fen: m.fen, at: m.to, left }); }
      }
    }
    layer = next;
  }
  return { best: null, traps };
}

function proveCollect(step: CollectStep): string[] {
  const out: string[] = [];
  const pos = Pos.from(step.fen);
  if (pos.piece(at(step.from))?.c !== pos.turn) return [`no man of the side to move on ${step.from}`];
  if (!step.targets.length || new Set(step.targets).size !== step.targets.length || step.targets.includes(step.from)) out.push('targets are missing, double or already reached');
  for (const s of step.targets) if (pos.piece(at(s))?.c === pos.turn) out.push(`${s} is held by an own man`);
  const { best, traps } = fewest(step);
  if (best !== step.best) out.push(best === null ? 'cannot be collected' : `takes ${best} moves, not ${step.best}`);
  if (step.caught && !traps) out.push('no forbidden square is ever in reach');
  return out;
}

async function proveChoose(step: ChooseStep, engines: Engines): Promise<string[]> {
  const out: string[] = [];
  const right = step.options.filter((o) => o.right);
  if (right.length !== 1) out.push(`${right.length} right options`);
  if (step.options.length < 2 || step.options.length > 4) out.push(`${step.options.length} options`);
  if (new Set(step.options.map((o) => o.text)).size !== step.options.length) out.push('two options are the same');
  const all = Pos.from(step.fen).moves().map(uciOf);
  for (const o of step.options) if (o.move && !all.includes(o.move)) out.push(`${o.move} is not legal here`);
  if (out.length || !step.options.some((o) => o.move)) return out;
  // Only the moves on offer are asked about: another one may be as good as long as it is not among them.
  return judged(step.fen, step.options.flatMap((o) => (o.move ? [{ move: o.move, good: !!o.right }] : [])), engines);
}

async function proveFinish(step: FinishStep, engines: Engines): Promise<string[]> {
  // The goal has to be reachable, not easy: a second try thinks longer for my side.
  const quick = await playOut(step, engines, NODES.mine);
  return quick.length ? playOut(step, engines, NODES.deep) : quick;
}
async function playOut(step: FinishStep, engines: Engines, nodes: number): Promise<string[]> {
  if (step.goal === 'mate') {
    const [line] = await engines.search({ startFen: step.fen, nodes: NODES.deep });
    const n = line && mateFor(line.score, step.side);
    if (n && n > 0 && n <= step.moves) return [];
  }
  // Both sides by the engine, as far as the step allows.
  let pos = Pos.from(step.fen), mine = 0;
  const seen = [pos];
  for (;;) {
    if (pos.mated()) return pos.turn !== step.side && step.goal !== 'draw' ? [] : [`${step.goal}: the wrong side is mated`];
    if (pos.stalemated() || new Chess(pos.fen()).isInsufficientMaterial()) return step.goal === 'draw' ? [] : [`${step.goal}: it ends in a draw`];
    const [line] = await engines.search({ startFen: pos.fen(), nodes: pos.turn === step.side ? nodes : NODES.theirs });
    if (mine === step.moves && pos.turn === step.side) {
      const v = chanceFor(line!.score, step.side);
      if (step.goal === 'mate') return [`no mate within ${step.moves} moves; the engine: ${listed([line!], step.side)}`];
      return v >= FINISH[step.goal] ? [] : [`${step.goal}: only ${v.toFixed(0)}% after ${mine} moves`];
    }
    const move = pos.move(line!.pv[0]!)!;
    const next = pos.play(move);
    if (pos.turn === step.side) {
      mine++;
      if (step.goal === 'win' && move.promo === 'q' && !next.takers(move.to).length) return [];
    }
    pos = next;
    seen.push(pos);
    if (step.goal === 'draw' && seen.filter((p) => p.key() === pos.key()).length > 2) return [];
  }
}

// ---- one lesson ----

const SQUARE = /^[a-h][1-8]$/;
export async function proveStep(step: Step, engines: Engines, grade: number): Promise<string[]> {
  if (step.t === 'puzzles') {
    const out = misspoken(step.text, [], 'w');
    if (!step.themes.length) out.push('no themes');
    if (step.from >= step.to || step.to - step.from < 100) out.push('a range of less than 100');
    if (step.count < 3 || step.count > 8) out.push(`${step.count} puzzles`);
    return out;
  }
  const out = illegal(step.fen);
  if (out.length) return out;
  const start = Pos.from(step.fen), reader = step.side ?? start.turn;
  for (const a of step.arrows ?? []) if (!SQUARE.test(a.from) || !SQUARE.test(a.to) || a.from === a.to) out.push(`arrow ${a.from}-${a.to}`);
  for (const m of step.marks ?? []) if (!SQUARE.test(m.square)) out.push(`mark ${m.square}`);
  const scene = step.t === 'tell' ? boards(step.fen, step.line ?? [], out, 'line') : [start];
  out.push(...misspoken(step.text, scene, reader));
  if (step.t === 'tell' && !/(?<!\p{L})mat(?!e)/iu.test(step.text)) {
    for (const p of new Set([start, scene.at(-1)!])) { const mate = forcedMates(p, 1)[0]; if (mate) out.push(`${mate} mates at once and she does not mention it`); }
  }
  switch (step.t) {
    case 'move': out.push(...await proveMove(step, reader, engines, grade)); break;
    case 'collect': out.push(...proveCollect(step), ...(step.caught ? misspoken(step.caught, scene, reader) : [])); break;
    case 'choose':
      for (const o of step.options) {
        const seen = boards(step.fen, o.move ? [o.move] : [], out, 'option');
        out.push(...misspoken(o.text, seen, reader, 90), ...misspoken(o.why, seen, reader));
      }
      out.push(...await proveChoose(step, engines));
      break;
    case 'finish': out.push(...misspoken(step.hint, scene, reader), ...await proveFinish(step, engines)); break;
  }
  return out;
}

/** How often the lesson has the player do something. */
export const doings = (l: Lesson): number =>
  l.steps.reduce((n, s) => n + (s.t === 'puzzles' ? s.count : s.t === 'collect' ? s.best : s.t === 'finish' ? 3 : s.t === 'tell' ? 0 : 1), 0);
