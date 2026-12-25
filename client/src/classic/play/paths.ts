import { START_FEN } from '@shared/classic/types';

/** The addresses of Klasik. Everything else belongs to the arcade. */
export type Place =
  | { at: 'lobby' } | { at: 'live'; code: string } | { at: 'bot' } | { at: 'review'; id: string } | { at: 'board'; fen: string } | { at: 'report' }
  /** The teacher: null is the path, otherwise a lesson, `seviye`, `sinav` or `zayif`. */
  | { at: 'school'; what: string | null }
  /** The daily puzzle; null is today's. */
  | { at: 'daily'; day: string | null };

export function placeOf(path: string): Place | null {
  const [root, what, id, ...rest] = path.replace(/^\/|\/$/g, '').split('/');
  if (root === 'bulmaca' && id === undefined) return { at: 'daily', day: what !== undefined && /^\d{4}-\d\d-\d\d$/.test(what) ? what : null };
  if (root !== 'klasik' || rest.length) return null;
  if (what === undefined) return { at: 'lobby' };
  if (what === 'oyun' && id && /^[\w-]{1,24}$/.test(id)) return { at: 'live', code: id.toUpperCase() };
  if (what === 'analiz' && id && /^[\w-]{1,40}$/.test(id)) return { at: 'review', id };
  if (what === 'ders') return { at: 'school', what: id && /^[a-z0-9-]{1,40}$/.test(id) ? id : null };
  if (id === undefined && what === 'bot') return { at: 'bot' };
  if (id === undefined && what === 'tahta') return { at: 'board', fen: START_FEN };
  if (id === undefined && what === 'rapor') return { at: 'report' };
  return { at: 'lobby' };
}
export const paths = {
  lobby: '/klasik', bot: '/klasik/bot', board: '/klasik/tahta', report: '/klasik/rapor', school: '/klasik/ders',
  lesson: (what: string) => `/klasik/ders/${what}`,
  daily: (day?: string) => (day ? `/bulmaca/${day}` : '/bulmaca'),
  live: (code: string) => `/klasik/oyun/${code}`,
  review: (id: string, at?: number | null) => `/klasik/analiz/${id}${at ? `#${at}` : ''}`,
};
