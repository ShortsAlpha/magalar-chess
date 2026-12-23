import { COLLAPSE, COOP, HILL, REALTIME, SECRET } from './tuning';
import type { ModeId, ModeInfo, TeamMode, TileId, TileInfo } from './types';

const TEAMS: TeamMode[] = ['ffa', '2v2', '3v3', '2v2v2'];

/** Modes that are not released yet: the lobby hides them and the server refuses them. Take one off the list to release it. */
export const UNFINISHED: readonly ModeId[] = ['zar', 'esir', 'barut'];

export const MODES: Record<ModeId, ModeInfo> = {
  meydan: {
    id: 'meydan', name: 'Meydan', tagline: 'Sırayla oyna, son kalan şah kazanır.',
    how: [
      'Sıra sana gelince bir taş oyna. Çayın biterse sıran geçer.',
      'Şah yenmez. Tehdit altındaki şahını kurtaramazsan mat olursun.',
      'Mat olan elenir, kalan taşları taşa döner.',
    ],
    tempo: 'turn', army: 'full', minSeats: 3, maxSeats: 6, teams: TEAMS,
  },
  simsek: {
    id: 'simsek', name: 'Şimşek', tagline: 'Sıra yok. Her taş oynadıktan sonra soğur.',
    how: [
      `İstediğin an, istediğin taşı oyna. İnen taş ${REALTIME.cooldownMs / 1_000} saniye dinlenir.`,
      'Havadaki taş yenmez, indiği yerdeki rakibi yer.',
      `Şahın tehdit altındaysa ${REALTIME.checkMs / 1_000} saniyen var, kurtaramazsan mat.`,
    ],
    tempo: 'realtime', army: 'full', minSeats: 2, maxSeats: 6, teams: TEAMS,
  },
  cokus: {
    id: 'cokus', name: 'Çöküş', tagline: 'Tahta kenardan dökülüyor. Ortaya kaç.',
    how: [
      `Kenar ${COLLAPSE.firstCrackRound}. turda çatlamaya başlar, çatlayan halka birkaç tur sonra düşer.`,
      'Düşen karede ne varsa gider, şah da dahil.',
      'Mat olan da elenir. Son kalan şah kazanır.',
    ],
    tempo: 'turn', army: 'full', minSeats: 2, maxSeats: 6, teams: TEAMS,
  },
  istaka: {
    id: 'istaka', name: 'Istaka', tagline: 'Istakandaki güç taşlarını hamlenden önce oyna.',
    how: [
      'İki turda bir güç taşı çekersin, elinde en çok 4 tane durur.',
      'Turunda bir güç taşı oynayabilirsin, sonra hamleni yap.',
      'Rakiplerin kaç taşın olduğunu görür, hangileri olduğunu görmez.',
    ],
    tempo: 'turn', army: 'full', minSeats: 2, maxSeats: 6, teams: TEAMS,
  },
  gizli: {
    id: 'gizli', name: 'Gizli Hamle', tagline: 'Herkes gizlice seçer, hamleler aynı anda açılır.',
    how: [
      `${SECRET.planMs / 1_000} saniyede en çok ${SECRET.movesPerRound} hamle seç, sonra "Hazır" de.`,
      'Aynı kareye inen taşlar kırılır, yalnız şah sağ kalır. Hedefin kaçtıysa boş kareye inersin.',
      'Şahın tehdit altındaysa ilk hamlen onu kurtarmalı. Kurtuluş yoksa mat.',
    ],
    tempo: 'secret', army: 'full', minSeats: 2, maxSeats: 6, teams: TEAMS,
  },
  taht: {
    id: 'taht', name: 'Taht', tagline: 'Ortayı tut, puanı topla. Yenen taş geri gelir.',
    how: [
      `Ortada en çok taşı olan her saniye 1 puan alır. ${HILL.target} puana ilk varan ya da ${HILL.limitMs / 60_000} dakika sonunda önde olan kazanır.`,
      `Bir şahı ${REALTIME.checkMs / 1_000} saniye tehdit altında tutan mat eder: ${HILL.kingPoints} puan, şah evine döner.`,
      `Kimse elenmez, yenen taş ${HILL.respawnMs / 1_000} saniyede geri gelir.`,
    ],
    tempo: 'realtime', army: 'full', minSeats: 2, maxSeats: 6, teams: TEAMS,
  },
  caydanlik: {
    id: 'caydanlik', name: 'Çaydanlık', tagline: 'Hep birlikte çaydanlığı dalgalara karşı koruyun.',
    how: [
      `Her tur ${COOP.playerMs / 1_000} saniyede ${COOP.movesPerSeat} hamle yaparsın, sıra beklemezsin.`,
      'Çaydanlığın yanına varan düşman bir sonraki tur ona vurur.',
      `${COOP.waves} dalgayı atlatın. Çaydanlık kırılırsa çaylar hepinizden.`,
    ],
    tempo: 'coop', army: 'guard', minSeats: 1, maxSeats: 6, teams: ['ffa'],
  },
  zar: {
    id: 'zar', name: 'Zar', tagline: 'Zarda hangi taş gelirse onu oynarsın. Çift gelirse iki hamle.',
    how: [
      'Sıra sana gelince iki zar atılır, her yüzünde bir taş var. İkisinden birini oyna.',
      'Çift gelirse o taşla iki hamle yaparsın.',
      'Şahın tehdit altındaysa zar sayılmaz, istediğin taşla kurtar.',
    ],
    tempo: 'turn', army: 'full', minSeats: 2, maxSeats: 6, teams: TEAMS,
  },
  esir: {
    id: 'esir', name: 'Esir', tagline: 'Yediğin taş ıstakana gelir, sonra senin taşın olarak masaya iner.',
    how: [
      'Yediğin taş esir olur. Takım oyununda esir ortağına gider.',
      'Hamle yapmak yerine bir esiri kendi yarındaki boş bir kareye koyabilirsin.',
      'Konan taş araya girebilir ama iner inmez şah çekemez.',
    ],
    tempo: 'turn', army: 'full', minSeats: 2, maxSeats: 6, teams: TEAMS,
  },
  barut: {
    id: 'barut', name: 'Barut', tagline: 'Her yemede patlama olur, yanındakiler de gider.',
    how: [
      'Taş yiyen de yenen de patlar, çevresindeki taşları da götürür.',
      'Yandaki piyonlara ve şahlara bir şey olmaz. Şah yerse patlamaz.',
      'Şahın tek başına kalırsa oyundan çıkarsın.',
    ],
    tempo: 'turn', army: 'full', minSeats: 2, maxSeats: 6, teams: TEAMS,
  },
};

