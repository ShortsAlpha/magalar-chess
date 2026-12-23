import { CAST, type DrinkKind } from '@shared';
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
/** Those of the regulars who play Klasik, see docs/CAST.md. */
export type BotId = 'tekir' | 'cirak' | 'simitci' | 'taksici' | 'bakkal' | 'berber' | 'balikci' | 'emekli' | 'terzi' | 'ogretmen' | 'hakim' | 'kahveci';
/** What somebody likes, apart from how well he sees. The likings are in character.ts. */
export type Manner = 'cat' | 'grab' | 'rush' | 'ledger' | 'wait' | 'sit' | 'neat' | 'press';
export interface Bot {
  id: BotId; name: string; rating: number; text: string; drink: DrinkKind;
  /** How much of the clock this one likes to use, 1 = like most. */ pace: number;
  manner?: Manner;
  /** null: the engine as it is. */ sight: Sight | null;
}

type Plays = Pick<Bot, 'text' | 'pace' | 'manner' | 'sight'>;
const sight = (danger: Sight['danger'], chance: Sight['chance'], blur: number, habit: number, nodes: number, width: number): Sight => ({ danger, chance, blur, habit, nodes, width });
const PLAYS: Record<BotId, Plays> = {
  tekir: { text: 'Tahtanın üstünde uyur, arada bir taşa pati atar. Bazen o pati tam yerine düşer.', pace: 0.7, manner: 'cat', sight: sight([0.02, 0, 0], [0.12, 0.01, 0], 430, 0.3, 30_000, 40) },
  cirak: { text: 'Taşların nasıl gittiğini yeni öğrendi. Çay taşırken oynuyor.', pace: 0.8, sight: sight([0.36, 0.05, 0], [0.6, 0.08, 0.01], 190, 1, 40_000, 40) },
  simitci: { text: 'Bedava gördüğünü alır, hesabını sonra yapar.', pace: 0.75, manner: 'grab', sight: sight([0.65, 0.175, 0.035], [0.845, 0.265, 0.055], 123, 0.9, 40_000, 35) },
  taksici: { text: 'Hep acelesi var. Erken saldırır, yem görünce dayanamaz.', pace: 0.55, manner: 'rush', sight: sight([0.77, 0.25, 0.06], [0.89, 0.36, 0.08], 98, 0.8, 50_000, 30) },
  bakkal: { text: 'Her taşın hesabını tutar. Öne geçti mi taşları birer birer değişir.', pace: 1, manner: 'ledger', sight: sight([0.89, 0.47, 0.18], [0.955, 0.57, 0.21], 67, 0.7, 60_000, 26) },
  berber: { text: 'Basit tehditleri kaçırmaz, iki hamle sonrasını kaçırır.', pace: 1, sight: sight([0.95, 0.6, 0.25], [0.98, 0.7, 0.3], 52, 0.6, 70_000, 22) },
  balikci: { text: 'Oltayı atar, bekler. Hatanı görünce çeker.', pace: 1.2, manner: 'wait', sight: sight([0.978, 0.755, 0.43], [0.991, 0.83, 0.49], 37, 0.5, 90_000, 18) },
  emekli: { text: 'Kırk yıldır aynı masada. Sabırlı oynar, kolay taş vermez.', pace: 1.35, manner: 'sit', sight: sight([0.99, 0.85, 0.55], [0.995, 0.9, 0.6], 28, 0.4, 110_000, 14) },
  terzi: { text: 'Taşlarını dikiş gibi dizer. Küçük üstünlükleri biriktirir.', pace: 1.2, manner: 'neat', sight: sight([0.995, 0.915, 0.7], [0.998, 0.945, 0.74], 19, 0.3, 160_000, 11) },
  ogretmen: { text: 'Turnuvadan turnuvaya gider. Hatanı affetmez.', pace: 1.15, sight: sight([1, 0.97, 0.85], [1, 0.98, 0.88], 12, 0.2, 220_000, 9) },
  hakim: { text: 'Acele karar vermez, verdiği karar da bozulmaz.', pace: 1.3, manner: 'press', sight: sight([1, 0.995, 0.95], [1, 1, 0.96], 6, 0.1, 380_000, 6) },
  kahveci: { text: 'Motorun tam gücü. Yenmek için değil, öğrenmek için.', pace: 0.7, sight: null },
};
/** The regulars, weakest first. Ratings are estimates: matches against each other, see the note in brain.ts. */
export const BOTS: readonly Bot[] = CAST.flatMap((c) => (c.klasik === null ? [] : [{ id: c.id as BotId, name: c.name, rating: c.klasik, drink: c.drink, ...PLAYS[c.id as BotId] }])).sort((a, b) => a.rating - b.rating);
export const botOf = (id: string): Bot | undefined => BOTS.find((b) => b.id === id);

/** On the tiles: a big number and what it counts. */
export function timeTile(t: TimeId): { big: string; small: string } {
  const c = TIMES[t];
  if (!c) return { big: '∞', small: 'süresiz' };
  return c.base >= 3600 ? { big: String(c.base / 3600), small: 'saat' } : { big: String(c.base / 60), small: 'dakika' };
}
