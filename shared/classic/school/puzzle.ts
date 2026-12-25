import type { Uci } from '../types';

/** Puzzles as they are stored, spoken of and measured. Made by scripts/puzzles.mjs from the Lichess database (CC0). */

export type Theme =
  | 'mateIn1' | 'mateIn2' | 'mateIn3' | 'hangingPiece' | 'fork' | 'pin' | 'skewer' | 'discoveredAttack' | 'doubleCheck' | 'backRankMate' | 'smotheredMate'
  | 'capturingDefender' | 'deflection' | 'attraction' | 'intermezzo' | 'interference' | 'clearance' | 'sacrifice' | 'trappedPiece' | 'quietMove' | 'defensiveMove'
  | 'zugzwang' | 'promotion' | 'kingsideAttack' | 'exposedKing' | 'pawnEndgame' | 'rookEndgame' | 'queenEndgame' | 'bishopEndgame' | 'knightEndgame';

/** `fen` is the position before the opponent's last move, `moves[0]` is that move; the solution starts at `moves[1]`. */
export interface Puzzle {
  id: string; fen: string; moves: Uci[];
  /** Lichess's. */
  rating: number;
  /** What it is about comes first, then the rest, the more telling before the less. */
  themes: Theme[];
}

/** In running text, so in small letters. */
export const THEME_NAMES: Record<Theme, string> = {
  mateIn1: 'tek hamlede mat', mateIn2: 'iki hamlede mat', mateIn3: 'üç hamlede mat', hangingPiece: 'bedava taş', fork: 'çatal', pin: 'açmaz', skewer: 'şiş',
  discoveredAttack: 'açarak saldırı', doubleCheck: 'çifte şah', backRankMate: 'arka sıra matı', smotheredMate: 'boğmaca matı',
  capturingDefender: 'koruyanı kaldırma', deflection: 'saptırma', attraction: 'çekme', intermezzo: 'ara hamle', interference: 'hat kapama', clearance: 'yol açma',
  sacrifice: 'feda', trappedPiece: 'taşı kapana sokma', quietMove: 'sessiz hamle', defensiveMove: 'savunma', zugzwang: 'zugzwang', promotion: 'piyon terfisi',
  kingsideAttack: 'şah kanadına hücum', exposedKing: 'açıkta kalan şah', pawnEndgame: 'piyon oyunsonu', rookEndgame: 'kale oyunsonu', queenEndgame: 'vezir oyunsonu',
  bishopEndgame: 'fil oyunsonu', knightEndgame: 'at oyunsonu',
};
export const THEMES = Object.keys(THEME_NAMES) as Theme[];

// ---- strength ----

/** Lichess puzzle rating -> playing strength. An estimate; the first twenty results correct it. */
const POINTS: readonly (readonly [rating: number, elo: number])[] = [[600, 250], [1000, 600], [1200, 800], [1500, 1100], [1800, 1400], [2100, 1750], [2400, 2100], [2700, 2400]];

/** Along the straight lines between the points; outside them the first and the last line go on. */
function along(x: number, from: 0 | 1, to: 0 | 1): number {
  let i = 1;
  while (i < POINTS.length - 1 && x > POINTS[i]![from]) i++;
  const a = POINTS[i - 1]!, b = POINTS[i]!;
  return a[to] + ((x - a[from]) * (b[to] - a[to])) / (b[from] - a[from]);
}
export const eloOf = (rating: number): number => along(rating, 0, 1);
/** The way back. */
export const ratingOf = (elo: number): number => along(elo, 1, 0);

// ---- storage: one line per puzzle, `id;position;moves;rating;themes` ----

/** One letter per theme. Only add at the end. */
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCD';

export function readPuzzle(line: string): Puzzle {
  const [id, position, moves, rating, themes] = line.split(';') as [string, string, string, string, string];
  return { id, fen: `${position} 0 1`, moves: moves.split(' '), rating: Number(rating), themes: [...themes].map((c) => THEMES[LETTERS.indexOf(c)]!) };
}
export const readPuzzles = (text: string): Puzzle[] => text.split(/\r?\n/).filter(Boolean).map(readPuzzle);
export const writePuzzle = (p: Puzzle): string =>
  [p.id, p.fen.split(' ').slice(0, 4).join(' '), p.moves.join(' '), p.rating, p.themes.map((t) => LETTERS[THEMES.indexOf(t)]).join('')].join(';');
