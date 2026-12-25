import type { EloSource } from '../elo';
import type { Friend, Sender } from '../net';
import type { Puzzle } from './puzzle';

/**
 * The Elo, the teacher and the daily puzzle over HTTP, next to the archive (docs/SCHOOL.md, section 5):
 *
 * GET  /api/klasik/puan?oyuncu=p2            -> RatingCard (me when absent)
 * GET  /api/klasik/okul                      -> SchoolState
 * POST /api/klasik/okul/yerlestirme          PlacementRequest -> PlacementResponse
 * POST /api/klasik/okul/ders                 LessonRequest -> SchoolState
 * POST /api/klasik/okul/sinav                ExamRequest -> ExamResponse
 * GET  /api/klasik/bulmaca?gun=2026-12-25    -> DailyView (today when absent)
 * POST /api/klasik/bulmaca                   DailyRequest -> DailyView
 * GET  /api/klasik/bulmaca/ay?ay=2026-12     -> DailyMonth (this month when absent)
 *
 * Days and months go from FIRST_DAY to today: 404 for what is before, 403 for what is still to come.
 * Every Elo that is sent is rounded.
 */

// ---- Elo ----

export interface RatingStep {
  at: number;
  /** After this step. */
  elo: number;
  change: number;
  why: EloSource;
  /** Name of the rival, or the class of an exam. */
  rival?: string;
  /** Game id. */
  ref?: string;
}
export interface RatingCard {
  elo: number;
  /** Rated games so far, against friends and bots. */
  results: number;
  /** The highest so far, where one began included. */
  peak: number;
  /** The newest 100 at most, oldest first. */
  log: RatingStep[];
}

// ---- the teacher ----

export interface SchoolState {
  elo: number;
  results: number;
  /** 1-8, null before the level test. */
  grade: number | null;
  /** The newest level test and what it said. */
  placed: { at: number; elo: number } | null;
  /** Lesson id -> stars. */
  done: Record<string, 1 | 2 | 3>;
  /** By class. */
  exams: Record<string, { passed: boolean; tries: number }>;
  /** Finished games in the archive, by cast id. `longest`: my own moves in the longest one. */
  bots: Record<string, { won: number; drawn: number; lost: number; longest: number }>;
}

export type Start = 'none' | 'new' | 'casual' | 'club';
/** With `none` there are no answers, otherwise one for every question. */
export interface PlacementRequest extends Sender { start: Start; answers: { id: string; ok: boolean }[] }
/** `rating`: before and after; twice the same when the test is repeated. `grade`: the class I am in now. */
export interface PlacementResponse { test: number; grade: number; rating: [number, number]; state: SchoolState }

export interface LessonRequest extends Sender { id: string; stars: 1 | 2 | 3 }

/** An exam has this many puzzles, and this many right pass it. */
export const EXAM_PUZZLES = 8, EXAM_PASS = 6;
export interface ExamRequest extends Sender {
  grade: number; right: number; of: number;
  /** Random, so that a repeated request counts once: 8 to 64 letters, digits or dashes. */
  key: string;
}
export interface ExamResponse {
  passed: boolean;
  /** null when it did not count. */
  rating: [number, number] | null;
  state: SchoolState;
}

// ---- the daily puzzle ----

export interface DailyResult { solved: boolean; wrong: number; hints: number; ms: number }
export type DailyRequest = { day: string } & DailyResult & Sender;
export interface DailyView {
  day: string; today: string; puzzle: Puzzle; mine: DailyResult | null;
  /** Who solved it, first come first. */
  solvers: (Friend & { clean: boolean })[];
  streak: { now: number; best: number };
}
/** clean, solved: on the day itself. late: solved afterwards. seen: looked at the solution. Days without a result are absent. */
export interface DailyMonth { month: string; days: Record<string, 'clean' | 'solved' | 'late' | 'seen'> }
