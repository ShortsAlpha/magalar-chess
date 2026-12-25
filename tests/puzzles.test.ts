import { readdirSync, readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { random } from '@shared/rng';
import { DAILY } from '@shared/classic/school/data/daily';
import { PLACEMENT } from '@shared/classic/school/data/placement';
import { dailyPuzzle, dayOf, FIRST_DAY } from '@shared/classic/school/daily';
import type { Start } from '@shared/classic/school/net';
import { estimate, nextQuestion, QUESTIONS } from '@shared/classic/school/placement';
import { eloOf, ratingOf, readPuzzles, THEMES, THEME_NAMES, writePuzzle, type Puzzle, type Theme } from '@shared/classic/school/puzzle';

const folder = new URL('../client/src/classic/puzzle/pool/', import.meta.url);
const files = readdirSync(folder);
const pool = new Map(files.map((f) => [f.replace('.txt', '') as Theme, readFileSync(new URL(f, folder), 'utf8')]));
const daily = readPuzzles(DAILY.trim()), test = readPuzzles(PLACEMENT.trim());
const everything = [...daily, ...test, ...[...pool.values()].flatMap(readPuzzles)];
const place = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

describe('the stored puzzles', () => {
  it('are as many as promised, in small files', () => {
    expect(daily).toHaveLength(7 * 420);
    expect(test.length).toBeGreaterThanOrEqual(280);
    expect([...pool.keys()].sort()).toEqual([...THEMES].sort());
    for (const [theme, text] of pool) {
      expect(Buffer.byteLength(text), theme).toBeLessThan(60_000);
      for (const p of readPuzzles(text)) expect(p.themes[0], p.id).toBe(theme);
    }
  });

  it('are legal from start to end, mate where they say so, and leave the last word to the solver', () => {
    for (const p of everything) {
      const chess = new Chess(p.fen);
      for (const m of p.moves) chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      expect(p.moves.length % 2, p.id).toBe(0);
      const mate = p.themes.find((t) => t.startsWith('mateIn'));
      if (mate) expect([chess.isCheckmate(), p.moves.length / 2], p.id).toEqual([true, Number(mate.at(-1))]);
      expect(new Set(p.themes).size, p.id).toBe(p.themes.length);
      expect(p.themes.every((t) => THEME_NAMES[t]), p.id).toBe(true);
    }
  });

  it('show no position twice, neither before nor after the first move', () => {
    const seen = new Set<string>(), ids = new Set<string>();
    for (const p of everything) {
      const chess = new Chess(p.fen);
      const m = p.moves[0]!;
      chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      for (const key of new Set([place(p.fen), place(chess.fen())])) { expect(seen.has(key), p.id).toBe(false); seen.add(key); }
      ids.add(p.id);
    }
    expect(ids.size).toBe(everything.length);
  });

  it('survive writing and reading', () => {
    for (const p of [...daily.slice(0, 50), ...test]) expect(readPuzzles(writePuzzle(p))[0]).toEqual(p);
  });
});

describe('strength', () => {
  it('goes through the given points and back', () => {
    for (const [r, e] of [[600, 250], [1000, 600], [1200, 800], [1500, 1100], [1800, 1400], [2100, 1750], [2400, 2100], [2700, 2400]] as const) {
      expect(eloOf(r)).toBeCloseTo(e);
      expect(ratingOf(e)).toBeCloseTo(r);
    }
    for (let r = 300; r < 3000; r += 37) expect(ratingOf(eloOf(r))).toBeCloseTo(r);
    expect(eloOf(1100)).toBeCloseTo(700);
  });
});

describe('the daily puzzle', () => {
  it('changes at midnight in Istanbul', () => {
    expect(dayOf(Date.parse('2026-12-25T20:59:59Z'))).toBe('2026-12-25');
    expect(dayOf(Date.parse('2026-12-25T21:00:00Z'))).toBe('2026-12-26');
  });
  it('begins on its first day and knows what is no day', () => {
    expect(dailyPuzzle(FIRST_DAY)).toEqual(daily[0]);
    expect(dailyPuzzle('2025-01-02')).toEqual(daily[1]);
    expect(dailyPuzzle('2026-12-25')).toEqual(daily[723]);
    for (const day of ['2024-12-31', '2027-02-30', '2027-13-01', 'bugün', '', '2027-1-1']) expect(dailyPuzzle(day), day).toBeNull();
  });
  it('gets harder through the week, on every day of the 420 weeks and after', () => {
    const wanted = [1000, 1150, 1300, 1450, 1600, 1800, 2000];
    const seen = new Set<string>();
    for (let i = 0; i < 2940 + 14; i++) {
      const time = Date.parse(`${FIRST_DAY}T12:00:00Z`) + i * 86_400_000;
      const p = dailyPuzzle(dayOf(time))!;
      expect(Math.abs(p.rating - wanted[(new Date(time).getUTCDay() + 6) % 7]!), `${i}`).toBeLessThanOrEqual(60);
      if (i < 2940) seen.add(p.id);
    }
    expect(seen.size).toBe(2940);
  });
  it('does not ask for the same idea two days in a row', () => {
    const same = daily.filter((p, i) => i && daily[i - 1]!.themes[0] === p.themes[0]).length;
    expect(same).toBeLessThan(15);
  });
});

describe('the level test', () => {
  const s = { rng: 7 };
  const luck = () => random(s);
  const play = (start: Start, elo: number) => {
    const answers: { id: string; ok: boolean }[] = [], asked: Puzzle[] = [];
    for (let i = 0; i < QUESTIONS; i++) {
      const p = nextQuestion(start, answers, luck);
      asked.push(p);
      answers.push({ id: p.id, ok: luck() < 1 / (1 + 10 ** ((eloOf(p.rating) - elo) / 400)) });
    }
    return { asked, got: estimate(start, answers) };
  };
  const honest = (elo: number): Start => (elo < 700 ? 'new' : elo < 1300 ? 'casual' : 'club');

  it('lands near the strength of simulated players', () => {
    const off: number[] = [];
    for (let elo = 300; elo <= 2200; elo += 100) {
      const mine: number[] = [];
      for (let i = 0; i < 100; i++) mine.push(Math.abs(play(honest(elo), elo).got.elo - elo));
      expect(mine.reduce((a, b) => a + b, 0) / mine.length, `${elo}`).toBeLessThan(200);
      expect(mine.filter((d) => d > 450).length, `${elo}`).toBeLessThanOrEqual(5);
      off.push(...mine);
    }
    off.sort((a, b) => a - b);
    console.log(`level test: ${Math.round(off.reduce((a, b) => a + b, 0) / off.length)} off on average, 95 of 100 within ${Math.round(off[Math.floor(off.length * 0.95)]!)}`);
  });
  it('still finds those who misjudge themselves', () => {
    for (const [start, elo] of [['new', 1200], ['new', 1500], ['casual', 1900], ['casual', 300], ['club', 700], ['club', 2200]] as const) {
      let sum = 0;
      for (let i = 0; i < 100; i++) sum += Math.abs(play(start, elo).got.elo - elo);
      expect(sum / 100, `${start} ${elo}`).toBeLessThan(250);
    }
  });
  it('asks nothing twice and no theme three times in a row', () => {
    for (let i = 0; i < 120; i++) {
      const { asked } = play((['new', 'casual', 'club'] as const)[i % 3]!, 300 + i * 16);
      expect(new Set(asked.map((p) => p.id)).size).toBe(QUESTIONS);
      for (let n = 2; n < asked.length; n++) {
        const three = asked[n]!.themes.filter((t) => asked[n - 1]!.themes.includes(t) && asked[n - 2]!.themes.includes(t));
        expect(three).toEqual([]);
      }
    }
  });
  it('is surer after more answers, and ignores nonsense', () => {
    const before = estimate('casual', []);
    const p = nextQuestion('casual', [], () => 0);
    expect(estimate('casual', [{ id: p.id, ok: true }]).elo).toBeGreaterThan(before.elo);
    expect(estimate('casual', [{ id: p.id, ok: true }, { id: p.id, ok: true }])).toEqual(estimate('casual', [{ id: p.id, ok: true }]));
    expect(estimate('casual', [{ id: 'olmayan', ok: true }])).toEqual(before);
    expect(estimate('club', play('club', 1500).asked.map((q) => ({ id: q.id, ok: true }))).spread).toBeLessThan(before.spread);
  });
});
