import type { GameDetail, GameFilter, GamePage, ClassicTable, ReportResponse, ReviewResponse, SaveRequest, SaveResponse } from '@shared/classic/net';
import type { Review } from '@shared/classic/types';
import { Refused, Unreachable } from '../../net/api';
import { backend } from '../../net/backend';

async function ask<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await backend.request(`/api/klasik/${path}`, body === undefined ? { method } : {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { throw new Unreachable(); }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res.ok && data) return data;
  if (!data?.error) throw new Unreachable();
  throw new Refused(res.status, data.error);
}

export const archive = {
  list: (filter: GameFilter) => ask<GamePage>('GET', `games?${new URLSearchParams(Object.entries(filter).filter(([, v]) => v !== undefined) as [string, string][])}`),
  game: (id: string) => ask<GameDetail>('GET', `games/${id}`),
  add: (game: SaveRequest) => ask<SaveResponse>('POST', 'games', game),
  remove: (id: string) => ask<{ ok: true }>('DELETE', `games/${id}`),
  review: (id: string, review: Review) => ask<ReviewResponse>('PUT', `games/${id}/review`, review),
  report: () => ask<ReportResponse>('GET', 'report?limit=60'),
  table: () => ask<ClassicTable>('GET', 'table'),
};
export const whyNot = (e: unknown): string => (e instanceof Refused ? e.message : 'Sunucuya ulaşamadık. İnternetini kontrol edip yeniden dene.');
