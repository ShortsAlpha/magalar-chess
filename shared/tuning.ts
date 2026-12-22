import type { PieceType, TileId } from './types';

/** Every number worth tweaking lives here. Times are milliseconds; rounds and turns are counts. */
export const POINTS: Record<PieceType, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 10 };

export const TURN_MS_CHOICES = [10_000, 20_000, 40_000] as const;
export const DEFAULT_TURN_MS = 20_000;
/** Turns a human may miss in a row before a bot takes over. */
export const MISSES_TO_AUTO = 2;

export const REALTIME = { flightMs: 650, cooldownMs: 6_000, launchGapMs: 300, checkMs: 6_000 };

/** Çöküş. Rounds; rings up to `safeRing` never fall. */
export const COLLAPSE = { firstCrackRound: 4, firstFallRound: 9, crackRounds: 4, safeRing: 1 };
/**
 * The same collapse for games that drag on; `end…` counts from the last fall to the end on points.
 * A round takes longer with more players, so `turnRound` goes by seat count.
 */
export const SUDDEN_DEATH = {
  turnRound: [0, 0, 28, 24, 18, 14, 14], secretRound: 25, crackRounds: 2, endRounds: 8,
  realtimeMs: 5 * 60_000, crackMs: 12_000, endMs: 60_000,
};

export const HAND = { start: 1, max: 4, drawEveryTurns: 2 };
export const TILE_RANGE = { bomba: 3, isinlan: 4 };
export const FREEZE_TURNS = 2;

/** `revealMs` is added to the next planning phase so the reveal does not eat into it. */
export const SECRET = { planMs: 15_000, movesPerRound: 2, revealMs: 3_000 };

export const HILL = {
  /** kingPoints: for a mate. */
  ring: 1, pointMs: 1_000, kingPoints: 5, immuneMs: 3_000, respawnMs: 10_000, target: 150, limitMs: 10 * 60_000,
};

export const COOP = {
  /** Cells from the rim to the centre, except on hex. */
  size: 6,
  playerMs: 12_000, movesPerSeat: 2, waves: 8, potHp: 10, returned: 2,
  bossWaves: [4, 8], bossHp: 3,
  /** Horde size: (base + perWave × wave) × bySeats[seats], arriving in groups. */
  horde: { base: 3, perWave: 1, bySeats: [0, 0.6, 2, 3.5, 4.8, 5.6, 6.8] },
  groups: 3, groupEveryRounds: 2,
  /** A wave that is still standing after this many rounds no longer holds up the next one. */
  maxWaveRounds: 10,
  /** Time added to the player phase per horde event, so the animation does not eat into it. */
  hordeEventMs: 220, hordeMaxMs: 4_000,
};
/** Damage a horde piece does when it hits the teapot. */
export const POT_DAMAGE: Record<PieceType, number> = { P: 1, N: 2, B: 2, R: 3, Q: 4, K: 4 };

export const TILE_IDS: readonly TileId[] = [
  'buz', 'bomba', 'isinlan', 'kalkan', 'cift', 'takas', 'ajan', 'terfi', 'cukur', 'asir',
];
