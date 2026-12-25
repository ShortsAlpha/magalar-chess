import { signal } from '@preact/signals';
import type { SchoolState } from '@shared/classic/school/net';
import { Refused } from '../../net/api';
import { me } from '../../net/store';
import { deliver } from '../play/botgame';
import { school as server } from './api';
import { keep, recall } from './memory';
import { withUnsent, type Stars } from './path';

/** The school as the server knows it. Shown at once on the next visit, while a fresh one is on its way. */

const known = signal<{ who: string; school: SchoolState } | null>(null);
const mine = () => me.peek()?.id ?? '';
export const schoolNow = (): SchoolState | null => {
  const k = known.value;
  return k && k.who === mine() ? withUnsent(k.school, recall('bekleyen') ?? []) : null;
};
/** `who`: whose answer it is; somebody else may have logged in while it was on its way. */
export function learned(school: SchoolState, who = mine()): void { if (who === mine()) known.value = { who, school }; }

/** A finished game counts on the path, so it goes to the archive first. */
export async function refreshSchool(): Promise<void> {
  const who = mine();
  await deliver();
  await sendStars().catch(() => undefined);
  learned(await server.state(), who);
}

/** Kept until the server has it. Rejects when that has to wait. */
export async function finishLesson(id: string, stars: Stars): Promise<void> {
  keep('bekleyen', [...(recall('bekleyen') ?? []).filter((x) => x.id !== id || x.stars > stars), { id, stars }]);
  await sendStars();
}
async function sendStars(): Promise<void> {
  const who = mine();
  for (let next = recall('bekleyen')?.[0]; next; next = recall('bekleyen')?.[0]) {
    try { learned(await server.lesson(next), who); } catch (e) {
      // One it will never take must not block the others.
      if (!(e instanceof Refused) || e.status === 401 || e.status === 429 || e.status >= 500) throw e;
    }
    if (who !== mine()) return;
    const sent = next;
    keep('bekleyen', (recall('bekleyen') ?? []).filter((x) => x.id !== sent.id || x.stars !== sent.stars));
  }
}
