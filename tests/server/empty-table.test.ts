import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LobbyServerMsg, ModeId } from '@shared';
import { lobby, login, Player, Server, sleep } from './harness';

/** Waits are a 500th: an empty table is kept for 1.2 s, with a night under way for 14.4 s instead of 2 hours. */
const server = new Server(0.002);
let cookies: Record<string, string> = {};
type News = Extract<LobbyServerMsg, { t: 'lobby' }>;
const isNews = (m: LobbyServerMsg): m is News => m.t === 'lobby';

beforeAll(async () => {
  await server.start();
  cookies = { p1: await login('p1'), p4: await login('p4') };
});
afterAll(() => server.dispose());

const enter = async (code: string) => {
  const p = new Player('p1', code, cookies.p1!);
  await p.when(() => p.room !== null);
  return p;
};
async function table(mode: ModeId, night?: true): Promise<Player> {
  const l = lobby(cookies.p1!);
  await l.until(isNews);
  l.send({ t: 'create', mode, ...(night ? { night } : {}) });
  const { code } = await l.until((m): m is Extract<LobbyServerMsg, { t: 'created' }> => m.t === 'created');
  const p = await enter(code);
  l.close();
  if (p.room!.seats[0]!.playerId !== 'p1') p.send({ t: 'sit', seat: 0 });
  for (const seat of [1, 2, 3]) p.send({ t: 'bot', seat, on: true });
  await p.when(() => p.room!.seats.every((s) => s.bot || s.playerId));
  return p;
}

it('keeps an empty table with a night under way for two hours, any other for ten minutes', async () => {
  const night = await table('zar', true);
  night.send({ t: 'start' });
  await night.when(() => night.view !== null);
  night.act({ type: 'resign' });
  night.send({ t: 'finish' });
  await night.when(() => night.room!.night!.games.length === 1);
  const [planned, single] = [await table('zar', true), await table('zar')];
  const all = [night, planned, single].map((p) => p.code);

  const l = lobby(cookies.p4!);
  const open = () => l.got.findLast(isNews)!.rooms.map((r) => r.code).filter((x) => all.includes(x)).sort();
  await l.until((m) => isNews(m) && m.rooms.length >= 3);
  for (const p of [night, planned, single]) p.close();
  await sleep(8_000);
  // A night that has only been planned is not under way.
  expect(open()).toEqual([night.code]);

  // Whoever comes back finds it as it was, and the wait begins anew.
  const back = await enter(night.code);
  expect(back.room!.night!.games).toHaveLength(1);
  back.close();
  await sleep(10_000);
  expect(open()).toEqual([night.code]);
  await sleep(10_000);
  expect(open()).toEqual([]);
  // It leaves no bill.
  expect(l.got.findLast(isNews)!.lastNight).toBeNull();
  l.close();
}, 90_000);
