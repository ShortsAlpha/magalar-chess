import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { explain, hints, isError, sceneOf, withMotifs, type Coach, type Demo, type Say, type Scene } from '@shared/classic/coach';
import { chance, gameAccuracy, mateFor, moveAccuracy, scoreText } from '@shared/classic/maths';
import { openBook } from '@shared/classic/openings';
import { at } from '@shared/classic/pos';
import { colorOf, makeReview, plyNumber } from '@shared/classic/review';
import { parsePgn, splitUci } from '@shared/classic/rules';
import { storyOf } from '@shared/classic/story';
import * as tr from '@shared/classic/tr';
import { START_FEN, type Color, type EngineLine, type PieceType, type Review } from '@shared/classic/types';
import { CASES, coachOn } from './classic/positions';
import { lies, untold } from './classic/truth';
import { CLUB, FAMOUS, fromRecord, recorded } from './classic/games';

const cache = new Map<string, Promise<Scene>>();
function game(name: string): Promise<Scene> {
  let hit = cache.get(name);
  if (!hit) {
    hit = (async () => {
      const r = recorded(name)!;
      const parsed = parsePgn(r.pgn);
      if (!parsed.ok) throw new Error(parsed.error);
      return sceneOf(withMotifs(await makeReview({
        startFen: parsed.game.startFen, moves: parsed.game.moves.map((m) => m.uci), engine: 'recorded', book: openBook(), analyse: fromRecord(r),
      })));
    })();
    cache.set(name, hit);
  }
  return hit;
}
const label = (s: Scene, i: number) => `${plyNumber(s.review, i)}${s.review.plies[i]!.san}`;
const classes = (r: Review) => Object.fromEntries(r.plies.map((p, i) => [`${plyNumber(r, i)}${p.san}`, p.cls]));

/** A review from hand-written engine lines: `answers[i]` belongs to the position after i half-moves. */
async function handmade(startFen: string, moves: string[], answers: Record<number, [score: number | string, pv: string][]>): Promise<Scene> {
  const review = await makeReview({
    startFen, moves, engine: 'hand',
    analyse: async (job) => (answers[job.moves.length] ?? [[0, '']]).map(([s, pv]): EngineLine => ({ score: typeof s === 'string' ? { mate: Number(s) } : { cp: s }, depth: 20, pv: pv ? pv.split(' ') : [] })),
  });
  return sceneOf(review);
}

// ---- the reference game: what is known about it from another review ----

describe('reference game', () => {
  it('agrees on the brilliant move, the blunders and the miss', async () => {
    const { review } = await game('referans');
    const c = classes(review);
    expect(c['5.Nxe5']).toBe('brilliant');
    expect(Object.values(c).filter((x) => x === 'brilliant')).toHaveLength(1);
    for (const m of ['11.Nxe4', '14…Nf5', '15…h6', '19.Rhe1']) expect(c[m], m).toBe('blunder');
    expect(Object.values(c).filter((x) => x === 'blunder')).toHaveLength(4);
    expect(c['15.Nf7']).toBe('miss');
    expect(c['5…Qe7']).toBe('mistake');
    expect(review.moments.map((i) => `${plyNumber(review, i)}${review.plies[i]!.san}`)).toEqual(['5.Nxe5', '11.Nxe4', '14…Nf5', '15…h6', '19.Rhe1']);
  });
  it('has accuracies near the known 73.2 / 61.5', async () => {
    const { review } = await game('referans');
    expect(Math.abs(review.white.accuracy - 73.2)).toBeLessThan(8);
    expect(Math.abs(review.black.accuracy - 61.5)).toBeLessThan(8);
  });
  it('explains the hanging queen', async () => {
    const s = await game('referans');
    const i = s.review.plies.findIndex((p, k) => p.san === 'Nxe4' && k > 15);
    const c = explain(s, i, 'w');
    expect(c.motif).toBe('ignored');
    expect(c.body.map((b) => b.text).join(' ')).toContain("e5'teki vezirin zaten saldırı altındaydı");
    expect(c.cost?.text).toContain('vezirini kaybedersin');
    expect(c.why?.steps[0]?.san).toBe('Nxe5');
    expect(explain(s, i, 'b').body[0]!.text).toContain("Rakibin e5'teki veziri");
  });
});

