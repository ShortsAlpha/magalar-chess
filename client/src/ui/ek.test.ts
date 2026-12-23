import { describe, expect, it } from 'vitest';
import { CAST } from '@shared';
import { ablative, accusative, dative, each, genitive, locative, teaLine } from './ek';

describe('ablative', () => {
  it.each([
    ['Ali', "Ali'den"], ['Ayşe', "Ayşe'den"], ['Umut', "Umut'tan"], ['Yunus', "Yunus'tan"],
    ['Burak', "Burak'tan"], ['Elif', "Elif'ten"], ['Barış', "Barış'tan"], ['Genç', "Genç'ten"],
    ['Recep', "Recep'ten"], ['Fatih', "Fatih'ten"], ['Gül', "Gül'den"], ['Songül', "Songül'den"],
    ['Doğan', "Doğan'dan"], ['Özgür', "Özgür'den"], ['Ilgın', "Ilgın'dan"], ['Banu', "Banu'dan"],
    ['IŞIK', "IŞIK'tan"], ['İPEK', "İPEK'ten"], ['Kemal', "Kemal'den"], ['Vural', "Vural'dan"],
    ['Resul', "Resul'den"], ['Ali Umut', "Ali Umut'tan"], ['Lâle', "Lâle'den"], ['Max', "Max'tan"],
    ['Oyuncu 1', "Oyuncu 1'den"], ['Oyuncu 3', "Oyuncu 3'ten"], ['Oyuncu 6', "Oyuncu 6'dan"],
    ['Oyuncu 10', "Oyuncu 10'dan"], ['Oyuncu 40', "Oyuncu 40'tan"], ['Bot 9', "Bot 9'dan"], ['BJK', "BJK'den"],
  ])('%s', (name, want) => expect(ablative(name)).toBe(want));
});

it('locative', () => {
  expect(locative('Umut')).toBe("Umut'ta");
  expect(locative('Oyuncu 2')).toBe("Oyuncu 2'de");
});

it('dative', () => {
  expect(['Ali', 'Umut', 'Ege', 'Ada', 'Deniz', 'Gül', 'Oyuncu 2', 'Oyuncu 6', 'Oyuncu 3'].map(dative)).toEqual([
    "Ali'ye", "Umut'a", "Ege'ye", "Ada'ya", "Deniz'e", "Gül'e", "Oyuncu 2'ye", "Oyuncu 6'ya", "Oyuncu 3'e",
  ]);
});

it('genitive', () => {
  expect(['Ali', 'Umut', 'Ayşe', 'Banu', 'Gül', 'Kemal', 'Oyuncu 3', 'Oyuncu 6'].map(genitive)).toEqual([
    "Ali'nin", "Umut'un", "Ayşe'nin", "Banu'nun", "Gül'ün", "Kemal'in", "Oyuncu 3'ün", "Oyuncu 6'nın",
  ]);
});

it('accusative', () => {
  expect(['Ali', 'Umut', 'Banu', 'Doğan', 'Oyuncu 4', 'Oyuncu 2'].map(accusative)).toEqual([
    "Ali'yi", "Umut'u", "Banu'yu", "Doğan'ı", "Oyuncu 4'ü", "Oyuncu 2'yi",
  ]);
});

it('tea line', () => {
  expect(teaLine(['Ali'])).toBe("Çaylar Ali'den!");
  expect(teaLine(['Ali', 'Umut'])).toBe("Çaylar Ali ve Umut'tan!");
  expect(teaLine(['Ali', 'Umut', 'Ayşe'])).toBe("Çaylar Ali, Umut ve Ayşe'den!");
});

it('the regulars', () => {
  const names = CAST.map((c) => c.short);
  expect(names.map(genitive)).toEqual([
    "Tekir'in", "Tufan'ın", "Cemal'in", "Rıza'nın", "Naciye'nin", "Nuri'nin", "Dursun'un", "Hikmet'in", "Sevim'in", "Perihan'ın",
    "Turgut'un", "Nazmi'nin", "Selim'in", "Rasim'in", "Zeynel'in", "Melike'nin", "Kadir'in",
  ]);
  expect(names.map(ablative)).toEqual([
    "Tekir'den", "Tufan'dan", "Cemal'den", "Rıza'dan", "Naciye'den", "Nuri'den", "Dursun'dan", "Hikmet'ten", "Sevim'den", "Perihan'dan",
    "Turgut'tan", "Nazmi'den", "Selim'den", "Rasim'den", "Zeynel'den", "Melike'den", "Kadir'den",
  ]);
  expect(['Cemal', 'Hikmet', 'Turgut', 'Rıza'].map(accusative)).toEqual(["Cemal'i", "Hikmet'i", "Turgut'u", "Rıza'yı"]);
});

it('shares things out', () => {
  expect([1, 2, 3, 4, 5, 6, 7, 10].map(each)).toEqual(["1'er", "2'şer", "3'er", "4'er", "5'er", "6'şar", "7'şer", "10'ar"]);
});
