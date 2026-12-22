import { Color } from 'three';
import type { Owner } from '@shared';
import { SHADE_COLORS, tintOf } from './colors';
import type { Tint } from './colors';

export { BRASS, DARK, FELT, IVORY, TEA, WALNUT } from './colors';

/** `body` is the lacquer, `accent` the turned rings, crowns and symbols, `ink` the glyph on top-view tokens. */
export interface Paint { body: Color; accent: Color; ink: Color; light: Color }

const paint = (t: Tint): Paint => ({ body: new Color(t.body), accent: new Color(t.accent), ink: new Color(t.ink), light: new Color(t.light) });

const SEATS: readonly Paint[] = ([0, 1, 2, 3, 4, 5] as const).map((seat) => paint(tintOf(seat)));
export const STONE = paint(tintOf(-1));
export const HORDE = paint(tintOf(-2));

export function paintOf(owner: Owner): Paint {
  if (owner === -2) return HORDE;
  if (owner === -1) return STONE;
  return SEATS[owner % SEATS.length]!;
}

export const SHADES: readonly Color[] = SHADE_COLORS.map((c) => new Color(c));
