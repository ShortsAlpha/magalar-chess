import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pos } from '@shared/classic/pos';
import type { SaveRequest, SaveResponse } from '@shared/classic/net';
import { START_FEN } from '@shared/classic/types';
import { Refused } from '../../net/api';

/** The bot game without a browser: storage, the page's events and the engine are stand-ins, the clock is a fake one. */
const store = new Map<string, string>();
let full = false;
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error('quota'); store.set(k, v); }, removeItem: (k: string) => void store.delete(k) });
/** What hears of a change made in another tab, one per copy of the module. */
const tabs: ((e: { key: string }) => void)[] = [];
vi.stubGlobal('addEventListener', (what: string, f: (e: { key: string }) => void) => { if (what === 'storage') tabs.push(f); });
vi.stubGlobal('navigator', {});
vi.stubGlobal('removeEventListener', () => undefined);
/** How long the engine takes; it plays the first legal move. */
let engineMs = 100;
vi.mock('../engine', () => ({
  worksQuietly: () => false,
  Engine: { start: () => Promise.resolve({
    search: ({ moves }: { moves: string[] }) => new Promise((done) => setTimeout(() => {
      let pos = Pos.from(START_FEN);
      for (const u of moves) pos = pos.play(pos.move(u)!);
      const m = pos.moves()[0]!, name = (s: number) => `${'abcdefgh'[s & 7]}${(s >> 3) + 1}`;
      done({ best: null, nps: 0, lines: [{ score: { cp: 0 }, depth: 5, pv: [name(m.from) + name(m.to)] }] });
    }, engineMs)),
    close: () => undefined,
  }) },
}));
vi.mock('../../audio', () => ({ sound: new Proxy({}, { get: () => () => undefined }), playBeat: () => undefined, quietly: () => undefined }));
/** `cookie`: whom the server knows. Every tab goes on with the player it has seen logging in. */
const { add, said, tab, server } = vi.hoisted(() => {
  const hear: ((who: { id: string }) => void)[] = [];
  const tab = { who: { id: 'p1' }, hear, login: (id: string) => { tab.who = { id }; server.cookie = id; for (const f of hear) f(tab.who); } };
  const server = { cookie: 'p1' };
  return { add: vi.fn(), said: [] as string[], tab, server };
});
vi.mock('../../net/store', () => ({
  say: (text: string) => { said.push(text); },
  me: { peek: () => tab.who, subscribe: (f: (who: { id: string }) => void) => { tab.hear.push(f); f(tab.who); } },
}));
vi.mock('./archive', () => ({ archive: { add } }));
vi.mock('./rating', () => ({ refresh: () => Promise.resolve(), signed: String }));
const game = await import('./botgame');

