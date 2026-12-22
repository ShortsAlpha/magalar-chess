import type { BotPace, PieceType, TileId } from './types';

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
export const COLLAPSE = { firstCrackRound: 4, firstFallRound: 9, crackRounds: [0, 0, 10, 4, 4, 4, 3], safeRing: 1 };
/**
 * The same collapse for games that drag on; `end…` counts from the last fall to the end on points.
 * A round takes longer with more players, so `turnRound` goes by seat count, and with tiles to play as well.
 */
export const SUDDEN_DEATH = {
  turnRound: [0, 0, 32, 30, 22, 16, 14], tileRound: [0, 0, 22, 20, 15, 10, 9], secretRound: 45, crackRounds: 2, endRounds: 8,
  realtimeMs: 8 * 60_000, crackMs: 12_000, endMs: 60_000,
};

export const HAND = { start: 1, max: 4, drawEveryTurns: 2 };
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

export const TILE_IDS: readonly TileId[] = [
  'buz', 'bomba', 'isinlan', 'kalkan', 'cift', 'takas', 'ajan', 'terfi', 'cukur', 'asir',
];
