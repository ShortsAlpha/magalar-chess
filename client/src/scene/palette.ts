import { Color } from 'three';
import type { Owner } from '@shared';

export const FELT = '#0E4B3A';
export const DARK = '#07281F';
export const IVORY = '#F3E9D2';
export const WALNUT = '#5B3420';
export const TEA = '#B3401C';
export const BRASS = '#D9A441';

/** `body` is the lacquer, `accent` the turned rings, crowns and symbols, `ink` the glyph on top-view tokens. */
export interface Paint { body: Color; accent: Color; ink: Color; light: Color }

const paint = (body: string, accent: string, ink: string, light: string): Paint => ({
  body: new Color(body), accent: new Color(accent), ink: new Color(ink), light: new Color(light),
});

const SEATS: readonly Paint[] = [
  paint('#D62839', '#F7DFB0', '#FFF3DC', '#FF5A62'),
  paint('#2563EB', '#F3E9D2', '#F6F1E4', '#5C93FF'),
  paint('#F5B700', '#3B2010', '#2E1A0C', '#FFCB3A'),
  paint('#23262D', '#E3B352', '#F0CD85', '#D8DEEA'),
  paint('#F472B6', '#FFF6EC', '#4A0F2E', '#FF9BD0'),
  paint('#14B8A6', '#FBE9C2', '#04302B', '#4FE8D6'),
];
export const STONE = paint('#8E8C86', '#A5A29A', '#3D3C39', '#BDBBB4');
export const HORDE = paint('#1D1412', '#FF6A1F', '#FF9A45', '#FF6A1F');

export function paintOf(owner: Owner): Paint {
  if (owner === -2) return HORDE;
  if (owner === -1) return STONE;
  return SEATS[owner % SEATS.length]!;
}

/** Cell shades: ivory, honey oak, walnut. Cross boards use the first and the last. */
export const SHADES: readonly Color[] = [new Color('#EADFC8'), new Color('#6E4128'), new Color('#A67C54')];