describe('classes', () => {
  it('master games: the famous sacrifices and few other praises', async () => {
    const opera = await game('opera');
    expect(classes(opera.review)).toMatchObject({ '10.Nxb5': 'brilliant', '16.Qb8+': 'brilliant' });
    const century = await game('yuzyil');
    expect(classes(century.review)).toMatchObject({ '11…Na4': 'brilliant', '17…Be6': 'brilliant' });
    for (const name of Object.keys(FAMOUS)) {
      const { review } = await game(name);
      const count = (k: string) => review.plies.filter((p) => p.cls === k).length;
      expect(count('brilliant'), name).toBeLessThanOrEqual(4);
      expect(count('great'), name).toBeLessThanOrEqual(Math.max(2, Math.ceil(review.plies.length / 7)));
    }
  });
  it('beginners do not play brilliantly by accident', async () => {
    for (const name of CLUB) {
      const { review } = await game(name);
      expect(review.plies.filter((p) => p.cls === 'brilliant').length, name).toBeLessThanOrEqual(1);
    }
  });
  it("fool's mate: the blunder is the move that allows it", async () => {
    const s = await game('aptalmati');
    expect(classes(s.review)).toMatchObject({ '2.g4': 'blunder', '2…Qh4#': 'best' });
    const c = explain(s, 2, 'w');
    expect(c.body[0]!.text).toBe('[[Qh4#]] hemen mat.');
    expect(s.review.white.strength).toBeNull();
    expect(s.review.moments.length).toBeGreaterThan(0);
  });
  it('walking into mate in a lost position is no longer the big mistake', async () => {
    const lost = await handmade('6k1/5ppp/8/8/8/8/q4PPP/6K1 w - - 0 1', ['h2h3'], { 0: [[-1500, 'g2g3 a2a1']], 1: [['-2', 'a2a1 g1h2 a1a5']] });
    expect(lost.review.plies[0]!.cls).toBe('inaccuracy');
    const level = await handmade('r5k1/5ppp/8/8/8/R7/5PPP/6K1 w - - 0 1', ['a3h3'], { 0: [[0, 'g2g3 a8a3']], 1: [['-1', 'a8a1']] });
    expect(level.review.plies[0]!.cls).toBe('blunder');
    const c = explain(level, 0, 'w');
    expect(c.motif).toBe('backRank');
    expect(c.body[1]!.text).toContain('koridor matı');
  });
  it('letting a short mate go counts, even when still winning', async () => {
    const s = await handmade('6k1/5ppp/8/8/8/8/5PPP/RQ4K1 w - - 0 1', ['h2h3'], { 0: [['1', 'a1a8'], [900, 'h2h3']], 1: [[900, 'g7g6']] });
    expect(s.review.plies[0]!.cls).toBe('inaccuracy');
    expect(explain(s, 0, 'w')).toMatchObject({ head: 'Mat kaçtı', motif: 'missedMate' });
  });
  it('stalemate throws the win away', async () => {
    const s = await handmade('7k/8/4K3/6Q1/8/8/8/8 w - - 0 1', ['g5g6'], { 0: [['2', 'e6f7 h8h7 g5g7']] });
    expect(s.review.plies[0]).toMatchObject({ cls: 'blunder' });
    expect(explain(s, 0, 'w').head).toBe('Pat!');
    expect(explain(s, 0, 'b').body[0]!.text).toContain('Oynayacak hamlen yok');
  });
  it('a recapture, a trade offer and the only legal move get no praise', async () => {
    const back = await handmade('r3k3/8/8/3r4/8/8/3R4/3RK3 b - - 0 1', ['d5d2', 'd1d2'], { 0: [[0, 'd5d2 d1d2']], 1: [[0, 'd1d2 e8e7'], [-900, 'd1a1']], 2: [[0, 'e8e7']] });
    expect(back.review.plies[1]!.cls).toBe('best');
    const only = await handmade('r5k1/8/8/8/8/8/5PPP/R5K1 b - - 0 1', ['a8a1'], { 0: [[-900, 'a8a1']] });
    expect(only.review.plies[0]!.cls).not.toBe('great');
    const trade = await handmade('r3k3/pp3ppp/2n5/8/8/2N5/PP3PPP/R3K3 b - - 0 1', ['c6d4', 'c3d5'], {
      0: [[0, 'c6d4']], 1: [[0, 'c3d5 a8d8'], [-200, 'a2a3']], 2: [[0, 'a8d8']],
    });
    expect(trade.review.plies[1]!.cls).not.toBe('brilliant');
  });
  it('drawn endgames stay quiet', async () => {
    const s = await handmade('8/8/4k3/8/4P3/4K3/8/8 w - - 0 1', ['e3d4', 'e6d6', 'd4e3', 'd6e5'], {
      0: [[0, 'e3d4']], 1: [[0, 'e6d6']], 2: [[0, 'e4e5']], 3: [[0, 'd6e5']], 4: [[0, 'e3f3']],
    });
    expect(s.review.plies.some((p) => isError(p.cls))).toBe(false);
    expect(s.review.white.accuracy).toBe(100);
  });
  it('black to move first, from a FEN, with a promotion', async () => {
    const s = await handmade('8/8/8/4k3/8/8/4p1K1/8 b - - 0 60', ['e5d4', 'g2f2'], { 0: [['-6', 'e2e1q g2h3 e5f4']], 1: [[0, 'g2f2 d4d3 f2e1']], 2: [[0, 'd4d3']] });
    expect(s.review.plies[0]).toMatchObject({ cls: 'blunder' });
    expect(plyNumber(s.review, 0)).toBe('60…');
    expect(plyNumber(s.review, 1)).toBe('61.');
    expect(colorOf(s.review, 0)).toBe('b');
    expect(s.review.black.counts.blunder).toBe(1);
  });
});

