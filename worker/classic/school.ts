import { CAST } from '@shared/cast';
import { afterExam, afterPlacement } from '@shared/classic/elo';
import { dayOf } from '@shared/classic/school/daily';
import { PLACEMENT } from '@shared/classic/school/data/placement';
import { EXAM_PASS, EXAM_PUZZLES, type ExamResponse, type PlacementResponse, type SchoolState, type Start } from '@shared/classic/school/net';
import { estimate, QUESTIONS } from '@shared/classic/school/placement';
import { GRADES } from '@shared/classic/school/plan';
import { readPuzzles } from '@shared/classic/school/puzzle';
import type { Ratings } from './ratings';
import { isInt, isRaw, Refusal, unclear, type Sql } from './sql';

const STARTS: readonly unknown[] = ['none', 'new', 'casual', 'club'] satisfies Start[];
/** Somebody who does not know the rules yet gets no test. */
const BEGINNER = 300;
const QUESTION_IDS = new Set(readPuzzles(PLACEMENT).map((p) => p.id));
const KEY = /^[\w-]{8,64}$/;
const LESSONS = new Map(GRADES.flatMap((g) => g.nodes.flatMap((x) => (x.t === 'lesson' ? [[x.id, g.n] as const] : []))));
const LAST = GRADES.length;
const byName = new Map(CAST.map((c) => [c.name, c]));

/** By the name in the game, whatever the browser says about strength. */
export const regular = (name: string): { id: string; name: string; elo: number } | null => {
  const c = byName.get(name);
  return c && c.klasik !== null ? { id: c.id, name, elo: c.klasik } : null;
};
export const gradeFor = (elo: number): number => GRADES.findLast((g) => g.from <= elo)?.n ?? 1;

type Exam = { grade: number; passed: number; change: string };

/** The class: level test, lessons and exams. The one who calls takes care of the transaction. */
export class School {
  constructor(private readonly sql: Sql, private readonly ratings: Ratings) {}

