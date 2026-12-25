import { castOf, lineKey } from '@shared';
import { speakLine } from '../../audio/voices';

/**
 * Perihan's recorded lines in the classroom. The same manners as at the board (docs/CAST.md, section 4): one line in 25 seconds,
 * and what is heard stands in her bubble as well.
 */
const QUIET_MS = 25_000;
let last = -Infinity;

/** `begin`: a lesson. `exam`: before the first question. `clean`: a set without a mistake. `best`: a lesson or an exam that went well. */
const LINES = { begin: 'hello-1', exam: 'hello-2', clean: 'good-2', best: 'good-1' } as const;

/** Says it and gives the words for the bubble; null when it is too early for another line. */
export function perihan(moment: keyof typeof LINES): string | null {
  const now = performance.now();
  const line = castOf('ogretmen').lines.find((l) => l.id === LINES[moment]);
  if (!line || now - last < QUIET_MS) return null;
  last = now;
  speakLine(lineKey('ogretmen', line));
  return line.text;
}
