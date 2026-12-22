import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LobbyServerMsg, RoomSummary } from '@shared';
import { call, called, clearNews, compare, lookAgain, news } from './arrivals';

type LobbyState = Extract<LobbyServerMsg, { t: 'lobby' }>;
const NAMES = ['Ada', 'Deniz', 'Ege'];
const lobby = (online: number[], rooms: Partial<RoomSummary>[] = []): LobbyState => ({
  t: 'lobby', me: { id: 'p0', name: 'Ada' }, ledger: [], coopBest: null,
  players: NAMES.map((name, i) => ({ id: `p${i}`, name, online: online.includes(i), room: null })),
  rooms: rooms.map((r) => ({ code: 'KAHV', mode: 'istaka', status: 'waiting', hostName: 'Deniz', seated: [], seatCount: 4, ...r })),
});

let now = 0;
const see = (state: LobbyState, later = 1000) => compare(state, now += later);
beforeEach(() => { vi.useFakeTimers(); clearNews(); lookAgain(); now += 1e6; });

describe('who is here', () => {
  it('says nothing about the first look, nor about the first one after a reconnect', () => {
    see(lobby([0, 1], [{}]));
    expect(news.value).toBeNull();
    lookAgain();
    see(lobby([0, 1, 2], [{}, { code: 'CAYY' }]));
    expect(news.value).toBeNull();
  });
  it('names a friend who comes in, never me, and gathers several on one card', () => {
    see(lobby([]));
    see(lobby([0, 1]));
    expect(news.value).toEqual({ kind: 'came', names: ['Deniz'] });
    see(lobby([0, 1, 2]));
    expect(news.value).toEqual({ kind: 'came', names: ['Deniz', 'Ege'] });
    vi.advanceTimersByTime(6000);
    expect(news.value).toBeNull();
  });
  it('does not greet a friend who only reloaded, but does after a real absence', () => {
    see(lobby([0, 1]));
    see(lobby([0]), 50_000);
    see(lobby([0, 1]), 3000);
    expect(news.value).toBeNull();
    see(lobby([0]));
    see(lobby([0, 1]), 61_000);
    expect(news.value).toEqual({ kind: 'came', names: ['Deniz'] });
  });
  it('offers a new table until it starts, and does not cover it with an arrival', () => {
    see(lobby([0, 1]));
    expect(see(lobby([0, 1], [{}]))).toBe(true);
    see(lobby([0, 1, 2], [{}]));
    expect(news.value).toEqual({ kind: 'table', host: 'Deniz', mode: 'istaka', code: 'KAHV' });
    see(lobby([0, 1, 2], [{ status: 'playing' }]));
    expect(news.value).toBeNull();
  });
  it('keeps my own table to itself', () => {
    see(lobby([0]));
    expect(see(lobby([0], [{ hostName: 'Ada' }]))).toBe(false);
    expect(news.value).toBeNull();
  });
  it('drops a call when its table is gone', () => {
    see(lobby([0, 1], [{}]));
    called({ from: { id: 'p1', name: 'Deniz' }, path: '/masa/KAHV', mode: 'istaka' });
    see(lobby([0, 1], [{}]));
    expect(call.value?.from.name).toBe('Deniz');
    see(lobby([0, 1]));
    expect(call.value).toBeNull();
  });
});
