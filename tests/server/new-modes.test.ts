import { afterAll, beforeAll, expect, it } from 'vitest';
import type { GameEvent, LobbyServerMsg, ModeId, ServerMsg } from '@shared';
import { lobby, login, Player, Server, sleep } from './harness';

/** One whole game of each of the three later modes, two people and a bot, also while they are not released. */
const server = new Server(1, "UNFINISHED_MODES='open'\n");
let cookies: Record<string, string> = {};

beforeAll(async () => {
  await server.start();
  cookies = { p1: await login('p1'), p2: await login('p2') };
});
afterAll(() => server.dispose());

async function table(mode: ModeId): Promise<[Player, Player]> {
  const l = lobby(cookies.p1!);
  await l.until((m) => m.t === 'lobby');
  l.send({ t: 'create', mode });
  const { code } = await l.until((m): m is Extract<LobbyServerMsg, { t: 'created' }> => m.t === 'created');
  l.close();
  const [a, b] = [new Player('p1', code, cookies.p1!), new Player('p2', code, cookies.p2!)];
  await Promise.all([a, b].map((p) => p.when(() => p.room !== null)));
  a.send({ t: 'config', patch: { seatCount: 3, botPace: 'hizli' } });
  await a.when(() => a.room!.config.seatCount === 3);
  b.send({ t: 'sit', seat: 1 });
  a.send({ t: 'bot', seat: 2, on: true });
  await a.when(() => a.room!.seats.every((s) => s.bot || s.playerId));
  a.send({ t: 'start' });
  await Promise.all([a, b].map((p) => p.when(() => p.view !== null)));
  return [a, b];
}
async function play(p: Player): Promise<void> {
  let asked = '';
  while (p.view!.phase !== 'over') {
    const v = p.view!;
    const moment = `${v.round}:${v.turn}:${v.movesLeft}`;
    if (v.turn === p.seat && moment !== asked) {
      const action = p.idea(Date.now());
      if (!action) throw new Error(`nothing to do in ${v.config.mode}, round ${v.round}, dice ${v.dice}`);
      p.act(action);
      asked = moment;
    }
    await sleep(10);
  }
}
const batches = (p: Player) => p.got.filter((m): m is Extract<ServerMsg, { t: 'game' }> => m.t === 'game');

it.each<[ModeId, GameEvent['e'][]]>([
  ['zar', ['dice']], ['esir', ['prisoner', 'drop']], ['barut', ['explode']],
])('plays %s to the end over the wire', async (mode, wanted) => {
  const [a, b] = await table(mode);
  // As the site does: whoever is silent for a minute and a half is hung up on, also when only watching the rest.
  const pings = setInterval(() => [a, b].forEach((p) => p.send({ t: 'ping', c: 1 })), 20_000);
  await Promise.all([play(a), play(b)]).finally(() => clearInterval(pings));
  await b.when(() => b.room!.status === 'over');
  expect(a.view!.result).toEqual(b.view!.result);
  // Whatever the client held for legal, the server did too.
  expect([a.rejects, b.rejects]).toEqual([[], []]);
  for (const e of wanted) expect(a.events.some((x) => x.e === e), e).toBe(true);
  expect(a.events.filter((x) => x.e === 'end')).toHaveLength(1);
  // Dice and racks are open to everybody.
  expect(a.view!.racks).toEqual(b.view!.racks);
  for (const p of [a, b]) {
    for (const { events, view } of batches(p)) {
      const roll = events.findLast((x) => x.e === 'dice');
      if (roll && view.turn === roll.seat && !events.some((x) => x.e === 'end')) expect(view.dice).toEqual(roll.faces);
    }
  }
  a.close();
  b.close();
}, 600_000);
