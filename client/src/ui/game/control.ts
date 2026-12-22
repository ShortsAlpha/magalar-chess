import { computed, effect, signal } from '@preact/signals';
import {
  castlingAt, castlings, COOP, legalMoves, MODES, MOVE_PROBLEMS, pieceAt, SECRET, tilePickCount, tileTargets, whyNot, type CellId, type GameView, type Piece, type TileId,
} from '@shared';
import { sound } from '../../audio';
import { serverNow, tick } from '../../net/clock';
import { act, mySeat, notice, pending, say, view } from '../../net/store';
import type { Selection } from '../../scene/types';
import { showSelection, tableState } from '../table';
import { helpers, myCheck } from './check';

/** What this player can do right now. */
export type Stance =
  | 'mine' | 'wait'                                   // turn
  | 'free'                                            // realtime
  | 'plan' | 'planned' | 'reveal'                     // secret
  | 'coop' | 'coopDone' | 'horde'                     // coop
  | 'out' | 'watch' | 'over';

export const stance = computed<Stance>(() => {
  const v = view.value;
  const seat = mySeat.value;
  if (!v || v.phase === 'over') return 'over';
  if (seat === null) return 'watch';
  const mine = v.seats[seat]!;
  if (!mine.alive) return 'out';
  switch (MODES[v.config.mode].tempo) {
    case 'turn': return v.turn === seat ? 'mine' : 'wait';
    case 'realtime': return 'free';
    case 'secret': return v.phase !== 'plan' ? 'reveal' : mine.ready ? 'planned' : 'plan';
    case 'coop': return v.phase !== 'players' ? 'horde' : mine.ready || v.movesLeft < 1 ? 'coopDone' : 'coop';
  }
});
export const canMove = (s: Stance) => s === 'mine' || s === 'free' || s === 'plan' || s === 'planned' || s === 'coop';

export const selected = signal<number | null>(null);
/** A power tile whose targets are being picked. */
export const using = signal<{ uid: number; tile: TileId; picks: CellId[] } | null>(null);
/** A power tile lifted off the rack to read what it does. */
export const reading = signal<number | null>(null);

const mine = (v: GameView, id: number | null): Piece | null =>
  v.pieces.find((p) => p.id === id && p.owner === mySeat.value && p.cell !== null) ?? null;

export const picked = computed(() => (view.value ? mine(view.value, selected.value) : null));
export const inFlight = computed(() => pending.value.some((p) => p.action.type === 'move' || p.action.type === 'tile'));

export function legal(v: GameView, piece: Piece): CellId[] {
  const cells = legalMoves(v, piece.id, serverNow());
  if (MODES[v.config.mode].tempo !== 'secret') return cells;
  const taken = v.plans.filter((p) => p.piece !== piece.id).flatMap((p) => (p.rook ? [p.to, p.rook.to] : [p.to]));
  return cells.filter((c) => !taken.includes(c));
}

/** Legal cells for the next pick of a tile, never throwing at the player. */
export function targetsOf(tile: TileId, picks: CellId[]): CellId[] {
  const v = view.value;
  const seat = mySeat.value;
  return v && seat !== null ? tileTargets(v, seat, tile, picks) : [];
}

const selection = computed<Selection>(() => {
  const v = view.value;
  const none: Selection = { piece: null, moves: [], captures: [], picks: [], plans: [] };
  if (!v) return none;
  // A planned castling is two arrows, one for the rook.
  const plans = new Map(v.plans.flatMap((p) => [[p.piece, p.to] as const, ...(p.rook ? [[p.rook.piece, p.rook.to] as const] : [])]));
  for (const { action } of pending.value) {
    if (action.type === 'move') plans.set(action.piece, action.to);
    if (action.type === 'unplan') {
      plans.delete(action.piece);
      const rook = v.plans.find((p) => p.piece === action.piece)?.rook;
      if (rook) plans.delete(rook.piece);
    }
  }
  const arrows = [...plans].flatMap(([piece, to]) => {
    const from = v.pieces.find((p) => p.id === piece)?.cell;
    return from == null ? [] : [{ from, to }];
  });
  const tile = using.value;
  if (tile) return { ...none, piece: tile.picks.at(-1) ?? null, picks: targetsOf(tile.tile, tile.picks), plans: arrows };
  const piece = picked.value;
  // In check with nothing in hand: the pieces that can help are the ones to pick.
  if (!piece) return { ...none, picks: myCheck.value && canMove(stance.value) ? helpers.value : [], plans: arrows };
  if (MODES[v.config.mode].tempo === 'realtime') void tick.value;       // cooldowns end between two messages
  const cells = legal(v, piece);
  const captures = cells.filter((c) => pieceAt(v, c));
  const castles = piece.type === 'K' ? castlings(v, piece.id, serverNow()).map((x) => ({ to: x.to, rook: x.rookFrom })) : [];
  return { piece: piece.cell, moves: cells.filter((c) => !captures.includes(c)), captures, picks: [], plans: arrows, castles };
});

