import { describe, expect, it } from 'vitest';
import { applyAction, botAction, createGame, nextWakeAt, tick, viewFor } from '@shared';
import type { GameEvent, GameView, ModeId } from '@shared';
import { plan } from './batch';
import { Ground } from './ground';

/** Plays bots against each other and hands every batch of events to `check`. */
function playOut(mode: ModeId, count: number, check: (events: GameEvent[], old: GameView, view: GameView) => void): void {
  let now = 1_000_000;
  const seats = Array.from({ length: count }, (_, seat) => ({ seat, name: `P${seat}`, playerId: null, bot: true, team: mode === 'caydanlik' ? 0 : seat }));
  const game = createGame({ mode, teams: 'ffa', turnMs: 20_000, seed: 11, seats } as Parameters<typeof createGame>[0], now);
  let old = structuredClone(viewFor(game, 0));
  const show = (events: GameEvent[]) => {
    if (!events.length) return;
    const view = structuredClone(viewFor(game, 0));
    check(events, old, view);
    old = view;
  };
  for (let i = 0; i < 160 && nextWakeAt(game) !== null; i++) {
    for (const s of game.seats) {
      const bot = s.alive && nextWakeAt(game) !== null ? botAction(game, s.seat, now) : null;
      const done = bot && applyAction(game, s.seat, bot.action, now);
      if (done?.ok) show(done.events);
    }
    now = Math.max(now + 200, Math.min(nextWakeAt(game) ?? now, now + 5_000));
    show(tick(game, now));
  }
}

describe('animations of the light table', () => {
  it.each<[ModeId, number]>([['meydan', 5], ['simsek', 3], ['cokus', 2], ['istaka', 4], ['gizli', 6], ['taht', 3], ['caydanlik', 4], ['zar', 4], ['esir', 3], ['barut', 5]])(
    '%s with %i players: every batch ends, and every piece where the view has it', (mode, count) => {
      let ground: Ground | null = null;
      let batches = 0;
      playOut(mode, count, (events, old, view) => {
        ground ??= new Ground(view.board);
        const g = ground;
        const batch = plan(events, old, view, {
          ground, calm: false, beat: () => undefined,
          placeOf: (id) => {
            const p = old.pieces.find((x) => x.id === id);
            return p?.cell == null ? null : [g.x[p.cell]!, g.z[p.cell]!];
          },
        });
        batches++;
        expect(batch.dur).toBeGreaterThanOrEqual(0);
        expect(batch.dur).toBeLessThan(12_000);
        for (const ghost of batch.ghosts) expect(ghost.at + ghost.dur).toBeLessThanOrEqual(batch.dur);
        for (const at of batch.appear.values()) expect(at).toBeLessThanOrEqual(batch.dur);
        for (const p of view.pieces) {
          const leg = batch.legs.get(p.id)?.at(-1);
          if (!leg || p.cell === null || batch.ghosts.some((x) => x.piece.id === p.id)) continue;
          leg.walk.at(1);
          expect(Math.hypot(leg.walk.x - g.x[p.cell]!, leg.walk.z - g.z[p.cell]!)).toBeLessThan(1e-3);
          expect(leg.to).toBeLessThanOrEqual(batch.dur);
        }
        batch.advance(batch.dur);
        expect(batch.over).toBe(true);
      });
      expect(batches).toBeGreaterThan(20);
    });
});