describe('numbers', () => {
  it('chances and accuracy', () => {
    expect(chance({ cp: 0 })).toBe(50);
    expect(chance({ mate: -3 })).toBe(0);
    expect(chance({ cp: 100 })).toBeCloseTo(59.1, 1);
    expect(moveAccuracy(0)).toBe(100);
    expect(moveAccuracy(10)).toBeCloseTo(63.6, 0);
    expect(moveAccuracy(95)).toBe(0);
    expect(gameAccuracy([100, 100, 100])).toBe(100);
    expect(gameAccuracy([])).toBe(0);
    expect([scoreText({ cp: 143 }), scoreText({ cp: -30 }), scoreText({ cp: 3 }), scoreText({ mate: -2 })]).toEqual(['+1.4', '-0.3', '0.0', '-M2']);
  });
  it('orders players by how well they played', async () => {
    const good = (await game('opera')).review.white, weak = (await game('acemi1')).review.white;
    expect(good.accuracy).toBeGreaterThan(weak.accuracy + 15);
  });
  it('a long game has all its phases', async () => {
    const { review } = await game('maraton');
    expect(review.plies.length).toBeGreaterThan(200);
    expect(review.endgame).not.toBeNull();
    expect(review.white.phases.endgame).toBeGreaterThan(0);
    // It has to fit into one storage value.
    expect(JSON.stringify(review).length).toBeLessThan(120_000);
  });
});

// ---- the truth of every sentence ----