const MINUTE = 60_000;
let leave: (() => void) | null = null;
/** The archive as the server keeps it: the same game twice is one game. */
let line = true;
const games: SaveRequest[] = [];
const waiting = () => (JSON.parse(store.get('klasik-bot-bekleyen') ?? '[]') as { key: string }[]).length;
beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  engineMs = 100;
  line = true;
  games.length = said.length = 0;
  full = false;
  tab.login('p1');
  add.mockReset().mockImplementation(async (g: SaveRequest): Promise<SaveResponse> => {
    if (!line) throw new Error('no line');
    if (g.by !== server.cookie) throw new Refused(401, 'Önce giriş yap.');
    games.push(g);
    return { id: `g${games.length}`, rating: 'timeControl' in g && g.timeControl ? [1200, 1184] : null };
  });
});
afterEach(async () => {
  leave?.();
  leave = null;
  full = false;
  line = true;
  tab.login('p1');
  tab.hear.splice(1);
  game.forget();
  await game.deliver();
  store.clear();
  vi.useRealTimers();
});
/** Time in which the page does not run: a sleeping phone, a closed lid. Timers stand still, the clock on the wall does not. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);
const both = async () => {
  game.begin('berber', 'w', '5+0');
  leave = game.arrive();
  game.playMine({ from: 'e2', to: 'e4' });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(game.match.value!.moves.length).toBe(2);
};

describe('the clocks of a bot game', () => {
  it('never flags the bot for time the page was asleep', async () => {
    await both();
    engineMs = 2000;
    game.playMine({ from: 'd2', to: 'd4' });
    await vi.advanceTimersByTimeAsync(500);
    const left = game.leftOf(game.match.value!, 'b')!;
    sleep(20 * MINUTE);
    game.watchClocks();
    expect(game.match.value!.result).toBeNull();
    expect(game.leftOf(game.match.value!, 'b')!).toBeGreaterThan(left - 5000);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(game.match.value!.moves.length).toBe(4);
  });
  it('nor for a page that was closed on its move, however it is opened again', async () => {
    await both();
    engineMs = 5000;
    game.playMine({ from: 'd2', to: 'd4' });
    await vi.advanceTimersByTimeAsync(300);
    leave!();
    sleep(20 * MINUTE);
    // The screen draws and looks at the flags before it has properly arrived.
    game.watchClocks();
    expect(game.leftOf(game.match.value!, 'b')!).toBeGreaterThan(4 * MINUTE);
    leave = game.arrive();
    game.watchClocks();
    expect(game.match.value!.result).toBeNull();
    await vi.advanceTimersByTimeAsync(40_000);
    expect(game.match.value!.moves.length).toBe(4);
  });
  it('my own clock runs on while I am away', async () => {
    await both();
    leave!();
    sleep(6 * MINUTE);
    leave = game.arrive();
    game.watchClocks();
    expect(game.match.value!.result).toEqual({ result: '0-1', reason: 'time' });
  });
  it('the bot can still lose on time while the page is awake', async () => {
    await both();
    engineMs = 10 * MINUTE;
    game.playMine({ from: 'd2', to: 'd4' });
    for (let i = 0; i < 1300 && !game.match.value!.result; i++) { await vi.advanceTimersByTimeAsync(250); game.watchClocks(); }
    expect(game.match.value!.result).toEqual({ result: '1-0', reason: 'time' });
  });
});

describe('simple endings', () => {
  it('from 1200 upwards the bots ask the engine for the way and follow it', async () => {
    const { work, decide } = await import('./brain');
    const { botOf } = await import('./bots');
    const pos = Pos.from('8/8/8/3k4/8/8/1Q6/4K3 w - - 0 1');
    const lines = [{ score: { mate: 9 }, depth: 20, pv: ['b2c3'] }, { score: { mate: 14 }, depth: 20, pv: ['e1e2'] }];
    for (const id of ['berber', 'emekli', 'ogretmen'] as const) {
      expect(work(botOf(id)!, pos).lines).toBe(1);
      for (let i = 0; i < 20; i++) expect(decide(botOf(id)!, pos, lines, null, null)!.move).toBe('b2c3');
    }
    expect(work(botOf('taksici')!, pos).lines).toBeGreaterThan(1);
  });
});

describe('a move made while the bot thinks', () => {
  const waiting = async () => {
    await both();
    engineMs = 1000;
    game.playMine({ from: 'd2', to: 'd4' });
    await vi.advanceTimersByTimeAsync(200);
    expect(game.match.value!.moves.length).toBe(3);
  };
  it('is played right after the reply', async () => {
    await waiting();
    game.premove.value = { from: 'g1', to: 'f3' };
    while (game.match.value!.moves.length < 4) await vi.advanceTimersByTimeAsync(50);
    expect(game.premove.value).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(game.match.value!.moves[4]).toBe('g1f3');
    expect(game.premove.value).toBeNull();
  });
  it('is forgotten when it is not legal any more, or taken back, or the game ends', async () => {
    await waiting();
    game.premove.value = { from: 'g1', to: 'g5' };
    await vi.advanceTimersByTimeAsync(40_000);
    expect(game.match.value!.moves.length).toBe(4);
    expect(game.premove.value).toBeNull();
    game.playMine({ from: 'b1', to: 'c3' });
    game.premove.value = { from: 'g1', to: 'f3' };
    game.premove.value = null;
    await vi.advanceTimersByTimeAsync(40_000);
    expect(game.match.value!.moves.length).toBe(6);
    game.playMine({ from: 'g1', to: 'h3' });
    game.premove.value = { from: 'h3', to: 'g5' };
    game.giveUp();
    expect(game.premove.value).toBeNull();
  });
});

describe('getting up from a game', () => {
  const settle = () => vi.advanceTimersByTimeAsync(10);
  const results = () => games.map((g) => g.source === 'bot' && `${g.bot.name} ${g.result} ${g.reason}`);

  it('resigning brings the change of the Elo onto the match', async () => {
    await both();
    game.giveUp();
    await settle();
    expect(results()).toEqual(['Berber Nuri 0-1 resign']);
    expect(game.match.value).toMatchObject({ saved: 'g1', rating: [1200, 1184] });
    expect(waiting()).toBe(0);
  });
  it('beginning another one resigns the one with a clock, and says what it cost', async () => {
    await both();
    expect(game.atStake(game.match.value)).toBe(true);
    game.begin('bakkal', 'w', '10+0');
    await settle();
    expect(results()).toEqual(['Berber Nuri 0-1 resign']);
    expect(game.match.value).toMatchObject({ bot: 'bakkal', moves: [], saved: null });
    expect(game.match.value!.rating).toBeUndefined();
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('1184');
  });
  it('drops it when the bot has not moved yet, and always without a clock', async () => {
    game.begin('berber', 'w', '5+0');
    leave = game.arrive();
    game.playMine({ from: 'e2', to: 'e4' });
    game.begin('berber', 'w', 'unlimited');
    game.playMine({ from: 'e2', to: 'e4' });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(game.match.value!.moves.length).toBe(2);
    expect(game.atStake(game.match.value)).toBe(false);
    game.begin('bakkal', 'w', '5+0');
    await settle();
    expect(games).toEqual([]);
    expect(waiting()).toBe(0);
  });
  it('whose time ran out while away has lost on time', async () => {
    await both();
    leave!();
    leave = null;
    sleep(6 * MINUTE);
    game.begin('bakkal', 'w', '5+0');
    await settle();
    expect(results()).toEqual(['Berber Nuri 0-1 time']);
  });
  it('without a line it waits, and is sent once when the line is back', async () => {
    line = false;
    await both();
    game.begin('bakkal', 'w', '5+0');
    await settle();
    expect(game.saving.value).toBe('failed');
    game.playMine({ from: 'e2', to: 'e4' });
    await vi.advanceTimersByTimeAsync(20_000);
    game.giveUp();
    await settle();
    expect([games.length, waiting()]).toEqual([0, 2]);
    line = true;
    await Promise.all([game.deliver(), game.deliver()]);
    expect(results()).toEqual(['Berber Nuri 0-1 resign', 'Bakkal Naciye 0-1 resign']);
    expect([waiting(), game.saving.value]).toEqual([0, 'idle']);
  });
  it('goes on with the next game when the archive refuses one', async () => {
    await both();
    add.mockRejectedValueOnce(new Refused(409, 'Yer kalmadı.'));
    game.begin('bakkal', 'w', '5+0');
    await settle();
    expect([said, waiting()]).toEqual([['Yer kalmadı.'], 0]);
  });
  it('is sent for whoever played it', async () => {
    line = false;
    await both();
    game.forget();
    await settle();
    line = true;
    tab.login('p2');
    await game.deliver();
    expect([games.length, waiting()]).toEqual([0, 1]);
    tab.login('p1');
    await game.deliver();
    expect([games.length, waiting()]).toEqual([1, 0]);
  });

  describe('with a second tab', () => {
    /** A copy of the module over the same storage. It is up to the test when a tab hears of the other. */
    const secondTab = async () => {
      vi.resetModules();
      return import('./botgame');
    };
    it('the one in the lobby resigns the game as it stands now, not as it knew it', async () => {
      await both();
      const other = await secondTab();
      game.playMine({ from: 'd2', to: 'd4' });
      await vi.advanceTimersByTimeAsync(20_000);
      expect([game.match.value!.moves.length, other.match.value!.moves.length]).toEqual([4, 2]);
      other.begin('bakkal', 'w', '5+0');
      await settle();
      expect(games).toHaveLength(1);
      expect(games[0]!.pgn).toContain('2. d4');
      // The first tab has not heard of it: whatever it tries now ends nothing and overwrites nothing.
      game.playMine({ from: 'g1', to: 'f3' });
      expect(game.match.value!.bot).toBe('bakkal');
      expect(JSON.parse(store.get('klasik-bot-oyun-p1')!)).toMatchObject({ bot: 'bakkal', moves: [] });
      await settle();
      expect(games).toHaveLength(1);
      other.forget();
    });
    it('a game over in one is over in the other', async () => {
      await both();
      const other = await secondTab();
      game.giveUp();
      await settle();
      other.giveUp();
      other.begin('bakkal', 'w', '5+0');
      await settle();
      expect(results()).toEqual(['Berber Nuri 0-1 resign']);
      tabs.forEach((hear) => hear({ key: 'klasik-bot-oyun-p1' }));
      expect(game.match.value!.bot).toBe('bakkal');
      other.forget();
    });
    it('both waiting for the line do not send a game into the wrong match', async () => {
      line = false;
      await both();
      game.giveUp();
      await settle();
      const other = await secondTab();
      other.begin('bakkal', 'w', '5+0');
      line = true;
      await game.deliver();
      expect(games).toHaveLength(1);
      expect(JSON.parse(store.get('klasik-bot-oyun-p1')!)).toMatchObject({ bot: 'bakkal', saved: null });
      other.forget();
    });
  });
});

