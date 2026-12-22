import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent, GameState, SeatExtras } from '@shared';
import { Chat, tidy, type Kv } from '../worker/chat';
import { billOf, emptyTab, extrasOf, Rounds } from '../worker/rounds';
import { Talkers } from '../worker/talkers';
import { newGame } from './playout';

const T = 1_000_000;

describe('chat', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const store = () => {
    const kept = new Map<string, unknown>();
    const kv = { get: (k: string) => kept.get(k), put: vi.fn((k: string, v: unknown) => { kept.set(k, structuredClone(v)); }) };
    return kv as typeof kv & Kv;
  };
  const line = (text: string) => ({ at: T, by: 'p1', name: 'Ada', seat: 0, bot: false, scope: 'all' as const, text });

  it('is plain text in one line of at most 200 characters', () => {
    expect(tidy('  merhaba\n\n dünya\t! ')).toBe('merhaba dünya !');
    expect(tidy('a\u202Eb\u0000c\u200Bd')).toBe('ab cd');
    expect(tidy('<b>kalın</b> & https://a.b')).toBe('<b>kalın</b> & https://a.b');
    expect(tidy('\u0007 \u2028 ')).toBe('');
    expect(tidy('👨‍👩‍👧 x\ud800y')).toBe('👨‍👩‍👧 xy');
    expect([...tidy('🎲'.repeat(300))]).toHaveLength(200);
  });

  it('lets five through in ten seconds, for each person', () => {
    const chat = new Chat(store());
    const tries = [0, 1, 2, 3, 4, 5, 6].map((i) => chat.allow('p1', T + i * 1_000));
    expect(tries).toEqual([true, true, true, true, true, false, false]);
    expect(chat.allow('p2', T + 6_000)).toBe(true);
    expect(chat.allow('p1', T + 9_999)).toBe(false);
    expect(chat.allow('p1', T + 10_000)).toBe(true);
  });

  it('keeps fifty lines, writes seldom, and never uses an id again', () => {
    const kv = store();
    const chat = new Chat(kv);
    for (let i = 0; i < 60; i++) chat.add(line(`${i}`));
    expect(kv.put).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5_000);
    expect(kv.put).toHaveBeenCalledTimes(1);
    const again = new Chat(kv);
    expect(again.heardBy(() => true).map((l) => l.id)).toEqual(Array.from({ length: 50 }, (_, i) => i + 11));
    again.clear();
    expect(again.heardBy(() => true)).toEqual([]);
    expect(again.add(line('yeni')).id).toBe(61);
    // A table that is gone leaves nothing behind.
    again.drop();
    vi.advanceTimersByTime(60_000);
    expect(kv.put).toHaveBeenCalledTimes(1);
  });
});

describe('rounds', () => {
  const people = ['p1', 'p2', 'bot-2', null];

  it('counts sips into glasses, bites the simit, and clinks when two drink together', () => {
    const [r, tab] = [new Rounds(), emptyTab()];
    expect(r.sip(tab, 'p1', 0, 'cay', T)).toEqual({ changed: false, news: [] });
    expect(r.sip(tab, 'p1', 0, 'cay', T + 2_999)).toBeNull();
    expect(r.sip(tab, 'p2', 1, 'ayran', T + 2_000)!.news).toEqual([{ t: 'clink', a: 0, b: 1 }]);
    expect(r.sip(tab, 'p1', 0, 'cay', T + 3_500)!.news).toEqual([]); // one clink takes both sips
    expect(r.sip(tab, 'p2', 1, 'ayran', T + 6_000)!.news).toEqual([]); // 2.5 s later
    expect(r.order(tab, people, 0, 0, 'simit', T)).toMatchObject({ changed: true, news: [{ t: 'order', from: 0, to: 0, kind: 'simit' }] });
    const left: SeatExtras['simit'][] = [];
    for (let i = 0; i < 7; i++) {
      r.sip(tab, 'p1', 0, i < 5 ? 'cay' : 'su', T + 20_000 + i * 3_000);
      left.push(extrasOf(tab, people, 'p1').simit);
    }
    expect(left).toEqual([5, 4, 3, 2, 1, 0, 0]);
    expect(billOf(tab, people)).toEqual({
      drunk: [
        { seat: 0, items: [{ kind: 'cay', n: 2 }, { kind: 'su', n: 1 }, { kind: 'simit', n: 1 }] },
        { seat: 1, items: [{ kind: 'ayran', n: 1 }] },
      ],
      orders: [], // my own simit is nobody's treat
    });
  });

  it('brings one tray at a time, and people decide', () => {
    const [r, tab] = [new Rounds(), emptyTab()];
    expect(r.order(tab, people, 0, 1, 'ayran', T).news).toEqual([{ t: 'order', from: 0, to: 1, kind: 'ayran' }]);
    expect(extrasOf(tab, people, 'p2')).toEqual({ offer: { from: 0, kind: 'ayran' }, simit: null });
    expect(r.order(tab, people, 0, 2, 'cay', T + 1_000).error).toContain('Garson');
    expect(r.order(tab, people, 0, 1, 'su', T + 6_000).error).toContain('tepsi');
    expect(r.order(tab, people, 0, 0, 'su', T + 6_000).error).toBeTruthy();
    expect(r.order(tab, people, 0, 3, 'su', T + 6_000).error).toContain('kimse yok');
    expect(r.answer(tab, 'p2', true)).toEqual({ drink: 'ayran', changed: true });
    expect(r.answer(tab, 'p2', true)).toEqual({ drink: null, changed: false });
    r.order(tab, people, 1, 0, 'gazoz', T);
    expect(r.answer(tab, 'p1', false)).toEqual({ drink: null, changed: true });
    // The bill goes by people: after changing places it still says who.
    expect(billOf(tab, ['p2', 'p1', 'bot-2']).orders).toEqual([{ from: 1, to: 0, kind: 'ayran' }, { from: 0, to: 1, kind: 'gazoz' }]);
    expect(billOf(tab, ['p2', null]).orders).toEqual([]);
  });

  it('limits gestures per person, per target, and in the last seconds of a turn', () => {
    const r = new Rounds();
    const all = ['p1', 'p2', 'p3', 'p4'];
    expect(r.gesture(null, all, 0, null, 'alkis', T).news).toEqual([{ t: 'gesture', from: 0, to: null, kind: 'alkis' }]);
    expect(r.gesture(null, all, 0, 1, 'terlik', T + 3_999)).toEqual({});
    expect(r.gesture(null, all, 0, 1, 'terlik', T + 4_000).news).toHaveLength(1);
    expect(r.gesture(null, all, 2, 1, 'gul', T + 4_100).news).toHaveLength(1);
    expect(r.gesture(null, all, 3, 1, 'domates', T + 4_200).error).toContain('uçuyor');
    expect(r.gesture(null, all, 3, 2, 'domates', T + 4_200).news).toHaveLength(1);
    expect(r.gesture(null, all, 1, 1, 'gul', T).error).toBeTruthy();
    const s = newGame({ mode: 'meydan', n: 4, teams: 'ffa' }, 1, 4);
    const late = s.deadline! - 4_000;
    expect(r.gesture(s, all, 1, 0, 'seker', late).error).toContain('Süresi');
    expect(r.gesture(s, all, 1, 2, 'seker', late).news).toHaveLength(1); // not that one's turn
    expect(r.gesture(s, all, 2, 0, 'seker', s.deadline! - 6_000).news).toHaveLength(1);
  });
});

