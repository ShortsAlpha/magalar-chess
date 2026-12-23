import { MODES, rookLines, type CellId, type GameView, type PieceType, type RecentMove, type Seat } from '@shared';
import { genitive } from '../ek';

/** "Kalfa atıyla …", "… filini", "atınla …", "… filini", "taş kesmiş fili". */
const WITH_HIS: Record<PieceType, string> = { P: 'piyonuyla', N: 'atıyla', B: 'filiyle', R: 'kalesiyle', Q: 'veziriyle', K: 'şahıyla' };
const HIS: Record<PieceType, string> = { P: 'piyonunu', N: 'atını', B: 'filini', R: 'kalesini', Q: 'vezirini', K: 'şahını' };
const WITH_MY: Record<PieceType, string> = { P: 'Piyonunla', N: 'Atınla', B: 'Filinle', R: 'Kalenle', Q: 'Vezirinle', K: 'Şahınla' };
const MINE: Record<PieceType, string> = { P: 'piyonunu', N: 'atını', B: 'filini', R: 'kaleni', Q: 'vezirini', K: 'şahını' };
const STONE: Record<PieceType, string> = { P: 'piyonu', N: 'atı', B: 'fili', R: 'kaleyi', Q: 'veziri', K: 'şahı' };

/** One move as somebody at the table would tell it to `me`. */
export function moveText(v: GameView, m: RecentMove, me: Seat | null): string {
  const mine = m.seat === me;
  const who = v.seats[m.seat]!.name;
  if (m.castle) return `${mine ? '' : `${who} `}${short(v, m.from, m.to) ? (mine ? 'Kısa' : 'kısa') : (mine ? 'Uzun' : 'uzun')} rok ${mine ? 'yaptın' : 'yaptı'}`;
  if (m.drop) return mine ? `Esir ${STONE[m.type]} koydun` : `${who} esir ${STONE[m.type]} koydu`;
  if (!m.took) return mine ? `${upper(MINE[m.type])} oynadın` : `${who} ${HIS[m.type]} oynadı`;
  const { type, owner } = m.took;
  const what = owner === -1 ? `taş kesmiş ${STONE[type]}`
    : owner === -2 ? `düşman ${HIS[type]}`
    : owner === me ? `senin ${MINE[type]}`
    : `${genitive(v.seats[owner]!.name)} ${HIS[type]}`;
  return mine ? `${WITH_MY[m.type]} ${what} yedin` : `${who} ${WITH_HIS[m.type]} ${what} yedi`;
}
/** Towards the near rook there are three cells up to the corner, towards the far one four. */
const short = (v: GameView, from: CellId, to: CellId) => (rookLines(v.board, from).find((line) => line[1] === to)?.length ?? 3) <= 3;
const upper = (s: string) => s[0]!.toLocaleUpperCase('tr') + s.slice(1);

/** What everyone else did last since my own last move: in turns their whole last turn, which can be two moves; where all move at once, the last round. */
export function missed(v: GameView, me: Seat): RecentMove[] {
  const all = v.recent;
  const round = all.at(-1)?.round;
  const since = MODES[v.config.mode].tempo === 'secret' ? all.filter((m) => m.round === round)
    : all.slice(all.findLastIndex((m) => m.seat === me) + 1);
  const turns = MODES[v.config.mode].tempo === 'turn';
  const last = new Map<Seat, RecentMove[]>();
  for (const m of since) {
    if (m.seat === me) continue;
    const before = last.get(m.seat);
    last.delete(m.seat);
    last.set(m.seat, turns && before?.[0]!.round === m.round ? [...before, m] : [m]);
  }
  return [...last.values()].flat();
}

/** Whether my turn comes right after the one that is running. */
export function nextUp(v: GameView, me: Seat): boolean {
  if (v.turn === null || v.turn === me || v.phase === 'over' || !v.seats[me]!.alive) return false;
  const n = v.seats.length;
  for (let i = 1; i < n; i++) {
    const s = v.seats[(v.turn + i) % n]!;
    if (s.alive) return s.seat === me;
  }
  return false;
}
