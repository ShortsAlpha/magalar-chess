import { afterAll, beforeAll, expect, it } from 'vitest';
import { DRINKS, type LobbyServerMsg } from '@shared';
import { lobby, login, Player, Server, sleep } from './harness';

const server = new Server();
beforeAll(() => server.start());
afterAll(() => server.dispose());

it('shows everyone what everyone drinks, and lets a sip through every 3 s', async () => {
  const [one, two] = [await login('p1'), await login('p2')];
  const hall = lobby(one);
  await hall.until((m) => m.t === 'lobby');
  hall.send({ t: 'create', mode: 'meydan' });
  const { code } = await hall.until((m): m is Extract<LobbyServerMsg, { t: 'created' }> => m.t === 'created');
  hall.close();
  const a = new Player('p1', code, one);
  const b = new Player('p2', code, two);
  await b.when(() => b.room !== null);
  const drinks = (p: Player) => p.room!.seats.map((s) => s.drink).join();
  const sips = (p: Player) => p.got.filter((m) => m.t === 'sip').map((m) => m.seat);

  b.send({ t: 'sip' }); // without a seat
  b.send({ t: 'drink', kind: 'kahve' });
  b.send({ t: 'sit', seat: 2 });
  await a.when(() => drinks(a) === 'cay,cay,kahve,cay');
  for (const kind of DRINKS) {
    a.send({ t: 'drink', kind });
    await b.when(() => b.room!.seats[0]!.drink === kind);
  }
  a.send({ t: 'drink', kind: 'cay' });
  await a.when(() => drinks(a) === 'cay,cay,kahve,cay');
  b.send({ t: 'drink', kind: 'raki' as 'cay' });
  await b.until((m) => m.t === 'error');

  for (const p of [b, b, b, a]) p.send({ t: 'sip' });
  await a.when(() => sips(a).length === 2);
  await sleep(300);
  expect(sips(a).sort()).toEqual([0, 2]);
  expect(sips(b).sort()).toEqual([0, 2]);
  await sleep(2900);
  b.send({ t: 'sip' });
  await a.when(() => sips(a).length === 3);

  // The choice belongs to the player: it survives a reload and follows to another seat.
  b.close();
  const again = new Player('p2', code, two);
  await again.when(() => again.room !== null);
  again.send({ t: 'sit', seat: 1 });
  await a.when(() => drinks(a) === 'cay,kahve,cay,cay');
  for (const seat of [2, 3]) a.send({ t: 'bot', seat, on: true });
  a.send({ t: 'start' });
  await again.when(() => a.room!.gameId !== '' && again.room!.gameId === a.room!.gameId);
  for (const p of [a, again]) p.close();
});
