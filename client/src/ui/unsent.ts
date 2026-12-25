import type { DailyRequest, DailyView } from '@shared/classic/school/net';
import { backend } from '../net/backend';
import { me } from '../net/store';

/** Results of daily puzzles stay on the device until the server has them, for each player apart. */

const keyOf = (who: string) => `gunluk-bekleyen-${who}`;
/** Private mode: remembered as long as the page is open. */
const open = new Map<string, string>();
const mine = () => me.peek()?.id ?? '';

export function waiting(who = mine()): DailyRequest[] {
  if (!who) return [];
  const key = keyOf(who);
  try {
    let text = open.get(key) ?? null;
    try { text = localStorage.getItem(key) ?? text; } catch { /* private mode */ }
    const list = JSON.parse(text ?? '[]') as unknown;
    return Array.isArray(list) ? list as DailyRequest[] : [];
  } catch { return []; }
}
function store(who: string, list: DailyRequest[]): void {
  const key = keyOf(who);
  open.delete(key);
  try {
    if (list.length) localStorage.setItem(key, JSON.stringify(list)); else localStorage.removeItem(key);
  } catch { if (list.length) open.set(key, JSON.stringify(list)); }
}

/** The first result of a day stays, as on the server. */
export function keepResult(result: DailyRequest): void {
  const who = mine(), list = waiting(who);
  if (who && !list.some((r) => r.day === result.day)) store(who, [...list, result]);
}
/** The server's view, with my own result where only this device knows it. */
export function withKept(view: DailyView): DailyView {
  const kept = view.mine ? undefined : waiting().find((r) => r.day === view.day);
  return kept ? { ...view, mine: { solved: kept.solved, wrong: kept.wrong, hints: kept.hints, ms: kept.ms } } : view;
}

export interface Sent { /** What the server answered, by day. */ views: Map<string, DailyView>; /** Something has to wait. */ left: boolean }
let running: { who: string; job: Promise<Sent> } | null = null;

/** Sends what is waiting for whoever is logged in. Never rejects. */
export function sendResults(): Promise<Sent> {
  const who = mine();
  if (running?.who === who) return running.job;
  const now = { who, job: send(who) };
  running = now;
  void now.job.then(() => { if (running === now) running = null; });
  return now.job;
}
async function send(who: string): Promise<Sent> {
  const views = new Map<string, DailyView>();
  for (let next = waiting(who)[0]; next; next = waiting(who)[0]) {
    const { day } = next;
    if (mine() !== who) return { views, left: true };
    try {
      const res = await backend.request('/api/klasik/bulmaca', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...next, by: who }),
      });
      const data = await res.json().catch(() => null) as (DailyView & { error?: string }) | null;
      if (res.ok && data) views.set(day, data);
      // One it will never take must not block the others. 401: somebody else is logged in by now, so it waits for its owner.
      else if (!data?.error || [401, 408, 429].includes(res.status) || res.status >= 500) return { views, left: true };
    } catch { return { views, left: true }; }
    store(who, waiting(who).filter((r) => r.day !== day));
  }
  return { views, left: false };
}