const PIECE_WORD: [RegExp, PieceType][] = [[/^vezir/, 'q'], [/^kale/, 'r'], [/^fil/, 'b'], [/^at/, 'n'], [/^piyon/, 'p'], [/^şah/, 'k']];
/** Endings that follow a rank digit, written out here instead of asking the module under test. */
const ENDINGS: Record<string, string[]> = {
  1: ['de', 'deki', 'den', 'i', 'in', 'e'], 2: ['de', 'deki', 'den', 'yi', 'nin', 'ye'], 3: ['te', 'teki', 'ten', 'ü', 'ün', 'e'], 4: ['te', 'teki', 'ten', 'ü', 'ün', 'e'],
  5: ['te', 'teki', 'ten', 'i', 'in', 'e'], 6: ['da', 'daki', 'dan', 'yı', 'nın', 'ya'], 7: ['de', 'deki', 'den', 'yi', 'nin', 'ye'], 8: ['de', 'deki', 'den', 'i', 'in', 'e'],
};

function checkText(text: string, where: string): void {
  expect(text, where).not.toMatch(/undefined|null|NaN|\[object| {2}|\.\.|,\.|;\.| [.,;:]/);
  expect(text, where).toMatch(/^(\[\[|[a-h][1-8]'|%|\d+\. |[A-ZÇĞİÖŞÜ])/);
  expect(text, where).toMatch(/[.!]$/);
  expect(text, where).not.toMatch(/(?:[aıou][^aeıioöuü\s]*) de |(?:[eiöü][^aeıioöuü\s]*) da /);
  for (const [, square, ending] of text.matchAll(/(?<!\[\[[^\]]*)\b([a-h][1-8])'(\p{L}+)/gu)) expect(ENDINGS[square![1]!], `${where}: ${square}'${ending}`).toContain(ending);
}
/** "X'teki <taş>" in the text must be one of the recorded claims, and each claim must hold on chess.js's board. */
function checkSay(say: Say, reader: Color, where: string): void {
  checkText(say.text, where);
  const named = [...say.text.matchAll(/([a-h][1-8])'[td][ea]ki (\p{L}+)/gu)].map(([, s, word]) => ({ s, t: PIECE_WORD.find(([re]) => re.test(word!))?.[1] }));
  for (const { s, t } of named) expect(say.claims.some((c) => c.square === s && c.piece.t === t), `${where}: ${s} ${t} in "${say.text}"`).toBe(true);
  for (const c of say.claims) {
    const board = new Chess(c.pos.fen(), { skipValidation: true });
    expect(board.get(c.square), `${where}: ${c.square} in "${say.text}"`).toEqual({ color: c.piece.c, type: c.piece.t });
    const spot = `${tr.onWhich(c.square)} ${tr.piece(c.piece.t).slice(0, 2)}`;
    if (c.piece.c === reader) expect(say.text, where).not.toMatch(new RegExp(`rakibin ${spot}`, 'i'));
  }
}
function checkDemo(demo: Demo, reader: Color, where: string): void {
  const chess = new Chess(demo.startFen);
  for (const step of demo.steps) {
    const me = chess.turn() === reader;
    const m = chess.move(splitUci(step.uci));
    const w = `${where} ${step.san} "${step.caption}"`;
    expect(m.san, w).toBe(step.san);
    expect(chess.fen(), w).toBe(step.fen);
    checkText(step.caption, w);
    if (chess.isCheckmate()) { expect(step.caption, w).toBe('Şah mat.'); continue; }
    if (!/çatal|kaçar|araya/i.test(step.caption)) expect(/ şah çek/.test(step.caption), w).toBe(chess.isCheck());
    expect(/^Raki[pb]/.test(step.caption), w).toBe(!me);
    const takes = /([a-h][1-8])'[td][ea]ki (\p{L}+) alır/u.exec(step.caption);
    if (takes) {
      expect(m.captured, w).toBe(PIECE_WORD.find(([re]) => re.test(takes[2]!))![1]);
      if (!m.isEnPassant()) expect(m.to, w).toBe(takes[1]);
    } else if (/geri alır/.test(step.caption)) expect(m.isCapture(), w).toBe(true);
    const aims = /([a-h][1-8])'[td][ea]ki (\p{L}+) saldırır/u.exec(step.caption);
    if (aims) {
      const p = chess.get(aims[1] as 'a1');
      expect(p, w).toEqual({ color: chess.turn(), type: PIECE_WORD.find(([re]) => re.test(aims[2]!))![1] });
      expect(chess.attackers(aims[1] as 'a1', m.color), w).toContain(m.to);
    }
  }
  if (demo.end) {
    checkText(demo.end, `${where} end`);
  }
}
/** Every move written in a text must come from the game or from an engine line of this moment. */
function sansOf(s: Scene, ply: number): Set<string> {
  const out = new Set<string>();
  const run = (from: number, pv: string[]) => {
    const chess = new Chess(s.positions[from]!.fen());
    for (const uci of pv) { try { out.add(chess.move(splitUci(uci)).san); } catch { return; } }
  };
  const p = s.review.plies[ply]!;
  run(ply, [p.uci]);
  for (const l of s.review.lines[ply]!) run(ply, l.pv);
  for (const l of s.review.lines[ply + 1]!) run(ply + 1, l.pv);
  if (p.taken) run(ply + 1, p.taken.pv);
  return out;
}
function checkCoach(s: Scene, ply: number, reader: Color): Coach {
  const c = explain(s, ply, reader);
  const where = `${label(s, ply)} (${reader})`;
  const says = [...c.body, ...(c.cost ? [c.cost] : []), ...(c.better ? [c.better] : [])];
  const known = sansOf(s, ply);
  for (const say of says) {
    checkSay(say, reader, where);
    for (const [, san] of say.text.matchAll(/\[\[(.+?)\]\]/g)) expect(known, `${where}: ${san} in "${say.text}"`).toContain(san);
    const mate = /(\p{L}+) hamlede mat/u.exec(say.text);
    if (mate) {
      const all = [...s.review.lines[ply]!, ...s.review.lines[ply + 1]!, ...(s.review.plies[ply]!.taken ? [s.review.plies[ply]!.taken!] : [])].map((l) => Math.abs(mateFor(l.score, 'w') ?? 0));
      expect(all.map((n) => tr.count(n)), where).toContain(mate[1]!.toLocaleLowerCase('tr'));
    }
  }
  // Material, distance, place and evaluation of every claim, counted independently.
  expect(lies(s, ply, reader, c), where).toEqual([]);
  if (c.head) expect(c.head.length, where).toBeLessThanOrEqual(34);
  if (c.why) checkDemo(c.why, reader, `${where} neden`);
  if (c.best) checkDemo(c.best, reader, `${where} iyisi`);
  return c;
}

describe('where an earlier coach was wrong', () => {
  const text = (c: Coach) => [c.head, ...c.body.map((b) => b.text), c.cost?.text ?? '', c.better?.text ?? '', c.lesson ?? '', c.why?.end ?? '', c.best?.end ?? ''].join(' | ');
  it.each(CASES.map((c) => c.name))('%s', async (name) => {
    const { scene, ply, side } = await coachOn(name);
    for (const reader of ['w', 'b'] as const) expect(lies(scene, ply, reader, explain(scene, ply, reader)), side).toEqual([]);
  });
  it.each<[string, RegExp | null, RegExp | null]>([
    ['phantom queen after Rf2+', /kaleni kaybedersin/i, /vezirini/],
    ['promotion, Ka7', /d6'daki piyonu durdurulamıyor/, /vezirini kaybe/],
    ['even trade on a6', null, /kaybedersin/],
    ['quiet g3', null, /kaybedersin|alırdı/],
    ['quiet c5', null, /kaybedersin|alırdı/],
    ['Bc4 is no lost bishop', null, /kaybedersin/],
    ['one knight on f2', /Bir piyon karşılığında atını kaybedersin/, /iki atını kaybedersin/],
    ['Nbd2', null, /piyonunu kaybedersin/],
    ['Rotlewi e5', /\[\[Bb6\+\]\] şah çeker, ardından \[\[Ng4\]\]/, /kaybedersin/],
    ['d5 shuts the line', /b7'deki filinin yolunu kapatıyordu/, null],
    ['queen trade on e7', /vezirini kaybedersin.*vezirleri değiştirmek/, /koruyordu/],
    ['d5 with the king at home', null, /önünü açtın|önü açıldı/],
    ['a pawn for nothing, 10…Bf5', /\[\[Qxd5\]\] ile d5'teki piyonunu bedavaya alır/, /kaybedersin/],
    ['queen lets go of d4, 15.Qh6', /\[\[Qxd4\]\] d4'teki piyonunu alır ve hem g1'deki kalene hem a1'deki kalene saldırır/, /en iyi cevabı/],
    ['mate in the air, 19…Rhc8', /\[\[Qg4\]\] mat tehdit eder: sırada \[\[Qxg7\+\]\] var, sonraki hamle de mat/, /en iyi cevabı/],
    ['uncovered rook, 16…Nf6', /\[\[Nb4\]\] ile at yoldan çekilir; rakibin d1'deki kalesi d8'deki vezirine saldırır/, null],
    ['knight on c7, 10.Nc7+', /c7'deki atına saldırır/, /at kazandın/],
    ['hanging bishop, 30.Re1', /\[\[Qxc7\]\] ile c7'deki filini bedavaya alır.*Filini kaybedersin/, /b5'teki piyon/],
    ['a long exchange, 8…g6', null, /kaybedersin/],
    ['king steps out of the square, 38…Kh7', /şahını ortadan uzaklaştırdı/, null],
    ['a rim knight and a big fall, 5…Na6', null, /Kenardaki at/],
    ['a retreat that was needed, 13.Bc1', null, /hamle kaybı/],
    ['a threat that is taken back, 23.Be2', null, /mat tehdit/],
    ['rook for rook with a check first, 33…Rxe3', null, /kaleni alır/],
    ['a queen that is won back, 15…Bxd3', null, /bedavaya/],
    ['knight for knight, 17.Qb4', null, /değiştirir|değişilmiş/],
    ['first choice in a lost ending, 61…Kg6', null, /Mat ağına|olursun|kaybedersin/],
    ['a threat behind the pawn, 8.Nh3', /\[\[Nxe5\]\] mat tehdit eder/, /e5'teki piyonunu/],
    ['one long exchange, 10…Nc5', /bir fil ve bir at karşılığında vezirini ve bir piyonunu kaybedersin/, /en iyi cevabı/],
    ['a big fall and a small pawn, 22…f6', null, /b5'teki piyonunu/],
    ['a bishop left standing, 31…exd5', /d3'teki filini almalıydın/, null],
    ['the guard leaves and a check comes, 26.Bb4', /f4'ü koruyordu; oynayınca koruma kalktı/, null],
    ['queens come off with check, 3…Qe7', null, /şah çeker, ardından/],
    ['check, not a nail, 13.a3', /a3'teki piyonunu bedavaya alır/, /bağlı olduğu için/],
    ['after the check a trade, 34.Rf3', null, /Nxe3\]\] mat tehdit/],
  ])('%s: says what is true and not what is not', async (name, says, never) => {
    const t = text((await coachOn(name)).coach);
    if (says) expect(t).toMatch(says);
    if (never) expect(t).not.toMatch(never);
  });
});

it('does not blame a move the engine would have played too', async () => {
  const { scene, ply } = await coachOn('first choice in a lost ending, 61…Kg6');
  expect(scene.review.plies[ply]!.cls).toBe('best');
});

it('praises no only move that turns out worse than the runner-up', async () => {
  const { scene, ply } = await coachOn('the queen goes where Morphy wants her, 17.Qa6');
  expect(scene.review.plies[ply]!.cls).toBe('best');
});
it('blames it all the same when it walks from a playable game into a short mate', async () => {
  // Réti against Tartakower: the engine takes on e4 as well and does not see 9.Qd8+.
  const { scene, ply, coach } = await coachOn('a blind first choice, 8…Nxe4');
  expect(scene.review.plies[ply]!.cls).toBe('blunder');
  expect(coach.body[0]!.text).toBe('[[Qd8+]] ile üç hamlede mat olursun.');
});

describe('texts are true', () => {
  it.each([...Object.keys(FAMOUS), ...CLUB])('%s', async (name) => {
    const s = await game(name);
    let errors = 0;
    for (let i = 0; i < s.review.plies.length; i++) {
      // Both readers; in very long games one per move, by turns.
      for (const reader of s.review.plies.length > 120 ? [i % 3 ? 'w' as const : 'b' as const] : ['w', 'b'] as const) {
        const c = checkCoach(s, i, reader);
        if (isError(c.cls)) {
          errors++;
          expect(c.body.length, label(s, i)).toBeGreaterThan(0);
          expect(c.motif, label(s, i)).toBeDefined();
          // Advice only for one's own mistakes.
          if (reader !== colorOf(s.review, i)) expect(c.lesson).toBeUndefined();
        }
      }
      const [first, second] = hints(s, i);
      if (first && !/şah/.test(first)) expect(first).toContain(s.review.lines[i]![0]!.pv[0]!.slice(0, 2));
      if (second && !/Rok/.test(second)) expect(second).toContain(s.review.lines[i]![0]!.pv[0]!.slice(2, 4));
    }
    if (CLUB.includes(name) && name.startsWith('acemi')) expect(errors).toBeGreaterThan(8);
  });

  it('the story names real moves and reads as sentences', async () => {
    for (const name of [...Object.keys(FAMOUS), ...CLUB]) {
      const s = await game(name);
      for (const [result, reason] of [['1-0', 'mate'], ['0-1', 'resign'], ['1/2-1/2', 'threefold'], ['1-0', 'time'], ['*', 'unknown']] as const) {
        const story = storyOf(s, { white: { name: 'Ayşe' }, black: { name: 'Umut' }, result, reason });
        expect(story.length, name).toBeGreaterThanOrEqual(name === 'aptalmati' ? 2 : 3);
        expect(story.length, name).toBeLessThanOrEqual(6);
        const played = new Set(s.review.plies.map((p) => p.san));
        for (const line of story) {
          checkText(line, `${name}: ${line}`);
          expect(untold(s, line)).toBeNull();
          for (const [, san] of line.matchAll(/\[\[(.+?)\]\]/g)) expect(played, line).toContain(san);
        }
      }
    }
  });
});

describe('Turkish', () => {
  it('endings on squares and names', () => {
    expect([tr.onWhich('e5'), tr.to('f7'), tr.the('g6'), tr.from('a3'), tr.of('h1')]).toEqual(["e5'teki", "f7'ye", "g6'yı", "a3'ten", "h1'in"]);
    expect([tr.dative('Ayşe'), tr.dative('Umut'), tr.dative('Ali'), tr.dative('Oğuz')]).toEqual(["Ayşe'ye", "Umut'a", "Ali'ye", "Oğuz'a"]);
    expect(['atını', 'vezirini', 'piyonunu', 'kaleni'].map(tr.too)).toEqual(['da', 'de', 'da', 'de']);
    expect([tr.piece('r', 'acc'), tr.piece('r', 'acc', 'yours'), tr.piece('n', 'gen', 'theirs')]).toEqual(['kaleyi', 'kaleni', 'atının']);
  });
});

it('start position constant matches chess.js', () => {
  expect(new Chess().fen()).toBe(START_FEN);
  expect(at('h8')).toBe(63);
});