export const TILES: Record<TileId, TileInfo> = {
  buz: { id: 'buz', name: 'Buz', text: 'Bir rakip taşı 2 tur dondur. Şah donmaz.', picks: 1, endsTurn: false },
  bomba: { id: 'bomba', name: 'Bomba', text: 'Taşlarından en çok 3 adım öteye bomba koy. Sıra sana dönünce patlar, şahlara işlemez.', picks: 1, endsTurn: false },
  isinlan: { id: 'isinlan', name: 'Işınlan', text: 'Bir taşını 4 adım içindeki boş kareye ışınla. Turun biter.', picks: 2, endsTurn: true },
  kalkan: { id: 'kalkan', name: 'Kalkan', text: 'Bir taşın ilk saldırıyı geri püskürtür. Şaha takılmaz.', picks: 1, endsTurn: false },
  cift: { id: 'cift', name: 'Çift Hamle', text: 'Bu tur iki ayrı taş oyna. Şahın ikisinden sonra da güvende olmalı.', picks: 0, endsTurn: false },
  takas: { id: 'takas', name: 'Takas', text: 'İki taşının yerini değiştir.', picks: 2, endsTurn: false },
  ajan: { id: 'ajan', name: 'Ajan', text: 'Taşının yanındaki rakip piyonu kendine kat. Turun biter.', picks: 1, endsTurn: true },
  terfi: { id: 'terfi', name: 'Terfi', text: 'Bir piyonun at, fil ya da kale olur. Hangisi, şansına.', picks: 1, endsTurn: false },
  cukur: { id: 'cukur', name: 'Çukur', text: 'Boş bir kareyi tahtadan düşür. Geri gelmez.', picks: 1, endsTurn: false },
  asir: { id: 'asir', name: 'Taş Aşır', text: 'En çok güç taşı olan rakipten rastgele birini al.', picks: 0, endsTurn: false },
};

export function teamModesFor(mode: ModeId, seatCount: number): TeamMode[] {
  const seats: Record<TeamMode, number> = { ffa: seatCount, '2v2': 4, '3v3': 6, '2v2v2': 6 };
  return MODES[mode].teams.filter((t) => seats[t] === seatCount);
}

/** Default team of a seat: teammates sit alternately. In Çaydanlık everyone is on team 0. */
export function teamOf(mode: ModeId, teams: TeamMode, seat: number): number {
  if (MODES[mode].tempo === 'coop') return 0;
  return teams === 'ffa' ? seat : seat % (teams === '2v2v2' ? 3 : 2);
}
