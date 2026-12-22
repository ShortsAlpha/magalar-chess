import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LobbyServerMsg } from '@shared';
import { placeOf } from '../classic/play/paths';
import { whereIs } from './doors';

const PATHS = ['/', '/arcade', '/arcade/', '/klasik', '/klasik/bot', '/klasik/oyun/ABCD', '/masa/ABCD', '/olmayan'];

describe('addresses', () => {
  it('lead to two doors as long as Klasik is open', () => {
    expect(PATHS.map((p) => whereIs(p, true))).toEqual(['doors', 'arcade', 'arcade', 'klasik', 'klasik', 'klasik', 'table', 'doors']);
    // Klasik sorts its own addresses; both must agree on which these are.
    for (const p of [...PATHS, '/klasikler', '/klasik/a/b/c']) if (placeOf(p)) expect(whereIs(p, true), p).toBe('klasik');
  });
  it('all lead to the arcade when it is closed, except a table', () => {
    expect(PATHS.map((p) => whereIs(p, false))).toEqual(['arcade', 'arcade', 'arcade', 'arcade', 'arcade', 'arcade', 'table', 'arcade']);
  });
});

describe('the switch at build time', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  const load = async (value?: string) => {
    if (value !== undefined) vi.stubEnv('VITE_KLASIK', value);
    vi.resetModules();
    return { ...await import('./doors'), ...await import('./arrivals') };
  };
  type Lobby = Extract<LobbyServerMsg, { t: 'lobby' }>;
  const lobby = (classic: unknown[]) => ({ t: 'lobby', me: { id: 'p1', name: 'Ada' }, players: [], rooms: [], ledger: [], coopBest: null, classic }) as unknown as Lobby;
  const game = { code: 'KLSK', status: 'waiting', time: '10+0', host: { id: 'p2', name: 'Deniz' } };

  it('is open without the variable', async () => {
    const m = await load();
    expect(m.KLASIK).toBe(true);
    m.compare(lobby([]));
    expect(m.compare(lobby([game]))).toBe(true);
    m.clearNews();
  });
  it('is closed with VITE_KLASIK=kapali, and nobody hears of a game there', async () => {
    const m = await load('kapali');
    expect(m.KLASIK).toBe(false);
    m.compare(lobby([]));
    expect(m.compare(lobby([game]))).toBe(false);
    expect(m.news.value).toBeNull();
    m.called({ from: { id: 'p2', name: 'Deniz' }, path: '/klasik/oyun/KLSK', time: '10+0' });
    expect(m.call.value).toBeNull();
  });
});
