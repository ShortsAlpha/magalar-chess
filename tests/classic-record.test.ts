import { describe, it } from 'vitest';
import { openBook } from '@shared/classic/openings';
import { Pos } from '@shared/classic/pos';
import { makeReview } from '@shared/classic/review';
import { gameStatus, parsePgn, writePgn } from '@shared/classic/rules';
import { START_FEN } from '@shared/classic/types';
import { openNodeEngine } from './classic/engine';
import { CLUB, FAMOUS, STARTS, keyOf, pack, recorded, save, type Recorded } from './classic/games';

/**
 * Not a test: makes tests/classic/games/*.json with the real engine.
 *   RECORD=1 npx vitest run tests/classic-record.test.ts            only what is missing
 *   RECORD=opera,uzun npx vitest run tests/classic-record.test.ts   these again
 */
const wish = process.env.RECORD;

describe.skipIf(!wish)('record games', () => {
  it.concurrent.each([...Object.keys(FAMOUS), ...CLUB])('%s', { timeout: 1_800_000 }, async (name) => {
    const old = recorded(name);
    if (old && !wish!.split(',').includes(name)) return;
    const engine = await openNodeEngine();
    const pgn = FAMOUS[name] ?? await selfPlay(engine, name);
    const parsed = parsePgn(pgn);
    if (!parsed.ok) throw new Error(parsed.error);
    const calls: Recorded['calls'] = {};
    await engine.reset();
    await makeReview({
      startFen: parsed.game.startFen, moves: parsed.game.moves.map((m) => m.uci), engine: engine.name, book: openBook(),
      analyse: async (job) => {
        const { lines } = await engine.search({ ...job, ms: 60_000 });
        calls[keyOf(job)] = pack(lines);
        return lines;
      },
    });
    save(name, { pgn, calls });
    engine.close();
  });
});

/** A beginner: mostly plausible moves, now and then something careless. */
async function selfPlay(engine: Awaited<ReturnType<typeof openNodeEngine>>, name: string): Promise<string> {
  let seed = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const random = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return seed / 2 ** 32; };
  const moves: string[] = [], sans: string[] = [];
  const startFen = STARTS[name] ?? START_FEN;
  let pos = Pos.from(startFen);
  const careful = name === 'uzun' || name === 'maraton';
  while (sans.length < (careful ? 260 : 120) && gameStatus(startFen, moves).result === '*') {
    const { lines } = await engine.search({ startFen, moves, lines: 8, depth: careful ? 8 : 3 });
    const legal = pos.moves();
    const spread = 1.1;
    const near = lines.filter((l) => Math.abs((l.score.cp ?? 1e5) - (lines[0]!.score.cp ?? 0)) < 30);
    const pick = careful ? near[Math.floor(random() * near.length)] ?? lines[0]! : random() < 0.1 ? null : lines[Math.min(lines.length - 1, Math.floor(-Math.log(1 - random()) * spread * 2))];
    const move = pick ? pos.move(pick.pv[0]!)! : legal[Math.floor(random() * legal.length)]!;
    sans.push(pos.san(move));
    moves.push(`${'abcdefgh'[move.from & 7]}${(move.from >> 3) + 1}${'abcdefgh'[move.to & 7]}${(move.to >> 3) + 1}${move.promo ?? ''}`);
    pos = pos.play(move);
  }
  return writePgn({ startFen, sans, result: gameStatus(startFen, moves).result });
}
