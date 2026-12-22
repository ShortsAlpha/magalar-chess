import { Chess, type Move } from 'chess.js';
import type { Coach, Demo, Scene } from '@shared/classic/coach';
import type { Color, Score } from '@shared/classic/types';

/**
 * Reads the finished Turkish sentences like a strict chess player and holds them against the board and the engine's lines.
 * It shares no reasoning with the coach: moves are replayed and counted here, with chess.js.
 */

type Kind = 'q' | 'r' | 'm' | 'p';
type Bag = Record<Kind, number>;
const kindOf = (t: string): Kind => (t === 'n' || t === 'b' ? 'm' : t as Kind);
const WORTH: Bag = { q: 9, r: 5, m: 3, p: 1 };
const empty = (): Bag => ({ q: 0, r: 0, m: 0, p: 0 });
const pawns = (b: Bag) => (Object.keys(b) as Kind[]).reduce((sum, k) => sum + b[k] * WORTH[k], 0);
const same = (a: Bag, b: Bag) => (Object.keys(a) as Kind[]).every((k) => a[k] === b[k]);
const show = (b: Bag) => `${b.q}Q ${b.r}R ${b.m}M ${b.p}P`;

export function replay(fen: string, ucis: readonly string[]): Move[] {
  const chess = new Chess(fen, { skipValidation: true });
  const out: Move[] = [];
  for (const u of ucis) {
    try { out.push(chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), ...(u[4] ? { promotion: u[4] } : {}) })); } catch { break; }
  }
  return out;
}
/** Net captures of `c`: positive for won, negative for lost. A pawn that queened in these moves is still a pawn when taken. */
function tally(moves: readonly Move[], c: Color): Bag {
  const net = empty();
  const fresh = new Set<string>();
  for (const m of moves) {
    if (m.captured) {
      const s = m.isEnPassant() ? m.to[0] + m.from[1]! : m.to;
      net[fresh.delete(s) ? 'p' : kindOf(m.captured)] += m.color === c ? 1 : -1;
    }
    if (fresh.delete(m.from)) fresh.add(m.to);
    if (m.promotion) fresh.add(m.to);
  }
  return net;
}

const WORDS: [RegExp, Kind | 'k'][] = [[/^vezir/, 'q'], [/^kale/, 'r'], [/^fil/, 'm'], [/^at(?!e)/, 'm'], [/^piyon/, 'p'], [/^şah/, 'k']];
const NUMBERS: Record<string, number> = { bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8 };
const word = (w: string) => WORDS.find(([re]) => re.test(w))?.[1];
function bagOf(words: string): Bag {
  const out = empty();
  let n = 1;
  for (const w of words.toLocaleLowerCase('tr').split(/[\s,]+/)) {
    if (w in NUMBERS) { n = NUMBERS[w]!; continue; }
    const k = word(w);
    if (k && k !== 'k') { out[k] += n; n = 1; }
  }
  return out;
}
/** "bir piyon karşılığında atını kaybedersin" -> what the reader's side (or the other) is said to have won and lost. */
function claimOf(text: string): { foe: boolean; net: Bag } | null {
  const m = /(?:^|; )(rakip )?(?:([^;.:[\]]+?) karşılığında )?([^;.:[\]]+?) (kaybedersin|kaybeder|kaybettin|kaybetti|kazanırsın|kazanır|kazandın|kazandı)(?!\p{L})/iu.exec(text.replace(/^.*(yolda |sonunda |Sonuç: )/u, ''));
  if (!m || /şans/.test(m[3]!)) return null;
  const got = bagOf(m[3]!), given = m[2] ? bagOf(m[2]) : empty();
  if (!pawns(got)) return null;
  const sign = m[4]!.startsWith('kayb') ? -1 : 1;
  const net = empty();
  for (const k of Object.keys(net) as Kind[]) net[k] = sign * (got[k] - given[k]);
  return { foe: !!m[1], net };
}
const cp = (s: Score | undefined, c: Color) => { if (!s) return 0; const v = s.mate !== undefined ? (s.mate > 0 ? 1000 : -1000) : Math.max(-1000, Math.min(1000, s.cp)); return c === 'w' ? v : -v; };
const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const settled = (moves: readonly Move[], k: number) => !(moves[k]?.captured && moves[k - 1]?.captured && moves[k]!.to === moves[k - 1]!.to);

