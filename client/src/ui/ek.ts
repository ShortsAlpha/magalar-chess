/** Turkish case endings for names, with the apostrophe: Ali'den, Umut'tan, Ayşe'nin, Oyuncu 3'ten. */

const DIGITS = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
const TENS = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
const VOWELS = 'aeıioöuü';
const VOICELESS = 'çfhkpsştxq';

/** Final l is soft in these, so they take front vowels although the last vowel is a back one. */
const SOFT = new Set([
  'kemal', 'cemal', 'celal', 'bilal', 'hilal', 'nihal', 'zuhal', 'ikbal', 'iclal', 'şevval', 'resul',
]);

/** How the end of a name sounds: its last vowel and last letter. */
function ending(name: string): { vowel: string; last: string } {
  let word = name.toLocaleLowerCase('tr').trim().split(/[\s.\-_]+/).filter(Boolean).pop() ?? '';
  const number = /\d+$/.exec(word)?.[0];
  if (number) word = spoken(number);
  word = word.replace(/[âàáä]/g, 'a').replace(/[êèé]/g, 'e').replace(/[îìí]/g, 'i').replace(/[ûùú]/g, 'u').replace(/[ôòó]/g, 'o');
  const letters = [...word].filter((c) => /\p{L}/u.test(c));
  const last = letters.at(-1) ?? 'e';
  // Without a vowel it is read letter by letter: "be", "ce", "de".
  const vowel = letters.findLast((c) => VOWELS.includes(c));
  if (!vowel) return { vowel: 'e', last: 'e' };
  if (SOFT.has(letters.join(''))) return { vowel: vowel === 'a' ? 'e' : 'ü', last };
  return { vowel, last };
}

function spoken(digits: string): string {
  const trimmed = digits.replace(/^0+(?=\d)/, '');
  const zeros = /0*$/.exec(trimmed)![0].length;
  if (trimmed === '0') return DIGITS[0]!;
  if (zeros === 0) return DIGITS[Number(trimmed.at(-1))]!;
  if (zeros === 1) return TENS[Number(trimmed.at(-2))]!;
  if (zeros === 2) return 'yüz';
  return zeros < 6 ? 'bin' : 'milyon';
}

const wide = (v: string) => ('aıou'.includes(v) ? 'a' : 'e');
const narrow = (v: string) => ('aı'.includes(v) ? 'ı' : 'ei'.includes(v) ? 'i' : 'ou'.includes(v) ? 'u' : 'ü');
const hard = (last: string) => (VOICELESS.includes(last) ? 't' : 'd');

/** -den: "Çaylar Ali'den" */
export function ablative(name: string): string {
  const { vowel, last } = ending(name);
  return `${name}'${hard(last)}${wide(vowel)}n`;
}
/** -de: "Sıra Ali'de" */
export function locative(name: string): string {
  const { vowel, last } = ending(name);
  return `${name}'${hard(last)}${wide(vowel)}`;
}
/** -e: "Ali'ye ayran" */
export function dative(name: string): string {
  const { vowel, last } = ending(name);
  return `${name}'${VOWELS.includes(last) ? 'y' : ''}${wide(vowel)}`;
}
/** -in: "Ali'nin masası" */
export function genitive(name: string): string {
  const { vowel, last } = ending(name);
  return `${name}'${VOWELS.includes(last) ? 'n' : ''}${narrow(vowel)}n`;
}
/** -i: "Ali, Umut'u eledi" */
export function accusative(name: string): string {
  const { vowel, last } = ending(name);
  return `${name}'${VOWELS.includes(last) ? 'y' : ''}${narrow(vowel)}`;
}

export function andList(names: string[]): string {
  return names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} ve ${names.at(-1)}`;
}

/** "Çaylar Ali ve Umut'tan!": only the last name takes the ending. */
export function teaLine(names: string[]): string {
  if (!names.length) return 'Bu el çay yok.';
  return `Çaylar ${andList([...names.slice(0, -1), ablative(names.at(-1)!)])}!`;
}

/** -er, for what everybody gets: "3'er çay", "2'şer çay" */
export function each(n: number): string {
  const { vowel, last } = ending(String(n));
  return `${n}'${VOWELS.includes(last) ? 'ş' : ''}${wide(vowel)}r`;
}
