import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { explain, sceneOf, type Coach, type Scene } from '@shared/classic/coach';
import { makeReview, pickLine } from '@shared/classic/review';
import type { Color, EngineLine } from '@shared/classic/types';

/** Single moves with the engine's lines before and after them, collected where an earlier coach told something untrue. */
interface Case { name: string; fen: string; prior?: [string, string]; uci: string; before: EngineLine[]; after: EngineLine[] }
export const CASES = JSON.parse(readFileSync(fileURLToPath(new URL('positions.json', import.meta.url)), 'utf8')) as Case[];

export async function coachOn(name: string): Promise<{ scene: Scene; ply: number; side: Color; coach: Coach }> {
  const c = CASES.find((x) => x.name === name)!;
  const lines: EngineLine[][] = [...(c.prior ? [[{ score: c.before[0]!.score, depth: 1, pv: [c.prior[1]] }]] : []), c.before, c.after];
  const review = await makeReview({
    startFen: c.prior?.[0] ?? c.fen, moves: [...(c.prior ? [c.prior[1]] : []), c.uci], engine: 'recorded',
    analyse: (job) => Promise.resolve(job.aside ? [] : pickLine(lines[job.moves.length] ?? [], job)),
  });
  const ply = c.prior ? 1 : 0, scene = sceneOf(review), side: Color = c.fen.split(' ')[1] === 'b' ? 'b' : 'w';
  return { scene, ply, side, coach: explain(scene, ply, side) };
}
