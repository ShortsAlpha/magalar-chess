import { signal } from '@preact/signals';
import { MODES, TILES, type GameEvent, type GameView, type Seat } from '@shared';
import { sound } from '../../audio';
import { askedFor, mySeat } from '../../net/store';
import { PIECE_NAMES } from '../art';
import { accusative, genitive } from '../ek';
import { attackers } from './check';

export interface News { text: string; why?: string; n: number; loud: boolean; mate: boolean }
/** What just happened, one short line at a time. */
export const news = signal<News | null>(null);
let count = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Who attacked which king last. A mate says why, and by then the check itself is gone from the view. */
let threats = new Map<Seat, number[]>();
/** Two moves were still open: whose, and the last move known then. */
let owed: { seat: Seat; n: number } | null = null;

function post(text: string, how: { loud?: boolean; mate?: boolean; why?: string } = {}): void {
  // My own mate stays until it can be read.
  if (news.value?.why && !how.why) return;
  news.value = { text, why: how.why, loud: !!how.loud, mate: !!how.mate, n: ++count };
  clearTimeout(timer);
  timer = setTimeout(() => { news.value = null; }, how.why ? 7000 : how.loud ? 3600 : 2600);
}
/** Something for everybody that is not about a move. */
export function tellTable(text: string): void {
  if (!news.value?.loud) post(text);
}
export function clearNews(): void {
  clearTimeout(timer);
  news.value = null;
}

/** Call with every view, also those that come without events. */
export function remember(v: GameView): void {
  threats = new Map(v.checks.map((c) => [c.seat, c.by]));
  owed = MODES[v.config.mode].tempo === 'turn' && v.turn !== null && v.movesLeft === 2 ? { seat: v.turn, n: v.recent.at(-1)?.n ?? 0 } : null;
}