  setUp(): void {
    this.sql.exec('CREATE TABLE IF NOT EXISTS pupils (player TEXT PRIMARY KEY, grade INTEGER, placed INTEGER, test INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS lessons (player TEXT, id TEXT, stars INTEGER, at INTEGER, PRIMARY KEY (player, id))');
    // `score` is how many were right; `change` is the answer a repeated request gets again.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS exams (
        player TEXT, key TEXT, grade INTEGER, score INTEGER, passed INTEGER, day TEXT, at INTEGER, change TEXT, PRIMARY KEY (player, key)
      )
    `);
  }

  grades(): Map<string, number> {
    return new Map(this.sql.exec<{ player: string; grade: number }>('SELECT player, grade FROM pupils').toArray().map((r) => [r.player, r.grade]));
  }

  state(me: string): SchoolState {
    const pupil = this.sql.exec<{ grade: number; placed: number; test: number }>('SELECT grade, placed, test FROM pupils WHERE player = ?', me).toArray()[0];
    const done: SchoolState['done'] = {};
    for (const r of this.sql.exec<{ id: string; stars: 1 | 2 | 3 }>('SELECT id, stars FROM lessons WHERE player = ? ORDER BY at', me).toArray()) done[r.id] = r.stars;
    const exams: SchoolState['exams'] = {};
    const sat = this.sql.exec<{ grade: number; passed: number; tries: number }>(
      'SELECT grade, MAX(passed) AS passed, COUNT(*) AS tries FROM exams WHERE player = ? GROUP BY grade', me,
    );
    for (const r of sat.toArray()) exams[r.grade] = { passed: r.passed === 1, tries: r.tries };
    return {
      elo: Math.round(this.ratings.of(me)), results: this.ratings.results(me), grade: pupil?.grade ?? null,
      placed: pupil ? { at: pupil.placed, elo: pupil.test } : null, done, exams, bots: this.bots(me),
    };
  }

  /** With or without a clock, also from before there was a class. */
  private bots(me: string): SchoolState['bots'] {
    const rows = this.sql.exec<{ side: string; result: string; name: string; n: number; plies: number }>(
      `SELECT side, result, json_extract(summary, CASE side WHEN 'w' THEN '$.black.name' ELSE '$.white.name' END) AS name,
         COUNT(*) AS n, MAX(json_extract(summary, '$.plies')) AS plies
       FROM games WHERE owner = ? AND source = 'bot' AND result != '*' AND json_valid(summary) GROUP BY side, result, name`, me,
    );
    const bots: SchoolState['bots'] = {};
    for (const { side, result, name, n, plies } of rows.toArray()) {
      const id = regular(name)?.id;
      if (!id) continue;
      const bot = (bots[id] ??= { won: 0, drawn: 0, lost: 0, longest: 0 });
      bot[result === '1/2-1/2' ? 'drawn' : (result === '1-0') === (side === 'w') ? 'won' : 'lost'] += n;
      bot.longest = Math.max(bot.longest, side === 'w' ? Math.ceil(plies / 2) : Math.floor(plies / 2));
    }
    return bots;
  }

  /** The answers are weighed here. Only the first test moves the Elo; a class opened by an exam stays open. */
  place(me: string, body: unknown, now: number): PlacementResponse {
    if (!isRaw(body) || !STARTS.includes(body.start) || !Array.isArray(body.answers)) throw unclear();
    const start = body.start as Start;
    const answers = body.answers.map((a: unknown) => {
      if (!isRaw(a) || typeof a.id !== 'string' || typeof a.ok !== 'boolean' || !QUESTION_IDS.has(a.id)) throw unclear();
      return { id: a.id, ok: a.ok };
    });
    if (new Set(answers.map((a) => a.id)).size !== answers.length) throw unclear();
    if (answers.length !== (start === 'none' ? 0 : QUESTIONS)) throw new Refusal(400, 'Seviye sınavı daha bitmemiş.');

    const test = start === 'none' ? BEGINNER : Math.round(estimate(start, answers).elo);
    const before = this.state(me);
    const passed = Object.entries(before.exams).flatMap(([n, x]) => (x.passed ? [Number(n) + 1] : []));
    const grade = Math.min(LAST, Math.max(gradeFor(test), ...passed));
    const rating: [number, number] = before.placed
      ? [before.elo, before.elo]
      : this.ratings.move(me, afterPlacement(this.ratings.of(me), test, before.results), { at: now, why: 'placement' });
    this.sql.exec('INSERT OR REPLACE INTO pupils VALUES (?, ?, ?, ?)', me, grade, now, test);
    return { test, grade, rating, state: this.state(me) };
  }

  lesson(me: string, body: unknown, now: number): SchoolState {
    if (!isRaw(body) || typeof body.id !== 'string' || !isInt(body.stars, 1, 3)) throw unclear();
    const grade = LESSONS.get(body.id);
    if (grade === undefined) throw new Refusal(404, 'Böyle bir ders yok.');
    if (grade > this.gradeOf(me)) throw new Refusal(403, 'Bu sınıf daha açılmadı.');
    this.sql.exec(
      'INSERT INTO lessons VALUES (?, ?, ?, ?) ON CONFLICT (player, id) DO UPDATE SET stars = MAX(stars, excluded.stars)', me, body.id, body.stars, now,
    );
    return this.state(me);
  }

  exam(me: string, body: unknown, now: number): ExamResponse {
    if (!isRaw(body) || !isInt(body.grade, 1, LAST) || body.of !== EXAM_PUZZLES || !isInt(body.right, 0, EXAM_PUZZLES)) throw unclear();
    if (typeof body.key !== 'string' || !KEY.test(body.key)) throw unclear();
    const { grade, right, key } = body as { grade: number; right: number; key: string };
    const known = this.sql.exec<Exam>('SELECT grade, passed, change FROM exams WHERE player = ? AND key = ?', me, key).toArray()[0];
    if (known) return { passed: known.passed === 1, rating: JSON.parse(known.change) as ExamResponse['rating'], state: this.state(me) };
    const present = this.gradeOf(me);
    if (grade > present) throw new Refusal(403, 'Bu sınıf daha açılmadı.');

    const passed = right >= EXAM_PASS;
    const day = dayOf(now);
    const [old] = this.sql
      .exec<{ passed: number | null; today: number }>(
        'SELECT MAX(passed) AS passed, COUNT(CASE WHEN day = ? THEN 1 END) AS today FROM exams WHERE player = ? AND grade = ?', day, me, grade,
      )
      .toArray();
    // Until the first pass every earlier try was a failure, so `today` counts today's failures.
    const counts = !old!.passed && (passed || !old!.today);
    const rating = counts
      ? this.ratings.move(me, afterExam(this.ratings.of(me), GRADES[grade - 1]!, passed), { at: now, why: 'exam', rival: String(grade) })
      : null;
    this.sql.exec('INSERT INTO exams VALUES (?, ?, ?, ?, ?, ?, ?, ?)', me, key, grade, right, passed ? 1 : 0, day, now, JSON.stringify(rating));
    if (passed && grade === present && grade < LAST) this.sql.exec('UPDATE pupils SET grade = ? WHERE player = ?', grade + 1, me);
    return { passed, rating, state: this.state(me) };
  }

  private gradeOf(me: string): number {
    const [pupil] = this.sql.exec<{ grade: number }>('SELECT grade FROM pupils WHERE player = ?', me).toArray();
    if (!pupil) throw new Refusal(409, 'Önce seviye sınavını çöz.');
    return pupil.grade;
  }
}
