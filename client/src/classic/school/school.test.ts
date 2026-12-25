import { describe, expect, it } from 'vitest';
import type { SchoolState } from '@shared/classic/school/net';
import { GRADES } from '@shared/classic/school/plan';
import { Pos } from '@shared/classic/pos';
import type { Color, Motif, MoveClass, ReviewedGame } from '@shared/classic/types';
import { goOn, newRound, ways } from './collect';
import { atTheEnd, myMoves, onBoard } from './finish';
import { gameDone, gameLater, nextStop, starsFor, stopsOf, withUnsent } from './path';
import { themeScores } from './themes';
import { weakSpot } from './weak';

const school = (over: Partial<SchoolState> = {}): SchoolState => ({ elo: 820, results: 3, grade: 3, placed: { at: 1, elo: 800 }, done: {}, exams: {}, bots: {}, ...over });
const record = (won = 0, lost = 0, drawn = 0, longest = 20) => ({ won, lost, drawn, longest });
const grade = (n: number) => GRADES[n - 1]!;
const states = (n: number, s: SchoolState) => stopsOf(grade(n), s, nextStop(GRADES, s)).map((x) => x.state);

describe('the path', () => {
  it('has nothing to go on with before the level test', () => {
    const s = school({ grade: null });
    expect(nextStop(GRADES, s)).toBeNull();
    expect(new Set(states(1, s))).toEqual(new Set(['closed']));
  });
  it('goes through the present class one after the other', () => {
    expect(nextStop(GRADES, school())?.key).toBe('s3-at-catali');
    expect(states(3, school())).toEqual(['next', ...Array(7).fill('closed'), 'open']);
    const s = school({ done: { 's3-at-catali': 3, 's3-catal': 1 } });
    expect(states(3, s).slice(0, 4)).toEqual(['done', 'done', 'next', 'closed']);
    expect(stopsOf(grade(3), s, nextStop(GRADES, s)).slice(0, 3).map((x) => x.stars)).toEqual([3, 1, 0]);
  });
  it('leaves the classes below open and the ones above closed', () => {
    expect(states(2, school())).toEqual([...Array(8).fill('open'), 'done']);
    expect(new Set(states(4, school()))).toEqual(new Set(['closed']));
  });
  const three = { 's3-at-catali': 3, 's3-catal': 3, 's3-acmaz': 3 } as const;
  it('asks for one win against the regular, also an older one', () => {
    const next = (bots: SchoolState['bots']) => nextStop(GRADES, school({ done: three, bots }))?.key;
    expect(next({})).toBe('mac-3-simitci');
    expect(next({ simitci: record(0, 1, 4) })).toBe('mac-3-simitci');
    expect(next({ simitci: record(1) })).toBe('s3-sis');
  });
  it('lets one go on after two losses and keeps the game open', () => {
    const s = school({ done: three, bots: { simitci: record(0, 2) } });
    expect(nextStop(GRADES, s)?.key).toBe('s3-sis');
    const stop = stopsOf(grade(3), s, nextStop(GRADES, s))[3]!;
    expect([stop.state, stop.later]).toEqual(['open', true]);
    expect(gameLater('simitci', { simitci: record(1, 5) })).toBe(false);
  });
  it('asks nobody to beat Nazmi', () => {
    expect(gameDone('kahveci', { kahveci: record(0, 3, 0, 39) })).toBe(false);
    expect(gameDone('kahveci', { kahveci: record(0, 1, 0, 40) })).toBe(true);
    expect(gameDone('kahveci', { kahveci: record(0, 0, 1, 12) })).toBe(true);
    expect(gameDone('hakim', { hakim: record(0, 1, 1, 80) })).toBe(false);
  });
  const all = (n: number) => Object.fromEntries(grade(n).nodes.flatMap((x) => (x.t === 'lesson' ? [[x.id, 2 as const]] : [])));
  it('ends a class with its exam', () => {
    const s = school({ done: all(3), bots: { simitci: record(1), taksici: record(0, 2) } });
    expect(nextStop(GRADES, s)?.key).toBe('sinav-3');
    expect(states(3, s).at(-1)).toBe('next');
  });
  it('comes back to what was left out once the last exam is passed', () => {
    const done = Object.assign({}, ...GRADES.map((g) => all(g.n)));
    const bots = Object.fromEntries(GRADES.flatMap((g) => g.nodes.flatMap((x) => (x.t === 'game' ? [[x.bot, record(1)]] : []))));
    const over = school({ grade: 8, done, bots, exams: { 8: { passed: true, tries: 1 } } });
    expect(nextStop(GRADES, over)).toBeNull();
    const { 's5-aday': _, ...rest } = done;
    const left = school({ ...over, done: rest });
    expect(nextStop(GRADES, left)).toMatchObject({ key: 's5-aday', grade: 5, left: true });
    expect(states(5, left)[0]).toBe('next');
    expect(states(8, left).at(-1)).toBe('done');
  });
  it('always has exactly one next step on the board', () => {
    for (let n = 1; n <= 8; n++) for (let k = 0; k <= grade(n).nodes.length; k++) {
      const done = Object.fromEntries(grade(n).nodes.slice(0, k).flatMap((x) => (x.t === 'lesson' ? [[x.id, 3 as const]] : [])));
      const bots = Object.fromEntries(grade(n).nodes.slice(0, k).flatMap((x) => (x.t === 'game' ? [[x.bot, record(1)]] : [])));
      const s = school({ grade: n, done, bots });
      expect(states(n, s).filter((x) => x === 'next')).toHaveLength(1);
    }
  });
});

