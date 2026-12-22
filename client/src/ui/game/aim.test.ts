import { expect, it } from 'vitest';
import { createGame, viewFor } from '@shared';
import { sideOf } from './aim';

it('finds the player whose side was tapped, at every number of players', () => {
  for (let n = 2; n <= 6; n++) {
    const seats = Array.from({ length: n }, (_, seat) => ({ seat, name: `S${seat}`, playerId: null, bot: true, team: seat }));
    const v = viewFor(createGame({ mode: 'cokus', teams: 'ffa', turnMs: 30_000, seed: 5, seats }, 0), 0);
    // Where an army stands is that player's side; my own is nobody to throw at.
    for (const p of v.pieces) {
      if (p.type !== 'K' && p.type !== 'Q') continue;
      expect(sideOf(v, p.cell!, null), `${n} seats, ${p.type} of ${p.owner}`).toBe(p.owner);
      expect(sideOf(v, p.cell!, p.owner)).toBeNull();
    }
  }
});
