import { boardOf, castOf, DEFAULT_BOT_PACE, DEFAULT_TURN_MS, outerRing, TURN_MS_CHOICES, type CastId, type GameState, type RoomConfig } from '@shared';

/** A running game in storage. The cells follow from the shape of the board, so they are left out. */
export interface SavedGame { version: number; at: number; state: GameState }

/**
 * Raise it when the shape of GameState changes, and teach `reviveGame` the step from the version before if a
 * game that runs during the update should go on. A game it cannot read is given up on.
 */
export const STATE_VERSION = 7;

/** Who the bots were while they still went by their chair. */
export const FORMER: readonly CastId[] = ['cirak', 'kalfa', 'usta', 'ocakci', 'garson', 'dayi'];

export const saveGame = (state: GameState, at: number): SavedGame =>
  ({ version: STATE_VERSION, at, state: { ...state, board: { ...state.board, cells: [] } } });

/** The game to go on with, or null when there is none. The board stays the one the game was started on. */
export function reviveGame(saved: SavedGame | undefined): GameState | null {
  if (!saved || saved.version < 3 || saved.version > STATE_VERSION) return null;
  const state = { ...saved.state, board: boardOf(saved.state.board) };
  // Version 3 kept no recent moves.
  if (saved.version === 3) state.recent = [];
  if (saved.version < 5) {
    const { hidden, config } = state;
    // Holes alone say nothing: in Istaka people dig their own.
    const began = hidden.outerRing < outerRing(state.board) || state.cracked.length > 0 || hidden.finalAt !== null;
    hidden.warned = began;
    // The end game comes by the new rules, Çöküş keeps its round.
    if (config.mode === 'taht' || config.mode === 'caydanlik') state.rim = null;
    else if (began) state.rim = { state: 'breaking', at: null };
    else state.rim = config.mode === 'cokus' ? { state: 'set', at: hidden.crackAt } : { state: 'late', at: null };
    if (!began) hidden.crackAt = null;
    // Nobody noted who had come back from being taken, so nobody castles in a running Taht.
    if (config.mode === 'taht') for (const p of state.pieces) if (p.type !== 'P') p.moved = true;
  }
  if (saved.version < 6) {
    state.seats = state.seats.map((x) => (x.bot ? { ...x, cast: FORMER[x.seat]!, name: castOf(FORMER[x.seat]!).short } : x));
  }
  if (saved.version < 7) Object.assign(state, { dice: null, racks: [] });
  return state;
}

/** Settings from before an update: fills in what is new and replaces choices that are gone. */
export function reviveConfig(config: Omit<RoomConfig, 'botPace'> & { botPace?: RoomConfig['botPace'] }): RoomConfig {
  const turnMs = TURN_MS_CHOICES.find((x) => x === config.turnMs) ?? DEFAULT_TURN_MS;
  return { ...config, turnMs, botPace: config.botPace ?? DEFAULT_BOT_PACE };
}
