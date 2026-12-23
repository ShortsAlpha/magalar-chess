import { describe, expect, it, vi } from 'vitest';
import { countsDouble, drawProgram, nightBill, nightModes, nightRows, programProblem, type ModeId, type NightView } from '@shared';

vi.mock('../../net/store', async () => { const { signal } = await import('@preact/signals'); return { me: signal({ id: 'a', name: 'Ada' }), room: signal(null) }; });
const { billText, broughtBy, counts2, duration, endOf, gameNo, lastNightText, lastText, myRank, nightly, put, rankText, shift, upNext, wonText } = await import('./night');
const { room } = await import('../../net/store') as unknown as { room: { value: unknown } };

const PEOPLE = { a: { name: 'Ada', playerId: 'a' }, u: { name: 'Umut', playerId: 'u' }, e: { name: 'Ege', playerId: 'e' }, 'bot-dayi': { name: 'Kadir', playerId: null, cast: 'dayi' as const } };
/** `orders`: who came in where, game by game; equal places in one string, as in 'a u'. */
function night(program: ModeId[], orders: string[][], over = false, planned = orders.length ? program.length : 0): NightView {
  const n: NightView = { id: 'n', program, games: [], people: PEOPLE, planned, over, bill: null };
  orders.forEach((order, g) => {
    const all = order.flatMap((x) => x.split(' '));
    const placements = order.flatMap((x, i) => x.split(' ').map((who) => ({ seat: all.indexOf(who), place: 1 + order.slice(0, i).flatMap((y) => y.split(' ')).length, score: 0 })));
    const double = countsDouble(n, g);
    n.games.push({ gameId: `g${g}`, mode: program[g]!, double, rows: nightRows({ placements, winners: order[0]!.split(' ').map((who) => all.indexOf(who)) }, (seat) => all[seat]!, double) });
  });
  if (over) n.bill = nightBill(n);
  return n;
}
const THREE: ModeId[] = ['simsek', 'zar', 'barut'];

describe('where the night stands', () => {
  it('counts the game being prepared, and stays at the last one when it is over', () => {
    expect([[], [['a', 'u']], [['a', 'u'], ['a', 'u']]].map((x) => gameNo(night(THREE, x)))).toEqual([1, 2, 3]);
    expect(gameNo(night(THREE, [['a', 'u'], ['a', 'u'], ['a', 'u']], true))).toBe(3);
    // Ended early by the host.
    const early = night(THREE, [['a', 'u']], true);
    expect([gameNo(early), upNext(early), counts2(early, 0)]).toEqual([1, undefined, false]);
  });
  it('doubles only the last game of the program', () => {
    const n = night(THREE, [['a', 'u']]);
    expect([0, 1, 2].map((i) => counts2(n, i))).toEqual([false, false, true]);
    expect(upNext(n)).toBe('zar');
  });
  it('doubles nothing in a night made shorter, until it has its length again', () => {
    const short = night(['simsek', 'zar'], [['a', 'u']], false, 3);
    expect([counts2(short, 1), lastText(short)]).toEqual([false, 'Gecenin son eli. Program kısaldığı için puanlar tek sayılır.']);
    const again = night(['simsek', 'zar', 'taht'], [['a', 'u']], false, 3);
    expect([[0, 1, 2].map((i) => counts2(again, i)), lastText(again)]).toEqual([[false, false, true], null]);
    expect(lastText(night(['simsek', 'zar'], [['a', 'u']]))).toBe('Gecenin son eli, puanlar çift sayılır.');
    // What the table says about a game already played stays, whatever comes after it.
    expect(counts2(night(['simsek', 'zar'], [['a', 'u'], ['a', 'u']], true, 2), 1)).toBe(true);
  });
  it('knows my own place, and nothing without a night or on an older server', () => {
    room.value = { night: night(THREE, [['u', 'a', 'e']]) };
    expect([nightly.value, myRank.value, rankText(myRank.value)]).toEqual([true, 2, '2. sıradasın']);
    room.value = { night: null };
    expect([nightly.value, myRank.value, rankText(null)]).toEqual([true, null, '']);
    room.value = {};
    expect([nightly.value, myRank.value]).toEqual([false, null]);
    expect(rankText(1)).toBe('birincisin');
  });
});

it('says what the last game was worth, doubled in the last of the program', () => {
  const n = night(['zar', 'taht'], [['a', 'u', 'e'], ['u', 'a', 'e']]);
  expect(['u', 'a', 'e', 'x'].map((who) => broughtBy(n, 'g1', who))).toEqual([6, 2, 0, null]);
  // The table may arrive a moment after the game has ended.
  expect(broughtBy(n, 'g2', 'u')).toBeNull();
});

