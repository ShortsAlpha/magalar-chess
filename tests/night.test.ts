import { describe, expect, it } from 'vitest';
import {
  bestPeople, betWin, countsDouble, drawProgram, MODES, NIGHT, NIGHT_LIVELY, nightBill, nightMinutes, nightModes, nightRows, nightTable, programProblem, sidesLeft,
  type ModeId, type NightGame, type NightView,
} from '@shared';

/** A finished game, by who came where; those on place 1 win. */
const game = (places: Record<string, number>, double = false, mode: ModeId = 'zar'): NightGame => {
  const who = Object.keys(places);
  const placements = who.map((x, seat) => ({ seat, place: places[x]!, score: 0 }));
  const winners = placements.filter((x) => x.place === 1).map((x) => x.seat);
  return { gameId: JSON.stringify(places), mode, double, rows: nightRows({ placements, winners }, (seat) => who[seat]!, double) };
};
const points = (g: NightGame) => Object.fromEntries(g.rows.map((r) => [r.who, r.points]));
const night = (...games: NightGame[]): Pick<NightView, 'games' | 'people'> => ({
  games,
  people: Object.fromEntries(games.flatMap((g) => g.rows).map(({ who }) => [who, { name: who, playerId: who.startsWith('bot-') ? null : who }])),
});
const ranks = (n: Pick<NightView, 'games'>) => nightTable(n).map((r) => `${r.rank} ${r.who} ${r.points}`);

describe('points', () => {
  it('one for everybody left behind, one more for the winner', () => {
    expect(points(game({ a: 1, b: 2, c: 3, d: 4 }))).toEqual({ a: 4, b: 2, c: 1, d: 0 });
    expect(points(game({ a: 1, b: 2 }))).toEqual({ a: 2, b: 0 });
  });
  it('equals do not leave each other behind', () => {
    expect(points(game({ a: 1, b: 2, c: 2, d: 4 }))).toEqual({ a: 4, b: 1, c: 1, d: 0 });
  });
  it('teams share the place', () => {
    expect(points(game({ a: 1, b: 3, c: 1, d: 3 }))).toEqual({ a: 3, b: 0, c: 3, d: 0 });
    expect(points(game({ a: 1, b: 3, c: 5, d: 1, e: 3, f: 5 }))).toEqual({ a: 5, b: 2, c: 0, d: 5, e: 2, f: 0 });
  });
  it('the last game counts twice', () => {
    expect(points(game({ a: 1, b: 2, c: 3, d: 4 }, true))).toEqual({ a: 8, b: 4, c: 2, d: 0 });
  });
});

describe('the table', () => {
  it('goes by points, then games won, then the latest game both played', () => {
    // a and b both have 4 points, but only a has won a game.
    expect(ranks(night(game({ a: 1, b: 2, c: 3, d: 4 }), game({ c: 1, b: 2, d: 3, a: 4 })))).toEqual(['1 c 5', '2 a 4', '3 b 4', '4 d 1']);
    expect(ranks(night(game({ a: 1, b: 2 }), game({ b: 1, a: 2 })))).toEqual(['1 b 2', '2 a 2']);
  });
  it('gives equals the same place and leaves the next one out', () => {
    expect(ranks(night(game({ a: 1, b: 1, c: 3 })))).toEqual(['1 a 2', '1 b 2', '3 c 0']);
  });
  it('people who never met are equal, and a circle shares the place', () => {
    expect(nightTable(night(game({ a: 1, x: 2 }), game({ b: 1, y: 2 }))).map((r) => r.rank)).toEqual([1, 1, 3, 3]);
    // a before b, b before c, c before a, each with the same points and wins.
    const rows = nightTable(night(game({ a: 1, b: 2 }), game({ b: 1, c: 2 }), game({ c: 1, a: 2 })));
    expect(rows.map((r) => [r.rank, r.points, r.wins, r.played])).toEqual([[1, 2, 1, 2], [1, 2, 1, 2], [1, 2, 1, 2]]);
  });
  it('is the same whatever order the rows come in', () => {
    const g = [game({ a: 1, b: 2, c: 3 }), game({ c: 1, a: 2, b: 3 }), game({ b: 1, c: 2, a: 3 }, true)];
    const turned = g.map((x) => ({ ...x, rows: [...x.rows].reverse() }));
    const byName = (n: NightGame[]) => nightTable({ games: n }).sort((x, y) => x.who.localeCompare(y.who));
    expect(byName(turned)).toEqual(byName(g));
  });
  it('names the best person behind a regular', () => {
    const n = night(game({ 'bot-usta': 1, a: 2, b: 3 }));
    expect(ranks(n)[0]).toBe('1 bot-usta 3');
    expect(bestPeople(n)).toEqual(['a']);
  });
});

