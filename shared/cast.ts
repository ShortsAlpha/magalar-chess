import type { DrinkKind } from './types';

/**
 * The regulars of the coffeehouse: every bot in both halves of the site, and everything they ever say (docs/CAST.md).
 * The lines are recorded, `scripts/voices.mjs` makes the files from this one. So a line has no name and no variable in it,
 * and whoever changes a text has to record it again. Ids are the names of the files: never reuse one for another sentence.
 */

export type CastId =
  | 'tekir' | 'cirak' | 'simitci' | 'taksici' | 'bakkal' | 'berber' | 'balikci' | 'emekli' | 'terzi' | 'ogretmen' | 'hakim' | 'kahveci'
  | 'kalfa' | 'usta' | 'ocakci' | 'garson' | 'dayi';

/**
 * hello: the game begins. capture: I took something big. captured: somebody took something big of mine. check: I give check.
 * mate, castle: mine. waiting: you think for a long time. good: your good move. blunder: your blunder, only in Klasik, and it
 * never says what it was. draw, win, loss: the end, seen from me. treat: somebody ordered something for me.
 * double (Zar): I rolled two alike. prisoner (Esir): somebody's piece now plays for me. blast (Barut): something blew up.
 */
export type Moment =
  | 'hello' | 'capture' | 'captured' | 'check' | 'mate' | 'castle' | 'waiting' | 'good' | 'blunder' | 'draw' | 'win' | 'loss' | 'treat'
  | 'double' | 'prisoner' | 'blast';
export const MOMENTS: readonly Moment[] = [
  'hello', 'capture', 'captured', 'check', 'mate', 'castle', 'waiting', 'good', 'blunder', 'draw', 'win', 'loss', 'treat',
  'double', 'prisoner', 'blast',
];

/** `sound`: only for the cat, what is to be heard instead of the words. */
export interface CastLine { id: string; moment: Moment; text: string; sound?: string }
/** How the arcade bot plays, 1 = like everybody. revenge: how much it goes for whoever took something from it last. */
export interface CastStyle { attack: number; caution: number; greed: number; revenge: number }
export interface CastMember {
  id: CastId;
  name: string;
  /** For tiles and lists. */
  short: string;
  drink: DrinkKind;
  /** Strength in Klasik, roughly; null: plays only in the arcade. */
  klasik: number | null;
  style: CastStyle;
  lines: readonly CastLine[];
}

type Says = Record<Moment, readonly (string | readonly [text: string, sound: string])[]>;
const lines = (says: Says): CastLine[] =>
  MOMENTS.flatMap((moment) => says[moment].map((x, i): CastLine => {
    const id = `${moment}-${i + 1}`;
    return typeof x === 'string' ? { id, moment, text: x } : { id, moment, text: x[0], sound: x[1] };
  }));
const style = (attack: number, caution: number, greed: number, revenge = 0): CastStyle => ({ attack, caution, greed, revenge });

