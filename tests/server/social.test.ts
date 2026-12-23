import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChatLine, ClassicRoomMsg, ClassicRoomNews, LobbyServerMsg, ModeId, ServerMsg } from '@shared';
import type { ClassicRoomView, GameDetail } from '@shared/classic/net';
import { BASE, lobby, login, NAMES, Peer, Player, Server, sleep } from './harness';

const server = new Server();
const cookies: Record<string, string> = {};
const peers: { close(): void }[] = [];
beforeAll(async () => {
  await server.start();
  for (const id of ['p1', 'p2', 'p3', 'p4']) cookies[id] = await login(id);
});
afterAll(async () => {
  for (const p of peers) p.close();
  await server.dispose();
});

type News = { t: 'chat'; lines: ChatLine[]; fresh: boolean };
/** What this peer has in front of it, put together as a client does. */
function talk(p: { got: readonly { t: string }[] }): ChatLine[] {
  let out: ChatLine[] = [];
  for (const m of p.got) if (m.t === 'chat') out = (m as News).fresh ? [...out, ...(m as News).lines] : (m as News).lines;
  return out;
}
const texts = (p: { got: readonly { t: string }[] }) => talk(p).map((l) => l.text);
const until = async (fits: () => boolean, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (fits()) return;
  throw new Error('waited in vain');
};
const errors = (p: { got: readonly { t: string }[] }) => p.got.flatMap((m) => (m.t === 'error' ? [(m as unknown as { error: string }).error] : []));

async function room(mode: ModeId): Promise<string> {
  const l = lobby(cookies.p1!);
  await l.until((m) => m.t === 'lobby');
  l.send({ t: 'create', mode });
  const made = await l.until((m) => m.t === 'created');
  l.close();
  return (made as Extract<LobbyServerMsg, { t: 'created' }>).code;
}
async function enter(id: string, code: string): Promise<Player> {
  const p = new Player(id, code, cookies[id]!);
  peers.push(p);
  await p.when(() => p.room !== null && p.got.some((m) => m.t === 'chat'));
  return p;
}
const heard = <T extends ServerMsg['t']>(p: Player, t: T) => p.got.filter((m): m is Extract<ServerMsg, { t: T }> => m.t === t);

