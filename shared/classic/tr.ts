import { ablative, accusative, genitive, locative } from '../../client/src/ui/ek';
import type { PieceType, Square, TimeControl } from './types';

/** Turkish for chess: pieces with their endings, squares with theirs, opening names. */

export type Case = 'nom' | 'acc' | 'dat' | 'abl' | 'gen' | 'ins';
/** Bare, "your …", "his …". */
export type Whose = 'bare' | 'yours' | 'theirs';

const F = (nom: string, acc: string, dat: string, abl: string, gen: string, ins: string): Record<Case, string> => ({ nom, acc, dat, abl, gen, ins });
const PIECE: Record<PieceType, Record<Whose, Record<Case, string>>> = {
  k: {
    bare: F('şah', 'şahı', 'şaha', 'şahtan', 'şahın', 'şahla'),
    yours: F('şahın', 'şahını', 'şahına', 'şahından', 'şahının', 'şahınla'),
    theirs: F('şahı', 'şahını', 'şahına', 'şahından', 'şahının', 'şahıyla'),
  },
  q: {
    bare: F('vezir', 'veziri', 'vezire', 'vezirden', 'vezirin', 'vezirle'),
    yours: F('vezirin', 'vezirini', 'vezirine', 'vezirinden', 'vezirinin', 'vezirinle'),
    theirs: F('veziri', 'vezirini', 'vezirine', 'vezirinden', 'vezirinin', 'veziriyle'),
  },
  r: {
    bare: F('kale', 'kaleyi', 'kaleye', 'kaleden', 'kalenin', 'kaleyle'),
    yours: F('kalen', 'kaleni', 'kalene', 'kalenden', 'kalenin', 'kalenle'),
    theirs: F('kalesi', 'kalesini', 'kalesine', 'kalesinden', 'kalesinin', 'kalesiyle'),
  },
  b: {
    bare: F('fil', 'fili', 'file', 'filden', 'filin', 'fille'),
    yours: F('filin', 'filini', 'filine', 'filinden', 'filinin', 'filinle'),
    theirs: F('fili', 'filini', 'filine', 'filinden', 'filinin', 'filiyle'),
  },
  n: {
    bare: F('at', 'atı', 'ata', 'attan', 'atın', 'atla'),
    yours: F('atın', 'atını', 'atına', 'atından', 'atının', 'atınla'),
    theirs: F('atı', 'atını', 'atına', 'atından', 'atının', 'atıyla'),
  },
  p: {
    bare: F('piyon', 'piyonu', 'piyona', 'piyondan', 'piyonun', 'piyonla'),
    yours: F('piyonun', 'piyonunu', 'piyonuna', 'piyonundan', 'piyonunun', 'piyonunla'),
    theirs: F('piyonu', 'piyonunu', 'piyonuna', 'piyonundan', 'piyonunun', 'piyonuyla'),
  },
};
export const piece = (t: PieceType, c: Case = 'nom', whose: Whose = 'bare'): string => PIECE[t][whose][c];
/** First letter up; moves and squares keep their own spelling. */
/** "too", in harmony with the word before it: atını da, vezirini de. */
export const too = (word: string): string => (/[aıou][^aeıioöuü]*$/.test(word) ? 'da' : 'de');
/** Both of a kind, as an object: "vezirleri değiştirmek". */
export const pair = (t: PieceType): string => ({ k: 'şahları', q: 'vezirleri', r: 'kaleleri', b: 'filleri', n: 'atları', p: 'piyonları' })[t];
export const cap = (s: string): string => (/^(\[\[|[a-h][1-8])/.test(s) ? s : s.charAt(0).toLocaleUpperCase('tr') + s.slice(1));

/** e5'te, f7'de */
export const on = (s: Square): string => locative(s);
/** e5'teki at */
export const onWhich = (s: Square): string => `${locative(s)}ki`;
/** e5'i, f7'yi */
export const the = (s: Square): string => accusative(s);
/** e5'ten */
export const from = (s: Square): string => ablative(s);
/** e5'in, f7'nin */
export const of = (s: Square): string => genitive(s);
/** Names and squares alike: Ali'ye, Umut'a, e5'e, f7'ye. */
export function dative(name: string): string {
  const a = ablative(name).at(-2)!;
  return `${name}'${/'y/.test(accusative(name).slice(name.length)) ? 'y' : ''}${a}`;
}
export const to = (s: Square): string => dative(s);
export { ablative, accusative, genitive, locative };

const COUNT = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on'];
export const count = (n: number): string => COUNT[n] ?? String(n);
export const list = (xs: readonly string[]): string => (xs.length < 2 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} ve ${xs.at(-1)}`);

// ---- opening names ----

const FAMILIES: Record<string, string> = {
  'Sicilian Defense': 'Sicilya Savunması', 'Ruy Lopez': 'İspanyol Açılışı', 'French Defense': 'Fransız Savunması', 'Italian Game': 'İtalyan Açılışı',
  "Queen's Gambit Declined": 'Reddedilen Vezir Gambiti', "Queen's Gambit Accepted": 'Kabul Edilen Vezir Gambiti', "Queen's Gambit": 'Vezir Gambiti',
  'English Opening': 'İngiliz Açılışı', "King's Gambit Accepted": 'Kabul Edilen Şah Gambiti', "King's Gambit Declined": 'Reddedilen Şah Gambiti', "King's Gambit": 'Şah Gambiti',
  "King's Indian Defense": 'Şah Hint Savunması', "King's Indian Attack": 'Şah Hint Saldırısı', 'Caro-Kann Defense': 'Caro-Kann Savunması', 'Nimzo-Indian Defense': 'Nimzo-Hint Savunması',
  "Queen's Pawn Game": 'Vezir Piyonu Açılışı', 'Semi-Slav Defense': 'Yarı Slav Savunması', 'Dutch Defense': 'Hollanda Savunması', 'Benoni Defense': 'Benoni Savunması', 'Grünfeld Defense': 'Grünfeld Savunması',
  "Queen's Indian Defense": 'Vezir Hint Savunması', 'Alekhine Defense': 'Alehin Savunması', 'Scotch Game': 'İskoç Açılışı', 'Indian Defense': 'Hint Savunması', 'Slav Defense': 'Slav Savunması',
  "Petrov's Defense": 'Petrov Savunması', 'Four Knights Game': 'Dört At Açılışı', 'Three Knights Opening': 'Üç At Açılışı', 'Zukertort Opening': 'Zukertort Açılışı', 'Scandinavian Defense': 'İskandinav Savunması',
  'Philidor Defense': 'Philidor Savunması', 'Réti Opening': 'Réti Açılışı', 'Nimzowitsch Defense': 'Nimzowitsch Savunması', 'Vienna Game': 'Viyana Açılışı', "Bishop's Opening": 'Fil Açılışı',
  'Modern Defense': 'Modern Savunma', "King's Pawn Game": 'Şah Piyonu Açılışı', "King's Pawn Opening": 'Şah Piyonu Açılışı', "King's Knight Opening": 'Şah Atı Açılışı', 'Catalan Opening': 'Katalan Açılışı',
  'Pirc Defense': 'Pirc Savunması', 'Bird Opening': 'Bird Açılışı', 'Tarrasch Defense': 'Tarrasch Savunması', 'Polish Opening': 'Polonya Açılışı', 'Polish Defense': 'Polonya Savunması', 'Neo-Grünfeld Defense': 'Yeni Grünfeld Savunması',
  'Bogo-Indian Defense': 'Bogo-Hint Savunması', 'Old Indian Defense': 'Eski Hint Savunması', 'Hungarian Opening': 'Macar Açılışı', 'Center Game': 'Merkez Açılışı', 'Center Game Accepted': 'Kabul Edilen Merkez Açılışı', 'Danish Gambit': 'Danimarka Gambiti',
  'Danish Gambit Accepted': 'Kabul Edilen Danimarka Gambiti', 'Danish Gambit Declined': 'Reddedilen Danimarka Gambiti', 'Latvian Gambit': 'Letonya Gambiti', 'Latvian Gambit Accepted': 'Kabul Edilen Letonya Gambiti',
  'London System': 'Londra Sistemi', 'Colle System': 'Colle Sistemi', 'Lion Defense': 'Aslan Savunması', 'Rat Defense': 'Fare Savunması', 'Elephant Gambit': 'Fil Gambiti', 'English Defense': 'İngiliz Savunması',
  'Portuguese Opening': 'Portekiz Açılışı', 'Hippopotamus Defense': 'Suaygırı Savunması', 'Czech Defense': 'Çek Savunması', 'Irish Gambit': 'İrlanda Gambiti', "Anderssen's Opening": 'Anderssen Açılışı',
};
/** Kind words a Turkish player expects; the proper names stay as they are. */
const WORDS: [RegExp, string][] = [
  [/^(.+) Countergambit Accepted$/, 'Kabul Edilen $1 Karşı Gambiti'], [/^(.+) Gambit Accepted$/, 'Kabul Edilen $1 Gambiti'], [/^(.+) Gambit Declined$/, 'Reddedilen $1 Gambiti'],
  [/ Countergambit\b/, ' Karşı Gambiti'], [/ Counterattack\b/, ' Karşı Saldırısı'], [/ Gambit\b/, ' Gambiti'], [/ Defense\b/, ' Savunması'], [/ Attack\b/, ' Saldırısı'],
  [/ Variation\b/, ' Varyantı'], [/ Opening\b/, ' Açılışı'], [/ System\b/, ' Sistemi'], [/ Game\b/, ' Açılışı'], [/ Line\b/, ' Hattı'], [/ Formation\b/, ' Dizilişi'],
];
const KNOWN: Record<string, string> = {
  'Classical Variation': 'Klasik Varyant', 'Exchange Variation': 'Değişim Varyantı', 'Advance Variation': 'İlerleme Varyantı', 'Modern Variation': 'Modern Varyant', 'Closed': 'Kapalı', 'Open': 'Açık', 'Main Line': 'Ana Hat',
  'Dragon Variation': 'Ejderha Varyantı', 'Berlin Defense': 'Berlin Savunması', 'Two Knights Defense': 'İki At Savunması', 'Fried Liver Attack': 'Kızarmış Ciğer Saldırısı', 'Old Benoni': 'Eski Benoni', 'Symmetrical Variation': 'Simetrik Varyant',
  'Four Knights Variation': 'Dört At Varyantı', 'Giuoco Piano': 'Giuoco Piano', 'Evans Gambit': 'Evans Gambiti', 'Anti-Fried Liver Defense': 'Ciğer Karşıtı Savunma', 'Normal Variation': 'Normal Varyant', 'Closed Variation': 'Kapalı Varyant', 'Open Variation': 'Açık Varyant',
  'Scandinavian Variation': 'İskandinav Varyantı', 'Accelerated Dragon': 'Hızlandırılmış Ejderha', 'Orthodox Defense': 'Ortodoks Savunma', "King's English Variation": 'Şah İngiliz Varyantı', 'Knights Variation': 'Atlar Varyantı',
};
const word = (part: string): string => {
  const known = KNOWN[part] ?? FAMILIES[part];
  if (known) return known;
  if (/, with |^with /.test(part)) return part.replace(/^with /, '');
  const hit = WORDS.find(([re]) => re.test(part));
  return hit ? part.replace(...hit) : part;
};
/** "Latvian Gambit: Mayet Attack" -> "Letonya Gambiti, Mayet Saldırısı". */
export function openingName(name: string): string {
  const [family = '', rest] = name.split(/:\s*/, 2);
  const [base = '', ...extra] = family.split(/,\s*/);
  return [base, ...extra, ...(rest ? rest.split(/,\s*/) : [])].map(word).join(', ');
}
/** Only the family, for statistics and running text. */
export const openingFamily = (name: string): string => word((name.split(/[:,]/)[0] ?? name).trim());

/** A time control in words: "10 dk", "1 saat", "3 dk + 2 sn". */
export function timeText(t: TimeControl | null | undefined): string {
  if (!t) return 'süresiz';
  const h = Math.floor(t.base / 3600), m = Math.floor((t.base % 3600) / 60), s = t.base % 60;
  const base = [h && `${h} saat`, m && `${m} dk`, s && `${s} sn`].filter(Boolean).join(' ') || '0 sn';
  return t.increment ? `${base} + ${t.increment} sn` : base;
}
