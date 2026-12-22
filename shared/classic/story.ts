import { chances, explain, isError, type Scene } from './coach';
import { netOf, offer, quiet, type Net } from './motifs';
import { colorOf } from './review';
import * as tr from './tr';
import type { Color, EndReason, GameResult, GamePlayer } from './types';
import { losing, mv, standing } from './voice';

/** The whole game in four to six sentences: opening, who stood better, the turns, the end. Neutral, with names. */
export interface Ending { white: Pick<GamePlayer, 'name'>; black: Pick<GamePlayer, 'name'>; result: GameResult; reason: EndReason }

const moveNumber = (s: Scene, ply: number) => s.positions[ply]!.full;
/** What the coach says a move costs is said as a fact only if the game really went that way. */
function reallyLost(s: Scene, ply: number, claim: Net | undefined): Net | null {
  if (!claim || claim.taken >= 0) return null;
  const side = colorOf(s.review, ply);
  for (let i = ply + 1; i < Math.min(s.steps.length, ply + 8); i++) {
    if (!quiet(s.steps[i]!.after, s.steps[i + 1]?.move)) continue;
    const net = netOf(s.steps.slice(ply, i + 1), side);
    if (net.taken <= Math.min(-1, claim.taken + 1) && net.lost.length && !net.theirs.length) return net;
  }
  return null;
}

export function storyOf(s: Scene, end: Ending): string[] {
  const { review, steps } = s;
  const name = (c: Color) => (c === 'w' ? end.white.name : end.black.name);
  const san = (i: number) => mv(review.plies[i]!.san);
  const white = chances(s);
  /** -3 … 3 from White's side after so many half-moves. */
  const lead = (i: number) => standing(white[i] ?? 50) - 3;
  const n = review.plies.length;
  const out: string[] = [];

  // Opening
  const book = review.opening;
  if (book && book.plies >= 2) {
    const left = n > book.plies ? ` Kitaptan ilk çıkan, ${moveNumber(s, book.plies)}. hamlede ${san(book.plies)} oynayan ${name(colorOf(review, book.plies))} oldu.` : '';
    out.push(`Açılış: ${tr.openingName(book.name)}.${left}`);
  } else if (n) out.push(`Oyun daha baştan bilinen açılışların dışına çıktı.`);

  // The turns
  const turns = review.moments
    .filter((i) => review.plies[i]!.cls === 'brilliant' || (isError(review.plies[i]!.cls) && review.plies[i]!.loss >= 9))
    .map((i) => ({ i, x: review.plies[i]!.cls === 'brilliant' ? 40 : review.plies[i]!.loss }))
    .sort((a, b) => b.x - a.x).slice(0, 3).map(({ i }) => i).sort((a, b) => a - b);

  // Where the opening led, unless a turn already tells that.
  const calm = Math.min(review.middlegame ?? review.endgame ?? 20, 24, n - 1);
  if (calm > 6 && (!turns.length || turns[0]! >= calm)) {
    const l = lead(calm);
    out.push(l === 0 ? 'Açılıştan iki taraf da dengede çıktı.' : `Açılıştan ${name(l > 0 ? 'w' : 'b')} ${Math.abs(l) === 1 ? 'biraz önde' : 'açık üstün'} çıktı.`);
  }

  turns.forEach((i, k) => {
    const p = review.plies[i]!, c = colorOf(review, i), foe: Color = c === 'w' ? 'b' : 'w';
    const sign = c === 'w' ? 1 : -1;
    const was = lead(i) * sign, is = lead(i + 1) * sign;
    const when = `${moveNumber(s, i)}. hamlede`;
    if (p.cls === 'brilliant') {
      const gift = offer(steps[i]!);
      const what = gift ? tr.piece(gift.piece.piece.t, 'acc', 'theirs') : 'bir taşını';
      out.push(`${tr.cap(when)} ${name(c)}, ${san(i)} ile ${what} feda etti${is >= 2 ? ' ve ipleri eline aldı' : is === 1 ? ' ve öne geçti' : ''}.`);
      return;
    }
    const coach = explain(s, i, c);
    const mated = coach.motif === 'mate' || coach.motif === 'backRank';
    const gone = mated ? null : reallyLost(s, i, coach.net);
    const what = gone ? ` ${losing(gone, false)} kaybetti` : mated ? ' mat ağına girdi' : p.cls === 'miss' ? ' eline geçen fırsatı geri verdi' : p.cls === 'blunder' ? ' büyük bir hata yaptı' : p.cls === 'mistake' ? ' hata yaptı' : ' küçük bir hata yaptı';
    const then = mated ? '' : was > 0 && is < 0 ? `; üstünlük ${tr.dative(name(foe))} geçti`
      : was > 0 && is === 0 ? '; üstünlüğü eridi' : was > 0 ? '; yine de önde kaldı'
        : was === 0 && is < 0 ? `; ${name(foe)} öne geçti` : is <= -2 ? `; ${name(foe)} farkı açtı` : '';
    out.push(`${k && k === turns.length - 1 ? 'Son dönüm noktası: ' : ''}${k && k === turns.length - 1 ? when : tr.cap(when)} ${name(c)}, ${san(i)} ile${what}${then}.`);
  });

  // How often the lead changed
  let changes = 0, holder = 0;
  for (let i = 0; i <= n; i++) {
    const l = Math.sign(lead(i));
    if (l && holder && l !== holder) changes++;
    if (l) holder = l;
  }
  if (out.length <= 4 && changes >= 2) out.push(`Üstünlük oyun boyunca ${tr.count(changes)} kez el değiştirdi.`);
  else if (out.length <= 3 && !turns.length && n > 10) out.push('Oyunda tek bir büyük kırılma olmadı; fark küçük hatalarla oluştu.');

  // The end
  const last = n - 1;
  const winner: Color | null = end.result === '1-0' ? 'w' : end.result === '0-1' ? 'b' : null;
  const at = n ? moveNumber(s, last) : 0;
  if (winner) {
    const loser: Color = winner === 'w' ? 'b' : 'w';
    const chance = white[n] === null || white[n] === undefined ? 50 : loser === 'w' ? white[n]! : 100 - white[n]!;
    if (steps[last]?.after.mated()) out.push(`${name(winner)} ${at}. hamlede ${san(last)} ile mat etti.`);
    else if (end.reason === 'time' || end.reason === 'abandoned') out.push(end.reason === 'time' ? `${tr.genitive(name(loser))} süresi bitti${chance > 42 ? '; konumu kötü değildi, saat yetmedi' : ''}.` : `${name(loser)} oyunu bıraktı ve ${name(winner)} kazandı.`);
    else out.push(`${name(loser)} ${at}. hamleden sonra terk etti${chance > 30 ? '; oysa konum henüz kaybedilmiş değildi' : ''}.`);
  } else if (end.result === '1/2-1/2') {
    const why: Partial<Record<EndReason, string>> = {
      stalemate: 'Oyun patla, yani berabere bitti', threefold: 'Aynı konum üç kez tekrarlandı ve oyun berabere bitti', fifty: 'Elli hamle kuralıyla berabere bitti',
      material: 'Mat edecek taş kalmadı ve oyun berabere bitti', timeMaterial: 'Süre bitti ama karşı tarafın mat edecek taşı yoktu; oyun berabere', agreement: 'İki taraf beraberlikte anlaştı',
    };
    out.push(`${why[end.reason] ?? 'Oyun berabere bitti'}.`);
  } else if (n) {
    const l = lead(n);
    out.push(`Kayıt ${at}. hamlede bitiyor; ${l ? `${name(l > 0 ? 'w' : 'b')} ${Math.abs(l) === 1 ? 'biraz önde' : Math.abs(l) === 2 ? 'açık üstün' : 'kazanıyor'}` : 'konum dengede'}.`);
  }
  return out.slice(0, 6);
}

