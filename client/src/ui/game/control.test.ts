import { beforeEach, expect, it, vi } from 'vitest';
import { applyAction, castlings, createGame, viewFor, type GameState, type PieceType } from '@shared';

const sent: unknown[] = [];
vi.mock('../../net/store', async () => {
  const { signal } = await import('@preact/signals');
  return { view: signal(null), mySeat: signal(0), pending: signal([]), notice: signal(null), say: () => undefined, act: (a: unknown) => { sent.push(a); return true; } };
});
vi.mock('../../net/clock', () => ({ serverNow: () => 1000, tick: { value: 0 } }));
vi.mock('../../audio', () => ({ sound: new Proxy({}, { get: () => () => undefined }) }));
vi.mock('../table', () => ({ onTableHover: () => undefined, showSelection: () => undefined, tableBusy: () => false, tableState: { value: 'ready' } }));
const { castles, selected, tap } = await import('./control');
const { view } = await import('../../net/store') as unknown as { view: { value: unknown } };

/** Zar with only kings and rooks, so that castling is open. */
function table(dice: [PieceType, PieceType]): GameState {
  const s = createGame({ mode: 'zar', teams: 'ffa', turnMs: 30_000, seed: 3, seats: [0, 1].map((seat) => ({ seat, name: `S${seat}`, playerId: `p${seat}`, bot: false, team: seat })) }, 1000);
  s.pieces = s.pieces.filter((p) => p.type === 'K' || (p.type === 'R' && p.owner === 0));
  s.dice = dice;
  s.movesLeft = dice[0] === dice[1] ? 2 : 1;
  view.value = viewFor(s, 0);
  return s;
}
beforeEach(() => { sent.length = 0; selected.value = null; });

it('Zar: marks and plays a castling only with a king on the dice', () => {
  let s = table(['R', 'R']);
  const king = s.pieces.find((p) => p.owner === 0 && p.type === 'K')!;
  const open = castlings(viewFor(s, 0), king.id, 1000);
  expect(open.length).toBeGreaterThan(0);
  selected.value = king.id;
  expect(castles.value).toEqual([]);
  tap(open[0]!.rookFrom);
  expect(sent).toEqual([]);
  expect(selected.value).toBe(open[0]!.rook);

  s = table(['K', 'P']);
  selected.value = king.id;
  expect(castles.value.map((x) => x.to).sort()).toEqual(open.map((x) => x.to).sort());
  tap(open[0]!.rookFrom);
  expect(sent).toEqual([{ type: 'move', piece: king.id, to: open[0]!.to }]);
  expect(applyAction(s, 0, sent[0] as never, 1000).ok).toBe(true);
});
