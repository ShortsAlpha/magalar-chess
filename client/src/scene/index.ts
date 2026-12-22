import { Table } from './table';
import type { TableScene } from './types';

export type { Beat, Insets, SceneStats, Selection, TableScene } from './types';

/** Throws an Error with a Turkish message for the player when the browser cannot do WebGL. */
export function createScene(): TableScene {
  return new Table();
}