describe('the regulars', () => {
  /** Two humans, then two bots. */
  const game = () => newGame({ mode: 'meydan', n: 4, teams: 'ffa' }, 1, 2);
  const talker = (s: GameState) => { const t = new Talkers(() => 0); t.begin(s.startedAt); return t; };
  const took = (s: GameState, by: number, from: number) => {
    const man = (seat: number, type: string) => s.pieces.find((p) => p.owner === seat && p.type === type)!;
    const [a, b] = [man(by, 'R'), man(from, 'Q')];
    s.recent = [{ n: 1, seat: by, piece: a.id, type: 'R', from: a.cell!, to: b.cell!, took: { type: 'Q', owner: from }, round: 1 }];
    return [{ e: 'capture', piece: b.id, by: a.id, seat: by, cell: b.cell!, points: 9 }] satisfies GameEvent[];
  };

  it('speak about what they did to people and people to them, not among themselves', () => {
    const s = game();
    const now = s.startedAt + 100_000;
    s.turn = 2;
    expect(talker(s).about(s, took(s, 2, 0), now)).toMatchObject({ seat: 2, text: expect.any(String) });
    s.recent[0]!.seat = 3;
    expect(talker(s).about(s, took(s, 3, 0), now)).toMatchObject({ seat: 3, text: expect.stringMatching(/^Vezirini/) });
    expect(talker(s).about(s, took(s, 1, 3), now)).toMatchObject({ seat: 3, text: expect.stringMatching(/vezirim/i) });
    expect(talker(s).about(s, took(s, 2, 3), now)).toBeNull();
    expect(talker(s).about(s, took(s, 0, 1), now)).toBeNull();
    expect(talker(s).about(s, [{ e: 'castle', seat: 3, king: 1, from: 0, to: 1, rook: 2, rookFrom: 3, rookTo: 4, startAt: null, arriveAt: null }], now)).toMatchObject({ seat: 3 });
  });

  it('say at most one thing a minute, and nothing at the very start', () => {
    const s = game();
    s.turn = 2;
    const t = talker(s);
    expect(t.about(s, took(s, 2, 0), s.startedAt + 20_000)).toBeNull();
    const first = t.about(s, took(s, 2, 0), s.startedAt + 31_000)!;
    expect(first).not.toBeNull();
    expect(t.about(s, took(s, 2, 0), s.startedAt + 90_000)).toBeNull();
    const second = t.about(s, took(s, 2, 0), s.startedAt + 91_000)!;
    expect(second.text).not.toBe(first.text);
  });

  it('keep quiet while a human runs out of time, and remark on long thinking once a turn', () => {
    const s = game();
    const t = talker(s);
    s.turn = 0;
    s.deadline = s.startedAt + 200_000;
    expect(t.about(s, took(s, 2, 0), s.deadline - 9_000)).toBeNull();
    const at = t.waitingAt(s)!;
    expect(at).toBe(s.deadline - 30_000 + 16_500);
    expect(t.waiting(s, at)).toMatchObject({ seat: 2 });
    expect(t.waitingAt(s)).toBeNull();
    s.turn = 2;
    expect(t.waitingAt(s)).toBeNull();
    s.turn = 0;
    s.checks = [{ seat: 0, by: [1], until: at + 5_000 }];
    expect(talker(s).about(s, took(s, 2, 0), at)).toBeNull();
  });
});
