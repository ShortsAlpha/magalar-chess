import type { PieceType } from './types';

/** What the regulars at the arcade table say, now and then. Warm, short, never mean. */

export type Moment =
  | 'capture' | 'captured' | 'check' | 'mate' | 'castle' | 'waiting' | 'win' | 'loss' | 'treat';
/** The bots by the seat they sit on, in the order of BOT_NAMES in the room. */
export type Regular = 'cirak' | 'kalfa' | 'usta' | 'ocakci' | 'garson' | 'dayi';
export const REGULARS: readonly Regular[] = ['cirak', 'kalfa', 'usta', 'ocakci', 'garson', 'dayi'];

/** Turkish words that a line may need: {ad} the other person, {tas} "vezirini" (their piece), {tasim} "vezirim" (mine). */
export interface Words { ad?: string; tas?: PieceType; tasim?: PieceType }
const YOURS: Record<PieceType, string> = { P: 'piyonunu', N: 'atını', B: 'filini', R: 'kaleni', Q: 'vezirini', K: 'şahını' };
const MINE: Record<PieceType, string> = { P: 'piyonum', N: 'atım', B: 'filim', R: 'kalem', Q: 'vezirim', K: 'şahım' };

const LINES: Record<Regular, Record<Moment, readonly string[]>> = {
  // The apprentice: eager, still learning, amazed by his own luck.
  cirak: {
    capture: ['Usta, bak, {tas} aldım! Gördünüz mü?', 'Bunu almam doğru muydu? Neyse, aldım artık.'],
    captured: ['Aa, {tasim} orada duruyordu ya!', 'Tamam, bunu da öğrenmiş oldum.'],
    check: ['Şah mı oldu şimdi bu? Şah!', 'Şah diyorum ama elim titriyor.'],
    mate: ['Mat mı? Ben mi yaptım? Bir daha bakın hele!'],
    castle: ['Rok yaptım, dün öğretmişlerdi.'],
    waiting: ['Çayları tazeleyeyim mi o arada?', 'Ben de düşünüyormuş gibi yapayım bari.'],
    win: ['Kazandım! Bugün bulaşıklar benden değil, di mi?'],
    loss: ['Olsun, bir gün ben de usta olacağım.', 'Çok şey öğrendim, elinize sağlık.'],
    treat: ['Bana mı? Allah razı olsun, ilk defa ben içiyorum!'],
  },
  // The journeyman: sure of himself, generous.
  kalfa: {
    capture: ['{tas} aldım, çayı ben ısmarlarım.', 'Boş bırakmışsın, ben de aldım.'],
    captured: ['{tasim} gitti. Helal olsun, iyi gördün.', 'Onu yem diye koymuştum, valla.'],
    check: ['Şah. Acele etme, çayın soğumasın.', 'Şah! Yavaş yavaş kalk bakalım.'],
    mate: ['Mat. Eline sağlık, güzel direndin.'],
    castle: ['Şahı köşeye aldım, içim rahat.'],
    waiting: ['Düşün düşün, masa bizim.', 'Bu hamle bir çay daha götürür.'],
    win: ['Bugün günümdeymişim. Bir el daha?'],
    loss: ['Bugün siz iyiydiniz, yarın görüşürüz.', 'Usta duymasın bunu.'],
    treat: ['Sağ ol {ad}, bir dahaki benden.'],
  },
  // The master: few words, dry.
  usta: {
    capture: ['O taş orada durmazdı.', '{tas} aldım. Kusura bakma.'],
    captured: ['Güzel gördün.', 'Kırk yılın başı ben de kaçırırım.'],
    check: ['Şah.', 'Şah. Sakin ol, yolu var.'],
    mate: ['Mat. İyi oyundu.'],
    castle: ['Önce ev, sonra iş.'],
    waiting: ['Acelesi olan tavla oynasın.', 'İyi düşün, iyi hamle beklemeye değer.'],
    win: ['Oyun güzeldi, kazanan bahane.'],
    loss: ['Yenildim, ama güzel yenildim.', 'Boynuz kulağı geçti, sevindim.'],
    treat: ['Eksik olma {ad}. Tam vaktinde geldi.'],
  },
  // The one at the stove: everything is tea.
  ocakci: {
    capture: ['{tas} aldım, demini almıştı zaten.', 'Bu taş bana, çaylar size.'],
    captured: ['{tasim} taştı gitti, altını kısmadım.', 'Ocağa bakarken bunu yapmayın ama!'],
    check: ['Şah! Su kaynadı, haberin olsun.', 'Şah. Biraz sıcak oldu oralar.'],
    mate: ['Mat! Altını kapatıyorum artık.'],
    castle: ['Şahı ocağın yanına çektim, üşümesin.'],
    waiting: ['Bu düşünmeye iki demlik gider.', 'Siz düşünün, ben suyu tazeleyeyim.'],
    win: ['Kazandım! Bugün çaylar tavşan kanı.'],
    loss: ['Olsun, ocak bende ya.', 'Taşları kaybettim, demliği kaybetmedim.'],
    treat: ['Bana çay ısmarlayan da çıktı ya, sağ ol {ad}!'],
  },
  // The waiter: polite, everything is an order.
  garson: {
    capture: ['{tas} alıyorum, başka bir arzunuz?', 'Bu masadan bir taş eksildi, hesaba yazdım.'],
    captured: ['{tasim} servis dışı kaldı.', 'Afiyet olsun, iyi seçim.'],
    check: ['Şah, efendim. Buyurun.', 'Bir şah geldi, kime bırakayım?'],
    mate: ['Mat, efendim. Hesabı getireyim mi?'],
    castle: ['Şahı cam kenarına aldım, orası sakin.'],
    waiting: ['Karar verince seslenin, buradayım.', 'Menüye uzun uzun bakanı severim.'],
    win: ['Üstü kalsın, kazandım.'],
    loss: ['Bu elin hesabı benden.', 'Yine bekleriz efendim.'],
    treat: ['Bana servis ha? Bunu çerçeveletirim, sağ ol {ad}.'],
  },
  // The uncle: stories from the old days.
  dayi: {
    capture: ['Yeğenim, {tas} öyle bırakılır mı?', 'Bunu bizim zamanımızda da alırlardı.'],
    captured: ['Vay, {tasim}! Yaşlandık galiba.', 'Aferin yeğenim, bunu iyi yakaladın.'],
    check: ['Şah yeğenim, gözünü seveyim dikkat et.', 'Şah! Gazeteyi bıraktım, ciddiyim.'],
    mate: ['Mat oldu yeğenim. Üzülme, ben de çok oldum.'],
    castle: ['Rok yaptım. Belim de rahatladı.'],
    waiting: ['Ben o arada gazeteyi bitireyim.', '1974’te de böyle bir hamle beklemiştim.'],
    win: ['Dayınız daha ölmedi!'],
    loss: ['Gençler oynamış, bize alkış düşer.', 'Gözlüğüm yanımda değildi, yazın bir kenara.'],
    treat: ['Çok yaşa {ad}, dayının gönlünü aldın.'],
  },
};

