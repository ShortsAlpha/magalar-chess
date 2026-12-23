import type { CastId, FaceId } from './cast';
import { MODES, UNFINISHED } from './modes';
import type { GameResult, ModeId, Seat, SeatInfo } from './types';

/** A night at the coffeehouse and the tea bets: docs/DESIGN.md section 14. Pure; both the room and the client count with it. */

/** Games of a night: at least, at most, and what a new one starts with. */
export const NIGHT = { min: 2, max: 6, start: 3 } as const;
/** How long after going out one may bet. */
export const BET_MS = 60_000;
/** An evening of three games or more has one of these, so that not all of it is taking turns. */
export const NIGHT_LIVELY: readonly ModeId[] = ['simsek', 'taht', 'gizli'];

/** A row of the table: a player id, or `bot-<castId>`. */
export type NightWho = string;
export interface NightGame {
  gameId: string; mode: ModeId; double: boolean;
  rows: { who: NightWho; place: number; points: number; won: boolean }[];
}
export interface NightPerson { name: string; playerId: string | null; cast?: CastId; face?: FaceId | null }
export interface NightBill { who: NightWho[]; teas: number }
export interface NightView {
  id: string;
  program: ModeId[];              // 2 to 6, all different
  games: NightGame[];             // finished; games.length is the index of the game being prepared or played
  people: Record<NightWho, NightPerson>;
  planned: number;                // length of the program when the first game started, 0 before; see countsDouble()
  over: boolean;
  bill: NightBill | null;         // set when over; null then too when nobody has to pay
}
/** `rank` is shared by equals: 1, 1, 3. */
export interface NightRow { who: NightWho; rank: number; points: number; wins: number; played: number }

export interface Bet { by: Seat; on: Seat; win: number; state: 'open' | 'won' | 'lost' | 'void' }
/** Who may bet now: until when (server ms) and what a right bet takes off. */
export interface BetOffer { seat: Seat; until: number; win: number }
/** The last night, for the notebook in the lobby. All names; `winners` may be regulars. `at`: server ms. */
export interface LastNight { at: number; winners: string[]; payers: string[]; teas: number; games: number }

export const whoOf = (x: { playerId: string | null; cast?: CastId }): NightWho => x.playerId ?? `bot-${x.cast}`;

// ---- points and table ----

/**
 * Whether a game of the program counts twice, by its index; without one the next or running game. It is the last one, unless
 * the program has been made shorter than it was at the first game: nobody decides afterwards what counts double.
 */
export const countsDouble = (night: Pick<NightView, 'program' | 'planned' | 'games'>, game: number = night.games.length): boolean =>
  game === night.program.length - 1 && night.program.length >= night.planned;

/** The rows of a finished game: one point for everybody left behind, one more for the winners, all of it twice when `double`. */
export function nightRows(result: Pick<GameResult, 'placements' | 'winners'>, whoAt: (seat: Seat) => NightWho, double: boolean): NightGame['rows'] {
  return [...result.placements].sort((a, b) => a.place - b.place || a.seat - b.seat).map(({ seat, place }) => {
    const won = result.winners.includes(seat);
    const behind = result.placements.filter((x) => x.place > place).length;
    return { who: whoAt(seat), place, points: (behind + (won ? 1 : 0)) * (double ? 2 : 1), won };
  });
}

/** Everybody who has played: by points, then games won, then who was ahead in the latest game both of them played. */
export function nightTable(night: Pick<NightView, 'games'>): NightRow[] {
  const rows = new Map<NightWho, Omit<NightRow, 'rank'>>();
  for (const { who, points, won } of night.games.flatMap((g) => g.rows)) {
    const row = rows.get(who) ?? { who, points: 0, wins: 0, played: 0 };
    rows.set(who, { who, points: row.points + points, wins: row.wins + (won ? 1 : 0), played: row.played + 1 });
  }
  const all = [...rows.values()];
  const ahead = (a: NightWho, b: NightWho): boolean => {
    const placeOf = (g: NightGame, who: NightWho) => g.rows.find((r) => r.who === who)?.place;
    const both = night.games.findLast((g) => placeOf(g, a) !== undefined && placeOf(g, b) !== undefined);
    return both !== undefined && placeOf(both, a)! < placeOf(both, b)!;
  };
  // With people who missed games "latest game of both" can go in a circle; those in the circle share the place.
  const reach = new Map(all.map((a) => [a.who, new Set(all.filter((b) => b.points === a.points && b.wins === a.wins && ahead(a.who, b.who)).map((b) => b.who))]));
  for (const k of all) for (const from of reach.values()) if (from.has(k.who)) for (const to of reach.get(k.who)!) from.add(to);
  const above = (row: Omit<NightRow, 'rank'>) => all.filter((x) => reach.get(x.who)!.has(row.who) && !reach.get(row.who)!.has(x.who)).length;
  const sorted = all.map((row) => ({ row, above: above(row) }))
    .sort((a, b) => b.row.points - a.row.points || b.row.wins - a.row.wins || a.above - b.above);
  const out: NightRow[] = [];
  sorted.forEach((x, i) => {
    const last = sorted[i - 1];
    const equal = last && last.row.points === x.row.points && last.row.wins === x.row.wins && last.above === x.above;
    out.push({ ...x.row, rank: equal ? out[i - 1]!.rank : i + 1 });
  });
  return out;
}

type Counted = Pick<NightView, 'games' | 'people'>;
const isPerson = (night: Counted, who: NightWho) => night.people[who]?.playerId != null;

