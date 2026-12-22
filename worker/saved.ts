import { boardOf, DEFAULT_BOT_PACE, DEFAULT_TURN_MS, TURN_MS_CHOICES, type GameState, type RoomConfig } from '@shared';

/** A running game in storage. The cells follow from the shape of the board, so they are left out. */
export interface SavedGame { version: number; at: number; state: GameState }

/**
 * Raise it when the shape of GameState changes, and teach `reviveGame` the step from the version before if a
 * game that runs during the update should go on. A game it cannot read is given up on.
 */
export const STATE_VERSION = 4;

export const saveGame = (state: GameState, at: number): SavedGame =>
  ({ version: STATE_VERSION, at, state: { ...state, board: { ...state.board, cells: [] } } });

/** The game to go on with, or null when there is none. The board stays the one the game was started on. */
export function reviveGame(saved: SavedGame | undefined): GameState | null {
  if (!saved || saved.version < 3 || saved.version > STATE_VERSION) return null;
  const state = { ...saved.state, board: boardOf(saved.state.board) };
  // Version 3 kept no recent moves.
  if (saved.version === 3) state.recent = [];
  return state;
}

/** Settings from before an update: fills in what is new and replaces choices that are gone. */
export function reviveConfig(config: Omit<RoomConfig, 'botPace'> & { botPace?: RoomConfig['botPace'] }): RoomConfig {
  const turnMs = TURN_MS_CHOICES.find((x) => x === config.turnMs) ?? DEFAULT_TURN_MS;
  return { ...config, turnMs, botPace: config.botPace ?? DEFAULT_BOT_PACE };
}
