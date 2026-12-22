/**
 * What the coffee grounds say. One or two sentences in the voice of the coffeehouse fortune teller, always about chess.
 * Everyone at the table works out the same text from the game and the seat, so no message is needed.
 */

/** How the game went for the one whose cup it is. `early`: first to go out of three or more. */
export type Fate = 'won' | 'early' | 'last' | 'long' | 'draw' | 'saved' | 'broken';

export const FORTUNES: Record<Fate, readonly string[]> = {
  won: [
    'Fincanda bir at görüyorum; L çizip geliyor, ama arkası açık. Bu el kimse görmedi, sonraki elde arkanı kolla.',
    'Dibinde kocaman bir şah duruyor, etrafı bomboş. Kazanmışsın ama konuşacak kimse bırakmamışsın.',
    'Bir kale görüyorum, ışığı yanıyor, içeriden fısıltı geliyor. Rövanş konuşuyorlar, haberin olsun.',
    'Telvede dümdüz bir yol var, ucunda taç. Yalnız taç biraz büyük gelmiş, sonraki elde kulaklarına düşmesin.',
    'Sana dikilmiş gözler çıktı. Nazar sanma, bir sonraki hamleni ezberlemeye çalışıyorlar.',
    'Vezirin fincanın kenarına oturmuş, ayaklarını sallıyor. Çok koşturmuşsun, lokumun yarısını ona ver.',
    'Bir piyon görüyorum, göğsünü gere gere yürüyor. Herkese “bu eli ben aldım” diyecek. Bozma, öyle bilsin.',
    'Telve kabarmış, şans senden yana. Ama şans da at gibidir, düz gidiyor sanırsın, bir bakmışsın yana sapmış.',
    'Fincanın içi tertemiz, şahın bu gece rahat uyur. Tıkırtı duyarsan korkma, piyonlar kutuya diziliyor.',
    'Bir fil görüyorum, çaprazdan göz kırpıyor. “O parlak hamle biraz da elinin kaymasıydı” diyor. Aramızda kalsın.',
  ],
  early: [
    'Kahven soğumadan şahın paltosunu giymiş. Üzülme, erken çıkan yağmura yakalanmaz.',
    'Burada aceleci bir vezir var, kapıyı çalmadan içeri girmiş. Sonraki elde önce atları yolla, onlar adres sorar.',
    'Kısacık bir yol çıktı, ucu dönüyor. Sonraki elde şahını yine bu masada görüyorum, bu kez terliklerini de getirmiş.',
    'Bir şah görüyorum, tek başına hava almaya çıkmış. Sonraki elde piyonlar koluna girsin.',
    'Telvede bir fil uyuyakalmış, hem de başladığı karede. Sonraki elde onu uyandır, bak oyun nasıl uzuyor.',
    'Dibinde küçük bir kapı var, şahın oradan çıkmış. Kapı kilitli değil, yeni elde aynı yerden girer.',
    'Fincan açık söylüyor: gözün görüyor, elin önden gidiyor. Sonraki elde önce bir yudum, sonra hamle.',
    'Burada küskün bir at var. “Beni çağırmadı ki” diyor. Gönlünü al, sonraki elde ahırdan ilk o çıksın.',
  ],
  last: [
    'Uzun bir masa görüyorum, ucunda sen, hâlâ “kaleyi oraya oynamayacaktım” diyorsun. Bırak artık, kale unuttu bile.',
    'Bir piyon görüyorum, düşmüş ama gülüyor. Üç vakte kadar vezir olacakmış, sana da selamı var.',
    'Telvede ters duran bir kale çıktı. Hayra yorulur: bundan aşağısı yok, yol hep yukarı.',
    'Bir at görüyorum, dönüp dolaşıp kendi izine basmış. Sonraki elde ona bir yön göster, gerisini o bilir.',
    'Fincan diyor ki taşları sen dağıtmışsın, onlar toplamış. Ama güzel dağıtmışsın, eline sağlık.',
    'Şahın fincanın dibinden el sallıyor. “Ben iyiyim, sen vezire göz kulak ol” diyor.',
    'Bir fil çıktı, yanlış çaprazda bekliyor, utandığından kimseye soramamış. Sonraki elde elinden tut.',
    'Burada boş bir kare görüyorum, tam ortada. Bütün gece seni beklemiş. Yeni elde ilk oraya uğra.',
  ],
  long: [
    'Fincanda dört mevsim var, şahın dördünde de kaçıyor. Bu ayaklarla sonraki elde sana kimse yetişemez.',
    'Yorgun bir şah görüyorum, ayakkabılarını çıkarmış. Bu kadar yol yürüyen şah az çıkar, bir sandalye çekin.',
    'Taç şuracıkta duruyor, parmağının ucunda. Bir hamlelik yol kalmış, onu da sonraki ele saklamışsın.',
    'İki kale sırt sırta vermiş, geceyi öyle geçirmiş. Sonraki elde de ayırma, alışmışlar birbirine.',
    'Telve ağır ağır çökmüş. Senin şah da öyle yürüyor: önce bekletiyor, sonra yakıyor.',
    'Bir piyon görüyorum, son sıraya iki adım kala oturmuş, soluklanıyor. Sonraki elde ona mola verdirme.',
    'Burada piyondan örülmüş bir duvar var, ortasında bir delik. O delikten bir fil bakıyor, bilmiş ol.',
    'Yol ikiye ayrılmış, biri ata gidiyor, biri kaleye. Sen ikisini birden istemişsin, şahın da ortada kalmış.',
    'Vezirinle şahının arası açık çıktı. Dargınlık yok, araya bir at girmiş, çıkmak bilmiyor.',
    'Bir kalabalık görüyorum, herkes birbirinin taşını topluyor, sen kenarda kahveni içiyorsun. En güzel hamlen buymuş.',
  ],
  draw: [
    'İki şah görüyorum, karşı karşıya oturmuş, aynı lokuma bakıyorlar. Yarısı senin, yarısı onun.',
    'Fincanın iki yanı da aynı çıktı, birinde bir at, ötekinde bir at. Kahve bile taraf tutmamış.',
    'Telvede bir ip var, iki ucundan iki at çekiyor. İp sağlam, atlar inatçı. Bunu ancak bir el daha çözer.',
    'İki piyon burun buruna gelmiş, ikisi de “önce siz” diyor. Bu oyun nezaketten bitmemiş.',
    'Bir terazi çıktı, bir kefesinde fil, ötekinde at. Ustalar yıllardır tartışır, siz bir akşamda bağlamışsınız.',
    'Boş bir tahta görüyorum, üstünde iki şah volta atıyor. Taşlar gitmiş, sohbet kalmış.',
  ],
  saved: [
    'Fincanın dibine çaydanlık oturmuş, kapağı yerinde. Şahlar etrafında, omuz omuza. Bu fincanı kimse yıkamasın.',
    'Kapıda bir kalabalık görüyorum, geldikleri gibi dönüyorlar. Bir at arkalarından bakıyor, pek gururlu.',
    'Telvede tüten bir ocak var, başında bir piyon nöbette. Boyuna bakma, bu gece demliği o bekledi.',
    'Bir kale görüyorum, sırtını çaydanlığa dayamış, ısınıyor. Hakkıdır, bütün gece ayaktaydı.',
    'Fincanda dalga dalga bir deniz, ortasında kuru bir ada. Adada bir vezir çay koyuyor. İş tamam demektir.',
    'Bir fil çıktı, kenara çekilmiş, herkese yol veriyor. Kapıyı tutan da oydu, kimse görmedi. Bir teşekkür et.',
  ],
  broken: [
    'Çaydanlık çatlamış ama demi duruyor. Şahlar dağılmasın, ocakta yeni su kaynıyor.',
    'Kapıdan bir kalabalık girmiş, hem de ayakkabıyla. Sonraki elde eşiğe bir kale koyun, terlik versin.',
    'Telvede bir at görüyorum, yanlış dalgaya koşmuş. Niyeti iyiymiş, sonraki elde yolu sen gösterirsin.',
    'Fincanın dibi kalabalık, her köşeden bir taş gelmiş. Az kişiyle çok çay korumuşsunuz, eline sağlık.',
    'Yorgun bir piyon oturuyor burada, elinde bir çaydanlık kulpu. “Bir el daha” diyor, gözü dönmüş.',
    'Bir fincan daha görüyorum, onu da birlikte içiyorsunuz. Bu sefer fil çaydanlığın başından ayrılmıyor.',
  ],
};

/** The same number for the same text everywhere (FNV-1a). */
export function spell(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Neighbouring seats never get the same text: every list is at least as long as a table has seats. */
export function fortune(gameId: string, seat: number, fate: Fate): string {
  const list = FORTUNES[fate];
  return list[(spell(gameId) + seat) % list.length]!;
}
