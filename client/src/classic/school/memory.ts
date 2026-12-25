import type { Start } from '@shared/classic/school/net';
import type { Puzzle, Theme } from '@shared/classic/school/puzzle';
import { me } from '../../net/store';
import type { Stars } from './path';

/** What this device remembers of the lessons: where I stopped, what I have seen, what the server has not heard yet. */

export interface LessonMark {
  /** The step on the screen; equal to `of` when the lesson is over. */
  at: number;
  /** Steps finished. Wrong moves count only in the first one that is not. */
  finished: number;
  slips: number;
  /** Number of steps, so that a lesson that has changed begins anew. */
  of: number;
  set?: SetMark | undefined;
}
/** A row of puzzles in the middle of a lesson. */
export interface SetMark { step: number; at: number; puzzles: Puzzle[] }
export interface ExamMark { grade: number; key: string; puzzles: Puzzle[]; right: boolean[] }
export interface TestMark { start: Start; answers: { id: string; ok: boolean; themes: Theme[] }[]; /** The question on the screen. */ now: Puzzle | null }

interface Kept {
  ders: Record<string, LessonMark>;
  sinav: ExamMark;
  test: TestMark;
  /** Lessons finished without a connection. */
  bekleyen: { id: string; stars: Stars }[];
  gorulen: string[];
}
const keyOf = (what: keyof Kept) => `okul-${what}-${me.peek()?.id ?? ''}`;
/** Private mode: remembered as long as the page is open. */
const open = new Map<string, string>();

export function recall<K extends keyof Kept>(what: K): Kept[K] | null {
  const key = keyOf(what);
  try { return JSON.parse(localStorage.getItem(key) ?? open.get(key) ?? 'null') as Kept[K] | null; } catch { return null; }
}
export function keep<K extends keyof Kept>(what: K, value: Kept[K] | null): void {
  const key = keyOf(what);
  open.delete(key);
  if (value !== null) open.set(key, JSON.stringify(value));
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, open.get(key)!); } catch { /* private mode */ }
}

export const lessonMark = (id: string, of: number): LessonMark | null => {
  const m = recall('ders')?.[id];
  return m && m.of === of && m.at >= 0 && m.at < of ? m : null;
};
export function keepLesson(id: string, mark: LessonMark | null): void {
  const { [id]: _, ...rest } = recall('ders') ?? {};
  keep('ders', mark ? { ...rest, [id]: mark } : rest);
}

const MOST = 600;
/** Puzzles of lessons and exams I have had, the newest last. */
export const seenPuzzles = (): ReadonlySet<string> => new Set(recall('gorulen') ?? []);
export function sawPuzzles(ids: readonly string[]): void {
  keep('gorulen', [...(recall('gorulen') ?? []).filter((x) => !ids.includes(x)), ...ids].slice(-MOST));
}
