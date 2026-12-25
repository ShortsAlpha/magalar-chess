import type { CastId } from '../../cast';
import type { Theme } from './puzzle';

/** The path through the eight classes: docs/SCHOOL.md section 2. Texts are what Perihan says. */

export type PlanNode = { t: 'lesson'; id: string; title: string } | { t: 'game'; bot: CastId; text: string };
export interface Grade {
  n: number;
  title: string;
  text: string;
  /** Elo. */
  from: number;
  to: number;
  nodes: PlanNode[];
  exam: { themes: Theme[] };
}

const lesson = (id: string, title: string): PlanNode => ({ t: 'lesson', id, title });
const game = (bot: CastId, text: string): PlanNode => ({ t: 'game', bot, text });

export const GRADES: readonly Grade[] = [
  {
    n: 1, title: 'Taşlar ve kurallar', from: 100, to: 400,
    text: 'Altı taş, bir avuç kural. Bu sınıfın sonunda baştan sona doğru dürüst bir maç oynuyorsun.',
    nodes: [
      lesson('s1-kale-fil', 'Kale ve fil'),
      lesson('s1-vezir-sah', 'Vezir ve şah'),
      lesson('s1-at', 'At'),
      lesson('s1-piyon', 'Piyon'),
      lesson('s1-sah-cekmek', 'Şah çekmek ve kurtulmak'),
      lesson('s1-mat-pat', 'Mat ve pat'),
      lesson('s1-rok', 'Rok'),
      game('tekir', 'İlk rakibin kahvenin kedisi. Taşları rastgele iter ama kurallara uyar. Acele etme: şahını koru, bedava taşı al, matı ara.'),
    ],
    exam: { themes: ['mateIn1', 'hangingPiece'] },
  },
  {
    n: 2, title: 'Taşını koru', from: 400, to: 700,
    text: 'Bu seviyede maçları parlak fikirler değil, bedavaya giden taşlar belirler. Hamleden önce bakmayı öğreniyoruz.',
    nodes: [
      lesson('s2-deger', 'Taşların değeri'),
      lesson('s2-bedava', 'Bedava taş'),
      lesson('s2-tehdit', 'Rakip ne istiyor?'),
      game('cirak', 'Tufan heveslidir, taşını da açıkta unutur. Her hamlesinden sonra sor: ne bıraktı, ne istiyor?'),
      lesson('s2-degisim', 'Değişimi say'),
      lesson('s2-tek-mat', 'Tek hamlede mat'),
      lesson('s2-acilis', 'Açılışın üç kuralı'),
      game('simitci', 'Cemal bedava ne görse tezgâha koyar. Ona bir şey bırakma, merkezi tut, rokunu erken yap.'),
    ],
    exam: { themes: ['hangingPiece', 'mateIn1'] },
  },
  {
    n: 3, title: 'İlk taktikler', from: 700, to: 950,
    text: 'Tek hamlede iki iş yapmayı öğreniyorsun: çatal, açmaz, şiş. Maçların çoğu bu üçünden biriyle döner.',
    nodes: [
      lesson('s3-at-catali', 'At çatalı'),
      lesson('s3-catal', 'Her taş çatal atar'),
      lesson('s3-acmaz', 'Açmaz'),
      game('simitci', 'Cemal\'i tanıyorsun. Bu kez taşını korumakla yetinme, bir çatal ya da açmaz ara.'),
      lesson('s3-sis', 'Şiş'),
      lesson('s3-arka-sira', 'Arka sıra'),
      lesson('s3-vezirle-mat', 'Vezirle ve iki kaleyle mat'),
      game('taksici', 'Rıza gaza erken basar, arkasını toplamadan saldırır. İlk hücumu sakin karşıla, açıkta kalanı topla.'),
    ],
    exam: { themes: ['fork', 'pin', 'skewer', 'backRankMate', 'mateIn1'] },
  },
  {
    n: 4, title: 'İki hamle ötesi', from: 950, to: 1200,
    text: 'Artık "ben oynarım, o oynar, ben oynarım" diye düşünüyoruz. Bir de az taşla kazanmayı öğreniyorsun.',
    nodes: [
      lesson('s4-acarak', 'Açarak saldırı'),
      lesson('s4-koruyani-kaldir', 'Koruyanı kaldır'),
      lesson('s4-iki-mat', 'İki hamlede mat'),
      game('bakkal', 'Naciye Hanım her taşın hesabını tutar, öne geçince değişime gider. Hesabı ondan bir hamle ileri götür.'),
      lesson('s4-kaleyle-mat', 'Tek kaleyle mat'),
      lesson('s4-piyon-sonu', 'Piyon oyunsonu: kare ve karşı karşıya şahlar'),
      lesson('s4-acilis-plani', 'Açılıştan sonra plan'),
      game('berber', 'Nuri sağlam oynar, bir hamle ötesini görür. İkincisini sen gör. Plansız hamle yapma, tıraşı uzun sürer.'),
    ],
    exam: { themes: ['discoveredAttack', 'capturingDefender', 'mateIn2', 'fork', 'pin'] },
  },
  {
    n: 5, title: 'Hesap yap', from: 1200, to: 1450,
    text: 'Gözle bakmak yetmiyor artık, sırayla hesaplıyoruz: önce şahlar, sonra alışlar, sonra tehditler.',
    nodes: [
      lesson('s5-aday', 'Önce şah, sonra alış, sonra tehdit'),
      lesson('s5-saptirma', 'Saptırma ve çekme'),
      lesson('s5-yuklu-tas', 'İki işe koşan taş'),
      game('berber', 'Nuri\'yle rövanş. Her hamlende üç soruyu sırayla sor: şah var mı, alış var mı, tehdit var mı?'),
      lesson('s5-acik-hat', 'Açık hat ve yedinci yatay'),
      lesson('s5-zayif-kare', 'Zayıf kare ve ileri karakol'),
      lesson('s5-kale-sonu', 'Kale oyunsonu: Lucena ve Philidor'),
      game('balikci', 'Dursun oltayı atar, bekler. Sabırsızlanıp yemi yutma. Kalene açık hat bul, atına sağlam bir kare.'),
    ],
    exam: { themes: ['deflection', 'attraction', 'mateIn2', 'discoveredAttack', 'rookEndgame'] },
  },
  {
    n: 6, title: 'Şaha hücum', from: 1450, to: 1700,
    text: 'Hücumun ne zaman tuttuğunu, ne zaman tutmadığını hesapla göreceğiz. Savunmayı da küçümsemiyoruz.',
    nodes: [
      lesson('s6-ara-hamle', 'Ara hamle'),
      lesson('s6-h7', 'h7 fedası'),
      lesson('s6-uc-mat', 'Üç hamlede mat'),
      game('balikci', 'Dursun\'la yeniden. Hücuma kalkmadan önce taşlarını say: orada kaç taşın var, onun kaç savunucusu?'),
      lesson('s6-piyon-yapisi', 'Piyon yapısı'),
      lesson('s6-iyi-kotu-fil', 'İyi fil, kötü fil'),
      lesson('s6-savunma', 'Savunma da hamledir'),
      game('emekli', 'Hikmet Bey kırk yıldır aynı masada, bedava bir şey vermez. Küçük üstünlük topla, acele etme.'),
    ],
    exam: { themes: ['intermezzo', 'sacrifice', 'mateIn3', 'defensiveMove', 'kingsideAttack'] },
  },
  {
    n: 7, title: 'Derin düşün', from: 1700, to: 2000,
    text: 'Bundan sonrası sabır işi: dallanan hesaplar, rakibin planı, karşılığı hemen görünmeyen fedalar.',
    nodes: [
      lesson('s7-agac', 'Hamle ağacı'),
      lesson('s7-hat-kapama', 'Hattı kapat'),
      lesson('s7-onlem', 'Önce rakibin planı'),
      game('terzi', 'Sevim Hanım küçük üstünlükleri dikiş dikiş büyütür. Hamlesinin arkasındaki planı bul, sonra kendininkini kur.'),
      lesson('s7-kalite', 'Kalite fedası'),
      lesson('s7-piyon-sonu', 'Uzak geçer ve üçgen'),
      lesson('s7-vezir-sonu', 'Vezir oyunsonu'),
      game('ogretmen', 'Bu kez karşında ben varım. Bildiklerini anlatma, göster. Yanlışını affetmem ama yenilirsem sevinirim.'),
    ],
    exam: { themes: ['interference', 'quietMove', 'defensiveMove', 'pawnEndgame', 'queenEndgame'] },
  },
  {
    n: 8, title: 'Ustalar sınıfı', from: 2000, to: 2300,
    text: 'Burada benim de öğrendiğim konular var. Cevap anahtarı ince, gidiş yolu uzun.',
    nodes: [
      lesson('s8-dengesizlik', 'Dengesiz konum'),
      lesson('s8-zugzwang', 'Hamle sırası lanet olunca'),
      lesson('s8-kale-teknigi', 'Kale oyunsonunda teknik'),
      game('hakim', 'Turgut Bey acele hüküm vermez. Her hamlenin gerekçesi olsun, yoksa aleyhine kullanır.'),
      lesson('s8-sessiz', 'Sessiz hamle'),
      lesson('s8-karmasa', 'Karışık konumda düzen'),
      lesson('s8-kazanca-cevir', 'Üstünlüğü kazanca çevir'),
      game('kahveci', 'Nazmi\'yi yenen olmadı, senden de bunu istemiyorum. Kırk hamle diren, o masadan alnın açık kalk.'),
    ],
    exam: { themes: ['zugzwang', 'quietMove', 'rookEndgame', 'sacrifice', 'mateIn3'] },
  },
];
