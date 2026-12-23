import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bet, GameResult, GameView } from '@shared';

const told: string[] = [];
const heard: string[] = [];
vi.mock('../../net/store', async () => { const { signal } = await import('@preact/signals'); return { room: signal(null), mySeat: signal(0), view: signal(null) }; });
vi.mock('../../audio', () => ({ sound: new Proxy({}, { get: (_, what) => () => { heard.push(String(what)); } }) }));
vi.mock('./news', () => ({ tellTable: (x: string) => told.push(x) }));
const { betGoes, bets, bettorsOn, endingText, lostOn, myBet, myBetText, myOffer, putAway, sidesOf, stakeText, watchBets, wentText } = await import('./bets');
const { room, view } = await import('../../net/store') as unknown as { room: { value: unknown }; view: { value: unknown } };

const NAMES = ['Ada', 'Umut', 'Ege', 'Lale'];
const table = (teams: number[], alive: boolean[], mode = 'ffa') => ({ config: { teams: mode, mode: 'esir' }, phase: 'turn', seats: NAMES.map((name, seat) => ({ seat, name, playerId: seat < 2 ? `p${seat}` : null, team: teams[seat]!, alive: alive[seat]! })) }) as unknown as GameView;
const bet = (by: number, on: number, more: Partial<Bet> = {}): Bet => ({ by, on, win: 2, state: 'open', ...more });
beforeEach(() => { told.length = 0; heard.length = 0; });

describe('what there is to bet on', () => {
  it('is everybody still playing, partners together', () => {
    expect(sidesOf(table([0, 1, 2, 3], [false, true, true, true]))).toEqual([{ team: 1, seats: [1] }, { team: 2, seats: [2] }, { team: 3, seats: [3] }]);
    expect(sidesOf(table([0, 1, 0, 1], [false, true, false, true], '2v2'))).toEqual([{ team: 1, seats: [1, 3] }]);
  });
  it('is offered only to me, until I have bet, and never by an older server', () => {
    room.value = { offers: [{ seat: 1, until: 9, win: 2 }] };
    expect(myOffer.value).toBeNull();
    room.value = { offers: [{ seat: 0, until: 9, win: 2 }], bets: [] };
    expect(myOffer.value?.win).toBe(2);
    room.value = { offers: [{ seat: 0, until: 9, win: 2 }], bets: [bet(0, 1)] };
    expect([myOffer.value, myBet.value?.on]).toEqual([null, 1]);
    room.value = {};
    expect([bets.value, myOffer.value, myBet.value]).toEqual([[], null, null]);
  });
  it('shows a bet on one partner at both', () => {
    room.value = { bets: [bet(0, 1), bet(2, 3, { state: 'void' })] };
    const v = table([0, 1, 0, 1], [false, true, false, true], '2v2');
    expect([1, 3, 0].map((s) => bettorsOn(v, s))).toEqual([[0], [0], []]);
  });
});

it('tells the table about the bets of others, once, and not about old ones after a reload', () => {
  view.value = table([0, 1, 2, 3], [false, false, true, true]);
  room.value = { gameId: 'g1', bets: [bet(1, 2)] };
  putAway.value = true;
  const stop = watchBets();
  expect([told, putAway.value]).toEqual([[], false]);
  room.value = { gameId: 'g1', bets: [bet(1, 2), bet(0, 3)] };
  expect(told).toEqual([]);
  room.value = { gameId: 'g1', bets: [bet(1, 2), bet(0, 3), bet(3, 2)] };
  room.value = { gameId: 'g1', bets: [bet(1, 2), bet(0, 3), bet(3, 2)] };
  expect(told).toEqual(["Lale, Ege'ye bir çay koydu"]);
  room.value = { gameId: 'g2', bets: [] };
  expect(told).toHaveLength(1);
  stop();
});

it('says at once that my bet is lost, one time', () => {
  const v = table([0, 1, 2, 3], [false, false, true, true]);
  view.value = v;
  room.value = { gameId: 'g3', bets: [bet(0, 1)] };
  expect(myBetText(v)).toBe("Umut'a bir çay koydun. Tutarsa 2 çayın silinir, tutmazsa 1 çay yazılır.");
  const stop = watchBets();
  for (let i = 0; i < 2; i++) room.value = { gameId: 'g3', bets: [bet(0, 1, { state: 'lost' })] };
  expect(heard).toEqual(['no']);
  expect([myBetText(v), lostOn(v, 1), lostOn(v, 2)]).toEqual(['Umut elendi, bahsin tutmadı. Sana 1 çay yazılır.', true, false]);
  expect(myBetText({ ...v, phase: 'over' })).toBeNull();
  stop();
});

it('tells the price of ending the game early', () => {
  const lost = bet(1, 2, { state: 'lost' });
  const text = (...all: Bet[]) => { room.value = { bets: all }; return endingText(); };
  expect(text(lost)).toBeNull();
  expect(text(bet(0, 2))).toBe('Şimdi bitirirsen bahsin yanar, sana 1 çay yazılır.');
  expect(text(bet(0, 2), bet(1, 2))).toBe('Şimdi bitirirsen bahsin yanar, sana 1 çay yazılır. Ötekilerin bahsi sayılmaz.');
  expect(text(lost, bet(1, 2))).toBe('Şimdi bitirirsen açık bahisler sayılmaz.');
});

it('warns whoever gives up only where there would be a bet', () => {
  const all = table([0, 1, 2, 3], [true, true, true, true]);
  room.value = { bets: [] };
  expect(betGoes(all)).toBe(true);
  expect(betGoes({ ...all, config: { ...all.config, mode: 'taht' } })).toBe(false);
  expect(betGoes({ ...all, seats: all.seats.map((s) => ({ ...s, playerId: s.seat ? null : 'p0' })) })).toBe(false);
  expect(betGoes(table([0, 1, 2, 3], [true, true, false, false]))).toBe(false);
  room.value = {};
  expect(betGoes(all)).toBe(false);
});

it('says what it wins and costs, and how it went', () => {
  expect(stakeText(3)).toBe('Tutarsa 3 çayın silinir, tutmazsa 1 çay yazılır.');
  expect((['won', 'lost', 'void'] as const).map((state) => wentText(bet(0, 1, { state })))).toEqual(['tuttu, 2 çay silindi', 'tutmadı, 1 çay yazıldı', 'sayılmadı, el erken bitti']);
  // Whoever ended the game early while their side led.
  const v = table([0, 1, 2, 3], [false, true, true, false]);
  expect(wentText(bet(0, 1, { state: 'lost' }), v, { winners: [1] } as GameResult)).toBe('eli bitirince yandı, 1 çay yazıldı');
  expect(wentText(bet(0, 2, { state: 'lost' }), v, { winners: [1] } as GameResult)).toBe('tutmadı, 1 çay yazıldı');
});
