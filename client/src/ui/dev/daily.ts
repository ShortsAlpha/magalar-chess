import { dailyPuzzle, dayOf, FIRST_DAY } from '@shared/classic/school/daily';
import type { DailyMonth, DailyRequest, DailyView } from '@shared/classic/school/net';
import type { Friend } from '@shared/classic/net';

/** Development only: the daily puzzle without a server. `&bugun=2027-01-20` (another day than the real one),
 * `&dolu=2026-10` (nothing left open since that month), `&cozdum` (I have it already), `&baktim` (I looked at it). */
const q = new URLSearchParams(location.search);
const today = q.get('bugun') ?? dayOf(Date.now());
type Marks = DailyMonth['days'];
let marks: Marks | null = null;
const results: Record<string, DailyRequest> = {};

/** The last weeks, some of them well spent. */
function history(): Marks {
  if (marks) return marks;
  marks = {};
  const kinds = ['clean', 'solved', 'clean', 'late', 'clean', 'seen', null, 'solved'] as const;
  const full = q.get('dolu') ? Date.parse(`${q.get('dolu')}-01`) : Infinity;
  for (let t = Math.max(Date.parse(FIRST_DAY), Math.min(Date.parse(today) - 40 * 864e5, full)), i = 0; t < Date.parse(today); t += 864e5, i++) { const kind = t >= full ? 'late' : kinds[i % kinds.length]; if (kind) marks[new Date(t).toISOString().slice(0, 10)] = kind; }
  if (q.has('cozdum')) results[today] = { day: today, solved: true, wrong: 0, hints: 0, ms: 41_000 };
  if (q.has('baktim')) results[today] = { day: today, solved: false, wrong: 2, hints: 1, ms: 90_000 };
  return marks;
}

export function answerDaily(path: string, body: string | undefined, friends: Friend[]): { status: number; body: unknown } | null {
  if (!path.startsWith('/api/klasik/bulmaca')) return null;
  const days = history(), url = new URL(path, location.origin);
  if (url.pathname.endsWith('/ay')) {
    const month = url.searchParams.get('ay') ?? today.slice(0, 7);
    const mine = Object.values(results).map((r) => [r.day, !r.solved ? 'seen' : r.day !== today ? 'late' : r.wrong || r.hints ? 'solved' : 'clean'] as const);
    return { status: 200, body: { month, days: Object.fromEntries([...Object.entries(days), ...mine].filter(([d]) => d.startsWith(month))) } satisfies DailyMonth };
  }
  const sent = body ? JSON.parse(body) as DailyRequest : null;
  if (sent) results[sent.day] ??= sent;
  const day = sent?.day ?? url.searchParams.get('gun') ?? today;
  const puzzle = day > today ? null : dailyPuzzle(day);
  if (!puzzle) return { status: 403, body: { error: 'O günün bulmacası daha açılmadı.' } };
  const mine = results[day] ?? null;
  const [me, ...others] = friends;
  const view: DailyView = {
    day, today, puzzle, mine, streak: { now: results[today]?.solved ? 4 : 3, best: 9 },
    solvers: [...(q.has('kimse') ? [] : others.slice(0, 2)), ...(mine?.solved ? [me!] : [])].map((f) => ({ ...f, clean: true })),
  };
  return { status: 200, body: view };
}