/** The castlings of the king in my hand. */
export const castles = computed(() => selection.value.castles ?? []);

let shown = '';
effect(() => {
  const next = selection.value;
  // The scene may finish loading after the choice was made.
  const key = JSON.stringify([next, tableState.value]);
  if (key === shown) return;
  shown = key;
  showSelection(next);
});
/** After a full load the scene has forgotten its highlights. */
export const redraw = () => showSelection(selection.peek());

// Drop choices the game has overtaken.
effect(() => {
  const v = view.value;
  if (!v) { selected.value = using.value = reading.value = null; return; }
  if (selected.value !== null && !mine(v, selected.value)) selected.value = null;
  const holds = (uid: number) => v.hand.some((h) => h.uid === uid);
  if (using.value && (stance.value !== 'mine' || v.tileUsed || !holds(using.value.uid))) using.value = null;
  if (reading.value !== null && !holds(reading.value)) reading.value = null;
});

/** Not possible: a short word where the player is already looking, never a box. */
function nudge(text: string): void {
  sound.no();
  say(text);
}

export function cancel(): void {
  using.value = null;
  reading.value = null;
  selected.value = null;
}

export function tap(cell: CellId | null): void {
  const v = view.value;
  const now = stance.value;
  if (!v || now === 'watch' || now === 'out' || now === 'over') return;
  if (cell === null) { selected.value = null; return; }
  const tile = using.value;
  if (tile) return pickFor(tile, cell);

  const piece = picked.value;
  const there = pieceAt(v, cell);
  if (piece && legal(v, piece).includes(cell)) return move(v, piece, cell, now);
  // The king put on his own rook castles, too.
  const castling = piece?.type === 'K' ? castlingAt(v, piece.id, cell, serverNow()) : null;
  if (piece && castling) return move(v, piece, castling.to, now);
  if (there && there.owner === mySeat.value) {
    if (there.id === selected.value) { selected.value = null; return; }
    selected.value = there.id;
    reading.value = null;
    sound.pop();
    const why = stuckBecause(v, there);
    if (why && canMove(now)) say(why);
    else notice.value = null;
    return;
  }
  if (!piece) return nudge(canMove(now) ? 'Önce kendi taşlarından birini seç.' : 'Şu an hamle sırası sende değil.');
  const problem = whyNot(v, piece.id, cell, serverNow());
  if (problem) return nudge(MOVE_PROBLEMS[problem]);
  nudge(stuckBecause(v, piece) ?? (there?.owner === -1 && !canMove(now) ? 'Bekle, sıra sende değil.' : 'Oraya gidemez. Parlayan karelerden birini seç.'));
}

function stuckBecause(v: GameView, piece: Piece): string | null {
  if (piece.frozen > 0) return `Bu taş donmuş, ${piece.frozen} tur daha oynamaz.`;
  if (piece.readyAt > serverNow() && !legal(v, piece).length) return `Bu taş dinleniyor, ${Math.ceil((piece.readyAt - serverNow()) / 1000)} saniyesi var.`;
  if (v.movedThisTurn.includes(piece.id)) return 'Bu taşı oynadın. İkinci hamle başka bir taşla.';
  if (legal(v, piece).length) return null;
  // Its own moves exist, but each of them would leave the king open.
  for (const { id } of v.board.cells) {
    const problem = whyNot(v, piece.id, id, serverNow());
    if (problem) return problem === 'kingAttacked' ? 'Şahının güvenli bir yeri yok.' : MOVE_PROBLEMS[problem];
  }
  return 'Bu taşın gidecek yeri yok.';
}

function move(v: GameView, piece: Piece, to: CellId, now: Stance): void {
  if (now === 'wait') return nudge('Sıra sende değil. Hamleni şimdiden düşün, sıra gelince oyna.');
  if (now === 'coopDone') return nudge('Bu tur hamlen kalmadı.');
  if (!canMove(now)) return nudge('Birazdan. Hamleler oynanıyor.');
  if (now === 'mine' && inFlight.value) return;
  if ((now === 'plan' || now === 'planned') && v.plans.length >= SECRET.movesPerRound && !v.plans.some((p) => p.piece === piece.id)) {
    return nudge('İki hamlen de dolu. Birini kaldır, sonra seç.');
  }
  if (act({ type: 'move', piece: piece.id, to })) selected.value = null;
}

