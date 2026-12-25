import type { CastId } from '@shared';
import type { SchoolState } from '@shared/classic/school/net';
import type { Grade, PlanNode } from '@shared/classic/school/plan';

/** What stands where on the way through the classes. No browser here, see path.test.ts. */

export type Stars = 1 | 2 | 3;
/** next: the one obvious step. open: may be done now. closed: something before it is missing. */
export type StopState = 'done' | 'next' | 'open' | 'closed';
export interface Stop {
  key: string; grade: number;
  node: PlanNode | { t: 'exam' };
  state: StopState;
  /** Of a finished lesson. */
  stars: Stars | 0;
  /** A game lost often enough to go on without it; it stays open. */
  later: boolean;
  /** An exam I never took, because the level test put me above it. */
  skipped: boolean;
}

/** The best one in the house: against him nobody has to win. */
const UNBEATABLE: CastId = 'kahveci';
export const LONG_ENOUGH = 40, LOSSES = 2;

type Bots = SchoolState['bots'];
export function gameDone(bot: CastId, bots: Bots): boolean {
  const b = bots[bot];
  return !!b && (b.won > 0 || (bot === UNBEATABLE && (b.drawn > 0 || b.longest >= LONG_ENOUGH)));
}
export const gameLater = (bot: CastId, bots: Bots): boolean => !gameDone(bot, bots) && (bots[bot]?.lost ?? 0) >= LOSSES;

export const keyOf = (grade: number, node: PlanNode | { t: 'exam' }): string => (node.t === 'lesson' ? node.id : node.t === 'game' ? `mac-${grade}-${node.bot}` : `sinav-${grade}`);

const passed = (school: SchoolState, grade: number): boolean => !!school.exams[grade]?.passed;
const finished = (node: PlanNode, school: SchoolState): boolean => (node.t === 'lesson' ? !!school.done[node.id] : gameDone(node.bot, school.bots));

/** The stops of one class as this player finds them; `next` from `nextStop`. */
export function stopsOf(grade: Grade, school: SchoolState, next: Next | null): Stop[] {
  const mine = school.grade;
  let free = mine !== null && grade.n <= mine;
  const out = grade.nodes.map((node): Stop => {
    const key = keyOf(grade.n, node);
    const done = finished(node, school), later = node.t === 'game' && gameLater(node.bot, school.bots);
    const state = done ? 'done' : next?.key === key ? 'next' : free ? 'open' : 'closed';
    // Inside the present class one after the other.
    if (grade.n === mine && !done && !later) free = false;
    return { key, grade: grade.n, node, state, stars: node.t === 'lesson' ? school.done[node.id] ?? 0 : 0, later, skipped: false };
  });
  const key = keyOf(grade.n, { t: 'exam' });
  const state: StopState = mine === null || grade.n > mine ? 'closed' : grade.n < mine || passed(school, grade.n) ? 'done' : next?.key === key ? 'next' : 'open';
  return [...out, { key, grade: grade.n, node: { t: 'exam' }, state, stars: 0, later: false, skipped: state === 'done' && !passed(school, grade.n) }];
}

export interface Next { key: string; grade: number; node: PlanNode | { t: 'exam' }; /** Everything new is done; this is something left behind. */ left: boolean }

/**
 * The one big button: the first thing missing in the present class, then its exam. Whoever has passed the last exam gets what was
 * left out on the way, class by class. null: nothing is left, or the level test has not been taken.
 */
export function nextStop(grades: readonly Grade[], school: SchoolState): Next | null {
  const present = grades.find((g) => g.n === school.grade);
  if (present) {
    const node = present.nodes.find((n) => !finished(n, school) && !(n.t === 'game' && gameLater(n.bot, school.bots)));
    if (node) return { key: keyOf(present.n, node), grade: present.n, node, left: false };
    if (!passed(school, present.n)) return { key: keyOf(present.n, { t: 'exam' }), grade: present.n, node: { t: 'exam' }, left: false };
  }
  if (school.grade === null) return null;
  for (const g of grades) for (const node of g.nodes) if (g.n <= school.grade && !finished(node, school)) return { key: keyOf(g.n, node), grade: g.n, node, left: true };
  return null;
}

/** 3 without a wrong move or hint, 2 with at most two, otherwise 1. */
export const starsFor = (slips: number): Stars => (slips <= 0 ? 3 : slips <= 2 ? 2 : 1);

/** Lessons finished here that the server has not heard of yet count already. */
export function withUnsent(school: SchoolState, unsent: readonly { id: string; stars: Stars }[]): SchoolState {
  if (!unsent.length) return school;
  const done = { ...school.done };
  for (const { id, stars } of unsent) done[id] = Math.max(done[id] ?? 0, stars) as Stars;
  return { ...school, done };
}
