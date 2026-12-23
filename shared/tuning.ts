import type { BotPace, DrinkKind, PieceType, TileId } from './types';

/** Every number worth tweaking lives here. Times are milliseconds; rounds and turns are counts. */
export const POINTS: Record<PieceType, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 10 };

export const TURN_MS_CHOICES = [20_000, 30_000, 60_000] as const;
export const DEFAULT_TURN_MS = 30_000;
/** Turns a human may miss in a row before a bot takes over. */
export const MISSES_TO_AUTO = 2;

/** "Bot hızı": how many times as fast as calm. */
export const BOT_PACE: Record<BotPace, number> = { sakin: 1, normal: 1.7, hizli: 3 };
export const BOT_PACE_LABELS: Record<BotPace, string> = { sakin: 'Sakin', normal: 'Normal', hizli: 'Hızlı' };
export const DEFAULT_BOT_PACE: BotPace = 'sakin';
/** What a calm bot takes, from and to, in ms. A turn waits until the previous move has been shown and comes on top of that. */
export const BOT_MS = {
  turn: [2_500, 6_000], secret: [4_000, 8_000], realtime: [4_000, 8_000], check: [1_500, 3_500],
  /** Realtime: for so long after the start bots take `slow` times as long. */
  startMs: 15_000, slow: 1.7,
  /** Realtime: between the launches of any two bots. */
  apart: 700,
  /** Çaydanlık: bots begin when this much is left, or once the humans are done, with a pause between moves. */
  coopLeft: 10_000, coopPause: 1_500,
} as const;

export const REALTIME = { flightMs: 650, cooldownMs: 5_000, launchGapMs: 300, checkMs: 8_000 };

/** Çöküş. Rounds; `crackRounds`, from one fall to the next, goes by seat count. Rings up to `safeRing` never fall. */
export const COLLAPSE = { firstCrackRound: 8, firstFallRound: 14, crackRounds: [0, 0, 10, 4, 4, 4, 3], safeRing: 1 };
/**
 * The same collapse as the end game of the other modes. It begins once the game is late: only two sides are left, or less
 * than `pieces` of all men, but not before `from`; at `cap` it begins in any case. Rounds by seat count, since a round takes
 * longer with more players, and with tiles to play as well. `end…` counts from the last fall to the end on points.
 */
export const SUDDEN_DEATH = {
  turn: { from: [0, 0, 42, 39, 29, 21, 18], cap: [0, 0, 64, 60, 44, 32, 28] },
  /** `fall`: rounds from one ring to the next. With many at the table it comes late and then goes fast. */
  tile: { from: [0, 0, 32, 33, 20, 16, 14], cap: [0, 0, 48, 46, 30, 24, 21], fall: [0, 0, 2, 2, 1, 1, 1] },
  secret: { from: 58, cap: 90 },
  realtime: { from: 10 * 60_000, cap: 16 * 60_000 },
  pieces: 1 / 3,
  crackRounds: 2, endRounds: 8, crackMs: 12_000, endMs: 60_000,
  /** How long before the first crack everyone is told: a round, or this. */
  warnMs: 15_000,
};

export const HAND = { start: 1, max: 4, drawEveryTurns: 2 };
/** Esir: prisoners one can hold; more are let go. */
export const RACK = 8;
export const TILE_RANGE = { bomba: 3, isinlan: 4 };
export const FREEZE_TURNS = 2;

/** `revealMs` is added to the next planning phase so the reveal does not eat into it. */
export const SECRET = { planMs: 30_000, movesPerRound: 2, revealMs: 3_000 };

export const HILL = {
  /** The hill is everything up to `ring`; on the hexagon that would be small. kingPoints: for a mate. */
  ring: 1, hexRing: 2, pointMs: 1_000, kingPoints: 5, immuneMs: 3_000, respawnMs: 10_000, target: 240, limitMs: 15 * 60_000,
};

export const COOP = {
  /** Cells from the rim to the centre, except on hex. */
  size: 7,
  playerMs: 45_000, movesPerSeat: 2, waves: 8, potHp: 10, returned: 2,
  bossWaves: [4, 8], bossHp: 3,
  /** Horde size: (base + perWave × wave) × bySeats[seats], arriving in groups. */
  horde: { base: 3, perWave: 1, bySeats: [0, 0.55, 2, 3.1, 4.1, 5.2, 6.2] },
  groups: 2, groupEveryRounds: 2,
  /** A wave that is still standing after this many rounds no longer holds up the next one. */
  maxWaveRounds: 8,
  /** Time added to the player phase per horde event, so the animation does not eat into it. */
  hordeEventMs: 220, hordeMaxMs: 4_000,
};
/** Damage a horde piece does when it hits the teapot. */
export const POT_DAMAGE: Record<PieceType, number> = { P: 1, N: 2, B: 2, R: 3, Q: 4, K: 4 };

export const DRINKS: readonly DrinkKind[] = ['cay', 'kahve', 'oralet', 'kivi', 'muz', 'ayran', 'gazoz', 'salep', 'limonata', 'su'];

/** Bites in a whole simit. */
export const SIMIT_BITES = 6;

export const TILE_IDS: readonly TileId[] = [
  'buz', 'bomba', 'isinlan', 'kalkan', 'cift', 'takas', 'ajan', 'terfi', 'cukur', 'asir',
];
