import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent, GameView, ModeId, RecentMove } from '@shared';

vi.mock('../../net/store', () => ({ mySeat: { value: 0 }, askedFor: () => true, view: { value: null } }));
vi.mock('../../net/clock', () => ({ serverNow: () => 0, tick: { value: 0 } }));
vi.mock('../../audio', () => ({ sound: new Proxy({}, { get: () => () => undefined }) }));
const { clearNews, news, remember, report } = await import('./news');

const NAMES = ['Ada', 'Deniz', 'Ege'];
const view = (mode: ModeId, more: Partial<GameView> = {}) => ({
  config: { mode }, phase: 'play', turn: 0, movesLeft: 1, round: 4, recent: [], checks: [], pieces: [],
  seats: NAMES.map((name, seat) => ({ name, seat, alive: true, auto: false, bot: false })), ...more,
}) as unknown as GameView;
const said = (events: GameEvent[], v: GameView) => { clearNews(); report(events, v); return news.value?.text; };
const move = (n: number, seat: number) => ({ n, seat, piece: n, type: 'N', from: 0, to: 1, took: null, round: 4 }) as RecentMove;
beforeEach(() => { remember(view('meydan')); });

describe('a king left alone', () => {
  const fall: GameEvent = { e: 'collapse', cells: [1, 2], pieces: [9] };
  it('is not said to have fallen when the rim falls in the same step', () => {
    expect(said([fall, { e: 'eliminate', seat: 1, by: null, why: 'alone' }], view('barut'))).toBe("Deniz'in şahı tek başına kaldı");
    expect(said([fall, { e: 'eliminate', seat: 0, by: null, why: 'alone' }], view('barut'))).toBe('Şahın tek başına kaldı, elendin');
  });
  it('but one that did fall is', () => {
    expect(said([fall, { e: 'eliminate', seat: 1, by: null }], view('barut'))).toBe("Deniz'in şahı tahtayla düştü");
    expect(said([fall, { e: 'eliminate', seat: 0, by: null }], view('barut'))).toBe('Şahın tahtayla düştü, elendin');
  });
});

describe('Zar: a double', () => {
  const next: GameEvent = { e: 'turn', seat: 1, deadline: 5 };
  const after = (moves: RecentMove[], more: Partial<GameView> = {}) => view('zar', { turn: 1, recent: moves, ...more });
  it('that ends after one move says so, mine and that of others', () => {
    remember(view('zar', { turn: 0, movesLeft: 2, recent: [move(7, 2)] }));
    expect(said([next], after([move(7, 2), move(8, 0)]))).toBe('İkinci hamle yoktu');
    remember(view('zar', { turn: 2, movesLeft: 2, recent: [move(7, 0)] }));
    expect(said([next], after([move(7, 0), move(8, 2)]))).toBe('İkinci hamle yoktu');
  });
  it('stays quiet when both were played, time ran out, or the turn goes on', () => {
    const start = () => remember(view('zar', { turn: 0, movesLeft: 2, recent: [move(7, 2)] }));
    start();
    expect(said([next], after([move(7, 2), move(8, 0), move(9, 0)]))).toBeUndefined();
    start();
    expect(said([{ e: 'pass', seat: 0, why: 'timeout' }, next], after([move(7, 2), move(8, 0)]))).toBe('Çayın bitti, sıran geçti');
    start();
    expect(said([], after([move(7, 2), move(8, 0)], { turn: 0 }))).toBeUndefined();
    expect(said([next], after([move(7, 2), move(8, 0), move(9, 0)]))).toBeUndefined();
  });
});