describe('an arcade table', () => {
  it('talks: to all, to the team, and afresh in every game', async () => {
    const code = await room('meydan');
    const [a, b, c, watcher] = [await enter('p1', code), await enter('p2', code), await enter('p3', code), await enter('p4', code)];
    a.send({ t: 'config', patch: { teams: '2v2' } });
    b.send({ t: 'sit', seat: 1 });
    c.send({ t: 'sit', seat: 2 }); // with p1 in one team
    a.send({ t: 'bot', seat: 3, on: true });
    await until(() => a.room!.seats.every((s) => s.bot || s.playerId) && a.room!.config.teams === '2v2');

    watcher.send({ t: 'chat', text: '  iyi\n\u202Eoyunlar  ' });
    await until(() => [a, b, c, watcher].every((p) => texts(p).includes('iyi oyunlar')));
    expect(talk(a)[0]).toMatchObject({ by: 'p4', name: NAMES[3], seat: null, bot: false, scope: 'all' });
    a.send({ t: 'chat', text: 'filini açma', team: true });
    await until(() => texts(c).includes('filini açma') && texts(a).includes('filini açma'));
    b.send({ t: 'chat', text: '<b>x</b>' });
    await until(() => texts(b).includes('<b>x</b>'));
    expect(texts(b)).toEqual(['iyi oyunlar', '<b>x</b>']);
    expect(texts(watcher)).toEqual(['iyi oyunlar', '<b>x</b>']);
    expect(talk(c)[1]).toMatchObject({ by: 'p1', seat: 0, scope: 'team' });

    // A reload finds what was said, but only what that person may read.
    const again = await enter('p2', code);
    expect(texts(again)).toEqual(texts(b));
    expect(texts(await enter('p3', code))).toEqual(texts(c));

    for (let i = 0; i < 7; i++) watcher.send({ t: 'chat', text: `${i}` });
    await until(() => errors(watcher).length === 3); // one line of the five was already gone
    expect(texts(a).slice(-4)).toEqual(['0', '1', '2', '3']);
    watcher.send({ t: 'chat', text: '   ' });

    const last = talk(a).at(-1)!.id;
    a.send({ t: 'start' });
    await a.when(() => a.view !== null);
    await until(() => [a, b, c, watcher, again].every((p) => talk(p).length === 0));
    b.send({ t: 'chat', text: 'hadi bakalım' });
    await until(() => texts(watcher).length === 1);
    expect(talk(a)[0]!.id).toBeGreaterThan(last);
    expect(JSON.stringify(heard(a, 'game'))).not.toContain('hadi');
    for (const p of [a, b, c, again, watcher]) p.close();
  }, 60_000);

  it('orders, clinks, bites and throws, with limits, and adds it all up', async () => {
    const code = await room('cokus');
    const [a, b, watcher] = [await enter('p1', code), await enter('p2', code), await enter('p3', code)];
    b.send({ t: 'sit', seat: 1 });
    for (const seat of [2, 3]) a.send({ t: 'bot', seat, on: true });
    await until(() => b.room!.seats.every((s) => s.bot || s.playerId));
    a.send({ t: 'start' });
    await b.when(() => b.view !== null);
    expect(a.room).toMatchObject({ bill: { drunk: [], orders: [] } });
    expect(a.room!.seats[1]).toMatchObject({ offer: null, simit: null });

    a.send({ t: 'order', to: 1, kind: 'ayran' });
    await b.when(() => b.room!.seats[1]!.offer?.kind === 'ayran');
    expect(heard(watcher, 'order')).toEqual([{ t: 'order', from: 0, to: 1, kind: 'ayran' }]);
    expect(b.room!.seats[1]!.drink).toBe('cay');
    b.send({ t: 'answer', yes: true });
    await a.when(() => a.room!.seats[1]!.drink === 'ayran' && a.room!.seats[1]!.offer === null);
    b.send({ t: 'order', to: 1, kind: 'simit' });
    await a.when(() => a.room!.seats[1]!.simit === 6);

    a.send({ t: 'sip' });
    await sleep(400);
    b.send({ t: 'sip' });
    await until(() => heard(watcher, 'clink').length === 1);
    expect(heard(watcher, 'clink')[0]).toEqual({ t: 'clink', a: 0, b: 1 });
    await a.when(() => a.room!.seats[1]!.simit === 5);

    // A bot takes its glass by itself.
    await sleep(5_000);
    a.send({ t: 'order', to: 2, kind: 'gazoz' });
    await b.when(() => b.room!.seats[2]!.offer?.kind === 'gazoz');
    await b.when(() => b.room!.seats[2]!.drink === 'gazoz' && b.room!.seats[2]!.offer === null);

    a.send({ t: 'throw', kind: 'terlik', to: 1 });
    a.send({ t: 'gesture', kind: 'alkis' }); // too soon, dropped
    b.send({ t: 'gesture', kind: 'sapka' });
    await until(() => heard(watcher, 'gesture').length === 2);
    await sleep(300);
    expect(heard(watcher, 'gesture')).toEqual(expect.arrayContaining([
      { t: 'gesture', from: 0, to: 1, kind: 'terlik' }, { t: 'gesture', from: 1, to: null, kind: 'sapka' },
    ]));
    expect(heard(watcher, 'gesture')).toHaveLength(2);
    watcher.send({ t: 'throw', kind: 'gul', to: 0 });
    await until(() => errors(watcher).some((e) => e.includes('masada otur')));
    for (const junk of ['{"t":"throw","kind":"bomba","to":1}', '{"t":"gesture","kind":"terlik"}', '{"t":"order","to":1,"kind":"rakı"}', '{"t":"chat","text":5}']) {
      const n = errors(watcher).length;
      watcher.ws.send(junk);
      await until(() => errors(watcher).length > n);
    }

    for (const p of [a, b]) p.act({ type: 'resign' });
    await b.when(() => b.view!.seats.every((s) => s.alive === s.bot));
    b.send({ t: 'finish' });
    await a.when(() => a.room!.status === 'over');
    expect(a.room!.bill).toEqual({
      drunk: [
        { seat: 0, items: [{ kind: 'cay', n: 1 }] },
        { seat: 1, items: [{ kind: 'ayran', n: 1 }, { kind: 'simit', n: 1 }] },
        { seat: 2, items: [{ kind: 'gazoz', n: 1 }] },
      ],
      orders: [{ from: 0, to: 1, kind: 'ayran' }, { from: 0, to: 2, kind: 'gazoz' }],
    });
    for (const p of [a, b, watcher]) p.close();
  }, 90_000);

  it('seats whom the host wants, and everybody hears the same words of thanks', async () => {
    const code = await room('meydan');
    const [a, b] = [await enter('p1', code), await enter('p2', code)];
    a.send({ t: 'bot', seat: 1, on: true, cast: 'terzi' });
    await b.when(() => b.room!.seats[1]!.cast === 'terzi');
    expect(b.room!.seats[1]).toMatchObject({ bot: true, name: 'Sevim', drink: 'salep' });
    a.send({ t: 'bot', seat: 2, on: true, cast: 'terzi' });
    await until(() => errors(a).some((e) => e.includes('zaten masada')));
    for (const seat of [2, 3]) a.send({ t: 'bot', seat, on: true });
    await a.when(() => a.room!.seats[3]!.bot);
    const who = a.room!.seats.slice(1).map((s) => s.cast);
    expect(new Set(who).size).toBe(3);
    a.send({ t: 'bot', seat: 3, on: true }); // said twice, nobody has to get up
    a.send({ t: 'bot', seat: 1, on: true, cast: 'kalfa' });
    if (who.includes('kalfa')) await until(() => errors(a).length === 2);
    else await a.when(() => a.room!.seats[1]!.cast === 'kalfa');
    a.send({ t: 'bot', seat: 1, on: false });
    await a.when(() => !a.room!.seats[1]!.bot);
    expect(a.room!.seats[1]!.cast).toBeUndefined();
    expect(a.room!.seats[3]!.cast).toBe(who[2]);
    if (who.includes('kalfa')) for (const seat of [2, 3]) a.send({ t: 'bot', seat, on: false });
    a.send({ t: 'bot', seat: 1, on: true, cast: 'kalfa' });
    await a.when(() => a.room!.seats[1]!.cast === 'kalfa');
    a.ws.send('{"t":"bot","seat":2,"on":true,"cast":"kimse"}');
    await until(() => errors(a).some((e) => e.includes('anlaşılmadı')));
    a.send({ t: 'order', to: 1, kind: 'kahve' });
    await until(() => talk(b).length === 1);
    expect(talk(b)[0]).toMatchObject({
      by: 'bot-1', name: 'Selim', seat: 1, bot: true, scope: 'all', cast: 'kalfa', line: 'kalfa/treat-1', text: 'Olmaz, ben ısmarlayacaktım! Neyse, sağ ol.',
    });
    expect(talk(a)).toEqual(talk(b));
    for (const p of [a, b]) p.close();
  });
});