describe('a browser that changes hands', () => {
  const settle = () => vi.advanceTimersByTimeAsync(10);
  const slot = (player: string) => JSON.parse(store.get(`klasik-bot-oyun-${player}`) ?? 'null') as { key: string } | null;

  it('keeps a game when somebody else has logged in elsewhere, and sends it once its player is back', async () => {
    await both();
    // In another tab; this one does not hear of it.
    server.cookie = 'p2';
    game.giveUp();
    await settle();
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]![0]).toMatchObject({ by: 'p1' });
    expect([games.length, waiting(), game.saving.value, said]).toEqual([0, 1, 'shut', []]);
    tab.login('p1');
    await settle();
    expect([games.length, waiting(), game.saving.value]).toEqual([1, 0, 'idle']);
    expect(games[0]!.by).toBe('p1');
    expect(game.match.value).toMatchObject({ saved: 'g1', rating: [1200, 1184] });
  });
  it('a game that has to wait does not hold up the next one', async () => {
    await both();
    add.mockRejectedValueOnce(new Refused(401, 'Önce giriş yap.'));
    line = false;
    game.begin('bakkal', 'w', '5+0');
    line = true;
    game.playMine({ from: 'e2', to: 'e4' });
    await vi.advanceTimersByTimeAsync(20_000);
    add.mockClear().mockRejectedValueOnce(new Refused(401, 'Önce giriş yap.'));
    store.set('klasik-bot-bekleyen', JSON.stringify([{ key: 'x', by: 'p1', game: { source: 'import', pgn: 'x' } }]));
    game.giveUp();
    await settle();
    expect(games.map((g) => g.source === 'bot' && g.bot.name)).toEqual(['Bakkal Naciye']);
    expect([waiting(), game.saving.value]).toEqual([1, 'shut']);
    store.delete('klasik-bot-bekleyen');
  });
  it('gives everybody a match of their own', async () => {
    await both();
    const mine = game.match.value!.key;
    leave!();
    leave = null;
    tab.login('p2');
    expect(game.match.value).toBeNull();
    game.begin('bakkal', 'w', '5+0');
    await settle();
    expect([games.length, waiting(), slot('p1')!.key]).toEqual([0, 0, mine]);
    leave = game.arrive();
    game.playMine({ from: 'd2', to: 'd4' });
    await vi.advanceTimersByTimeAsync(20_000);
    game.giveUp();
    await settle();
    expect(games).toHaveLength(1);
    expect(game.match.value!.saved).toBe('g1');
    leave();
    leave = null;
    sleep(MINUTE);
    tab.login('p1');
    expect(game.match.value).toMatchObject({ key: mine, result: null });
    // The clock has run on.
    expect(game.leftOf(game.match.value!, 'w')!).toBeLessThan(4 * MINUTE);
  });
  it('takes over the one match of the time before, for its player only and only once', async () => {
    await both();
    const old = { ...game.match.value!, by: 'p2' };
    leave!();
    leave = null;
    store.clear();
    store.set('klasik-bot', JSON.stringify(old));
    tab.login('p3');
    expect(game.match.value).toBeNull();
    expect(store.has('klasik-bot')).toBe(true);
    tab.login('p2');
    expect(game.match.value!.key).toBe(old.key);
    expect(store.has('klasik-bot')).toBe(false);
    const { by: _, ...nobodys } = old;
    store.set('klasik-bot', JSON.stringify({ ...nobodys, key: 'nobodys' }));
    tab.login('p4');
    expect(game.match.value).toMatchObject({ key: 'nobodys', by: 'p4' });
    expect(store.has('klasik-bot')).toBe(false);
  });
});

