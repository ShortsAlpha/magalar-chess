import { createGame, viewFor } from './engine';
import { teamOf } from './modes';
import { DEFAULT_TURN_MS } from './tuning';
import type { GameView, ModeId } from './types';

/** Development only: a start position as seat 0 sees it. Pass `Date.now()` for running tea glasses. */
export function sampleView(mode: ModeId, seatCount: number, now = 0): GameView {
  const state = createGame({
    mode, teams: 'ffa', turnMs: DEFAULT_TURN_MS, seed: 7,
    seats: Array.from({ length: seatCount }, (_, seat) => ({
      seat, name: `Oyuncu ${seat + 1}`, playerId: `p${seat + 1}`, bot: false, team: teamOf(mode, 'ffa', seat),
    })),
  }, now);
  if (mode === 'istaka') {
    state.hidden.hands[0] = [
      { uid: 901, tile: 'buz' }, { uid: 902, tile: 'bomba' }, { uid: 903, tile: 'isinlan' }, { uid: 904, tile: 'cift' },
    ];
    state.seats[0]!.tileCount = 4;
  }
  return viewFor(state, 0);
}
