import type { Sender } from '@shared/classic/net';
import type {
  DailyMonth, DailyRequest, DailyView, ExamRequest, ExamResponse, LessonRequest, PlacementRequest, PlacementResponse, RatingCard, SchoolState,
} from '@shared/classic/school/net';
import { Refused, Unreachable } from '../../net/api';
import { backend } from '../../net/backend';
import { me } from '../../net/store';

/** What is sent says whose it is: mine, unless the caller knows better, as for results kept on this device. */
async function ask<T>(path: string, body?: Sender): Promise<T> {
  let res: Response;
  try {
    res = await backend.request(`/api/klasik/${path}`, body === undefined ? { method: 'GET' } : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, by: body.by ?? me.peek()?.id }),
    });
  } catch { throw new Unreachable(); }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res.ok && data) return data;
  if (!data?.error) throw new Unreachable();
  throw new Refused(res.status, data.error);
}
const query = (name: string, value: string | undefined): string => (value === undefined ? '' : `?${name}=${encodeURIComponent(value)}`);

/** The Elo, the teacher and the daily puzzle. Failures are put into words by `whyNot` in play/archive.ts. */
export const school = {
  /** Mine without a player. */
  rating: (player?: string) => ask<RatingCard>(`puan${query('oyuncu', player)}`),
  state: () => ask<SchoolState>('okul'),
  place: (test: PlacementRequest) => ask<PlacementResponse>('okul/yerlestirme', test),
  lesson: (lesson: LessonRequest) => ask<SchoolState>('okul/ders', lesson),
  exam: (exam: ExamRequest) => ask<ExamResponse>('okul/sinav', exam),
  /** Today's without a day. */
  daily: (day?: string) => ask<DailyView>(`bulmaca${query('gun', day)}`),
  solve: (result: DailyRequest) => ask<DailyView>('bulmaca', result),
  month: (month?: string) => ask<DailyMonth>(`bulmaca/ay${query('ay', month)}`),
};