export const CAST: readonly CastMember[] = [
  {
    id: 'tekir', name: 'Tekir', short: 'Tekir', drink: 'su', klasik: 200, style: style(0.9, 0.75, 1.3),
    lines: lines({
      hello: [
        ['Miyav. (Tahtanın üstünden kalkmam.)', 'one short lazy meow of a big tomcat, close, indoors'],
        ['Mırr. (Otur bakalım, kucağın boş mu?)', 'a cat purring and ending with a soft questioning chirp'],
      ],
      capture: [
        ['Miyav! (Masadan bir şey düştü, ben yaptım.)', 'a proud loud cat meow right after a small wooden piece falls on a wooden floor'],
        ['Mrrp. (Yuvarlanan her şey benimdir.)', 'a playful cat trill, short'],
      ],
      captured: [
        ['Mıyk? (Ona daha yeni ısınmıştım.)', 'a short surprised high cat squeak, questioning'],
        ['Mrau. (Olsun, zaten uykum vardı.)', 'a low grumpy cat meow that fades into a sigh'],
      ],
      check: [
        ['Miyav! (Şahına kuyruğum değdi.)', 'one sharp demanding cat meow'],
        ['Mırnav. (Kıpırdarsan ben de kıpırdarım.)', 'a cat chattering softly as if watching a bird, then a short meow'],
      ],
      mate: [['Mırrrr. (Şahın üstüne yattım, bitti.)', 'a deep satisfied loud cat purr, close']],
      castle: [['Prrt. (Kutu gibi köşe, tam bana göre.)', 'a happy little cat trill and rustling as it settles into a cardboard box']],
      waiting: [
        ['Hıaaa. (Sen düşün, ben kestiriyorum.)', 'a cat yawning wide with a tiny squeak at the end'],
        ['Mırr mırr. (Rüyamda bile sıra sendeydi.)', 'a sleeping cat purring slowly and softly'],
      ],
      good: [
        ['Miyav. (Fena değil. Kulağımın arkasını kaşı.)', 'a friendly approving cat meow'],
        ['Mrrp! (Bunun için bir gözümü açtım.)', 'a surprised cat chirp, short and bright'],
      ],
      blunder: [
        ['Miyuv? (Bir bıyığım oynadı.)', 'a curious questioning cat meow with rising pitch'],
        ['Mırr. (Yere düşen benimdir, haberin olsun.)', 'a cat purr turning into an excited chirp'],
      ],
      draw: [['Prrr. (İkimiz de uyuyalım, en iyisi.)', 'two cats purring calmly together']],
      win: [
        ['Miyav! (Ödül maması şuraya lütfen.)', 'a hungry insistent cat meowing twice'],
        ['Mırrrr. (Kazandım mı? Ben sadece gerindim.)', 'a cat stretching with a long pleased trill and purr'],
      ],
      loss: [
        ['Mıv. (Dokuz canım var, sekizi duruyor.)', 'a tiny pitiful but cute cat mew'],
        ['Mrau. (Tahta yine de benim yatağım.)', 'a stubborn low cat meow'],
      ],
      treat: [['Şlap şlap. (İçtim. Şimdi sev.)', 'a cat lapping water from a bowl, then a contented purr']],
      double: [['Pıtı pıtı! (Zarlar yuvarlandı, ben kovaladım.)', 'a playful cat chirping while small dice roll and its paws patter on wood']],
      prisoner: [['Mrrau. (Bunu ben buldum, artık benim.)', 'a possessive cat meow with something small in its mouth']],
      blast: [['Fısss! (Kim vurdu o masaya?)', 'a startled cat hissing briefly and jumping away']],
    }),
  },
  {
    id: 'cirak', name: 'Çırak Tufan', short: 'Tufan', drink: 'cay', klasik: 400, style: style(1.1, 0.75, 1.15),
    lines: lines({
      hello: ['Hoş geldiniz! Bugün ben de oynuyorum!', 'Tepsiyi bıraktım, geldim. Nereden başlıyorduk?'],
      capture: ['Aldım! Gördünüz mü, aldım!', 'Bunu almam doğru muydu? Neyse, aldım artık.'],
      captured: ['Aa, o orada duruyordu ya!', 'Tamam, bunu da öğrenmiş oldum.'],
      check: ['Şah mı oldu şimdi bu? Şah!', 'Şah diyorum ama elim titriyor.'],
      mate: ['Mat mı? Ben mi yaptım? Bir daha bakın hele!'],
      castle: ['Rok yaptım! Dün gece çalıştım bunu.'],
      waiting: ['Çayları tazeleyeyim mi o arada?', 'Ben de düşünüyormuş gibi yapayım bari.'],
      good: ['Vay! Bunu defterime yazıyorum.', 'Bunu bana da öğretir misiniz?'],
      blunder: ['Ben olsam ben de öyle oynardım. Eyvah.', 'Bir dakika, sıra bende mi? Şansa bak!'],
      draw: ['Berabere mi? Yenilmedim yani! Oh be!'],
      win: ['Kazandım! Bugün bulaşıklar benden değil!', 'Anneme telefon edebilir miyim?'],
      loss: ['Olsun, geçen sefer daha çabuk yenilmiştim.', 'Çok şey öğrendim, elinize sağlık.'],
      treat: ['Bana mı? İlk defa bana servis yapılıyor!'],
      double: ['Çift geldi! Usta, çift geldi!'],
      prisoner: ['Şimdi bu benim mi oldu? Oldu!'],
      blast: ['Ben hiçbir şeye dokunmadım!'],
    }),
  },
  {
    id: 'simitci', name: 'Simitçi Cemal', short: 'Cemal', drink: 'oralet', klasik: 600, style: style(1, 0.9, 1.35),
    lines: lines({
      hello: ['Sıcak simit, taze oyun! Cemal geldi, yer açın!', 'Tablayı indirdim, sıra geldi tahtaya!'],
      capture: ['Boşta kalan benimdir, susamı da üstünde!', 'Kaptım gitti, gevrek gevrek!'],
      captured: ['Eyvah, tabladan biri eksildi!', 'Götür götür, afiyet olsun!'],
      check: ['Şah geliyor, şah! Kenara çekilin!', 'Şahım da şah, taptaze şah!'],
      mate: ['Mat oldu, mat! Son simit de satıldı!'],
      castle: ['Şahı koydum köşeye, keyfi gelsin neşeye!'],
      waiting: ['Düşün düşün, simit soğur!', 'Sen karar ver, ben bir tur satıp geleyim.'],
      good: ['Ooo, bu hamle fırından yeni çıkmış!', 'Helal olsun, bir simit benden!'],
      blunder: ['Kısmet ayağıma geldi, buyur etmez miyim?', 'Böyle bereketli sabah her gün olmaz!'],
      draw: ['Yarısı sana, yarısı bana, kardeş payı!'],
      win: ['Tabla boşaldı, yüzüm güldü!', 'Kazandım kazandım, sokak sokak duyurdum!'],
      loss: ['Bugün satış yok, yarın yine buradayım!', 'Yenildim ama sesim yerinde!'],
      treat: ['Çok yaşa sen! Bunun yanına bir simit lazım!'],
      double: ['Çift geldi, çifte kavrulmuş geldi!'],
      prisoner: ['Senden çıktı, bana geldi, hayırlısı!'],
      blast: ['Patladı gitti, susamlar havada!'],
    }),
  },
  {
    id: 'taksici', name: 'Taksici Rıza', short: 'Rıza', drink: 'cay', klasik: 800, style: style(1.35, 0.75, 1.15),
    lines: lines({
      hello: ['Selam! Kısa keselim, taksimetre çalışıyor.', 'Arabayı çift sıraya bıraktım, hadi başla!'],
      capture: ['Yol boştu, bastım aldım!', 'Boşluğu gördüm, daldım!'],
      captured: ['Dur yahu, sinyal bile vermedin!', 'Tamam, o da tampon payıydı.'],
      check: ['Şah! Korna yerine geçsin!', 'Şah, şah, şah! Çekil yoldan!'],
      mate: ['Geldik! Mat! Müsait bir yerde in.'],
      castle: ['Şahı çektim garaja, el freni tamam.'],
      waiting: ['Köprü trafiği bile senden hızlı akıyor.', 'Yeşil yandı, yeşil! Hadi!'],
      good: ['Vay, kestirmeyi biliyormuşsun!', 'Bu virajı iyi aldın, helal.'],
      blunder: ['Heh, şimdi yol açıldı!', 'Ters yola girdin galiba, ben sustum.'],
      draw: ['Berabere mi? Yarı yarıya ödeşiriz.'],
      win: ['Vardık! Üstü kalsın!', 'Rekor süre! Navigasyon yarım saat demişti.'],
      loss: ['Yanlış sokağa girdim, hep ondan.', 'Bir el daha, bu sefer çevre yolundan!'],
      treat: ['Sağ ol be! Bardağı torpidoya koyuyorum.'],
      double: ['Çift! İki şeridi birden aldım!'],
      prisoner: ['Bu artık bizim durakta çalışıyor.'],
      blast: ['Egzoz patladı sandım!'],
    }),
  },
  {
    id: 'bakkal', name: 'Bakkal Naciye', short: 'Naciye', drink: 'cay', klasik: 1000, style: style(0.9, 1.1, 1.25),
    lines: lines({
      hello: ['Hoş geldin evladım, defteri açıyorum.', 'Gel otur. Veresiye yok, baştan söyleyeyim.'],
      capture: ['Bunu da hesaba yazdım.', 'Bende bir fazla, sende bir eksik. Tamam.'],
      captured: ['Olmadı bu, kasada açık var.', 'Al evladım, ama borcun olsun.'],
      check: ['Şah. Hesabı şimdi rica edeyim.', 'Şah evladım, gözlüğünü tak da bak.'],
      mate: ['Mat. Toplam bu kadar, altını çizdim.'],
      castle: ['Şahı kasaya koydum, kilidi de çevirdim.'],
      waiting: ['Evladım, alacak mısın, bakıyor musun?', 'Düşün düşün, kuruşu kuruşuna düşün.'],
      good: ['Hesabı benden iyi biliyorsun sen.', 'Aferin, bu alışverişte kâr sende.'],
      blunder: ['Üstünü almadan gidiyorsun evladım.', 'Ben yazdım bir kenara, sonra konuşuruz.'],
      draw: ['Borç yok, alacak yok. Berabere.'],
      win: ['Günün kârı bende. Dükkânı kapatıyorum.', 'Üç kere saydım, kazanmışım.'],
      loss: ['Bu el zarar yazdık. Olur, esnaflık bu.', 'Defteri kapatmıyorum, yarın yine gel.'],
      treat: ['Zahmet ettin evladım, bunu borcundan düşerim.'],
      double: ['Çift geldi. Bugün kampanya var.'],
      prisoner: ['İade yok evladım, bu bende kaldı.'],
      blast: ['Eyvah, bütün raf indi!'],
    }),
  },
  {
    id: 'berber', name: 'Berber Nuri', short: 'Nuri', drink: 'kahve', klasik: 1200, style: style(1, 1.1, 1),
    lines: lines({
      hello: ['Buyurun, koltuk boş! Saç mı, satranç mı?', 'Otur otur, sana ne haberlerim var!'],
      capture: ['Ucundan aldım, belli bile olmaz.', 'Şurası biraz fazlaydı, düzelttim.'],
      captured: ['Ay, kulağın kenarından gitti!', 'Yeniden uzar, dert etme.'],
      check: ['Şah! Başını hafif eğer misin?', 'Şah. Aramızda kalsın, durumu kötü.'],
      mate: ['Şah mat! Sıhhatler olsun!'],
      castle: ['Şahı aynanın önünden aldım, rahat etsin.'],
      waiting: ['Sen düşün, ben mahalleyi anlatayım.', 'Acele yok, makas beklemeyi bilir.'],
      good: ['Ooo, jilet gibi hamle!', 'Bunu yarın bütün mahalle duyar.'],
      blunder: ['Hiç ses etmiyorum, berber sır tutar.', 'Kıpırdama dedim, kıpırdadın.'],
      draw: ['İki taraf da eşit oldu, ustalık bu.'],
      win: ['Kolonya da benden, sıhhatler olsun!', 'Bunu kimseye anlatmam. Belki birkaç kişiye.'],
      loss: ['Aramızda kalsın, bugün makas körmüş.', 'Güzel tıraş ettin beni, helal.'],
      treat: ['Aman ne incesin! Herkese anlatacağım.'],
      double: ['Çift! İki makas birden çalışıyor.'],
      prisoner: ['Koltuk değiştirdi, artık bizden.'],
      blast: ['Fön biraz sert geldi galiba.'],
    }),
  },
  {
    id: 'balikci', name: 'Balıkçı Dursun', short: 'Dursun', drink: 'cay', klasik: 1400, style: style(1.1, 1.15, 0.95),
    lines: lines({
      hello: ['Selam! Ağları attım, bekliyorum.', 'Deniz bugün sakin, tam oyun havası.'],
      capture: ['Hah! Oltaya geldi!', 'Bekledim, bekledim, çektim!'],
      captured: ['Ha ha! Kaçan balık büyük olur!', 'Yem gitti, olta duruyor.'],
      check: ['Şah! Dalga geliyor, tutun!', 'Şah! Misinayı germeye başladım.'],
      mate: ['Mat! Kepçeyi getirin, büyük bu!'],
      castle: ['Şahı limana çektim, fırtına çıksın isterse.'],
      waiting: ['Acele etme, ben yıllardır balık beklerim.', 'Deniz de böyle susar, sonra bir konuşur.'],
      good: ['Ha ha! Sen bu suları biliyorsun!', 'Güzel attın oltayı, maşallah.'],
      blunder: ['Mantar oynadı, ses çıkarmayın.', 'Rüzgâr bana döndü galiba.'],
      draw: ['Deniz kimseye kalmaz. Berabere!'],
      win: ['Kasalar dolu, eve dönüyoruz! Ha ha!', 'Sabreden derviş, balığı da yermiş!'],
      loss: ['Ağ boş çıktı, keyfim dolu.', 'Bugün deniz senden yanaydı, ha ha!'],
      treat: ['Eyvallah! Artık poyraz bile işlemez bana.'],
      double: ['Çift! İki olta birden titredi!'],
      prisoner: ['Ağa takılan artık bizim tekneden.'],
      blast: ['Ha ha! Balıklar bile sıçradı!'],
    }),
  },
  {
    id: 'emekli', name: 'Emekli Hikmet', short: 'Hikmet', drink: 'kahve', klasik: 1600, style: style(0.8, 1.35, 0.9),
    lines: lines({
      hello: ['Hoş geldiniz efendim. Kırk yıldır bu masadayım.', 'Gazeteyi bitirdim, vaktim bol.'],
      capture: ['Bunu da dosyaya kaldıralım.', 'Evrak tamam, alıyorum.'],
      captured: ['Olabilir. Bir nüshası daha vardı.', 'Kayda geçsin, güzel oynadınız.'],
      check: ['Şah efendim. Cevabınızı bekliyorum.', 'Şah. Acele etmeyin, mesai bitti.'],
      mate: ['Mat. Dosya kapanmıştır efendim.'],
      castle: ['Şah yerine geçti, hırkasını da giydi.'],
      waiting: ['Buyurun düşünün, bulmacam yarım zaten.', 'Kırk yıl bekledim, bir hamle daha beklerim.'],
      good: ['İşte buna imzamı atarım.', 'Bunu gazeteye yazmalı, birinci sayfaya.'],
      blunder: ['Bir daha okusaydınız iyi olurdu.', 'Hım. Gözlüğümü silip tekrar bakayım.'],
      draw: ['Berabere. İki imza, bir mühür.'],
      win: ['Sabır, efendim. Hepsi bu.', 'Bugün bulmaca da bitti, oyun da.'],
      loss: ['Tebrik ederim. Yarın aynı saatte?', 'Kırk yılda bir olur, bugün oldu.'],
      treat: ['Zahmet buyurdunuz, çok naziksiniz.'],
      double: ['Çift geldi efendim, usulüne uygun.'],
      prisoner: ['Tayini bizim daireye çıktı.'],
      blast: ['Kulağım çınladı, gazetem uçtu.'],
    }),
  },
  {
    id: 'terzi', name: 'Terzi Sevim', short: 'Sevim', drink: 'salep', klasik: 1800, style: style(0.95, 1.25, 1),
    lines: lines({
      hello: ['Hoş geldiniz, ölçünüzü alayım mı?', 'İğne iplik hazır, başlayalım.'],
      capture: ['Fazlalığı kestim, şimdi oturdu.', 'Ufak bir tadilat yaptım.'],
      captured: ['Dikişim atmış, fark etmemişim.', 'Astarı sağlamdı oysa.'],
      check: ['Şah. Yakanızı biraz daraltıyorum.', 'Şah. İğneye dikkat lütfen.'],
      mate: ['Mat. Son düğmeyi de diktim.'],
      castle: ['Şahı cebe koydum, fermuarını çektim.'],
      waiting: ['İki kere ölçün, bir kere oynayın.', 'Acele dikiş çabuk sökülür, düşünün.'],
      good: ['Ne ince işçilik, bayıldım.', 'Tam bedenine göre bir hamle.'],
      blunder: ['Bir ilmek kaçtı galiba.', 'Ben prova sanmıştım, oynadınız demek.'],
      draw: ['İki kol da aynı boyda. Berabere.'],
      win: ['Ütüsü de bitti, askıya astım.', 'İnce iş, uzun sabır. Teşekkür ederim.'],
      loss: ['Bu elde kumaş da sizden, makas da.', 'Söktüm, yarın yeniden dikerim.'],
      treat: ['Ne zarif bir jest, teşekkür ederim.'],
      double: ['Çift geldi, çift dikiş atarım.'],
      prisoner: ['Astarını değiştirdim, bize uydu.'],
      blast: ['Ah, bütün düğmeler döküldü!'],
    }),
  },
  {
    id: 'ogretmen', name: 'Öğretmen Perihan', short: 'Perihan', drink: 'cay', klasik: 2000, style: style(1.1, 1.15, 1.05),
    lines: lines({
      hello: ['Kitapları kapatın, tahtaya bakın!', 'Hazır mısın? Bu yazılı değil, sözlü.'],
      capture: ['Bunu alırsam geriye ne kalır?', 'Çıkarma işlemi. Elde var bir.'],
      captured: ['Güzel soruydu, ben yanlış yaptım.', 'Eksi bir puan bana.'],
      check: ['Şah. Çözümünü göster bakalım.', 'Şah! Kopya çekmek yok.'],
      mate: ['Şah mat. Soru çözülmüştür.'],
      castle: ['Önce güvenlik. Bu konu sınavda çıkar.'],
      waiting: ['Acele etme, soruyu bir daha oku.', 'Parmak kaldırmana gerek yok, oyna.'],
      good: ['Aferin! Yıldızlı pekiyi.', 'İşte bu! Gidiş yolundan da tam puan.'],
      blunder: ['Bir kontrol et derdim, ama oynadın.', 'Kırmızı kalemim kendiliğinden açıldı.'],
      draw: ['Denklemin iki tarafı eşit. Berabere.'],
      win: ['Ders bitti. Ödev: bu oyunu incele.', 'Kazandım, ama sen de geliştin.'],
      loss: ['Öğrenci öğretmeni geçmiş, ne güzel!', 'Bu sefer ödev bana kaldı.'],
      treat: ['Teneffüs oldu demek, teşekkür ederim!'],
      double: ['Çift! Bunu hesaplamıştım.'],
      prisoner: ['Nakil öğrencimiz geldi, hoş geldin.'],
      blast: ['Deney tamam, sınıfı havalandırın!'],
    }),
  },
  {
    id: 'hakim', name: 'Hâkim Turgut', short: 'Turgut', drink: 'kahve', klasik: 2300, style: style(0.95, 1.3, 1),
    lines: lines({
      hello: ['Oturum açılmıştır. Buyurun.', 'Taraflar hazır. Duruşmaya başlayalım.'],
      capture: ['El konulmasına karar verildi.', 'Delil olarak dosyaya alınmıştır.'],
      captured: ['İtirazınız kabul edildi.', 'Karara itirazım yok.'],
      check: ['Şah. Savunmanızı dinliyorum.', 'Şah. Söz sizde.'],
      mate: ['Mat. Karar kesindir.'],
      castle: ['Şah koruma altına alınmıştır.'],
      waiting: ['Mahkeme sabırla bekliyor.', 'Süre verilmiştir. Düşününüz.'],
      good: ['Güçlü bir savunma. Tutanağa geçsin.', 'Gerekçesi sağlam bir hamle.'],
      blunder: ['Bu beyanınız aleyhinize kullanılabilir.', 'Emin misiniz? Tutanağa geçti bile.'],
      draw: ['Taraflar sulh olmuştur.'],
      win: ['Gereği düşünüldü: kazandım.', 'Dava kapanmıştır. Dostluk bakidir.'],
      loss: ['Kararı temyiz etmiyorum. Haklısınız.', 'Adalet yerini buldu, tebrik ederim.'],
      treat: ['Rüşvet saymıyorum, afiyetle içerim.'],
      double: ['Çift gelmiştir. Kayda geçsin.'],
      prisoner: ['Taraf değiştirmesi uygun görüldü.'],
      blast: ['Salonda gürültü istemem!'],
    }),
  },
  {
    id: 'kahveci', name: 'Kahveci Nazmi', short: 'Nazmi', drink: 'kahve', klasik: 3000, style: style(1.1, 1.2, 1.05),
    lines: lines({
      hello: ['Hoş geldin. Burada herkes önce bir oturur.', 'Ocak yanıyor, tahta kurulu. Buyur.'],
      capture: ['Bunu kaç kere gördüm bu masada.', 'Köpüğü gibi, üstünden aldım.'],
      captured: ['Olsun, dükkân benim.', 'Vay! Bunu yapan az çıkar.'],
      check: ['Şah. Taşmadan bak derim.', 'Şah. Yavaş, kahve sıcak.'],
      mate: ['Mat. Fincanı kapat, falına bakayım.'],
      castle: ['Herkes yerini bilir, şah da bildi.'],
      waiting: ['Acele etme, kapanışa daha çok var.', 'Bu masa ne düşünenler gördü.'],
      good: ['Bak bunu duvara asarım.', 'Elli yıldır böylesini az gördüm.'],
      blunder: ['Telve de bazen yanlış gösterir.', 'Kahven soğudu, aklın ona gitti.'],
      draw: ['Berabere. İki kahve, tek hesap.'],
      win: ['Üzülme, bu duvarlar benden yana.', 'Güzel oyundu. Bir kahve daha?'],
      loss: ['Dükkânın anahtarı sende artık.', 'Bunu görmek için elli yıl bekledim.'],
      treat: ['Kendi dükkânımda bana ikram! Bak sen!'],
      double: ['Çift geldi, uğurlu masa burası.'],
      prisoner: ['Bu masaya oturan bizden olur.'],
      blast: ['Cezve taştı sandım, meğer buymuş.'],
    }),
  },
  {
    id: 'kalfa', name: 'Kalfa Selim', short: 'Selim', drink: 'cay', klasik: null, style: style(1.3, 0.9, 1),
    lines: lines({
      hello: ['Hoş geldin, bugün formdayım!', 'Otur, ilk tur benden!'],
      capture: ['Boş bırakmışsın, ben de aldım.', 'Aldım. İçecekler benden, üzülme.'],
      captured: ['Onu yem diye koymuştum, valla.', 'Helal olsun, iyi gördün.'],
      check: ['Şah. Yavaş yavaş kalk bakalım.', 'Şah! Daha yeni ısınıyorum.'],
      mate: ['Mat. Eline sağlık, güzel direndin.'],
      castle: ['Şah sağlamda, şimdi hücum!'],
      waiting: ['Düşün düşün, masa bizim.', 'Sen karar verene kadar bir dolap çakarım.'],
      good: ['Vay, bunu ustama anlatayım!', 'Bak bu hamleye içecek ısmarlanır.'],
      blunder: ['Kapıyı açık bırakırsan girerim.', 'Buyur dedin, geldim işte.'],
      draw: ['Berabere. İkimiz de ustayız demek.'],
      win: ['Bugün günümdeymişim. Bir el daha?', 'Kazanan ısmarlar, gel!'],
      loss: ['Usta duymasın bunu.', 'Bugün sen iyiydin. Yarın görüşürüz.'],
      treat: ['Olmaz, ben ısmarlayacaktım! Neyse, sağ ol.'],
      double: ['Çift! Elim sıcak bugün!'],
      prisoner: ['Bizim takıma hoş geldi!'],
      blast: ['Vay, ortalığı dağıttık!'],
    }),
  },
  {
    id: 'usta', name: 'Usta Rasim', short: 'Rasim', drink: 'cay', klasik: null, style: style(0.85, 1.35, 0.9),
    lines: lines({
      hello: ['Hoş geldin. Başla.', 'Az laf, çok hamle.'],
      capture: ['O orada durmazdı.', 'Aldım. Kusura bakma.'],
      captured: ['Bunu güzel gördün.', 'Kırk yılın başı ben de kaçırırım.'],
      check: ['Şah, evlat.', 'Şah. Sakin ol, yolu var.'],
      mate: ['Mat. İyi oyundu.'],
      castle: ['Önce ev, sonra iş.'],
      waiting: ['Acelesi olan tavla oynasın.', 'İyi düşün. Değer.'],
      good: ['Hım. Temiz iş.', 'Bunu çırağa göstereceğim.'],
      blunder: ['Benim ustam olsa kızardı.', 'Ölçmeden kestin.'],
      draw: ['Denk geldik. Güzel.'],
      win: ['Oyun güzeldi, kazanan bahane.', 'Bitti. Eline sağlık.'],
      loss: ['Boynuz kulağı geçti, sevindim.', 'Yenildim, ama güzel yenildim.'],
      treat: ['Eksik olma. Tam vaktinde.'],
      double: ['Çift geldi, olur.'],
      prisoner: ['İyi malzeme ziyan edilmez.'],
      blast: ['Toz duman. Süpürün.'],
    }),
  },
  {
    id: 'ocakci', name: 'Ocakçı Zeynel', short: 'Zeynel', drink: 'cay', klasik: null, style: style(0.8, 1.3, 1),
    lines: lines({
      hello: ['Hoş geldin, su yeni kaynadı!', 'Bir demlensin, öyle başlayalım.'],
      capture: ['Demini almıştı, ben de aldım.', 'Bu bana, çaylar size.'],
      captured: ['Taştı gitti, altını kısmadım.', 'Ocağa bakarken yapmayın bunu!'],
      check: ['Şah! Su kaynadı, haberin olsun.', 'Şah. Biraz sıcak oldu oralar.'],
      mate: ['Mat! Altını kapatıyorum artık.'],
      castle: ['Şahı ocağın yanına çektim, üşümesin.'],
      waiting: ['Bu düşünmeye iki demlik gider.', 'Sen düşün, ben suyu tazeleyeyim.'],
      good: ['Tavşan kanı gibi hamle!', 'Oh, tam kıvamında oynadın.'],
      blunder: ['Bu biraz açık olmuş, demlenmemiş.', 'Bardağı devirdin, dur bez getireyim.'],
      draw: ['Yarısı dem, yarısı su. Berabere.'],
      win: ['Kazandım! Bugün çaylar duble.', 'Ağır ateş iyidir, gördün mü?'],
      loss: ['Olsun, ocak bende ya.', 'Oyunu kaybettim, demliği kaybetmedim.'],
      treat: ['Bana ikram eden de çıktı ya, sağ ol!'],
      double: ['Çift geldi, duble çay gibi!'],
      prisoner: ['Aynı demlikten içiyor artık.'],
      blast: ['Tüp değil, telaş etmeyin!'],
    }),
  },
  {
    id: 'garson', name: 'Garson Melike', short: 'Melike', drink: 'limonata', klasik: null, style: style(1.15, 0.9, 1.25),
    lines: lines({
      hello: ['Hoş geldiniz! Şah mı alırsınız, mat mı?', 'Tepsiyi bıraktım, beş dakikam var!'],
      capture: ['Boşları alıyorum!', 'Bunu kaldırıyorum, bitmiş galiba.'],
      captured: ['O masa rezerveydi ama!', 'Tamam, o servis dışı kaldı.'],
      check: ['Şah geldi, kime bırakayım?', 'Dikkat, sıcak geliyor! Şah!'],
      mate: ['Mat! Hesabı getireyim mi?'],
      castle: ['Şahı cam kenarına aldım, orası sakin.'],
      waiting: ['Karar verince seslenin, buradayım.', 'Menüye uzun uzun bakanı severim.'],
      good: ['Şefin tavsiyesi gibi hamle!', 'Buna bahşiş verilir işte.'],
      blunder: ['Sipariş mutfağa gitti, değişmez artık.', 'Bunu gerçekten istediniz mi? Peki!'],
      draw: ['Hesabı bölüştük. Berabere!'],
      win: ['Hem servis yaptım hem kazandım!', 'Tepsiyi düşürmeden kazandım, alkış!'],
      loss: ['Bu elin hesabı benden.', 'Yine bekleriz! Rövanşı da bekleriz!'],
      treat: ['Bana servis ha? Bunu çerçeveletirim!'],
      double: ['Çift! İkisini de hemen getiriyorum!'],
      prisoner: ['Masa değiştirdi, bize geçti.'],
      blast: ['Bütün bardaklar gitti, kim ödüyor?'],
    }),
  },
  {
    id: 'dayi', name: 'Dayı Kadir', short: 'Kadir', drink: 'kahve', klasik: null, style: style(1.1, 0.95, 1, 1),
    lines: lines({
      hello: ['Gel yeğenim, otur, anlatacaklarım var.', 'Ooo, kimler gelmiş! Tespihi bırakayım.'],
      capture: ['Yeğenim, öyle bırakılır mı orada?', 'Bizim zamanımızda da alırlardı bunu.'],
      captured: ['Vay! Bunu bir kenara yazdım yeğenim.', 'Aferin yeğenim, iyi yakaladın.'],
      check: ['Şah yeğenim, gözünü seveyim dikkat et.', 'Şah! Tespihi bıraktım, ciddiyim.'],
      mate: ['Mat oldu yeğenim. Üzülme, ben de çok oldum.'],
      castle: ['Rok yaptım. Belim de rahatladı.'],
      waiting: ['Gençken bir hamle bekledim, bıyığım ağardı.', 'Sen düşün, ben askerliği anlatayım.'],
      good: ['Kime çekmiş bu? Bana, tabii!', 'Maşallah, gözlerim doldu.'],
      blunder: ['Gençlikte ben de çok yaptım bunu.', 'Görmedim say, ama gördüm.'],
      draw: ['Berabere. Dayı yeğen yenişemedik.'],
      win: ['Dayınız daha ölmedi!', 'Bunu bayramda herkese anlatırım.'],
      loss: ['Gençler oynamış, bize alkış düşer.', 'Gözlüğüm yanımda değildi, yaz bir kenara.'],
      treat: ['Çok yaşa, dayının gönlünü aldın.'],
      double: ['Çift! Tavladan kalma alışkanlık.'],
      prisoner: ['Gel yeğenim, sen de bizdensin artık.'],
      blast: ['Bayramda bile böyle patlamazdı yeğenim!'],
    }),
  },
];