describe('a storage that takes nothing more', () => {
  const settle = () => vi.advanceTimersByTimeAsync(10);
  it('the game goes on in memory, is sent once, and the next one can begin', async () => {
    await both();
    full = true;
    game.playMine({ from: 'd2', to: 'd4' });
    expect(game.match.value!.moves.length).toBe(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(game.match.value!.moves.length).toBe(4);
    game.playMine({ from: 'g1', to: 'f3' });
    expect(game.match.value!.moves.length).toBe(5);
    game.giveUp();
    await settle();
    expect(game.match.value).toMatchObject({ saved: 'g1', result: { reason: 'resign' } });
    await game.deliver();
    game.begin('bakkal', 'w', '5+0');
    game.playMine({ from: 'e2', to: 'e4' });
    expect(game.match.value).toMatchObject({ bot: 'bakkal', moves: ['e2e4'] });
    await settle();
    expect(games).toHaveLength(1);
  });
  it('without a line the game waits in memory', async () => {
    await both();
    full = true;
    line = false;
    game.giveUp();
    await settle();
    expect([games.length, game.saving.value]).toEqual([0, 'failed']);
    line = true;
    await game.deliver();
    expect([games.length, game.saving.value]).toEqual([1, 'idle']);
  });
  it('and still gives way to a tab that could write', async () => {
    await both();
    full = true;
    game.playMine({ from: 'd2', to: 'd4' });
    await vi.advanceTimersByTimeAsync(20_000);
    full = false;
    const other = { ...game.match.value!, moves: [...game.match.value!.moves.slice(0, 2), 'c2c4', 'h7h6'] };
    store.set('klasik-bot-oyun-p1', JSON.stringify(other));
    game.playMine({ from: 'g1', to: 'f3' });
    expect(game.match.value!.moves).toEqual(other.moves);
  });
});
