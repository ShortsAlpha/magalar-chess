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

const board = (fen: string) => new Chess(fen, { skipValidation: true });
/** The same board with the other side to move. */
const passed = (fen: string) => { const f = fen.split(' '); f[1] = f[1] === 'w' ? 'b' : 'w'; f[3] = '-'; return board(f.join(' ')); };
const mates = (c: Chess, after: (m: Move) => boolean): Move[] => c.moves({ verbose: true }).filter((m) => { const n = board(m.after); return n.isCheckmate() || (n.isCheck() && after(m)); });
const col = (sq: string) => sq.charCodeAt(0) - 97, row = (sq: string) => Number(sq[1]) - 1;
/** Whether a king alone can stop a pawn on a free file, by trying every way: no counting of distances. */
function catches(king: string, pawn: string, c: Color, pawnMoves: boolean): boolean {
  const up = c === 'w' ? 1 : -1, last = c === 'w' ? 7 : 0;
  let ks = new Set([`${col(king)},${row(king)}`]), r = row(pawn), turn = pawnMoves;
  for (let n = 0; n < 16; n++) {
    if (turn) {
      if (r === last) return false;
      r += up * (r === (c === 'w' ? 1 : 6) ? 2 : 1);
    } else {
      const next = new Set<string>();
      for (const k of ks) for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) { const [x, y] = k.split(',').map(Number) as [number, number]; if (x + a >= 0 && x + a < 8 && y + b >= 0 && y + b < 8) next.add(`${x + a},${y + b}`); }
      ks = next;
      if (ks.has(`${col(pawn)},${r}`)) return true;
      if (r === last) return false;
    }
    turn = !turn;
  }
  return false;
}
const JUMPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]] as const;

