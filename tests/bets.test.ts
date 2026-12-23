import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nightTable, type ModeId } from '@shared';
import { Table } from './table';

vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(readonly ctx: unknown, readonly env: unknown) {} } }));
beforeEach(() => void vi.useFakeTimers({ now: 1_800_000_000_000 }));
afterEach(() => void vi.useRealTimers());

const states = (t: Table) => t.view.bets.map((x) => x.state);
const offers = (t: Table) => t.view.offers.map((x) => [x.seat, x.win]);
async function started(mode: ModeId, people: number, seats: number, teams?: '2v2'): Promise<Table> {
  const t = await Table.open(mode, people, seats);
  if (teams) await t.say('p1', { t: 'config', patch: { teams } });
  expect(await t.say('p1', { t: 'start' })).toBeNull();
  return t;
}

describe('who may bet, and for how much', () => {
  it('two teas with four sides left, one with three or two', async () => {
    const t = await started('meydan', 6, 6);
    await t.mate(0);
    expect(offers(t)).toEqual([[0, 2]]);
    await t.mate(1);
    expect(offers(t)).toEqual([[0, 2], [1, 2]]);
    await t.say('p1', { t: 'bet', on: 5 });
    await t.mate(2, 3);
    expect(offers(t)).toEqual([[1, 1], [2, 1], [3, 1]]);
    // What was on the slip stays.
    expect(t.view.bets).toEqual([{ by: 0, on: 5, win: 2, state: 'open' }]);
  });

  it.each<ModeId>(['meydan', 'simsek'])('%s: whoever gives up does not, also after a restart', async (mode) => {
    const t = await started(mode, 4, 4);
    await t.resign('p1');
    expect(offers(t)).toEqual([]);
    expect(await t.say('p1', { t: 'bet', on: 1 })).toContain('Pes ettin');
    t.restart();
    for (const id of ['p1', 'p2', 'p3', 'p4']) await t.join(id);
    expect(t.game.seats[0]!.alive).toBe(false);
    expect(await t.say('p1', { t: 'bet', on: 1 })).toContain('Pes ettin');
    await t.mate(1);
    expect(offers(t)).toEqual([[1, 1]]);
  });

  it('in teams everybody by how they went out themselves', async () => {
    // Seats 0 and 2 against 1 and 3.
    const first = await started('meydan', 4, 4, '2v2');
    await first.mate(0);
    expect(await first.say('p1', { t: 'bet', on: 1 })).toContain('Takımın daha oyunda');
    await first.resign('p3');
    // The game is over with one side left, so there is nobody to bet on.
    expect(first.view.status).toBe('over');

    const six = await Table.open('meydan', 6, 6);
    await six.say('p1', { t: 'config', patch: { teams: '2v2v2' } });
    await six.say('p1', { t: 'start' });
    // Partners: 0 and 3, 1 and 4, 2 and 5.
    await six.mate(0);
    expect(offers(six)).toEqual([]);
    await six.resign('p4');
    expect(offers(six)).toEqual([[0, 1]]);
    expect(await six.say('p4', { t: 'bet', on: 1 })).toContain('Pes ettin');

    const turned = await Table.open('meydan', 6, 6);
    await turned.say('p1', { t: 'config', patch: { teams: '2v2v2' } });
    await turned.say('p1', { t: 'start' });
    await turned.resign('p1');
    expect(await turned.say('p1', { t: 'bet', on: 1 })).toContain('Pes ettin');
    await turned.mate(3);
    expect(offers(turned)).toEqual([[3, 1]]);
  });

  it('nobody who was out before the table knew of bets', async () => {
    const t = await started('meydan', 4, 4);
    await t.mate(0);
    t.restart((room) => { for (const key of ['bets', 'outs', 'betsOn', 'gaveUp']) delete room[key]; });
    for (const id of ['p1', 'p2', 'p3', 'p4']) await t.join(id);
    expect(offers(t)).toEqual([]);
    await t.mate(1);
    expect(offers(t)).toEqual([[1, 1]]);
  });

  it('for a minute, which stands still while nobody is there', async () => {
    const t = await started('meydan', 2, 4);
    await t.mate(0);
    await t.pass(30_000);
    expect(offers(t)).toEqual([[0, 1]]);
    for (const id of ['p1', 'p2']) await t.leave(id);
    await t.pass(300_000);
    for (const id of ['p1', 'p2']) await t.join(id);
    await t.pass(20_000);
    expect(offers(t)).toEqual([[0, 1]]);
    await t.pass(15_000);
    expect(offers(t)).toEqual([]);
    expect(await t.say('p1', { t: 'bet', on: 1 })).toContain('süresi doldu');
  });
});

