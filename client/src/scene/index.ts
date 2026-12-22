import { Table } from './table';
import type { SceneOptions, TableScene } from './types';

export type { Beat, Insets, SceneStats, Selection, TableScene } from './types';

/** Throws an Error with a Turkish message for the player when the browser cannot do WebGL. */
export function createScene(options: SceneOptions = {}): TableScene {
  return new Table(options);
}
