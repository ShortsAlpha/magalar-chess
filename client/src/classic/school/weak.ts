import { isError } from '@shared/classic/coach';
import { colorOf } from '@shared/classic/review';
import type { Theme } from '@shared/classic/school/puzzle';
import type { Color, Motif, ReviewedGame } from '@shared/classic/types';

/** What I get wrong again and again, from the reviewed games of the personal report, and the puzzles that help. */

export interface Weak { motif: Motif; count: number; themes: Theme[]; /** "Son maçlarında 4 kez çatala düştün." */ text: string }
export const WEAK_FROM = 3;

/** Motifs without puzzles of their own are left out. `said` has to be exactly what the review found. */
const HELP: Partial<Record<Motif, { themes: Theme[]; said: (n: number) => string }>> = {
  hanging: { themes: ['hangingPiece'], said: (n) => `${n} kez taşını alınacağı yere koydun` },
  ignored: { themes: ['defensiveMove', 'hangingPiece'], said: (n) => `rakibin tehdidini ${n} kez görmedin` },
  guard: { themes: ['capturingDefender', 'hangingPiece'], said: (n) => `koruyan taşı ${n} kez yerinden oynattın` },
  opened: { themes: ['discoveredAttack', 'pin'], said: (n) => `rakibin hattını ${n} kez kendin açtın` },
  fork: { themes: ['fork'], said: (n) => `${n} kez çatala düştün` },
  pin: { themes: ['pin'], said: (n) => `${n} kez açmaza düştün` },
  skewer: { themes: ['skewer'], said: (n) => `${n} kez şişe düştün` },
  discovered: { themes: ['discoveredAttack'], said: (n) => `açarak saldırıyı ${n} kez görmedin` },
  trapped: { themes: ['trappedPiece'], said: (n) => `taşın ${n} kez kapanda kaldı` },
  overload: { themes: ['deflection', 'capturingDefender'], said: (n) => `${n} kez tek koruyucuya güvendin` },
  mate: { themes: ['mateIn1', 'mateIn2'], said: (n) => `mat tehdidini ${n} kez görmedin` },
  backRank: { themes: ['backRankMate'], said: (n) => `arka sıranı ${n} kez açık bıraktın` },
  missedMate: { themes: ['mateIn1', 'mateIn2'], said: (n) => `matı ${n} kez kaçırdın` },
  missedWin: { themes: ['fork', 'pin', 'discoveredAttack', 'skewer'], said: (n) => `kazandıran hamleyi ${n} kez kaçırdın` },
  freeCapture: { themes: ['hangingPiece'], said: (n) => `bedava taşı ${n} kez almadın` },
  promotion: { themes: ['pawnEndgame', 'promotion'], said: (n) => `rakibin piyonunu ${n} kez geç durdurdun` },
  king: { themes: ['kingsideAttack', 'exposedKing'], said: (n) => `şahını ${n} kez açıkta bıraktın` },
};

export function weakSpot(games: readonly ReviewedGame[], sideOf: (game: ReviewedGame['game']) => Color | null): Weak | null {
  const count = new Map<Motif, number>();
  for (const { game, review } of games) {
    const side = sideOf(game);
    if (side) review.plies.forEach((p, ply) => { if (p.motif && isError(p.cls) && colorOf(review, ply) === side) count.set(p.motif, (count.get(p.motif) ?? 0) + 1); });
  }
  const [worst] = [...count].filter(([motif, n]) => HELP[motif] && n >= WEAK_FROM).sort((a, b) => b[1] - a[1]);
  if (!worst) return null;
  const [motif, n] = worst, { themes, said } = HELP[motif]!;
  return { motif, count: n, themes, text: `Son maçlarında ${said(n)}.` };
}