describe('a classic game', () => {
  class Seat extends Peer<ClassicRoomNews, ClassicRoomMsg> {
    constructor(id: string, code: string) {
      super(`/api/ws/klasik/${code}`, cookies[id]!);
      peers.push(this);
    }
    get room(): ClassicRoomView {
      const state = this.got.findLast((m) => m.t === 'state');
      if (state?.t !== 'state') throw new Error('no state yet');
      return state.room;
    }
    when = (fits: (r: ClassicRoomView) => boolean) => until(() => this.got.some((m) => m.t === 'state') && fits(this.room));
  }

  it('keeps what watchers write from the players until it is over, and out of the archive', async () => {
    const l = lobby(cookies.p1!);
    await l.until((m) => m.t === 'lobby');
    l.send({ t: 'createClassic', time: 'unlimited', color: 'w' });
    const { code } = (await l.until((m) => m.t === 'createdClassic')) as Extract<LobbyServerMsg, { t: 'createdClassic' }>;
    l.close();
    const [white, black, watcher, other] = ['p1', 'p2', 'p3', 'p4'].map((id) => new Seat(id, code)) as [Seat, Seat, Seat, Seat];
    await Promise.all([white, black, watcher, other].map((p) => until(() => p.got.some((m) => m.t === 'chat'))));

    watcher.send({ t: 'chat', text: 'kim kazanır?' });
    await until(() => texts(white).length === 1);
    expect(talk(white)[0]).toMatchObject({ by: 'p3', scope: 'all', seat: null });
    black.send({ t: 'join' });
    await white.when((r) => r.status === 'playing');
    await until(() => [white, black, watcher, other].every((p) => talk(p).length === 0));

    watcher.send({ t: 'chat', text: 'vezir h4 mat!' });
    white.send({ t: 'chat', text: 'çayın soğudu' });
    await until(() => texts(other).length === 2 && texts(black).length === 1);
    await sleep(300);
    for (const p of [white, black]) {
      expect(texts(p)).toEqual(['çayın soğudu']);
      expect(p.raw.join('')).not.toContain('h4 mat');
    }
    const reload = new Seat('p2', code);
    await until(() => texts(reload).length === 1);
    expect(reload.raw.join('')).not.toContain('h4 mat');

    for (const [i, move] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) {
      (i % 2 ? black : white).send({ t: 'move', game: 1, ply: i, move });
      await white.when((r) => r.moves.length === i + 1);
    }
    // Now everyone reads everything, once and in order.
    await until(() => [white, black, reload].every((p) => texts(p).length === 2));
    expect(texts(white)).toEqual(['vezir h4 mat!', 'çayın soğudu']);
    expect(talk(white)[0]).toMatchObject({ scope: 'watchers' });
    other.send({ t: 'chat', text: 'eline sağlık' });
    await until(() => texts(white).length === 3);
    expect(talk(white)[2]!.scope).toBe('all');

    await white.when((r) => r.saved !== null);
    const res = await fetch(`${BASE}/api/klasik/games/${white.room.saved!.id}`, { headers: { Cookie: cookies.p1! } });
    const kept = (await res.json()) as GameDetail;
    expect(kept.game.pgn).toContain('Qh4#');
    expect(JSON.stringify(kept)).not.toMatch(/soğudu|vezir|sağlık/);

    // The next game begins with an empty page.
    white.send({ t: 'rematch', game: 1, do: 'offer' });
    black.send({ t: 'rematch', game: 1, do: 'offer' });
    await white.when((r) => r.game === 2);
    await until(() => [white, black, watcher].every((p) => talk(p).length === 0));
    for (let i = 0; i < 6; i++) watcher.send({ t: 'chat', text: `${'ş'.repeat(300)}${i}` });
    await until(() => errors(watcher).some((e) => e.includes('soluklan')));
    expect(texts(other)[0]).toBe('ş'.repeat(200));
    expect(talk(white)).toEqual([]);
  }, 60_000);
});