export function report(events: GameEvent[], v: GameView): void {
  let best: { text: string; rank: number } | null = null;
  const offer = (rank: number, text: string) => { if (!best || rank >= best.rank) best = { rank, text }; };
  const name = (seat: number) => v.seats[seat]!.name;
  const me = mySeat.value;
  const { tempo } = MODES[v.config.mode];
  const mated = new Set<Seat>();
  const fell = events.some((e) => e.e === 'collapse');
  // A move of mine that I never asked for: time ran out while in check and the rules played an escape.
  const rescued = (piece: number, to: number) => me !== null && !v.seats[me]!.auto && !v.seats[me]!.bot && threats.has(me)
    && v.pieces.some((p) => p.id === piece && p.owner === me) && !askedFor(piece, to);
  const rescue = 'Süren bitti, şahını senin yerine kurtardık';
  let mine: { text: string; why: string } | null = null;
  // The turn went on after one of two moves, and not because time ran out.
  if (owed && events.some((e) => e.e === 'turn') && !events.some((e) => e.e === 'pass' && e.seat === owed!.seat)
    && v.recent.filter((m) => m.n > owed!.n && m.seat === owed!.seat).length === 1) offer(owed.seat === me ? 5 : 3, 'İkinci hamle yoktu');

  for (const e of events) {
    switch (e.e) {
      case 'check': threats.set(e.seat, e.by); break;
      case 'mate': {
        mated.add(e.seat);
        const how = attackers(v, threats.get(e.seat) ?? []);
        if (e.seat === me) {
          const end = tempo === 'realtime' ? 'süre dolana kadar kaçamadın' : 'hiçbir hamle kurtarmıyordu';
          mine = {
            text: e.by === null ? 'Mat oldun' : `${name(e.by)} seni mat etti`,
            why: `${how ? `${how} şahını tehdit ediyordu, ` : 'Şahın tehdit altındaydı, '}${end}.${v.seats[me]!.alive ? ' Şahın yuvasına döndü.' : ''}`,
          };
        } else {
          offer(8, e.by === null ? `${name(e.seat)} mat oldu` : e.by === me ? `${accusative(name(e.seat))} mat ettin!` : `${name(e.by)}, ${accusative(name(e.seat))} mat etti`);
        }
        break;
      }
      case 'eliminate':
        if (mated.has(e.seat)) break;
        if (e.why === 'alone') offer(e.seat === me ? 9 : 8, e.seat === me ? 'Şahın tek başına kaldı, elendin' : `${genitive(name(e.seat))} şahı tek başına kaldı`);
        else if (e.seat === me) offer(9, fell ? 'Şahın tahtayla düştü, elendin' : 'Elendin');
        else offer(8, fell ? `${genitive(name(e.seat))} şahı tahtayla düştü` : `${name(e.seat)} elendi`);
        break;
      case 'move': if (tempo === 'turn' && rescued(e.piece, e.to)) offer(7, rescue); break;
      case 'reveal': if (e.plans.some((p) => p.seat === me && rescued(p.piece, p.to))) offer(7, rescue); break;
      case 'wave': offer(7, e.n === v.waves ? 'Son dalga geliyor' : `${e.n}. dalga geliyor`); break;
      case 'collapse': offer(6, 'Çatlak halka düştü'); break;
      case 'breaking': offer(9, 'Tahta çatlamaya başlıyor'); sound.breaking(); break;
      case 'crack': {
        const rounds = v.crackFallsAt === null ? 0 : v.crackFallsAt - v.round;
        offer(5, tempo !== 'realtime' && rounds > 0 ? `Kenar çatladı, ${rounds} tur sonra düşüyor` : 'Kenar çatladı, içeri kaç');
        break;
      }
      case 'pot': offer(5, `Çaydanlık darbe aldı, ${e.hp} canı kaldı`); break;
      case 'explode': offer(4, v.config.mode === 'barut' ? `Barut patladı, ${e.pieces.length + 1} taş gitti` : 'Bomba patladı'); break;
      case 'dice':
        if (e.faces[0] === e.faces[1]) offer(3, e.seat === me ? `Çift ${PIECE_NAMES[e.faces[0]]} attın, iki hamle senin` : `${name(e.seat)} çift ${PIECE_NAMES[e.faces[0]]} attı`);
        break;
      // Only what changes hands in a team; that my own capture is mine everybody knows.
      case 'prisoner': {
        const by = events.find((x) => x.e === 'capture' && x.seat !== null && x.seat !== e.seat);
        if (by?.e !== 'capture' || by.seat === null) break;
        if (e.seat === me) offer(5, `${name(by.seat)} sana esir ${PIECE_NAMES[e.type]} yolladı`);
        else if (by.seat === me) offer(4, `Esir ${PIECE_NAMES[e.type]} ortağına gitti: ${name(e.seat)}`);
        break;
      }
      case 'clash': offer(4, 'Aynı kareye indiler, çarpıştılar'); break;
      case 'tile': if (e.seat !== me) offer(3, `${name(e.seat)} oynadı: ${TILES[e.tile].name}`); break;
      case 'pass':
        if (e.seat === me) offer(5, e.why === 'timeout' ? 'Çayın bitti, sıran geçti' : 'Pat: oynayacak hamlen yok, sıran geçti');
        else offer(1, e.why === 'timeout' ? `${genitive(name(e.seat))} süresi bitti` : `${name(e.seat)} pat kaldı, sıra geçti`);
        break;
      case 'auto': if (e.seat !== me) offer(2, e.on ? `${name(e.seat)} uzakta, yerine bot oynuyor` : `${name(e.seat)} döndü`); break;
      case 'draw': if (e.seat === me) offer(2, 'Yeni güç taşı çektin'); break;
      default: break;
    }
  }
  remember(v);
  if (mine) {
    const { text, why } = mine;
    sound.mate();
    post(text, { loud: true, mate: true, why });
    return;
  }
  const top = best as { text: string; rank: number } | null;
  if (top) post(top.text, { loud: top.rank >= 6, mate: mated.size > 0 });
}