export const lineCount = (): number => Object.values(LINES).reduce((n, x) => n + Object.values(x).reduce((m, l) => m + l.length, 0), 0);
export const allLines = (): { who: Regular; moment: Moment; text: string }[] =>
  REGULARS.flatMap((who) => (Object.keys(LINES[who]) as Moment[]).flatMap((moment) => LINES[who][moment].map((text) => ({ who, moment, text }))));

/** Fills the gaps; null when a word is missing, so nobody ever reads a bracket. */
export function fill(text: string, words: Words): string | null {
  let missing = false;
  const out = text.replace(/\{(ad|tas|tasim)\}/g, (_, key: keyof Words) => {
    const word = key === 'ad' ? words.ad : key === 'tas' ? words.tas && YOURS[words.tas] : words.tasim && MINE[words.tasim];
    if (!word) missing = true;
    return word ?? '';
  });
  // A line may begin with the piece.
  return missing ? null : out.replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase('tr'));
}

/** One line for the moment, not one of `lately`; null when none fits. `dice` is 0..1. */
export function banter(who: Regular, moment: Moment, words: Words, lately: readonly string[], dice: number): string | null {
  const fitting = LINES[who][moment].map((x) => fill(x, words)).filter((x): x is string => x !== null && !lately.includes(x));
  return fitting[Math.floor(dice * fitting.length)] ?? null;
}
