import { computed } from '@preact/signals';
import {
  attackersOf, blastOf, dropCells, heldTypes, legalMoves, MODES, pieceAt, type CellId, type Check, type GameView, type Piece, type PieceType,
} from '@shared';
import { serverNow, tick } from '../../net/clock';
import { mySeat, view } from '../../net/store';
import { andList, genitive } from '../ek';

/** "Ali'nin fili" */
const HIS: Record<PieceType, string> = { P: 'piyonu', N: 'atı', B: 'fili', R: 'kalesi', Q: 'veziri', K: 'şahı' };

/** My king is under attack, and I have not planned a way out yet. */
export const myCheck = computed<Check | null>(() => {
  const v = view.value;
  if (!v || v.phase === 'over' || v.plans.length) return null;
  return v.checks.find((c) => c.seat === mySeat.value) ?? null;
});

/** "Ali'nin fili ve atı, Umut'un kalesi" */
export function attackers(v: GameView, by: number[]): string {
  const pieces = by.map((id) => v.pieces.find((p) => p.id === id)).filter((p): p is Piece => !!p && p.owner >= 0);
  const owners = [...new Set(pieces.map((p) => p.owner))];
  const parts = owners.map((o) => `${genitive(v.seats[o]!.name)} ${andList(pieces.filter((p) => p.owner === o).map((p) => HIS[p.type]))}`);
  return parts.length < pieces.length ? parts.join(', ') : andList(parts);
}

/** Whether my king is out of danger once this piece stands there. */
function saves(v: GameView, piece: Piece, to: CellId): boolean {
  const pieces = v.pieces.filter((p) => p.cell !== to).map((p) => (p.id === piece.id ? { ...p, cell: to } : p));
  const king = pieces.find((p) => p.type === 'K' && p.owner === piece.owner);
  return !king || king.cell === null || !attackersOf({ ...v, pieces }, king.cell, piece.owner).length;
}

interface Way { piece: Piece; to: CellId }
/** Every move that gets me out of check. In turns the rules allow no other; in realtime they do, so look ahead. */
const waysOut = computed<Way[]>(() => {
  const v = view.value;
  if (!v || !myCheck.value) return [];
  const realtime = MODES[v.config.mode].tempo === 'realtime';
  if (realtime) void tick.value;
  const now = serverNow();
  return v.pieces.filter((p) => p.owner === mySeat.value && p.cell !== null)
    .flatMap((piece) => legalMoves(v, piece.id, now).map((to) => ({ piece, to })))
    .filter((w) => !realtime || w.piece.type === 'K' || saves(v, w.piece, w.to));
});

/** Where my pieces stand that can end the check. */
export const helpers = computed(() => [...new Set(waysOut.value.map((w) => w.piece.cell!))]);

/** Esir: the prisoners that can be put in between. */
export const rescuers = computed<PieceType[]>(() => {
  const v = view.value;
  const seat = mySeat.value;
  return v?.racks?.length && seat !== null && myCheck.value ? heldTypes(v, seat).filter((type) => dropCells(v, seat, type).length) : [];
});

/** What would help, naming only what is really possible. */
export function advice(v: GameView, check: Check, myMove: boolean): string {
  if (!myMove) return 'Sıra sana gelince kurtul.';
  const run = waysOut.value.some((w) => w.piece.type === 'K');
  const take = waysOut.value.some((w) => check.by.includes(pieceAt(v, w.to)?.id ?? -1));
  const block = waysOut.value.some((w) => w.piece.type !== 'K' && !pieceAt(v, w.to));
  // Barut: the attacker goes with whatever is taken beside it.
  const blow = waysOut.value.some((w) => pieceAt(v, w.to) && blastOf(v, w.piece.id, w.to)?.pieces.some((id) => check.by.includes(id) && id !== pieceAt(v, w.to)!.id));
  const all = [run && 'kaç', block && 'araya gir', rescuers.value.length > 0 && 'araya esir koy', take && 'saldıranı ye', blow && 'yanındakini ye, patlama saldıranı götürsün'].filter((x) => x !== false);
  if (all.length > 1) {
    const text = `${all.slice(0, -1).join(', ')} ya da ${all.at(-1)}.`;
    return text[0]!.toLocaleUpperCase('tr') + text.slice(1);
  }
  if (run) return 'Şahını kaçır.';
  if (block) return 'Araya bir taş koy.';
  if (rescuers.value.length) return 'Araya bir esir koy.';
  if (take) return 'Saldıranı ye.';
  if (blow) return 'Yanındakini ye, patlama saldıranı götürsün.';
  if (waysOut.value.length) return 'Parlayan taşlardan biri kurtarır.';
  return v.hand.length && !v.tileUsed ? 'Seni ancak bir güç taşı kurtarır.' : 'Şu an çıkış yok, taşların soğusun.';
}