/** The best people, also behind a regular; more than one when they share the place. */
export function bestPeople(night: Counted): NightWho[] {
  const people = nightTable(night).filter((r) => isPerson(night, r.who));
  return people.filter((r) => r.rank === people[0]!.rank).map((r) => r.who);
}

/** Who pays at the end: the last of those who were in at least half of the games, a tea for each game played. Whoever is first overall never does. */
export function nightBill(night: Counted): NightBill | null {
  const n = night.games.length;
  const people = nightTable(night).filter((r) => isPerson(night, r.who) && r.played * 2 >= n);
  if (!n || people.length < 2) return null;
  const last = people.at(-1)!.rank;
  // Partners who win together are the last people as well when only regulars are behind them.
  if (last === 1) return null;
  return { who: people.filter((r) => r.rank === last).map((r) => r.who), teas: n };
}

// ---- the program ----

/** What can be on a program with this many seats. In Çaydanlık nobody wins among the players. */
export const nightModes = (seatCount: number): ModeId[] => (Object.keys(MODES) as ModeId[])
  .filter((id) => MODES[id].tempo !== 'coop' && !UNFINISHED.includes(id) && MODES[id].minSeats <= seatCount && MODES[id].maxSeats >= seatCount);

/** Why this program cannot be, in Turkish; null when it can. `played`: the games behind us, which stay as they are. */
export function programProblem(program: readonly ModeId[], seatCount: number, played: readonly ModeId[] = []): string | null {
  if (played.some((mode, i) => program[i] !== mode)) return 'Oynanmış eller değişmez. Sıradaki elleri değiştir.';
  if (played.length && program.length <= played.length) return 'Sırada en az bir el kalsın ya da geceyi bitir.';
  if (seatCount < 2) return 'Bir gece için en az iki koltuk gerekir. Önce koltuk ekle.';
  if (program.length < NIGHT.min || program.length > NIGHT.max) return `Bir gece ${NIGHT.min} ile ${NIGHT.max} el arasında olur.`;
  if (new Set(program).size !== program.length) return 'Her el başka bir modda oynanır. Aynı modu iki kez seçme.';
  for (const mode of program.slice(played.length)) {
    const { name, tempo, minSeats } = MODES[mode];
    if (tempo === 'coop') return `${name} gecede oynanmaz, kazananı yok. Başka bir mod seç.`;
    if (UNFINISHED.includes(mode)) return 'Bu mod daha hazır değil.';
    if (minSeats > seatCount) return `${name} en az ${minSeats} kişiyle oynanır. Koltuk ekle ya da modu değiştir.`;
  }
  return null;
}

/**
 * Draws a program ("Kura çek"): all different, from three games on at least one of `NIGHT_LIVELY`. `keep` are the modes
 * it begins with: those already played, or the one somebody has picked.
 */
export function drawProgram(seatCount: number, count: number = NIGHT.start, keep: readonly ModeId[] = [], random: () => number = Math.random): ModeId[] {
  const pool = nightModes(seatCount).filter((id) => !keep.includes(id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  const drawn = pool.slice(0, Math.max(0, count - keep.length));
  if (count >= 3 && drawn.length && ![...keep, ...drawn].some((id) => NIGHT_LIVELY.includes(id))) {
    const lively = pool.find((id) => NIGHT_LIVELY.includes(id));
    if (lively) drawn[Math.floor(random() * drawn.length)] = lively;
  }
  return [...keep, ...drawn];
}

/**
 * Median minutes of a game with 2, 3, 4, 5 and 6 seats: 40 games each, halfway between a table of people only and one that is
 * half regulars. People take 10 s over a turn there, 5 s between two launches and 4 s for a secret move.
 */
const MINUTES: Record<Exclude<ModeId, 'caydanlik'>, readonly [number, number, number, number, number]> = {
  meydan: [15, 15, 18, 22, 26],   // never with two
  simsek: [4, 5, 7, 7, 11],
  cokus: [6, 11, 14, 19, 21],
  istaka: [12, 18, 18, 22, 25],
  gizli: [13, 14, 14, 15, 16],
  taht: [8, 12, 15, 15, 15],
  zar: [14, 21, 27, 29, 33],
  esir: [17, 17, 19, 23, 26],
  barut: [13, 20, 26, 29, 31],
};
/** About how long these games take together, to 5 minutes. For what is left of a night: pass the rest of its program. */
export function nightMinutes(modes: readonly ModeId[], seatCount: number): number {
  const at = Math.min(6, Math.max(2, seatCount)) - 2;
  const sum = modes.reduce((n, mode) => n + (mode === 'caydanlik' ? 0 : MINUTES[mode][at]!), 0);
  return Math.max(5, Math.round(sum / 5) * 5);
}

// ---- bets ----

/** The sides that still play, by team number. */
export const sidesLeft = (seats: readonly Pick<SeatInfo, 'alive' | 'team'>[]): number[] => [...new Set(seats.filter((x) => x.alive).map((x) => x.team))];

/** Modes in which somebody can be out and watch the others: not Taht and Çaydanlık. */
export const hasBets = (mode: ModeId): boolean => mode !== 'taht' && mode !== 'caydanlik';

/** What a right bet takes off now: one tea, or two with four sides or more to choose from. A wrong one costs one tea. */
export const betWin = (seats: readonly Pick<SeatInfo, 'alive' | 'team'>[]): number => (sidesLeft(seats).length >= 4 ? 2 : 1);
