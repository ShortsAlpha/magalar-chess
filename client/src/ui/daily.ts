import { signal } from '@preact/signals';
import type { DailyRequest, DailyView } from '@shared/classic/school/net';
import { backend } from '../net/backend';
import { go, path } from '../net/route';
import { me } from '../net/store';
import { keepResult, sendResults, waiting, withKept, type Sent } from './unsent';

/** What the slip in the lobbies knows of the daily puzzle. In the main chunk, so nothing of Klasik is imported here. */

/** Today's puzzle; null while unknown, or when the server does not answer. */
export const today = signal<DailyView | null>(null);
export const silent = signal(false);

const FRESH_MS = 20_000;
let asked = -Infinity;
/** Whose view it is: another player on the same page must not see it. */
let whose = '';
me.subscribe((who) => {
  if ((who?.id ?? '') === whose) return;
  whose = who?.id ?? '';
  asked = -Infinity;
  today.value = null;
  silent.value = false;
});

/** The last day finished here, so that the slip has its later size at once on the next visit. */
const doneKey = () => `gunluk-${whose}`;
export const wasDone = (): boolean => { try { return localStorage.getItem(doneKey()) === new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10); } catch { return false; } };

export function learn(view: DailyView): void {
  if (view.day !== view.today) return;
  today.value = withKept(view);
  silent.value = false;
  asked = performance.now();
  if (today.value.mine) try { localStorage.setItem(doneKey(), view.day); } catch { /* private mode */ }
}
/** Keeps a result of mine, when there is a new one, and sends all that are waiting. */
export async function deliverDaily(result?: DailyRequest): Promise<Sent> {
  const who = whose;
  if (result) {
    keepResult(result);
    if (today.value?.day === result.day) learn(today.value);
  }
  const sent = await sendResults();
  if (who === whose) for (const view of sent.views.values()) learn(view);
  return sent;
}

/** Once per visit to a lobby. Results still waiting go first. */
export async function askDaily(): Promise<void> {
  const who = whose;
  if (waiting().length) await deliverDaily();
  if (who !== whose || performance.now() - asked < FRESH_MS) return;
  asked = performance.now();
  try {
    const res = await backend.request('/api/klasik/bulmaca');
    if (!res.ok) throw new Error(String(res.status));
    const view = await res.json() as DailyView;
    if (who === whose) learn(view);
  } catch {
    if (who !== whose) return;
    asked = -Infinity;
    // What was right a minute ago may stay.
    if (!today.value) silent.value = true;
  }
}
addEventListener('online', () => { if (waiting().length) void deliverDaily(); });

/** Where the back button of the puzzle leads: to the last place that was not a puzzle. */
let cameFrom = '/klasik';
path.subscribe((now) => { if (!now.startsWith('/bulmaca')) cameFrom = now; });
export const openDaily = (day?: string): void => go(day ? `/bulmaca/${day}` : '/bulmaca');
export const leaveDaily = (): void => go(cameFrom);
