import type { TableScene } from '../types';
import { LightTable } from './table';

/** The same table in two dimensions, for browsers without a graphics card. Knows nothing of three.js. */
export function createLightScene(): TableScene {
  return new LightTable();
}
