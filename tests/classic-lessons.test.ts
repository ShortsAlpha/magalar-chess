import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { at, Pos } from '@shared/classic/pos';
import { answerTo, collectMoves, lessonsOf } from '@shared/classic/school/lesson';
import { GRADES } from '@shared/classic/school/plan';
import { doings, Engines, fewest, forcedMates, misspoken, proveStep } from './classic/lessons';

/** Every step of every lesson that is written so far. One class alone: `npx vitest run tests/classic-lessons.test.ts -t s3-` */

let engines: Engines;
beforeAll(async () => { engines = await Engines.open(Math.min(4, availableParallelism())); }, 90_000);
afterAll(() => engines?.close());

const written = GRADES.filter((g) => existsSync(fileURLToPath(new URL(`../shared/classic/school/lessons/s${g.n}.ts`, import.meta.url))));
const classes = await Promise.all(written.map(async (grade) => ({ grade, lessons: await lessonsOf(grade.n) })));

describe('the plan', () => {
  it('has eight classes without a gap, and no lesson twice', () => {
    expect(GRADES.map((g) => g.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    GRADES.slice(1).forEach((g, i) => expect(g.from).toBe(GRADES[i]!.to));
    const ids = GRADES.flatMap((g) => g.nodes.flatMap((n) => (n.t === 'lesson' ? [n.id] : [])));
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of GRADES) for (const n of g.nodes) if (n.t === 'lesson') expect(n.id.startsWith(`s${g.n}-`)).toBe(true);
  });
  it('speaks properly', () => {
    expect(GRADES.flatMap((g) => [g.text, ...g.nodes.flatMap((n) => (n.t === 'game' ? [n.text] : []))]).flatMap((t) => misspoken(t, [], 'w'))).toEqual([]);
  });
});

describe('the proof itself', () => {
  const pos = Pos.from('6k1/5ppp/8/4n3/8/5N2/5PPP/3R2K1 w - - 0 1');
  it('notices what is not there', () => {
    expect(misspoken("e5'teki at korumasız, d1'deki kale d8'e gidiyor.", [pos], 'w')).toEqual([]);
    expect(misspoken("Rakibin e5'teki atı ile f3'teki at bakışıyor.", [pos], 'w')).toEqual([]);
    for (const lie of [
      "e5'teki fil korumasız.", "Rakibin f3'teki atı güçlü.", "e5'deki at.", "f7'yı al.", 'e4 piyonu zayıf.', "d1'deki kale e5'i koruyor.", 'Bu bir fork.', 'Mat. Güzel.', 'Kale e8te.', '[[Rd7+]] oyna.',
    ]) expect(misspoken(lie, [pos], 'w'), lie).toHaveLength(1);
  });
  it('knows mate in one and in two', () => {
    expect(forcedMates(pos, 1)).toEqual(['d1d8']);
    expect(forcedMates(Pos.from('7k/8/8/8/8/8/R7/1R4K1 w - - 0 1'), 2).sort()).toEqual(['a2a7', 'b1b7']);
  });
  it('answers a move, and never praises another piece as a queen', () => {
    const step = { t: 'move', fen: '', text: '', good: { b7a8q: 'yes' }, bad: { b7b8q: 'no' }, otherwise: 'else', hint: '' } as const;
    expect(['b7a8q', 'b7b8q', 'g1f1'].map((m) => answerTo(step, m))).toEqual([{ ok: true, text: 'yes' }, { ok: false, text: 'no' }, { ok: false, text: 'else' }]);
    for (const m of ['b7a8r', 'b7a8b', 'b7a8n', 'b7b8r']) expect(answerTo(step, m), m).toEqual({ ok: false, text: expect.stringMatching(/kare/) });
  });
  it('collects by the shortest way, and around guarded squares', () => {
    const fen = '7k/6pp/8/8/8/8/8/R5K1 w - - 0 1';
    expect(fewest({ t: 'collect', fen, text: '', from: 'a1', targets: ['a5', 'e5'], best: 2 }).best).toBe(2);
    expect(collectMoves(fen, 'a1').every((m) => Pos.from(m.fen).piece(at(m.to))?.t === 'r')).toBe(true);
    expect(fewest({ t: 'collect', fen: '7k/6pp/8/2b5/8/8/8/R6K w - - 0 1', text: '', from: 'a1', targets: ['a5', 'b5'], best: 2, caught: 'x' })).toEqual({ best: 2, traps: true });
  });
});

for (const { grade, lessons } of classes) {
  describe(`class ${grade.n}`, () => {
    it(`s${grade.n}- has the lessons of the plan`, () => {
      expect(lessons.map((l) => ({ id: l.id, title: l.title }))).toEqual(grade.nodes.flatMap((n) => (n.t === 'lesson' ? [{ id: n.id, title: n.title }] : [])));
    });
    for (const lesson of lessons) {
      it.concurrent(lesson.id, async () => {
        const found = [
          ...misspoken(lesson.goal, [], 'w', 160), ...misspoken(lesson.take, [], 'w', 180),
          ...(lesson.steps.length < 6 || lesson.steps.length > 12 ? [`${lesson.steps.length} steps`] : []),
          ...(doings(lesson) < 5 ? [`only ${doings(lesson)} things to do`] : []),
        ];
        const steps = await Promise.all(lesson.steps.map((s) => proveStep(s, engines, grade.n)));
        steps.forEach((problems, i) => found.push(...problems.map((p) => `step ${i + 1} (${lesson.steps[i]!.t}): ${p}`)));
        expect(found).toEqual([]);
      }, 240_000);
    }
  });
}