export const CAST_IDS: readonly CastId[] = CAST.map((x) => x.id);
const byId = new Map<string, CastMember>(CAST.map((x) => [x.id, x]));
export const castOf = (id: CastId): CastMember => byId.get(id)!;
export const isCast = (x: unknown): x is CastId => typeof x === 'string' && byId.has(x);

/**
 * What the players choose from, so that everyone has a face too (docs/CAST.md, section 6). One person at a time each.
 * Pictures: `/kadro/oyuncu-<id>.webp` and `-kucuk.webp`.
 */
export const FACES = [
  'astronot', 'korsan', 'dedektif', 'ninja', 'sovalye', 'buyucu', 'robot', 'rockci', 'asci', 'kaptan', 'baykus', 'panda',
] as const;
export type FaceId = (typeof FACES)[number];
export const isFace = (x: unknown): x is FaceId => (FACES as readonly unknown[]).includes(x);

/** One line for the moment, not one of `lately`; null when all of them have just been said. `dice` is 0..1. */
export function lineFor(who: CastId, moment: Moment, lately: readonly string[], dice: number): CastLine | null {
  const fitting = castOf(who).lines.filter((x) => x.moment === moment && !lately.includes(`${who}/${x.id}`));
  return fitting[Math.floor(dice * fitting.length)] ?? null;
}
/** The name of a line everywhere: on the wire and, under `/ses/` and with `.mp3`, of its recording. */
export const lineKey = (who: CastId, line: CastLine): string => `${who}/${line.id}`;