// ---- power tiles ----

/** Why this tile cannot be played now, or null when it can. */
export function tileBlocked(tile: TileId): string | null {
  const v = view.value;
  if (!v || stance.value !== 'mine') return 'Sıra sana gelince oynayabilirsin.';
  if (v.tileUsed) return 'Bu tur bir güç taşı oynadın.';
  if (v.movedThisTurn.length) return 'Güç taşı hamleden önce oynanır.';
  if (tilePickCount(tile) > 0 && !targetsOf(tile, []).length) return 'Şu an uygun hedef yok.';
  return null;
}

export function useTile(uid: number, tile: TileId): void {
  if (tileBlocked(tile)) return;
  selected.value = null;
  reading.value = null;
  if (tilePickCount(tile) === 0) act({ type: 'tile', uid, picks: [] });
  else using.value = { uid, tile, picks: [] };
}

function pickFor(use: NonNullable<typeof using.value>, cell: CellId): void {
  if (!targetsOf(use.tile, use.picks).includes(cell)) return nudge('Buraya olmaz. Parlayan yerlerden birini seç.');
  const picks = [...use.picks, cell];
  sound.pop();
  if (picks.length < tilePickCount(use.tile)) { using.value = { ...use, picks }; return; }
  if (act({ type: 'tile', uid: use.uid, picks })) using.value = null;
}

export const PICK_TEXT: Record<TileId, string[]> = {
  buz: ['Donduracağın taşı seç'],
  bomba: ['Bombayı koyacağın boş kareyi seç'],
  isinlan: ['Işınlayacağın taşını seç', 'Nereye ışınlansın?'],
  kalkan: ['Koruyacağın taşını seç'],
  cift: [],
  takas: ['Takas için ilk taşını seç', 'Hangi taşınla yer değiştirsin?'],
  ajan: ['Kendine katacağın piyonu seç'],
  terfi: ['Terfi edecek piyonunu seç'],
  cukur: ['Düşüreceğin boş kareyi seç'],
  asir: [],
};

export const turnTotal = (v: GameView): number =>
  ({ turn: v.config.turnMs, secret: SECRET.planMs, coop: COOP.playerMs, realtime: 0 })[MODES[v.config.mode].tempo];

/** The one line that says what to do. */
export function prompt(v: GameView): { text: string; strong: boolean } {
  const calm = (text: string) => ({ text, strong: false });
  const call = (text: string) => ({ text, strong: true });
  const tile = using.value;
  if (tile) return call(`${PICK_TEXT[tile.tile][tile.picks.length] ?? 'Seç'}`);
  const holding = picked.value;
  switch (stance.value) {
    case 'mine':
      if (inFlight.value) return calm('Oynanıyor…');
      if (holding) return call('Nereye gitsin?');
      if (v.movedThisTurn.length) return call('Bir hamlen daha var, başka bir taş seç');
      if (v.movesLeft > 1) return call(`Sıra sende: ${v.movesLeft} hamlen var`);
      return call(v.config.mode === 'istaka' && !v.tileUsed && v.hand.length ? 'Sıra sende: güç taşı ya da hamle' : 'Sıra sende: bir taş seç');
    case 'wait': return calm(holding ? 'Sıranı beklerken bakıyorsun' : 'Sıranı bekle');
    case 'free': return holding ? call('Nereye gitsin?') : calm(v.config.mode === 'taht' ? 'Ortayı tut, sıra bekleme' : 'İstediğin taşı oyna, sıra yok');
    case 'plan': {
      if (holding) return call('Nereye insin?');
      const left = SECRET.movesPerRound - v.plans.length;
      return call(left === SECRET.movesPerRound ? 'En çok 2 gizli hamle seç' : left ? 'Bir hamle daha seçebilirsin' : 'Hamlelerin tamam, “Hazır” de');
    }
    case 'planned': return holding ? call('Nereye insin?') : calm('Hazırsın, ötekiler seçiyor');
    case 'reveal': return calm('Hamleler açılıyor');
    case 'coop': return holding ? call('Nereye gitsin?') : call(`${v.movesLeft} hamlen var, sıra bekleme`);
    case 'coopDone': return calm('Hamlen bitti, ötekiler oynuyor');
    case 'horde': return calm('Düşman yürüyor');
    case 'out': return calm('Elendin. Kalanları izliyorsun');
    case 'watch': return calm('İzliyorsun');
    case 'over': return calm('El bitti');
  }
}