describe('stars', () => {
  it('three without a slip, two with at most two', () => expect([0, 1, 2, 3, 9].map(starsFor)).toEqual([3, 2, 2, 1, 1]));
  it('counts what the server has not heard yet, and never less than before', () => {
    const s = school({ done: { a: 3 } });
    expect(withUnsent(s, [{ id: 'a', stars: 1 }, { id: 'b', stars: 2 }]).done).toEqual({ a: 3, b: 2 });
    expect(withUnsent(s, [])).toBe(s);
  });
});

describe('the weak spot', () => {
  /** A game where the moves of White and Black in turn were these mistakes. */
  const game = (...plies: ([Motif, MoveClass] | null)[]) => ({
    game: { white: { name: 'A', id: 'me' }, black: { name: 'B' } },
    review: { startFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', plies: plies.map((p) => (p ? { motif: p[0], cls: p[1] } : { cls: 'best' })) },
  }) as unknown as ReviewedGame;
  const white = (): Color => 'w';
  it('is what I get wrong most often, with the number', () => {
    const w = weakSpot([game(['fork', 'blunder'], null, ['fork', 'mistake'], null, ['pin', 'mistake']), game(['fork', 'miss'])], white);
    expect(w).toMatchObject({ motif: 'fork', count: 3, themes: ['fork'], text: 'Son maçlarında 3 kez çatala düştün.' });
  });
  it('needs three of them, by me, and puzzles for it', () => {
    expect(weakSpot([game(['fork', 'blunder'], ['fork', 'blunder'], ['fork', 'blunder'], ['fork', 'blunder'])], white)).toBeNull();
    expect(weakSpot([game(['position', 'blunder'], null, ['position', 'blunder'], null, ['position', 'blunder'])], white)).toBeNull();
    expect(weakSpot([game(['fork', 'good'], null, ['fork', 'good'], null, ['fork', 'good'])], white)).toBeNull();
    expect(weakSpot([game(['fork', 'blunder'], null, ['fork', 'blunder'], null, ['fork', 'blunder'])], () => null)).toBeNull();
  });
});

it('sorts the themes of a test into what sits and what does not', () => {
  const { good, weak } = themeScores([{ ok: true, themes: ['fork'] }, { ok: true, themes: ['fork', 'pin'] }, { ok: false, themes: ['pin'] }, { ok: false, themes: ['skewer', 'skewer'] }]);
  expect(good.map((s) => s.theme)).toEqual(['fork']);
  expect(weak).toEqual([{ theme: 'skewer', right: 0, count: 1 }, { theme: 'pin', right: 1, count: 2 }]);
});

describe('collecting', () => {
  const step = { fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', from: 'a1', targets: ['a5', 'e5', 'e1'] } as const;
  const round = () => newRound({ ...step, targets: [...step.targets] });
  it('moves one piece again and again and counts', () => {
    let r = round();
    for (const to of ['a5', 'e5', 'e1'] as const) { expect(ways(r).size).toBe(1); r = goOn(r, to)!.round; }
    expect(r).toMatchObject({ at: 'e1', left: [], count: 3, last: { from: 'e5', to: 'e1' } });
    expect(ways(r).size).toBe(0);
    expect(goOn(r, 'e2')).toBeNull();
  });
  it('takes only moves the piece can make, and ones beside the way count too', () => {
    expect(goOn(round(), 'b3')).toBeNull();
    expect(goOn(round(), 'a4')!.round).toMatchObject({ left: ['a5', 'e5', 'e1'], count: 1 });
  });
  it('knows when the piece would be taken', () => {
    expect(goOn(round(), 'a8')!.burnt).toBe(false);
    const guarded = { fen: '6k1/1p6/8/8/8/8/8/R5K1 w - - 0 1', from: 'a1' as const, targets: ['a6' as const] };
    expect(goOn(newRound(guarded), 'a6')!.burnt).toBe(true);
  });
});

describe('a position played out', () => {
  const ladder = { fen: '7k/R7/1R6/8/8/8/8/K7 w - - 0 1', side: 'w', goal: 'mate', moves: 3 } as const;
  it('ends with mate, and stalemate is not enough', () => {
    expect(onBoard(ladder, ['b6b8'])).toEqual({ ok: true, why: 'mate' });
    expect(onBoard(ladder, [])).toBeNull();
    const pat = { fen: '7k/8/5K2/6Q1/8/8/8/8 w - - 0 1', side: 'w', goal: 'win', moves: 5 } as const;
    expect(onBoard(pat, ['g5g6'])).toEqual({ ok: false, why: 'stalemate' });
    expect(onBoard({ ...pat, goal: 'draw' }, ['g5g6'])).toEqual({ ok: true, why: 'drawn' });
  });
  it('a new queen wins only when she survives the answer', () => {
    const run = { fen: '7k/P7/8/8/8/8/8/K7 w - - 0 1', side: 'w', goal: 'win', moves: 3 } as const;
    expect(onBoard(run, ['a7a8q'])).toBeNull();
    expect(onBoard(run, ['a7a8q', 'h8h7'])).toEqual({ ok: true, why: 'queen' });
    const taken = { ...run, fen: '1r5k/P7/8/8/8/8/6R1/K7 w - - 0 1' };
    expect(onBoard(taken, ['a7a8q', 'b8a8'])).toBeNull();
  });
  it('counts my own moves whoever begins', () => {
    expect(myMoves(ladder, ['b6b7', 'h8g8', 'a7a8'])).toBe(2);
    expect(Pos.from('7k/8/8/8/8/8/8/K6R b - - 0 1').turn).toBe('b');
    expect(myMoves({ ...ladder, fen: '7k/8/8/8/8/8/8/K6R b - - 0 1' }, ['h8g8', 'h1h2'])).toBe(1);
  });
  it('is weighed at the end of the moves', () => {
    const line = (cp: number) => ({ score: { cp }, depth: 10, pv: [] });
    expect(atTheEnd({ ...ladder, goal: 'win' }, line(900)).ok).toBe(true);
    expect(atTheEnd({ ...ladder, goal: 'win' }, line(100)).ok).toBe(false);
    expect(atTheEnd({ ...ladder, goal: 'draw' }, line(-20)).ok).toBe(true);
    expect(atTheEnd({ ...ladder, goal: 'draw' }, line(-400)).ok).toBe(false);
    expect(atTheEnd({ ...ladder, side: 'b', goal: 'win' }, line(-900)).ok).toBe(true);
    expect(atTheEnd(ladder, line(900))).toEqual({ ok: false, why: 'late' });
  });
});
