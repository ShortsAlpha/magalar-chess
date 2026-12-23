import type { GameResult, SeatInfo } from '@shared';
import type { Fate } from '../fal';

/** The line under the winner: what decided a game against each other. */
export function decidedBy(result: GameResult, seats: SeatInfo[], teams: boolean): string {
  if (result.reason === 'points') return 'Oyun puanla bitti.';
  // The last ones fell together.
  if (!seats.some((s) => s.alive)) return 'Ayakta kimse kalmadı, puanlar belirledi.';
  return teams ? 'Ayakta kalan son takım.' : 'Ayakta kalan son şah.';
}

/** Only from what every client knows, so that all of them read the same fortune. */
export function fateOf(result: GameResult, seats: SeatInfo[], seat: number): Fate {
  if (result.coop) return result.coop.won ? 'saved' : 'broken';
  if (result.winners.includes(seat)) return 'won';
  const out = seats.flatMap((s) => (s.eliminatedAt === null ? [] : [s.eliminatedAt]));
  if (seats.length > 2 && out.length && seats[seat]!.eliminatedAt === Math.min(...out)) return 'early';
  const worst = Math.max(...result.placements.map((p) => p.place));
  return result.placements.find((p) => p.seat === seat)?.place === worst ? 'last' : 'long';
}
