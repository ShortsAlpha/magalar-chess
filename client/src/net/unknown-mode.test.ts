import { expect, it, vi } from 'vitest';
import { createGame, deflateView, viewFor } from '@shared';
import type { Wire } from './backend';

vi.stubGlobal('addEventListener', () => undefined);
vi.stubGlobal('document', { hidden: false, addEventListener: () => undefined });
vi.stubGlobal('location', { pathname: '/', origin: 'http://test', search: '', hash: '' });
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined }));
vi.mock('../audio', () => ({ sound: new Proxy({}, { get: () => () => undefined }) }));
const { backend } = await import('./backend');
const { enterRoom, onGame, room, view } = await import('./store');

it('a game in a mode this page does not know never reaches the screen, and does no harm', () => {
  let wire: Wire | null = null;
  backend.open = () => (wire = { onopen: null, onmessage: null, onclose: null, send: () => undefined, close: () => undefined });
  const seen = vi.fn();
  onGame(seen);
  enterRoom('CAY7K');
  wire!.onopen?.({} as Event);
  const seats = [0, 1, 2].map((seat) => ({ seat, name: `S${seat}`, playerId: `p${seat}`, bot: false, team: seat }));
  const state = createGame({ mode: 'meydan', teams: 'ffa', turnMs: 30_000, seed: 3, seats }, 1000);
  const wired = JSON.parse(JSON.stringify(deflateView(viewFor(state, 0))));
  const tell = (msg: unknown) => wire!.onmessage?.({ data: JSON.stringify(msg) } as MessageEvent);
  const game = (mode: string, seq: number) => tell({ t: 'game', seq, now: 1000, events: [], full: true, view: { ...wired, config: { ...wired.config, mode } } });
  tell({ t: 'room', room: { code: 'CAY7K', status: 'playing', config: { mode: 'meydan' }, seats: [], spectators: [] } });
  game('meydan', 1);
  expect([view.value?.config.mode, seen.mock.calls.length]).toEqual(['meydan', 1]);
  tell({ t: 'room', room: { code: 'CAY7K', status: 'playing', config: { mode: 'bilardo' }, seats: [], spectators: [] } });
  expect(() => game('bilardo', 2)).not.toThrow();
  expect([view.value, room.value?.config.mode, seen.mock.calls.length]).toEqual([null, 'bilardo', 1]);
});
