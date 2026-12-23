import { describe, expect, it } from 'vitest';
import { CAST, CAST_IDS, castOf, isCast, lineFor, lineKey, MOMENTS, type CastId, type GameState } from '@shared';
import { FORMER, reviveGame, saveGame } from '../worker/saved';
import { newGame, playOut } from './playout';

describe('the regulars', () => {
  it('are seventeen, a dozen of them on the ladder of Klasik, weakest first', () => {
    expect(new Set(CAST_IDS).size).toBe(17);
    expect(new Set(CAST.map((x) => x.short)).size).toBe(17);
    const ladder = CAST.flatMap((x) => (x.klasik === null ? [] : [x.klasik]));
    expect(ladder).toHaveLength(12);
    expect(ladder).toEqual([...ladder].sort((a, b) => a - b));
    expect([isCast('dayi'), isCast('constructor'), isCast(3)]).toEqual([true, false, false]);
  });

  it.each(CAST.map((x) => [x.id, x] as const))('%s has something to say about everything, short, and nothing to fill in', (id, who) => {
    for (const moment of MOMENTS) expect(who.lines.some((x) => x.moment === moment), moment).toBe(true);
    for (const moment of ['hello', 'capture', 'captured', 'check', 'waiting', 'good', 'blunder', 'win', 'loss'] as const) {
      expect(who.lines.filter((x) => x.moment === moment).length, moment).toBeGreaterThanOrEqual(2);
    }
    expect(who.lines.length).toBeGreaterThanOrEqual(20);
    for (const { id: line, text, sound } of who.lines) {
      expect(line).toMatch(/^[a-z]+-\d$/);
      expect(text.length, text).toBeLessThanOrEqual(60);
      expect(text, text).toMatch(/^[\p{Lu}][^{}<>\d]*[.!?)]$/u);
      // A voice cannot say a bracket; only the cat has them, and sounds of its own.
      expect([/[()]/.test(text), sound !== undefined], text).toEqual([id === 'tekir', id === 'tekir']);
    }
    // Nobody is louder or bolder than the others by much: strength stays that of a casual friend.
    for (const x of [who.style.attack, who.style.caution, who.style.greed]) expect(x).toBeGreaterThanOrEqual(0.7), expect(x).toBeLessThanOrEqual(1.4);
  });

  it('never share a sentence, and do not repeat themselves', () => {
    const all = CAST.flatMap((x) => x.lines.map((l) => l.text));
    expect(new Set(all).size).toBe(all.length);
    const first = lineFor('berber', 'check', [], 0)!;
    const second = lineFor('berber', 'check', [lineKey('berber', first)], 0)!;
    expect(second.id).not.toBe(first.id);
    expect(lineFor('berber', 'check', [lineKey('berber', first), lineKey('berber', second)], 0)).toBeNull();
    expect(lineKey('berber', first)).toBe('berber/check-1');
  });

  it('play their own way, but none of them runs away with it', () => {
    // Four at a table, the same four all the time, changing chairs.
    const four: CastId[] = ['taksici', 'usta', 'simitci', 'dayi'];
    const wins = new Map<string, number>();
    const games = 16;
    for (let i = 0; i < games; i++) {
      const s = newGame({ mode: 'cokus', n: 4, teams: 'ffa' }, 50 + i);
      s.seats.forEach((x) => { x.cast = four[(x.seat + i) % 4]!; });
      playOut(s);
      for (const w of s.result!.winners) wins.set(s.seats[w]!.cast!, (wins.get(s.seats[w]!.cast!) ?? 0) + 1 / s.result!.winners.length);
    }
    expect(Math.max(...wins.values())).toBeLessThanOrEqual(games * 0.65);
  });
});

it('gives the bots of a running game their names when the site is updated', () => {
  const s = newGame({ mode: 'meydan', n: 4, teams: 'ffa' }, 1, 1);
  const saved = JSON.parse(JSON.stringify(saveGame(s, 0))) as { version: number; at: number; state: GameState };
  const back = reviveGame({ ...saved, version: 5 })!;
  expect(back.seats.map((x) => [x.name, x.cast])).toEqual([['S0', undefined], ['Selim', 'kalfa'], ['Rasim', 'usta'], ['Zeynel', 'ocakci']]);
  expect(FORMER.every((x) => castOf(x))).toBe(true);
});
