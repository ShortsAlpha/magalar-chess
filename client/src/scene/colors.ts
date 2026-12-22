import type { Owner } from '@shared';

/** Colours as they are written; `palette.ts` turns them into three.js colours, the light table uses them as they are. */
export const FELT = '#0E4B3A';
export const DARK = '#07281F';
export const IVORY = '#F3E9D2';
export const WALNUT = '#5B3420';
export const TEA = '#B3401C';
export const BRASS = '#D9A441';

/** `body` is the lacquer, `accent` the turned rings, crowns and symbols, `ink` the glyph on top-view tokens. */
export interface Tint { body: string; accent: string; ink: string; light: string }

const SEATS: readonly Tint[] = [
  { body: '#D62839', accent: '#F7DFB0', ink: '#FFF3DC', light: '#FF5A62' },
  { body: '#2563EB', accent: '#F3E9D2', ink: '#F6F1E4', light: '#5C93FF' },
  { body: '#F5B700', accent: '#3B2010', ink: '#2E1A0C', light: '#FFCB3A' },
  { body: '#23262D', accent: '#E3B352', ink: '#F0CD85', light: '#D8DEEA' },
  { body: '#F472B6', accent: '#FFF6EC', ink: '#4A0F2E', light: '#FF9BD0' },
  { body: '#14B8A6', accent: '#FBE9C2', ink: '#04302B', light: '#4FE8D6' },
];
const STONE: Tint = { body: '#8E8C86', accent: '#A5A29A', ink: '#3D3C39', light: '#BDBBB4' };
const HORDE: Tint = { body: '#1D1412', accent: '#FF6A1F', ink: '#FF9A45', light: '#FF6A1F' };

export function tintOf(owner: Owner): Tint {
  if (owner === -2) return HORDE;
  if (owner === -1) return STONE;
  return SEATS[owner % SEATS.length]!;
}

/** Cell shades: ivory, walnut, honey oak. Boards of two shades use the first two. */
export const SHADE_COLORS = ['#EADFC8', '#6E4128', '#A67C54'] as const;