/** Everything wrong with what the coach says about this move to this reader. Empty is what we want. */
export function lies(s: Scene, ply: number, reader: Color, c: Coach): string[] {
  const out: string[] = [];
  const p = s.review.plies[ply]!, side: Color = (ply % 2 === 0) === (s.review.startFen.split(' ')[1] !== 'b') ? 'w' : 'b';
  const now = s.positions[ply]!.fen(), then = s.positions[ply + 1]!.fen();
  const reply = replay(then, s.review.lines[ply + 1]?.[0]?.pv ?? []);
  const best = replay(now, s.review.lines[ply]?.[0]?.pv ?? []);
  const [played] = replay(now, [p.uci]);
  const prior = ply ? replay(s.positions[ply - 1]!.fen(), [s.review.plies[ply - 1]!.uci]) : [];
  const road = [played!, ...reply], gift = [played!, ...replay(then, p.taken?.pv ?? [])];
  const drop = cp(s.review.lines[ply]?.[0]?.score, side) - cp(s.review.lines[ply + 1]?.[0]?.score, side);
  const decided = Math.max(Math.abs(cp(s.review.lines[ply]?.[0]?.score, side)), Math.abs(cp(s.review.lines[ply + 1]?.[0]?.score, side))) >= 700;
  const boards = [new Chess(now, { skipValidation: true }), new Chess(then, { skipValidation: true })];
  const bad = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(p.cls);
  const says = [...c.body.map((x) => ({ at: 'body', text: x.text })), ...(c.cost ? [{ at: 'cost', text: c.cost.text }] : []), ...(c.better ? [{ at: 'better', text: c.better.text }] : [])];

  for (const { at, text } of says) {
    const say = (why: string) => out.push(`${why}: "${text}"`);
    // ---- material: counted from before the move, at a settled point, soon, and borne out by the evaluation
    const claim = claimOf(text);
    if (claim) {
      const who = claim.foe ? other(reader) : reader;
      const [line, reach] = /Hesabın sonunda/.test(text) ? [gift, 15] : [road, 9];
      let hit = -1;
      for (let k = 1; k <= Math.min(line.length, reach) && hit < 0; k++) if (settled(line, k) && same(tally(line.slice(0, k), who), claim.net)) hit = k;
      if (hit < 0) say(`material is not ${show(claim.net)} within ${reach} half-moves`);
      else if (bad) {
        const m = Math.abs(pawns(claim.net));
        if (drop < (decided ? 20 : 45) * m) say(`${m} pawns claimed, the evaluation falls by ${drop}`);
        if (!decided && drop > (m <= 1 ? 300 : 340 * m + 350)) say(`${m} pawns claimed, but the evaluation falls by ${drop}`);
        const end = Math.min(line.length, 11);
        // Half of it at least must still be gone a few moves later, unless that is the middle of an exchange.
        if (!line[end]?.captured && !line[end - 1]?.captured && !line[end - 2]?.captured && pawns(claim.net) < 0 && pawns(tally(line.slice(0, end), who)) > pawns(claim.net) * 0.5) say('it comes back later in the line');
      }
    }
    // ---- moves named: at once, not somewhere down the line
    if (!/hamlede mat|hamle içinde|yerine %|geri almak|biraz daha iyiydi/.test(text)) {
      const lines = at === 'better' ? [best] : bad && !/almalı|vardı|abilirdi|ırdı|erdi|ardı|amazdı|lirdi/.test(text) ? [road] : [road, best, gift];
      for (const [, san] of text.matchAll(/\[\[(.+?)\]\]/g)) {
        const index = Math.min(...lines.map((l) => { const i = l.findIndex((m) => m.san === san); return i < 0 ? 99 : l === best ? i : i - 1; }));
        const far = /sonunda|gelir/.test(text) ? 5 : p.cls === 'brilliant' ? 4 : 2;
        if (index > far) say(`${san} is ${index === 99 ? 'not in the line' : `${index + 1} half-moves away`}`);
      }
    }
    // ---- men named stand there now
    for (const [, square, name] of text.matchAll(/([a-h][1-8])'[td][ea]ki (\p{L}+)/gu)) {
      const k = word(name!);
      if (!boards.some((b) => { const x = b.get(square as 'a1'); return x && (x.type === 'k' ? 'k' : kindOf(x.type)) === k; })) say(`no such man on ${square} now`);
    }
    // ---- single phrases
    if (/bedavaya/.test(text)) {
      const line = /abilirdi|almalı/.test(text) ? best : /alıyor/.test(text) ? road : reply;
      const i = line.findIndex((m) => text.includes(`[[${m.san}]]`) && m.captured);
      if (i < 0 || (line[i + 1]?.captured && line[i + 1]!.to === line[i]!.to)) say('it is not free');
    }
    const guards = /([a-h][1-8])'[td][ea]ki (\p{L}+) koruyordu\.$/u.exec(text);
    if (guards && at === 'better' && best.slice(0, 4).some((m) => m.to === guards[1] || m.from === guards[1])) say('it does not stay there');
    if (/kurtarıyordu\.$|kurtarırdı/.test(text) && best[1]?.captured && best[1].to === best[0]!.to) say('it is taken at once');
    if (/almalıydın?\.$/.test(text) && at === 'better') {
      const [take, back] = best;
      if (!take?.captured) say('there is nothing to take');
      else if (back?.captured && back.to === take.to && WORTH[kindOf(take.piece)] >= WORTH[kindOf(take.captured)] && played?.to !== take.to) say('this is a trade, not a win');
    }
    if (/önü açıldı/.test(text)) {
      const king = boards[0]!.findPiece({ type: 'k', color: side })[0]!;
      if ('def'.includes(king[0]!)) say('the king is in the centre');
    }
    if (/durdurulam|vezir çık/.test(text)) {
      const line = /durdurulamaz|çıkabil/.test(text) ? best : reply;
      if (!line.slice(0, 7).some((m) => m.promotion)) say('no pawn queens soon');
    }
  }
  // ---- lessons
  if (c.lesson?.startsWith('Taşı bırakmadan') && !(reply[0]?.captured)) out.push(`the lesson is about a direct capture, ${reply[0]?.san} is none`);
  // ---- where the lines end
  const ends: [string, Demo | undefined, Move[][]][] = [['why', c.why, bad ? [[played!], [...prior, played!]] : [prior, []]], ['best', c.best, [prior, []]]];
  for (const [name, d, before] of ends) {
    const claimed = d && claimOf(d.end);
    if (!d) continue;
    const line = replay(d.startFen, d.steps.map((x) => x.uci));
    const nets = before.map((b) => tally([...b, ...line], reader));
    if (claimed ? !nets.some((n) => same(n, claimed.net)) : false) out.push(`${name} ends with ${nets.map(show).join(' or ')}, not "${d.end}"`);
    if (/vezir çıktı/.test(d.end) !== line.some((m, i) => m.promotion === 'q' && !line.slice(i + 1).some((x) => x.captured && x.to === m.to)) && !/mat/.test(d.end) && d.end) {
      if (/vezir çıktı/.test(d.end)) out.push(`${name}: nobody queened, "${d.end}"`);
    }
  }
  return out;
}

/** The same for a sentence of the story or a card: what it says was lost must have been lost in the game itself. */
export function untold(s: Scene, text: string): string | null {
  const m = /^(?:Son dönüm noktası: )?(\d+)\. hamlede .+?\[\[(.+?)\]\] ile (.+? kaybetti)/u.exec(text);
  const claim = m && claimOf(m[3]!);
  if (!m || !claim) return null;
  const all = replay(s.review.startFen, s.review.plies.map((p) => p.uci));
  const i = s.review.plies.findIndex((p, k) => p.san === m[2] && s.positions[k]!.full === Number(m[1]));
  const side = all[i]!.color as Color;
  for (let k = 1; k <= 9; k++) if (same(tally(all.slice(i, i + k), side), claim.net)) return null;
  return `not lost in the game: "${text}"`;
}