describe('the bill', () => {
  it('goes to the last person, not to a regular, a tea for each game', () => {
    expect(nightBill(night(game({ a: 1, b: 2, 'bot-usta': 3 }), game({ a: 1, b: 2, 'bot-usta': 3 })))).toEqual({ who: ['b'], teas: 2 });
  });
  it('is paid by everybody who shares the last place', () => {
    expect(nightBill(night(game({ a: 1, b: 2, c: 2 })))).toEqual({ who: ['b', 'c'], teas: 1 });
  });
  it('spares whoever was in less than half of the games; exactly half counts', () => {
    const three = night(game({ a: 1, b: 2, c: 3 }), game({ a: 1, b: 2 }), game({ a: 1, b: 2 }));
    expect(nightBill(three)).toEqual({ who: ['b'], teas: 3 });
    expect(nightBill(night(game({ a: 1, b: 2, c: 3 }), game({ a: 1, b: 2 })))).toEqual({ who: ['c'], teas: 2 });
  });
  it('is never paid by whoever is first overall', () => {
    const partners = game({ a: 1, b: 1, 'bot-usta': 3, 'bot-dayi': 3 });
    expect(nightBill(night(partners, partners))).toBeNull();
    // With somebody behind them it is that one's.
    expect(nightBill(night(game({ a: 1, b: 1, c: 3, 'bot-usta': 3 })))).toEqual({ who: ['c'], teas: 1 });
    // Behind a regular the best person may still be the last one, together with an equal.
    expect(nightBill(night(game({ 'bot-usta': 1, a: 2, b: 2 })))).toEqual({ who: ['a', 'b'], teas: 1 });
  });
  it('is nobody\'s with fewer than two such people, or without a game', () => {
    expect(nightBill(night(game({ a: 1, 'bot-usta': 2 })))).toBeNull();
    expect(nightBill(night(game({ a: 1, b: 2 }), game({ a: 1, 'bot-usta': 2 }), game({ a: 1, 'bot-usta': 2 })))).toBeNull();
    expect(nightBill(night())).toBeNull();
  });
});

it('the last game counts double, unless the program is shorter than planned', () => {
  const program: ModeId[] = ['zar', 'esir', 'barut'];
  const g = game({ a: 1, b: 2 });
  expect([0, 1, 2].map((i) => countsDouble({ program, planned: 0, games: [] }, i))).toEqual([false, false, true]);
  expect(countsDouble({ program, planned: 3, games: [g, g] })).toBe(true);
  expect(countsDouble({ program: ['zar', 'esir'], planned: 3, games: [g] })).toBe(false);
  expect(countsDouble({ program: [...program, 'taht'], planned: 3, games: [g, g] })).toBe(false);
  expect(countsDouble({ program: [...program, 'taht'], planned: 3, games: [g, g, g] })).toBe(true);
});

describe('the program', () => {
  const dice = (seed: number) => () => (seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7fffffff) / 0x80000000;

  it('is drawn all different, playable, and lively from three games on', () => {
    for (let seed = 1; seed <= 200; seed++) for (const seats of [2, 3, 6]) for (let n = NIGHT.min; n <= NIGHT.max; n++) {
      const program = drawProgram(seats, n, [], dice(seed));
      expect(program).toHaveLength(n);
      expect(programProblem(program, seats)).toBeNull();
      if (n >= 3) expect(program.some((x) => NIGHT_LIVELY.includes(x))).toBe(true);
    }
  });
  it('keeps what it is given in front', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const program = drawProgram(4, 3, ['zar', 'esir'], dice(seed));
      expect(program.slice(0, 2)).toEqual(['zar', 'esir']);
      expect(NIGHT_LIVELY).toContain(program[2]);
    }
    expect(drawProgram(4)).toHaveLength(NIGHT.start);
  });
  it('is refused with a reason', () => {
    const why = (program: ModeId[], seats = 4, played: ModeId[] = []) => programProblem(program, seats, played);
    expect(why(['zar', 'esir'])).toBeNull();
    expect(why(['zar'])).toContain('2 ile 6');
    expect(why([...nightModes(4)].slice(0, 7))).toContain('2 ile 6');
    expect(why(['zar', 'zar'])).toContain('başka bir modda');
    expect(why(['zar', 'caydanlik'])).toContain('kazananı yok');
    expect(why(['zar', 'meydan'], 2)).toContain('en az 3');
    // Once it has been played it does not matter that somebody has left.
    expect(why(['meydan', 'zar'], 2, ['meydan'])).toBeNull();
    expect(why(['esir', 'zar'], 4, ['zar'])).toContain('Oynanmış');
    expect(why(['zar'], 4, ['zar'])).toContain('en az bir el');
    expect(why([], 1)).toContain('en az iki koltuk');
    expect(why(['zar', 'esir', 'barut'], 1)).toContain('en az iki koltuk');
  });
  it('offers every mode but Çaydanlık, Meydan from three', () => {
    expect(nightModes(3).sort()).toEqual((Object.keys(MODES) as ModeId[]).filter((x) => x !== 'caydanlik').sort());
    expect(nightModes(2)).not.toContain('meydan');
    expect(nightModes(1)).toEqual([]);
  });
  it('says how long it takes, to five minutes', () => {
    for (let seats = 2; seats <= 6; seats++) {
      expect(nightMinutes(['zar', 'simsek', 'esir'], seats) % 5).toBe(0);
      expect(nightMinutes(['zar', 'simsek', 'esir'], seats)).toBeGreaterThan(nightMinutes(['zar'], seats));
    }
  });
});

it('a right bet takes off one tea, two with four sides or more', () => {
  const seats = [[true, 0], [true, 1], [true, 0], [false, 2]].map(([alive, team]) => ({ alive: alive as boolean, team: team as number }));
  expect(sidesLeft(seats)).toEqual([0, 1]);
  expect(betWin(seats)).toBe(1);
  expect([2, 3, 4, 5].map((n) => betWin(Array.from({ length: n }, (_, team) => ({ alive: true, team }))))).toEqual([1, 1, 2, 2]);
});
