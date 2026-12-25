/**
 * The build switch for Klasik: `VITE_KLASIK=kapali` leaves its door out, and the site is the arcade alone.
 * Written out where code is fetched, too, so that the build drops it.
 */
export const KLASIK = import.meta.env.VITE_KLASIK !== 'kapali';

export type Where = 'table' | 'arcade' | 'klasik' | 'doors';

/** Which part of the site an address belongs to. */
export function whereIs(path: string, klasik = KLASIK): Where {
  if (/^\/masa\/[\w-]{1,24}\/?$/.test(path)) return 'table';
  if (!klasik || /^\/arcade\/?$/.test(path)) return 'arcade';
  return /^\/(klasik|bulmaca)(\/|$)/.test(path) ? 'klasik' : 'doors';
}
