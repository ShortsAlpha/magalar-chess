import type { DrinkKind } from '@shared';
import { TIMES, type TimeId } from '@shared/classic/net';

/** How far someone looks. The numbers are chances to notice something one, two or three and more moves away. */
export interface Sight {
  /** What the opponent can do to me. */
  danger: readonly [number, number, number];
  /** What I could win. */
  chance: readonly [number, number, number];
  /** How roughly quiet moves are judged, in centipawns. */
  blur: number;
  /** 0-1: how much habits (develop, castle, give check, take back) count against judgement. */
  habit: number;
  /** Work for the engine behind the eyes. */
  nodes: number;
  /** Moves considered; the rest never comes to mind. */
  width: number;
}
export type BotId = 'cirak' | 'taksici' | 'berber' | 'emekli' | 'ogretmen' | 'kahveci';
export interface Bot { id: BotId; name: string; rating: number; text: string; drink: DrinkKind; /** How much of the clock this one likes to use, 1 = like most. */ pace: number; /** null: the engine as it is. */ sight: Sight | null }

/** The regulars of the coffeehouse, weakest first. Ratings are estimates, see the calibration note in brain.ts. */
export const BOTS: readonly Bot[] = [
  { id: 'cirak', name: 'Çırak Tufan', rating: 400, text: 'Taşların nasıl gittiğini yeni öğrendi. Çay taşırken oynuyor.', drink: 'cay', pace: 0.8, sight: { danger: [0.36, 0.05, 0], chance: [0.6, 0.08, 0.01], blur: 190, habit: 1, nodes: 40_000, width: 40 } },
  { id: 'taksici', name: 'Taksici Rıza', rating: 800, text: 'Hep acelesi var. Yem görünce dayanamaz.', drink: 'cay', pace: 0.55, sight: { danger: [0.77, 0.25, 0.06], chance: [0.89, 0.36, 0.08], blur: 98, habit: 0.8, nodes: 50_000, width: 30 } },
  { id: 'berber', name: 'Berber Nuri', rating: 1200, text: 'Basit tehditleri kaçırmaz, iki hamle sonrasını kaçırır.', drink: 'cay', pace: 1, sight: { danger: [0.95, 0.6, 0.25], chance: [0.98, 0.7, 0.3], blur: 52, habit: 0.6, nodes: 70_000, width: 22 } },
  { id: 'emekli', name: 'Emekli Hikmet', rating: 1600, text: 'Kırk yıldır aynı masada. Sabırlı oynar, kolay taş vermez.', drink: 'kahve', pace: 1.35, sight: { danger: [0.99, 0.85, 0.55], chance: [0.995, 0.9, 0.6], blur: 28, habit: 0.4, nodes: 110_000, width: 14 } },
  { id: 'ogretmen', name: 'Öğretmen Perihan', rating: 2000, text: 'Turnuvadan turnuvaya gider. Hatanı affetmez.', drink: 'cay', pace: 1.15, sight: { danger: [1, 0.97, 0.85], chance: [1, 0.98, 0.88], blur: 12, habit: 0.2, nodes: 220_000, width: 9 } },
  { id: 'kahveci', name: 'Kahveci Nazmi', rating: 3000, text: 'Motorun tam gücü. Yenmek için değil, öğrenmek için.', drink: 'kahve', pace: 0.7, sight: null },
];
export const botOf = (id: string): Bot | undefined => BOTS.find((b) => b.id === id);

/** On the tiles: a big number and what it counts. */
export function timeTile(t: TimeId): { big: string; small: string } {
  const c = TIMES[t];
  if (!c) return { big: '∞', small: 'süresiz' };
  return c.base >= 3600 ? { big: String(c.base / 3600), small: 'saat' } : { big: String(c.base / 60), small: 'dakika' };
}