/** The sentences that name a reason without material. `best`: the text is about the better move, else about the answer. */
function reasons(text: string, x: { now: string; then: string; played: Move; reply: Move[]; best: Move[]; road: Move[]; reader: Color }): string[] {
  const out: string[] = [];
  const { played } = x, side = played.color, foe = other(side);
  const would = /(saldırırdı|ederdi|bağlardı|saldırıyordu|çekilirdi|abilirdin?|alırdı|yolunu kapatıyordu)/.test(text);
  const after = (san: string): { move: Move; from: string } | null => {
    for (const [l, start] of (would ? [[x.best, x.now]] : [[x.reply, x.then], [x.road, x.now]]) as [Move[], string][]) { const i = l.slice(0, 5).findIndex((m) => m.san === san); if (i >= 0) return { move: l[i]!, from: i ? l[i - 1]!.after : start }; }
    return null;
  };
  const sans = [...text.matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]!);
  const men = [...text.matchAll(/(rakibin )?([a-h][1-8])'[td][ea]ki (\p{L}+)/gu)].map((m) => ({ foe: !!m[1], s: m[2]!, name: m[3]!, i: m.index }));

  const threat = /\[\[([^\]]+)\]\] mat tehdit ederd?i?(?:: sırada \[\[([^\]]+)\]\])?/.exec(text);
  if (threat) {
    const at = after(threat[1]!);
    const free = at && passed(at.move.after);
    const all = free ? mates(free, (m) => { const n = board(m.after); return n.moves({ verbose: true }).every((r) => mates(board(r.after), () => false).length > 0); }) : [];
    const named = threat[2] ? all.find((m) => m.san === threat[2]) : all[0];
    if (!named) out.push('there is no such mate threat');
    else if (threat[2] && /sonraki hamle de mat/.test(text) === board(named.after).isCheckmate()) out.push('mate comes at another move');
  }
  if (/saldır(ır|ırdı|ıyor|ıyordu)(?!\p{L})/u.test(text) && !/önce|kapana/i.test(text)) {
    // The last move named before the word is the one that attacks.
    const stop = text.search(/saldır/);
    const san = [...text.slice(0, stop).matchAll(/\[\[(.+?)\]\]/g)].at(-1)?.[1];
    const at = san ? after(san) : null;
    if (san && at) {
      const b = board(at.move.after), open = /yoldan çekil/.test(text);
      const preys = men.filter((m) => m.i < stop && b.get(m.s as 'a1') && b.get(m.s as 'a1')!.color !== at.move.color);
      if (!preys.length && !/şah/.test(text)) out.push('attacks nothing that stands there');
      for (const m of preys) { const by = b.attackers(m.s as 'a1', at.move.color); if (open ? !by.some((s) => s !== at.move.to) : !by.includes(at.move.to) && !(at.move.captured && m.s === at.move.to)) out.push(`${san} does not attack ${m.s}`); }
    }
  }
  const nail = /\[\[([^\]]+)\]\] (?:rakibin )?([a-h][1-8])'[td][ea]ki \p{L}+ şaha bağla/u.exec(text);
  if (nail) {
    const at = after(nail[1]!);
    if (!at) out.push('the pinning move is not in the line');
    else {
      const b = board(at.move.after), c = at.move.color, king = b.findPiece({ type: 'k', color: other(c) })[0]!;
      const was = b.attackers(king, c).includes(at.move.to);
      b.remove(nail[2] as 'a1');
      if (was || !b.attackers(king, c).includes(at.move.to)) out.push(`no pin on ${nail[2]}`);
    }
  }
  const guard = /([a-h][1-8])'[td][ea]ki \p{L}+ ([a-h][1-8])'\p{L}+ koruyordu; oynayınca/u.exec(text);
  if (guard && (guard[1] !== played.from || !board(x.now).attackers(guard[2] as 'a1', side).includes(played.from) || board(x.then).attackers(guard[2] as 'a1', side).includes(played.to))) out.push('it did not guard that, or still does');
  if (/mümkün oldu/.test(text) && (x.reply[0]?.san !== sans.at(-1) || !x.reply[0]?.captured)) out.push('that is not the answer');
  if (/yolu açıldı/.test(text)) {
    const by = men.find((m) => board(x.then).get(m.s as 'a1')?.color === foe)?.s;
    if (!by || !x.reply[0] || !board(x.then).attackers(x.reply[0].to, foe).includes(by as 'a1') || board(x.now).attackers(x.reply[0].to, foe).includes(by as 'a1')) out.push('no line was opened there');
  }
  // Takes on the square it says.
  for (const m of text.matchAll(/\[\[([^\]]+)\]\] (?:ile )?(?:rakibin )?([a-h][1-8])'[td][ea]ki \p{L}+ (?:bedavaya )?(?:alır|alırdı|alıyor|alırsın|alıyorsun|almalıydın?|alabilirdin?)(?!\p{L})/gu)) {
    const line = [...x.reply, ...x.best, ...x.road].find((y) => y.san === m[1]);
    if (!line?.captured || (line.to !== m[2] && !line.isEnPassant())) out.push(`${m[1]} takes nothing on ${m[2]}`);
  }
  if (/yetişe/.test(text)) {
    const s = men[0]?.s, p = s ? board(x.then).get(s as 'a1') : undefined;
    const kings = (fen: string, c: Color) => board(fen).findPiece({ type: 'k', color: c })[0]!;
    if (!s || p?.type !== 'p') out.push('there is no such pawn');
    else if (p.color === foe ? catches(kings(x.then, side), s, foe, true) || !catches(kings(x.now, side), s, foe, false) : catches(kings(x.now, foe), s, side, true) || !catches(kings(x.then, foe), s, side, false)) out.push('the race with the pawn goes the other way');
  }
  const left = /(bir|iki|üç) adım kal/.exec(text);
  if (left) {
    const at = /geçer piyon/.test(text) ? x.reply[0] : null;
    const s = at ? at.to : men[0]!.s, b = board(at ? at.after : x.then), up = b.get(s as 'a1')?.color === 'w' ? 1 : -1;
    const steps = Math.abs((up > 0 ? 7 : 0) - row(s));
    if (b.get(s as 'a1')?.type !== 'p' || steps !== NUMBERS[left[1]!]) out.push('the pawn is not that near');
    for (let r = row(s) + up; r >= 0 && r < 8; r += up) {
      if (b.get(`${s[0]}${r + 1}` as 'a1')) out.push('the way of the pawn is not free');
      for (const f of [-1, 1]) { const z = b.get(`${String.fromCharCode(97 + col(s) + f)}${r + 1}` as 'a1'); if (z?.type === 'p' && z.color !== b.get(s as 'a1')!.color) out.push('that is no passed pawn'); }
    }
  }
  if (/başladığı kareye/.test(text) && !(({ n: 'bg', b: 'cf' } as Record<string, string>)[played.piece]?.includes(played.to[0]!) && played.to[1] === (side === 'w' ? '1' : '8') && played.from[1] !== played.to[1])) out.push('it did not begin there');
  const rim = /([a-h][1-8])'[td][ea]n yalnız (\p{L}+) kareye bakar/u.exec(text);
  if (rim && (played.piece !== 'n' || rim[1] !== played.to || JUMPS.filter(([a, b]) => col(played.to) + a >= 0 && col(played.to) + a < 8 && row(played.to) + b >= 0 && row(played.to) + b < 8).length !== NUMBERS[rim[2]!])) out.push('the knight sees another number of squares');
  const run = /art arda (\p{L}+) şah/u.exec(text);
  if (run) { const n = NUMBERS[run[1]!]!; if (x.reply[0]?.san !== sans[0] || ![...Array(n).keys()].every((i) => /[+#]$/.test(x.reply[i * 2]?.san ?? ''))) out.push('not that many checks in a row'); }
  if (/vezirleri değiştirir/.test(text) && !(x.reply[0]?.captured === 'q' && x.reply[0].piece === 'q' && x.reply[1]?.captured === 'q' && x.reply[1].to === x.reply[0].to)) out.push('the queens do not come off');
  if (/önde ol(an|duğun)/.test(text)) { const c = x.reply[0]!.color, n = weigh(x.then, c); if (n < 3) out.push('nobody is ahead there'); }
  if (/değişilmiş olur/.test(text)) {
    const [a, b] = [played.captured, x.reply[0]?.captured];
    const names = [...text.matchAll(/(?<!\p{L})(at|fil|kale|vezir)(?:lar|ler)?(?= ile| değişilmiş)/gu)].map((m) => m[1]!);
    const want = [a, b].map((t) => ({ n: 'at', b: 'fil', r: 'kale', q: 'vezir', p: 'piyon', k: '' })[t ?? 'k']);
    if (x.reply[0]?.to !== played.to || !names.every((n) => want.includes(n)) || (names.length === 1 && a !== b)) out.push('that was not the trade');
  }
  const swap = /\[\[([^\]]+)\]\] ile ([a-h][1-8])'[td][ea] (?:kendi )?(\p{L}+) (?:senin |rakibin )(\p{L}+) değiştirir/u.exec(text);
  if (swap) { const [a, b] = x.reply; if (!a || a.san !== swap[1] || a.to !== swap[2] || !b?.captured || b.to !== a.to || kindOf(a.piece) !== word(swap[3]!) || kindOf(a.captured ?? 'k') !== word(swap[4]!)) out.push('that is not what is traded'); }
  if (/ortadan uzaklaştırdı/.test(text)) {
    const mid = (s: string) => Math.max(Math.abs(col(s) - 3.5), Math.abs(row(s) - 3.5));
    if (played.piece !== 'k' || mid(played.to) <= mid(played.from) || /[nbrq]/i.test(x.now.split(' ')[0]!)) out.push('the king did not leave the middle of a pawn ending');
  }
  return out;
}
/** Pieces on the board in pawns, from one side's view. */
function weigh(fen: string, c: Color): number {
  let n = 0;
  for (const ch of fen.split(' ')[0]!) { const w = WORTH[kindOf(ch.toLowerCase())]; if (/[pnbrq]/i.test(ch)) n += (ch < 'a') === (c === 'w') ? w : -w; }
  return n;
}

/** Everything wrong with what the coach says about this move to this reader. Empty is what we want. */
export function lies(s: Scene, ply: number, reader: Color, c: Coach): string[] {
  const out: string[] = [];
  const p = s.review.plies[ply]!, side: Color = (ply % 2 === 0) === (s.review.startFen.split(' ')[1] !== 'b') ? 'w' : 'b';
  const now = s.positions[ply]!.fen(), then = s.positions[ply + 1]!.fen();
  // The coach may talk about any answer that is as good as the first one.
  const answers = s.review.lines[ply + 1] ?? [];
  const told = c.why?.steps[0]?.uci, bad = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(p.cls);
  const pick = (bad && answers.find((l) => l.pv[0] === told)) || answers[0];
  if (pick && pick !== answers[0] && Math.abs((pick.score.cp ?? 9999) - (answers[0]!.score.cp ?? -9999)) > 30) out.push(`${told} is not one of the best answers`);
  const reply = replay(then, pick?.pv ?? []);
  const best = replay(now, s.review.lines[ply]?.[0]?.pv ?? []);
  const [played] = replay(now, [p.uci]);
  const prior = ply ? replay(s.positions[ply - 1]!.fen(), [s.review.plies[ply - 1]!.uci]) : [];
  const road = [played!, ...reply], gift = [played!, ...replay(then, p.taken?.pv ?? [])];
  const drop = cp(s.review.lines[ply]?.[0]?.score, side) - cp(s.review.lines[ply + 1]?.[0]?.score, side);
  const decided = Math.max(Math.abs(cp(s.review.lines[ply]?.[0]?.score, side)), Math.abs(cp(s.review.lines[ply + 1]?.[0]?.score, side))) >= 700;
  const boards = [new Chess(now, { skipValidation: true }), new Chess(then, { skipValidation: true })];
  const says = [...c.body.map((x) => ({ at: 'body', text: x.text })), ...(c.cost ? [{ at: 'cost', text: c.cost.text }] : []), ...(c.better ? [{ at: 'better', text: c.better.text }] : [])];

  for (const { at, text } of says) {
    const say = (why: string) => out.push(`${why}: "${text}"`);
    if (played && !/fedası/.test(c.head)) reasons(text, { now, then, played, reply, best, road, reader }).forEach(say);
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
      // A threatened mate is not in the line, or it would not be a threat; `reasons` has looked at it.
      for (const [, san] of text.replace(/: sırada .*$/, '').matchAll(/\[\[(.+?)\]\]/g)) {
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
    if (/durdurulam|vezir çık(?!ması)/.test(text)) {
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
    // What the line gives back later must not be booked as won or lost, unless the line stopped where the point was made.
    const whole = name === 'why' && bad ? reply : name === 'best' ? best : road;
    if (claimed && whole.length > line.length + 1 && line.every((m, i) => m.san === whole[i]?.san)) {
      const base = pawns(claimed.net), calm = whole.findLastIndex((m, i) => i >= line.length && !m.captured && !whole[i + 1]?.captured && !/[+#]/.test(m.san));
      if (calm > 0) { const full = before.map((b) => pawns(tally([...b, ...whole.slice(0, calm + 1)], reader))); if (full.every((n) => Math.sign(base) * n < Math.abs(base) * 0.4)) out.push(`${name}: "${d.end}" does not last`); }
    }
    const odd = /taşça (önde|geride)sin/.exec(d.end);
    if (odd) { const n = weigh(line.at(-1)!.after, reader); if (odd[1] === 'önde' ? n < 3 : n > -3) out.push(`${name}: the scales say ${n}, "${d.end}"`); }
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
