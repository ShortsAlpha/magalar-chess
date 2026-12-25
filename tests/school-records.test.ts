import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { afterExam } from '@shared/classic/elo';
import { FIRST_DAY } from '@shared/classic/school/daily';
import { nextQuestion, QUESTIONS } from '@shared/classic/school/placement';
import type { PlacementRequest } from '@shared/classic/school/net';
import { Daily } from '../worker/classic/daily';
import { Ratings } from '../worker/classic/ratings';
import { gradeFor, School } from '../worker/classic/school';
import type { Sql } from '../worker/classic/sql';

/** The parts of the archive on a database in memory, so that days pass as fast as we like. */
let sql: Sql;
let ratings: Ratings;
let school: School;
let daily: Daily;
const friends = [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Işıl' }];

beforeEach(() => {
  const db = new DatabaseSync(':memory:');
  sql = { exec: (query, ...values) => { const rows = db.prepare(query).all(...(values as string[])); return { toArray: () => rows as never }; } };
  // As it was before there was a class.
  sql.exec(`CREATE TABLE games (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, mark TEXT UNIQUE, source TEXT, white TEXT, black TEXT, result TEXT,
    rated INTEGER, saved INTEGER, owner TEXT, side TEXT, summary TEXT, moves TEXT, game TEXT, change TEXT
  )`);
  ratings = new Ratings(sql, (id) => friends.find((f) => f.id === id)?.name ?? '?');
  school = new School(sql, ratings);
  daily = new Daily(sql);
});
const setUp = () => { ratings.setUp(); school.setUp(); daily.setUp(); };

/** Noon in Istanbul. */
const noon = (day: string) => Date.parse(`${day}T09:00:00Z`);
const good = { solved: true, wrong: 0, hints: 0, ms: 40_000 };
const solve = (who: string, day: string, on = day, result: object = good) => daily.store(who, { day, ...result }, noon(on));
const streak = (who: string, on: string) => daily.view(who, null, noon(on), friends).streak;

describe('an archive from before', () => {
  const old = (id: string, source: string, white: string | null, black: string | null, rated: number, saved: number, change: object | null) =>
    sql.exec('INSERT INTO games (id, source, white, black, result, rated, saved, owner, summary, change) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, source, white, black, '1-0', rated, saved, source === 'friend' ? null : white, '{}', JSON.stringify(change));

  it('keeps its ratings and gets its log once, in the order of play', () => {
    sql.exec('CREATE TABLE ratings (player TEXT PRIMARY KEY, elo REAL)');
    sql.exec("INSERT INTO ratings VALUES ('p1', 1230.53), ('p2', 1169.47)");
    old('a', 'friend', 'p1', 'p2', 1, 100, { w: [1200, 1216], b: [1200, 1184] });
    old('b', 'bot', 'p1', null, 0, 150, null);
    old('c', 'friend', 'p2', 'p1', 0, 160, null);
    old('d', 'friend', 'p2', 'p1', 1, 200, { w: [1184, 1169], b: [1216, 1231] });
    for (let i = 0; i < 2; i++) setUp();
    expect(ratings.of('p1')).toBe(1230.53);
    expect(ratings.card('p1')).toEqual({
      elo: 1231, results: 2, peak: 1231, log: [
        { at: 100, elo: 1216, change: 16, why: 'friend', rival: 'Işıl', ref: 'a' }, { at: 200, elo: 1231, change: 15, why: 'friend', rival: 'Işıl', ref: 'd' },
      ],
    });
    expect(ratings.card('p2')).toMatchObject({ elo: 1169, results: 2, peak: 1200 });
    expect(ratings.counts()).toEqual(new Map([['p1', 2], ['p2', 2]]));
  });

  it('starts with odd old rows in it, and leaves them out of the log', () => {
    const fine = { w: [1200, 1216], b: [1200, 1184] };
    old('a', 'friend', 'p1', 'p2', 1, 100, null);
    old('b', 'friend', 'p1', null, 1, 110, fine);
    old('c', 'friend', 'p1', 'p2', 1, 120, { w: [1200], b: [1200, 1184] });
    old('d', 'friend', 'p1', 'p2', 1, 130, { w: [1200, null], b: 'x' });
    for (const [id, text] of [['e', null], ['f', ''], ['g', '{"w":[1200,'], ['h', '7'], ['i', '[]']] as const) {
      old(id, 'friend', 'p1', 'p2', 1, 140, null);
      sql.exec('UPDATE games SET change = ? WHERE id = ?', text, id);
    }
    old('j', 'bot', 'p1', null, 0, 150, null);
    sql.exec("UPDATE games SET side = 'w', owner = 'p1', summary = '{' WHERE id = 'j'");
    old('k', 'friend', 'p1', 'p2', 1, 200, fine);
    expect(setUp).not.toThrow();
    expect(ratings.card('p1').log.map((s) => s.ref)).toEqual(['k']);
    expect(ratings.card('p2')).toMatchObject({ elo: 1200, results: 1 });
    expect(school.state('p1').bots).toEqual({});
  });

  it('shows a hundred steps, the newest, and remembers the peak', () => {
    setUp();
    for (let i = 0; i < 130; i++) ratings.move('p1', i ? 1000 + i : 1500, { at: i, why: 'bot', rival: 'Tekir', ref: `g${i}` });
    const card = ratings.card('p1');
    expect([card.log.length, card.log[0]!.at, card.log.at(-1)!.at, card.peak, card.elo, card.results]).toEqual([100, 30, 129, 1500, 1129, 130]);
    expect(card.log[0]).toEqual({ at: 30, elo: 1030, change: 1, why: 'bot', rival: 'Tekir', ref: 'g30' });
  });
});

it('lets the peak begin where the player began', () => {
  setUp();
  const lose = (who: string, elo: number) => ratings.move(who, elo, { at: 1, why: 'bot', rival: 'Tekir' });
  lose('p1', 1171.2);
  expect(ratings.card('p1').peak).toBe(1200);
  // Nobody has earned the 1200 from before the level test.
  ratings.move('p2', 500, { at: 1, why: 'placement' });
  lose('p2', 480);
  expect(ratings.card('p2').peak).toBe(500);
});

describe('the class', () => {
  beforeEach(setUp);
  const exam = (right: number, grade: number, key: string, day = '2026-12-25') => school.exam('p1', { grade, right, of: 8, key: `sinav-no-${key}` }, noon(day));
  const none: PlacementRequest = { start: 'none', answers: [] };
  const test = (ok: boolean): PlacementRequest => {
    const answers: PlacementRequest['answers'] = [];
    while (answers.length < QUESTIONS) answers.push({ id: nextQuestion('casual', answers, () => 0.5).id, ok });
    return { start: 'casual', answers };
  };

  it('finds the class for an Elo', () => {
    expect([50, 100, 399, 400, 699, 700, 1999, 2000, 2800].map(gradeFor)).toEqual([1, 1, 1, 2, 2, 3, 7, 8, 8]);
  });

  it('counts only the first failure of a day, and nothing after the first pass', () => {
    expect(school.place('p1', none, noon('2026-12-25'))).toMatchObject({ test: 300, grade: 1, rating: [1200, 300] });
    const first = exam(5, 1, 'a');
    const failed = afterExam(300, { from: 100, to: 400 }, false);
    expect(first).toMatchObject({ passed: false, rating: [300, Math.round(failed)] });
    expect(exam(5, 1, 'a')).toMatchObject({ passed: false, rating: first.rating, state: { exams: { 1: { tries: 1 } } } });
    expect(exam(0, 1, 'b').rating).toBeNull();
    // Another day in Istanbul, though not yet in Greenwich.
    const late = school.exam('p1', { grade: 1, right: 1, of: 8, key: 'sinav-gece' }, Date.parse('2026-12-25T21:30:00Z'));
    expect(late.rating).not.toBeNull();
    const before = ratings.of('p1');
    const passed = exam(6, 1, 'c', '2026-12-26');
    expect(passed.rating).toEqual([Math.round(before), Math.round(afterExam(before, { from: 100, to: 400 }, true))]);
    expect(passed.state).toMatchObject({ grade: 2, results: 0, exams: { 1: { passed: true, tries: 4 } } });
    expect(exam(8, 1, 'd', '2026-12-27')).toMatchObject({ passed: true, rating: null, state: { grade: 2 } });
    expect(exam(0, 1, 'e', '2026-12-27')).toMatchObject({ passed: false, rating: null, state: { exams: { 1: { passed: true, tries: 6 } } } });
    expect(ratings.card('p1').log.map((s) => [s.why, s.rival])).toEqual([['placement', undefined], ['exam', '1'], ['exam', '1'], ['exam', '1']]);
    expect(() => exam(8, 3, 'f')).toThrow('açılmadı');
  });

  it('moves the Elo with the first level test only, and never closes what an exam has opened', () => {
    const best = school.place('p1', test(true), 1);
    expect(best.test).toBeGreaterThan(1700);
    expect(best).toMatchObject({ rating: [1200, best.test], grade: gradeFor(best.test) });
    const worst = school.place('p1', test(false), 2);
    expect(worst.test).toBeLessThan(700);
    expect(worst).toMatchObject({ grade: gradeFor(worst.test), rating: [best.test, best.test], state: { elo: best.test, placed: { at: 2, elo: worst.test } } });
    exam(8, worst.grade, 'a');
    expect(school.place('p1', none, 3)).toMatchObject({ test: 300, grade: worst.grade + 1 });
    expect(school.state('p2')).toMatchObject({ grade: null, elo: 1200 });
  });

  it('takes no test it did not set', () => {
    const { answers } = test(true);
    for (const body of [
      null, {}, { start: 'pro', answers }, { start: 'casual', answers: 'x' }, { start: 'casual', answers: answers.slice(1) }, { start: 'none', answers },
      { start: 'casual', answers: [...answers.slice(1), answers[1]] }, { start: 'casual', answers: [...answers.slice(1), { id: 'yok', ok: true }] },
      { start: 'casual', answers: [...answers.slice(1), { id: answers[0]!.id, ok: 1 }] },
    ]) expect(() => school.place('p1', body, 1)).toThrow();
    expect(school.state('p1').grade).toBeNull();
  });

  it('counts games by regular, with my own moves in the longest', () => {
    const game = (side: 'w' | 'b', name: string, result: string, plies: number, owner = 'p1') => sql.exec(
      "INSERT INTO games (source, result, rated, owner, side, summary, change) VALUES ('bot', ?, 0, ?, ?, ?, 'null')",
      result, owner, side, JSON.stringify({ white: { name: side === 'w' ? 'Ada' : name }, black: { name: side === 'w' ? name : 'Ada' }, plies }),
    );
    game('w', 'Tekir', '1-0', 41);
    game('w', 'Tekir', '0-1', 20);
    game('b', 'Tekir', '0-1', 81);
    game('b', 'Kahveci Nazmi', '1/2-1/2', 81);
    game('b', 'Biri', '0-1', 30);
    game('w', 'Tekir', '1-0', 200, 'p2');
    expect(school.state('p1').bots).toEqual({ tekir: { won: 2, drawn: 0, lost: 1, longest: 40 }, kahveci: { won: 0, drawn: 1, lost: 0, longest: 40 } });
  });
});

describe('the daily puzzle', () => {
  beforeEach(setUp);

  it('counts days solved on their own day, up to today or yesterday', () => {
    expect(streak('p1', '2026-12-28')).toEqual({ now: 0, best: 0 });
    for (const day of ['2026-12-28', '2026-12-29', '2026-12-30']) solve('p1', day);
    expect(streak('p1', '2026-12-30')).toEqual({ now: 3, best: 3 });
    expect(streak('p1', '2026-12-31')).toEqual({ now: 3, best: 3 });
    expect(streak('p1', '2027-01-01')).toEqual({ now: 0, best: 3 });
    // Solving it afterwards fills the calendar, not the streak.
    solve('p1', '2026-12-31', '2027-01-01');
    solve('p1', '2027-01-01');
    expect(streak('p1', '2027-01-01')).toEqual({ now: 1, best: 3 });
    expect(streak('p2', '2027-01-01')).toEqual({ now: 0, best: 0 });
  });

  it('does not count the solution looked at, and keeps the first result', () => {
    solve('p1', '2026-12-28', '2026-12-28', { ...good, solved: false, hints: 2 });
    solve('p1', '2026-12-28');
    const view = daily.view('p1', null, noon('2026-12-28'), friends);
    expect(view).toMatchObject({ mine: { solved: false, hints: 2 }, solvers: [], streak: { now: 0, best: 0 } });
  });

  it('changes at midnight in Istanbul', () => {
    const at = (time: string) => daily.view('p1', null, Date.parse(time), friends).today;
    expect([at('2026-12-27T20:59:59Z'), at('2026-12-27T21:00:00Z')]).toEqual(['2026-12-27', '2026-12-28']);
    expect(() => daily.store('p1', { day: '2026-12-28', ...good }, Date.parse('2026-12-27T20:59:59Z'))).toThrow('açılmadı');
  });

  it('fills the calendar and names the solvers in their order', () => {
    solve('p2', '2026-12-28', '2026-12-28', { ...good, wrong: 1 });
    solve('p1', '2026-12-28');
    solve('p1', '2026-12-29', '2026-12-29', { ...good, hints: 1 });
    solve('p1', '2026-12-30', '2026-12-31');
    solve('p1', '2026-12-31', '2026-12-31', { ...good, solved: false });
    solve('p1', '2027-01-01');
    expect(daily.month('p1', '2026-12', noon('2027-01-02'))).toEqual({
      month: '2026-12', days: { '2026-12-28': 'clean', '2026-12-29': 'solved', '2026-12-30': 'late', '2026-12-31': 'seen' },
    });
    expect(daily.month('p1', null, noon('2027-01-02'))).toEqual({ month: '2027-01', days: { '2027-01-01': 'clean' } });
    expect(daily.view('p2', '2026-12-28', noon('2027-01-02'), friends).solvers).toEqual([{ ...friends[1], clean: false }, { ...friends[0], clean: true }]);
    expect(() => daily.month('p1', '2026-13', 0)).toThrow('ay yok');
  });

  const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

  it('goes back to the first day, for the calendar only', () => {
    const today = '2026-12-28';
    solve('p1', today);
    solve('p1', dayBefore(today), today);
    let day = FIRST_DAY;
    for (let i = 0; i < 300; i++, day = new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10)) solve('p1', day, today);
    expect(streak('p1', today)).toEqual({ now: 1, best: 1 });
    expect(daily.view('p1', FIRST_DAY, noon(today), friends)).toMatchObject({ day: FIRST_DAY, today, mine: good, solvers: [{ id: 'p1' }] });
    const first = daily.month('p1', FIRST_DAY.slice(0, 7), noon(today)).days;
    expect([first[FIRST_DAY], new Set(Object.values(first))]).toEqual(['late', new Set(['late'])]);
    // Late days are not even looked at.
    const plan = sql.exec<{ detail: string }>("EXPLAIN QUERY PLAN SELECT day FROM daily WHERE player = 'p1' AND solved = 1 AND on_time = 1 ORDER BY day");
    expect(plan.toArray().map((r) => r.detail).join()).toContain('daily_on_time');

    const before = dayBefore(FIRST_DAY);
    expect(() => daily.view('p1', before, noon(today), friends)).toThrow('bulmaca yok');
    expect(() => solve('p1', before, today)).toThrow('bulmaca yok');
    expect(() => daily.month('p1', before.slice(0, 7), noon(today))).toThrow('bulmaca yok');
    expect(() => daily.month('p1', '2027-01', noon(today))).toThrow('gelmedi');
  });

  it('knows no other days than those of the calendar', () => {
    const now = noon('2027-03-05');
    for (const day of ['2027-02-29', '2027-2-3', 'dün', '2027-03-06']) expect(() => daily.view('p1', day, now, friends), day).toThrow();
  });
});
