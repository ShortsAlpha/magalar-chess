import { describe, expect, it, vi } from 'vitest';
import { Pos } from '@shared/classic/pos';
import { START_FEN, type EngineLine } from '@shared/classic/types';
import { BOTS, botOf } from './bots';
import { decide, look, pause } from './brain';
import { paths, placeOf } from './paths';

vi.stubGlobal('addEventListener', () => undefined);

describe('addresses', () => {
  it('knows the places of Klasik and leaves the rest to the arcade', () => {
    expect(placeOf('/klasik')).toEqual({ at: 'lobby' });
    expect(placeOf('/klasik/')).toEqual({ at: 'lobby' });
    expect(placeOf(paths.live('abcd'))).toEqual({ at: 'live', code: 'ABCD' });
    expect(placeOf(paths.review('k2j3h4g5f6d7'))).toEqual({ at: 'review', id: 'k2j3h4g5f6d7' });
    expect([paths.bot, paths.board, paths.report].map((p) => placeOf(p)?.at)).toEqual(['bot', 'board', 'report']);
    expect([placeOf('/'), placeOf('/arcade'), placeOf('/masa/KAHV')]).toEqual([null, null, null]);
    expect(placeOf('/klasik/oyun')).toEqual({ at: 'lobby' });
    expect(paths.review('x', 23)).toBe('/klasik/analiz/x#23');
  });
});

/** The same luck for everything: 0 notices nothing... almost, 1 misses nothing. */
const luck = (x: number) => () => x;
const line = (cp: number, ...pv: string[]): EngineLine => ({ score: { cp }, depth: 8, pv });

describe('the regulars', () => {
  it('stand in order of strength', () => {
    for (let i = 1; i < BOTS.length; i++) {
      const [a, b] = [BOTS[i - 1]!, BOTS[i]!];
      expect(b.rating).toBeGreaterThan(a.rating);
      if (!a.sight || !b.sight) continue;
      for (const d of [0, 1, 2]) {
        expect(b.sight.danger[d]!).toBeGreaterThanOrEqual(a.sight.danger[d]!);
        expect(b.sight.chance[d]!).toBeGreaterThanOrEqual(a.sight.chance[d]!);
      }
      expect(b.sight.blur).toBeLessThan(a.sight.blur);
    }
  });
  // White can take a pawn on e5 that is protected by the knight on c6, or simply develop.
  const pos = Pos.from('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
  const lines = [line(30, 'f1b5', 'a7a6', 'b5a4', 'g8f6'), line(-280, 'f3e5', 'c6e5', 'd2d4', 'e5c6', 'd4d5', 'c6e5')];
  it('one who overlooks the answer takes the bait, one who sees it does not', () => {
    const weak = botOf('taksici')!, sharp = botOf('ogretmen')!;
    expect(look(pos, lines, { ...weak.sight!, blur: 0 }, null, null, luck(0.99))[0]!.uci).toBe('f3e5');
    expect(look(pos, lines, { ...weak.sight!, blur: 0 }, null, null, luck(0))[0]!.uci).toBe('f1b5');
    expect(look(pos, lines, { ...sharp.sight!, blur: 0 }, null, null, luck(0.96))[0]!.uci).toBe('f1b5');
  });
  it('the coffee maker plays what the engine says', () => {
    expect(decide(botOf('kahveci')!, pos, lines, null, null)?.move).toBe('f1b5');
    expect(decide(botOf('cirak')!, pos, [], null, null)).toBeNull();
  });
  it('every choice is a legal move', () => {
    const start = Pos.from(START_FEN);
    const all = start.moves().map((m, i) => line(20 - i, `${'abcdefgh'[m.from & 7]}${(m.from >> 3) + 1}${'abcdefgh'[m.to & 7]}${(m.to >> 3) + 1}`));
    for (const bot of BOTS) for (let i = 0; i < 30; i++) expect(start.move(decide(bot, start, all, null, null)!.move)).toBeTruthy();
  });
  it('thinks in human time without a clock', () => {
    for (const effort of [0, 0.3, 1]) for (const r of [0, 0.5, 1]) {
      expect(pause(effort, null, luck(r))).toBeGreaterThanOrEqual(500);
      expect(pause(effort, null, luck(r))).toBeLessThanOrEqual(3000);
    }
  });
  it('shares out its clock: quick in the opening, hurried at the end, and it may flag', () => {
    const mean = (left: number, ply: number, effort = 0.7) => Array.from({ length: 400 }, () => pause(effort, { left, ply, pace: 1 })).reduce((a, b) => a + b) / 400;
    expect(mean(300_000, 4)).toBeLessThan(mean(300_000, 30) / 2);
    expect(mean(300_000, 30, 0.15)).toBeLessThan(mean(300_000, 30) / 1.8);
    expect(mean(15_000, 70)).toBeLessThan(1500);
    // A whole game: most of five minutes gets used, and forty moves fit into it.
    for (const base of [300_000, 600_000]) {
      let left = base;
      for (let ply = 0; ply < 80; ply += 2) left -= pause(ply % 6 ? 0.8 : 0.15, { left, ply, pace: 1 });
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThan(base * 0.75);
    }
    expect(pause(1, { left: 300, ply: 90, pace: 1 })).toBeGreaterThan(300);
  });
});