describe('how a bet ends', () => {
  it('it is lost the moment its side goes out, for everybody to see, and stays lost', async () => {
    const t = await started('meydan', 4, 4);
    await t.mate(0);
    await t.say('p1', { t: 'bet', on: 1 });
    expect(states(t)).toEqual(['open']);
    await t.mate(1);
    expect(t.view.status).toBe('playing');
    expect(states(t)).toEqual(['lost']);
    await t.say('p2', { t: 'bet', on: 2 });
    t.restart();
    for (const id of ['p1', 'p2', 'p3', 'p4']) await t.join(id);
    await t.mate(3);
    expect(t.view.status).toBe('over');
    expect(states(t)).toEqual(['lost', 'won']);
    // The tea of the game and that of the bet; the other one gets one off.
    expect(t.teas).toMatchObject({ p1: 2, p2: -1, p3: 0, p4: 0 });
  });

  it('whoever ends the game loses their own open bet, those of the others are void, a lost one stays lost', async () => {
    const t = await started('meydan', 3, 6);
    await t.mate(0);
    await t.say('p1', { t: 'bet', on: 1 });
    await t.mate(1);
    await t.say('p2', { t: 'bet', on: 4 });
    await t.mate(2);
    await t.say('p3', { t: 'bet', on: 5 });
    expect(states(t)).toEqual(['lost', 'open', 'open']);
    await t.say('p2', { t: 'finish' });
    expect(t.view.status).toBe('over');
    expect(states(t)).toEqual(['lost', 'lost', 'void']);
    expect(t.teas).toMatchObject({ p1: 2, p2: 1, p3: 0 });
  });

  it('several who go out together with the end are judged by the result', async () => {
    const t = await started('meydan', 3, 3);
    await t.mate(0);
    await t.say('p1', { t: 'bet', on: 1 });
    await t.mate(2);
    expect(states(t)).toEqual(['won']);
    expect(t.teas).toMatchObject({ p1: 0 });
  });

  it('a game that ended under the version before is settled once, with what was lost already', async () => {
    const t = await started('meydan', 4, 4);
    await t.mate(0);
    await t.say('p1', { t: 'bet', on: 1 });
    await t.mate(1);
    await t.say('p2', { t: 'bet', on: 2 });
    await t.mate(3);
    // As if nobody had looked at the bets.
    t.restart((room) => {
      const [first, second] = room.bets as { state: string }[];
      first!.state = 'lost';
      second!.state = 'open';
      delete room.betsDone;
    });
    for (const id of ['p1', 'p2']) await t.join(id);
    await t.pass(25_000);
    expect(states(t)).toEqual(['lost', 'won']);
    expect(t.teas).toMatchObject({ p1: 2, p2: -1 });
  });
});

it('tries again while the next game runs when the lobby did not answer', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const t = await started('meydan', 3, 3);
  await t.mate(0);
  await t.say('p1', { t: 'bet', on: 1 });
  t.reachable = false;
  await t.mate(1);
  await t.say('p1', { t: 'again' });
  await t.say('p1', { t: 'start' });
  await t.pass(30_000);
  expect(t.teas).toMatchObject({ p1: 0 });
  t.reachable = true;
  await t.pass(30_000);
  expect(t.view.status).toBe('playing');
  expect(t.teas).toMatchObject({ p1: 2 });
});

describe('a night', () => {
  const round = async (t: Table, how: 'start' | 'next', ...out: number[]) => {
    expect(await t.say('p1', { t: how })).toBeNull();
    await t.mate(...out);
    expect(t.view.status).toBe('over');
  };

  it('partners who win it together do not pay for it', async () => {
    const t = await Table.open('zar', 2, 4);
    await t.say('p1', { t: 'config', patch: { teams: '2v2' } });
    await t.say('p1', { t: 'team', seat: 1, team: 0 });
    await t.say('p1', { t: 'team', seat: 2, team: 1 });
    await t.say('p1', { t: 'night', program: ['zar', 'esir'] });
    await round(t, 'start', 2, 3);
    expect(t.news.rooms[0]!.night).toEqual({ game: 1, of: 2, over: false });
    await round(t, 'next', 2, 3);
    const night = t.view.night!;
    expect(night.over).toBe(true);
    expect(nightTable(night).slice(0, 2).map((r) => [r.rank, r.who])).toEqual([[1, 'p1'], [1, 'p2']]);
    expect(night.bill).toBeNull();
    expect(t.teas).toMatchObject({ p1: 0, p2: 0 });
    expect(t.news.ledger.map((r) => r.nights).sort()).toEqual([0, 0, 0, 0, 1, 1]);
    expect(t.news.lastNight).toMatchObject({ winners: ['Ada', 'Işıl'], payers: [], teas: 0 });
    expect(t.news.rooms[0]!.night).toEqual({ game: 2, of: 2, over: true });
  });

  it('cannot be made shorter for the next game to count twice', async () => {
    const t = await Table.open('zar', 2, 2);
    await t.say('p1', { t: 'night', program: ['zar', 'esir', 'barut'] });
    expect(t.view.night!.planned).toBe(0);
    await round(t, 'start', 0);
    expect(t.view.night!.planned).toBe(3);
    await t.say('p1', { t: 'again' });
    await t.say('p1', { t: 'night', program: ['zar', 'cokus'] });
    await round(t, 'start', 1);
    const night = t.view.night!;
    expect(night.over).toBe(true);
    expect(night.games.map((g) => g.double)).toEqual([false, false]);
    expect(nightTable(night).map((r) => [r.who, r.points])).toEqual([['p1', 2], ['p2', 2]]);
  });

  it('counts the last game twice when the program is as long as planned again', async () => {
    const t = await Table.open('zar', 2, 2);
    await t.say('p1', { t: 'night', program: ['zar', 'esir', 'barut'] });
    await round(t, 'start', 0);
    await t.say('p1', { t: 'again' });
    await t.say('p1', { t: 'night', program: ['zar', 'cokus'] });
    await t.say('p1', { t: 'night', program: ['zar', 'cokus', 'taht'] });
    await round(t, 'start', 0);
    await round(t, 'next', 1);
    expect(t.view.night!.games.map((g) => g.double)).toEqual([false, false, true]);
    // A new night is planned anew.
    await t.say('p1', { t: 'again' });
    expect(t.view.night).toMatchObject({ planned: 0, games: [] });
  });

  it('says why a table with one chair cannot have one', async () => {
    const t = await Table.open('caydanlik', 1, 1);
    expect(await t.say('p1', { t: 'night', program: ['zar', 'esir', 'barut'] })).toContain('en az iki koltuk');
    expect(await t.say('p1', { t: 'night', program: [] })).toContain('en az iki koltuk');
  });
});