describe('the end in words', () => {
  it('one winner, by games won where the points are equal, and one bill', () => {
    const end = endOf(night(THREE, [['a', 'u', 'e'], ['a', 'u', 'e'], ['u', 'a', 'e']], true));
    expect(end).toEqual({ title: 'Gecenin galibi', first: ['a'], human: null, bill: "Hesap Ege'de: 3 çay." });
  });
  it('names the best of us behind a regular', () => {
    const end = endOf(night(THREE, [['bot-dayi', 'u', 'a']], true));
    expect([end.first, end.human]).toEqual([['bot-dayi'], 'İnsanların birincisi Umut.']);
  });
  it('praises nobody who pays as the last one', () => {
    expect(endOf(night(['zar', 'taht'], [['bot-dayi', 'u a']], true)).human).toBeNull();
    expect(endOf(night(['zar', 'taht'], [['bot-dayi', 'u a', 'e']], true)).human).toBe('İnsanların birincileri Umut ve Ada.');
  });
  it('shares both ends of the table', () => {
    const end = endOf(night(['zar', 'taht'], [['a u', 'e'], ['a u', 'e']], true));
    expect([end.title, end.first]).toEqual(['Gecenin galipleri', ['a', 'u']]);
    expect(billText({ people: PEOPLE, bill: { who: ['u', 'e'], teas: 2 } })).toBe("Hesap Umut ve Ege'de: 2'şer çay.");
    expect(billText({ people: PEOPLE, bill: null })).toBe('Bu gece hesap yok, kahveden olsun.');
  });
  it('says how the winner did it', () => {
    expect([wonText(27, 2, 5), wonText(6, 1, 1), wonText(9, 3, 3), wonText(5, 0, 4)]).toEqual(['27 puan, 5 elin 2 tanesini aldı.', '6 puan, tek eli aldı.', '9 puan, 3 elin hepsini aldı.', '5 puan, hiç el almadan.']);
  });
  it('puts the last night into one line', () => {
    expect(lastNightText({ at: 0, winners: ['Ada'], payers: ['Umut'], teas: 4, games: 4 })).toBe("Son gece, 4 el: Ada kazandı, çaylar Umut'tan: 4.");
    expect(lastNightText({ at: 0, winners: ['Ada', 'Ege'], payers: ['Umut', 'Kadir'], teas: 6, games: 6 })).toBe("Son gece, 6 el: Ada ve Ege kazandı, çaylar Umut ve Kadir'den: 6'şar.");
    expect(lastNightText({ at: 0, winners: ['Kadir'], payers: [], teas: 0, games: 2 })).toBe('Son gece, 2 el: Kadir kazandı, hesap yok.');
  });
  it('tells minutes as people do', () => {
    expect([5, 55, 60, 100, 125].map(duration)).toEqual(['5 dakika', '55 dakika', '1 saat', '1 saat 40 dakika', '2 saat 5 dakika']);
  });
});

describe('changing the program', () => {
  const four: ModeId[] = ['simsek', 'zar', 'barut', 'taht'];
  it('moves by one place, and never past a game already played', () => {
    expect(shift(four, 2, -1, 1)).toEqual(['simsek', 'barut', 'zar', 'taht']);
    expect(shift(four, 1, -1, 1)).toEqual(four);
    expect(shift(four, 0, 1, 1)).toEqual(four);
    expect(shift(four, 3, 1, 0)).toEqual(four);
  });
  it('puts a mode at the end or in place of the picked one, never twice and never a seventh', () => {
    expect(put(four, 'esir', null)).toEqual([...four, 'esir']);
    expect(put(four, 'esir', 1)).toEqual(['simsek', 'esir', 'barut', 'taht']);
    expect(put(four, 'zar', null)).toEqual(four);
    const six: ModeId[] = [...four, 'esir', 'gizli'];
    expect(put(six, 'istaka', null)).toEqual(six);
  });
  it('whatever the buttons send, the server takes', () => {
    for (const seats of [2, 3, 6]) for (let played = 0; played < 3; played++) for (let i = 0; i < 40; i++) {
      let program = drawProgram(seats, 4);
      const done = program.slice(0, played);
      program = shift(program, played + 1, i % 2 ? 1 : -1, played);
      const pool = nightModes(seats).filter((m) => !program.includes(m));
      program = put(program, pool[i % pool.length]!, i % 3 ? null : played);
      expect(programProblem(program, seats, done)).toBeNull();
      expect(programProblem(drawProgram(seats, program.length, done), seats, done)).toBeNull();
      if (played) expect(programProblem(program.slice(0, Math.max(2, played + 1)), seats, done)).toBeNull();
    }
  });
});
