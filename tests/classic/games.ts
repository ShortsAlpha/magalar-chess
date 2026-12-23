import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pickLine, type Analyse } from '@shared/classic/review';
import type { EngineLine } from '@shared/classic/types';

/** Whole games with what the engine said about them, so that the review can be tested without an engine. */

export const REFERENCE = `[White "Beyaz"]
[Black "Berber Nuri"]
[BlackElo "1000"]
[Result "0-1"]
[Termination "Berber Nuri won by resignation"]

1. e4 e5 2. Nf3 f5 3. Bc4 d6 4. d4 fxe4 5. Nxe5 Qe7 6. Qh5+ Kd8 7. Bg5 dxe5 8. Bxe7+ Nxe7 9. Qxe5 a5
10. Nc3 Nbc6 11. Nxe4 Nxe5 12. dxe5 c6 13. O-O-O+ Kc7 14. Nd6 Nf5 15. Nf7 h6 16. Nxh8 a4 17. Ng6 Bc5
18. g4 Ne7 19. Rhe1 Nxg6 0-1`;

export const FAMOUS: Record<string, string> = {
  referans: REFERENCE,
  opera: '1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0',
  olumsuz: '1.e4 e5 2.f4 exf4 3.Bc4 Qh4+ 4.Kf1 b5 5.Bxb5 Nf6 6.Nf3 Qh6 7.d3 Nh5 8.Nh4 Qg5 9.Nf5 c6 10.g4 Nf6 11.Rg1 cxb5 12.h4 Qg6 13.h5 Qg5 14.Qf3 Ng8 15.Bxf4 Qf6 16.Nc3 Bc5 17.Nd5 Qxb2 18.Bd6 Bxg1 19.e5 Qxa1+ 20.Ke2 Na6 21.Nxg7+ Kd8 22.Qf6+ Nxf6 23.Be7# 1-0',
  yuzyil: '1.Nf3 Nf6 2.c4 g6 3.Nc3 Bg7 4.d4 O-O 5.Bf4 d5 6.Qb3 dxc4 7.Qxc4 c6 8.e4 Nbd7 9.Rd1 Nb6 10.Qc5 Bg4 11.Bg5 Na4 12.Qa3 Nxc3 13.bxc3 Nxe4 14.Bxe7 Qb6 15.Bc4 Nxc3 16.Bc5 Rfe8+ 17.Kf1 Be6 18.Bxb6 Bxc4+ 19.Kg1 Ne2+ 20.Kf1 Nxd4+ 21.Kg1 Ne2+ 22.Kf1 Nc3+ 23.Kg1 axb6 24.Qb4 Ra4 25.Qxb6 Nxd1 26.h3 Rxa2 27.Kh2 Nxf2 28.Re1 Rxe1 29.Qd8+ Bf8 30.Nxe1 Bd5 31.Nf3 Ne4 32.Qb8 b5 33.h4 h5 34.Ne5 Kg7 35.Kg1 Bc5+ 36.Kf1 Ng3+ 37.Ke1 Bb4+ 38.Kd1 Bb3+ 39.Kc1 Ne2+ 40.Kb1 Nc3+ 41.Kc1 Rc2# 0-1',
  topalov: '1.e4 d6 2.d4 Nf6 3.Nc3 g6 4.Be3 Bg7 5.Qd2 c6 6.f3 b5 7.Nge2 Nbd7 8.Bh6 Bxh6 9.Qxh6 Bb7 10.a3 e5 11.O-O-O Qe7 12.Kb1 a6 13.Nc1 O-O-O 14.Nb3 exd4 15.Rxd4 c5 16.Rd1 Nb6 17.g3 Kb8 18.Na5 Ba8 19.Bh3 d5 20.Qf4+ Ka7 21.Rhe1 d4 22.Nd5 Nbxd5 23.exd5 Qd6 24.Rxd4 cxd4 25.Re7+ Kb6 26.Qxd4+ Kxa5 27.b4+ Ka4 28.Qc3 Qxd5 29.Ra7 Bb7 30.Rxb7 Qc4 31.Qxf6 Kxa3 32.Qxa6+ Kxb4 33.c3+ Kxc3 34.Qa1+ Kd2 35.Qb2+ Kd1 36.Bf1 Rd2 37.Rd7 Rxd7 38.Bxc4 bxc4 39.Qxh8 Rd3 40.Qa8 c3 41.Qa4+ Ke1 42.f4 f5 43.Kc1 Rd2 44.Qa7 1-0',
  aptalmati: '1. f3 e5 2. g4 Qh4# 0-1',
};
/** Played by a weakened engine that errs like a beginner, see record. */
export const CLUB = ['acemi1', 'acemi2', 'acemi3', 'uzun', 'maraton'];
/** Games that do not begin at the beginning. */
export const STARTS: Record<string, string> = { maraton: '6k1/pp3ppp/2p1p3/3b4/3B4/P3P3/1P3PPP/6K1 w - - 0 24' };

export interface Recorded { pgn: string; /** "startFen-independent" job key -> lines as [cp or "#mate", depth, pv]. */ calls: Record<string, [number | string, number, string][]> }
const fileOf = (name: string) => fileURLToPath(new URL(`games/${name}.json`, import.meta.url));
export const recorded = (name: string): Recorded | null => (existsSync(fileOf(name)) ? JSON.parse(readFileSync(fileOf(name), 'utf8')) as Recorded : null);
export const save = (name: string, r: Recorded) => writeFileSync(fileOf(name), `${JSON.stringify(r).replace(/\]\],"/g, ']],\n"')}\n`);

export const pack = (lines: EngineLine[]): Recorded['calls'][string] =>
  lines.map((l, i) => [l.score.mate !== undefined ? `#${l.score.mate}` : l.score.cp, l.depth, l.pv.slice(0, i ? 8 : 16).join(' ')]);
const unpack = (rows: Recorded['calls'][string]): EngineLine[] =>
  rows.map(([s, depth, pv]) => ({ score: typeof s === 'string' ? { mate: Number(s.slice(1)) } : { cp: s }, depth, pv: pv.split(' ') }));

export const keyOf = (job: { moves: string[]; lines: number }) => `${job.lines}:${job.moves.join('')}`;
/** Answers from the recording, which has several lines at once: the deeper look if there was one. */
export const fromRecord = (r: Recorded): Analyse => async (job) => {
  const at = (lines: number) => r.calls[keyOf({ ...job, lines })];
  const hit = job.aside ? at(1) : at(3) ?? at(2);
  if (!hit) throw new Error(`not recorded: ${keyOf(job)}`);
  return job.aside ? unpack(hit) : pickLine(unpack(hit), job);
};