/** One line for a turning point card. */
export function momentLine(s: Scene, ply: number, end: Pick<Ending, 'white' | 'black'>): string {
  const p = s.review.plies[ply]!, c = colorOf(s.review, ply);
  const name = c === 'w' ? end.white.name : end.black.name;
  const coach = explain(s, ply, c);
  if (s.steps[ply]!.after.mated()) return `${name} mat etti.`;
  if (p.cls === 'brilliant') { const g = offer(s.steps[ply]!); return `${name} ${g ? tr.piece(g.piece.piece.t, 'acc', 'theirs') : 'taşını'} feda etti.`; }
  if (p.cls === 'great') return `${name} tek iyi hamleyi buldu.`;
  if (coach.motif === 'mate' || coach.motif === 'backRank') return `${name} mat ağına girdi.`;
  if (coach.motif === 'missedMate') return `${name} matı kaçırdı.`;
  if (coach.motif === 'stalemate') return `${name} rakibini patta bıraktı.`;
  const gone = reallyLost(s, ply, coach.net);
  if (gone) return `${name} ${losing(gone, false)} kaybetti.`;
  if (p.cls === 'miss') return `${name} fırsatı kaçırdı.`;
  return `${name} için kazanma şansı %${tr.ablative(String(Math.round(p.before)))} %${tr.dative(String(Math.round(p.after)))} indi.`;
}
