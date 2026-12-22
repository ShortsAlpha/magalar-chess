import type { Color, PieceType, Square, Uci } from './types';

/**
 * A small chess position for the review: fast to copy, with the questions a coach asks
 * (who attacks this square, who can legally take, what is an exchange worth).
 * The rules of real games go through chess.js, see rules.ts; tests compare the two.
 */

export interface Piece { c: Color; t: PieceType }
export interface Move { from: number; to: number; promo?: PieceType; piece: Piece; captured?: Piece; /** Where the captured piece stood (en passant). */ capturedAt?: number }

export const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

const PIECES = Object.fromEntries(
  (['w', 'b'] as const).flatMap((c) => (['p', 'n', 'b', 'r', 'q', 'k'] as const).map((t) => [c === 'w' ? t.toUpperCase() : t, Object.freeze({ c, t })])),
) as Record<string, Piece>;
const letter = (p: Piece) => (p.c === 'w' ? p.t.toUpperCase() : p.t);

export const fileOf = (s: number) => s & 7;
export const rankOf = (s: number) => s >> 3;
const names = Array.from({ length: 64 }, (_, s) => ('abcdefgh'[s & 7]! + ((s >> 3) + 1)) as Square);
export const sq = (s: number): Square => names[s]!;
export const at = (name: string): number => name.charCodeAt(0) - 97 + (name.charCodeAt(1) - 49) * 8;

type Step = readonly [number, number];
const DIAGONAL: Step[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const STRAIGHT: Step[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ROUND: Step[] = [...DIAGONAL, ...STRAIGHT];
const JUMPS: Step[] = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const STEPS: Partial<Record<PieceType, Step[]>> = { n: JUMPS, b: DIAGONAL, r: STRAIGHT, q: ROUND, k: ROUND };
export const slides = (t: PieceType) => t === 'b' || t === 'r' || t === 'q';

const ray = (from: number, [df, dr]: Step): number[] => {
  const out: number[] = [];
  let f = fileOf(from) + df, r = rankOf(from) + dr;
  while (f >= 0 && f < 8 && r >= 0 && r < 8) { out.push(r * 8 + f); f += df; r += dr; }
  return out;
};
const RAYS: Record<string, number[][][]> = {};
for (const t of ['b', 'r', 'q'] as const) RAYS[t] = names.map((_, s) => STEPS[t]!.map((d) => ray(s, d)).filter((x) => x.length));
const HOPS: Record<string, number[][]> = {};
for (const t of ['n', 'k'] as const) HOPS[t] = names.map((_, s) => STEPS[t]!.map((d) => ray(s, d)[0]).filter((x) => x !== undefined));
const PAWN: Record<Color, number[][]> = {
  w: names.map((_, s) => ([[1, 1], [-1, 1]] as Step[]).map((d) => ray(s, d)[0]).filter((x) => x !== undefined)),
  b: names.map((_, s) => ([[1, -1], [-1, -1]] as Step[]).map((d) => ray(s, d)[0]).filter((x) => x !== undefined)),
};

/** Squares strictly between two squares on one line; null when they do not share a line. */
export function between(a: number, b: number): number[] | null {
  const df = Math.sign(fileOf(b) - fileOf(a)), dr = Math.sign(rankOf(b) - rankOf(a));
  const wide = Math.abs(fileOf(b) - fileOf(a)), high = Math.abs(rankOf(b) - rankOf(a));
  if (a === b || (wide && high && wide !== high)) return null;
  const line = ray(a, [df, dr]);
  return line.slice(0, line.indexOf(b));
}

export class Pos {
  board: (Piece | null)[] = new Array(64).fill(null);
  turn: Color = 'w';
  castling = '';
  ep = -1;
  half = 0;
  full = 1;

  static from(fen: string): Pos {
    const [cells = '', turn, castling = '-', ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/);
    const pos = new Pos();
    cells.split('/').forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) f += Number(ch);
        else pos.board[(7 - i) * 8 + f++] = PIECES[ch] ?? null;
      }
    });
    pos.turn = turn === 'b' ? 'b' : 'w';
    pos.castling = castling === '-' ? '' : castling;
    pos.ep = ep === '-' ? -1 : at(ep);
    pos.half = Number(half) || 0;
    pos.full = Number(full) || 1;
    return pos;
  }

  copy(): Pos {
    const p = new Pos();
    p.board = this.board.slice();
    p.turn = this.turn; p.castling = this.castling; p.ep = this.ep; p.half = this.half; p.full = this.full;
    return p;
  }

  private cells(): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = '', gap = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.board[r * 8 + f];
        if (!p) { gap++; continue; }
        if (gap) row += gap;
        gap = 0;
        row += letter(p);
      }
      rows.push(row + (gap || ''));
    }
    return rows.join('/');
  }
  /** En passant is written only when a pawn can really take, like chess.js does. */
  private epName(): string {
    if (this.ep < 0) return '-';
    return PAWN[other(this.turn)][this.ep]!.some((f) => this.is(f, this.turn, 'p') && this.movesFrom(f).some((m) => m.to === this.ep)) ? sq(this.ep) : '-';
  }
  /** Same position, whatever way it was reached. */
  key(): string { return `${this.cells()} ${this.turn} ${this.castling || '-'} ${this.epName()}`; }
  fen(): string { return `${this.key()} ${this.half} ${this.full}`; }

  piece(s: number): Piece | null { return this.board[s] ?? null; }
  king(c: Color): number { return this.board.indexOf(PIECES[c === 'w' ? 'K' : 'k']!); }
  squares(c: Color): number[] {
    const out: number[] = [];
    for (let s = 0; s < 64; s++) if (this.board[s]?.c === c) out.push(s);
    return out;
  }

  /** Squares the piece on `s` attacks, whether empty, hostile or its own (then it protects them). */
  attacks(s: number): number[] {
    const p = this.board[s];
    if (!p) return [];
    if (p.t === 'p') return PAWN[p.c][s]!;
    if (!slides(p.t)) return HOPS[p.t]![s]!;
    const out: number[] = [];
    for (const line of RAYS[p.t]![s]!) for (const t of line) { out.push(t); if (this.board[t]) break; }
    return out;
  }
  attackers(s: number, by: Color): number[] {
    const out: number[] = [];
    for (const f of PAWN[other(by)][s]!) if (this.is(f, by, 'p')) out.push(f);
    for (const f of HOPS.n![s]!) if (this.is(f, by, 'n')) out.push(f);
    for (const t of ['b', 'r'] as const) {
      for (const line of RAYS[t]![s]!) {
        for (const f of line) {
          const p = this.board[f];
          if (!p) continue;
          if (p.c === by && (p.t === t || p.t === 'q')) out.push(f);
          break;
        }
      }
    }
    for (const f of HOPS.k![s]!) if (this.is(f, by, 'k')) out.push(f);
    return out;
  }
  private is(s: number, c: Color, t: PieceType) { const p = this.board[s]; return !!p && p.c === c && p.t === t; }
  checked(c: Color = this.turn): boolean { const k = this.king(c); return k >= 0 && this.attackers(k, other(c)).length > 0; }

  play(m: Move): Pos {
    const p = this.copy();
    const { c, t } = m.piece;
    p.board[m.from] = null;
    if (m.capturedAt !== undefined) p.board[m.capturedAt] = null;
    p.board[m.to] = m.promo ? PIECES[c === 'w' ? m.promo.toUpperCase() : m.promo]! : m.piece;
    if (t === 'k') {
      if (m.to - m.from === 2) { p.board[m.from + 1] = p.board[m.from + 3]!; p.board[m.from + 3] = null; }
      if (m.from - m.to === 2) { p.board[m.from - 1] = p.board[m.from - 4]!; p.board[m.from - 4] = null; }
      p.castling = p.castling.replace(c === 'w' ? /[KQ]/g : /[kq]/g, '');
    }
    if (p.castling) for (const [s, right] of [[0, 'Q'], [7, 'K'], [56, 'q'], [63, 'k']] as const) if (m.from === s || m.to === s) p.castling = p.castling.replace(right, '');
    p.ep = t === 'p' && Math.abs(m.to - m.from) === 16 ? (m.to + m.from) / 2 : -1;
    p.half = t === 'p' || m.captured ? 0 : this.half + 1;
    if (this.turn === 'b') p.full++;
    p.turn = other(this.turn);
    return p;
  }

  /** The same board with the other side to move, as if this side had passed. */
  pass(): Pos { const p = this.copy(); p.turn = other(this.turn); p.ep = -1; return p; }

  private pseudo(from: number): Move[] {
    const piece = this.board[from]!;
    const out: Move[] = [];
    const add = (to: number) => {
      const captured = this.board[to];
      if (captured?.c === piece.c) return;
      out.push(captured ? { from, to, piece, captured, capturedAt: to } : { from, to, piece });
    };
    if (piece.t !== 'p') {
      this.attacks(from).forEach(add);
      if (piece.t === 'k') this.castles(from, piece, out);
      return out;
    }
    const up = piece.c === 'w' ? 8 : -8;
    const steps: Move[] = [];
    if (!this.board[from + up]) {
      steps.push({ from, to: from + up, piece });
      if (rankOf(from) === (piece.c === 'w' ? 1 : 6) && !this.board[from + 2 * up]) steps.push({ from, to: from + 2 * up, piece });
    }
    for (const to of PAWN[piece.c][from]!) {
      const captured = this.board[to];
      if (captured && captured.c !== piece.c) steps.push({ from, to, piece, captured, capturedAt: to });
      else if (to === this.ep && piece.c === this.turn) {
        const victim = this.board[to - up];
        if (victim?.t === 'p' && victim.c !== piece.c) steps.push({ from, to, piece, captured: victim, capturedAt: to - up });
      }
    }
    for (const m of steps) {
      if (rankOf(m.to) % 7) out.push(m);
      else for (const promo of ['q', 'n', 'r', 'b'] as const) out.push({ ...m, promo });
    }
    return out;
  }
  private castles(from: number, piece: Piece, out: Move[]): void {
    const home = piece.c === 'w' ? 4 : 60;
    if (from !== home || !this.castling) return;
    const foe = other(piece.c);
    const safe = (...cells: number[]) => cells.every((s) => !this.attackers(s, foe).length);
    const empty = (...cells: number[]) => cells.every((s) => !this.board[s]);
    const [short, long] = piece.c === 'w' ? ['K', 'Q'] : ['k', 'q'];
    if (this.castling.includes(short!) && this.is(home + 3, piece.c, 'r') && empty(home + 1, home + 2) && safe(home, home + 1, home + 2)) out.push({ from, to: home + 2, piece });
    if (this.castling.includes(long!) && this.is(home - 4, piece.c, 'r') && empty(home - 1, home - 2, home - 3) && safe(home, home - 1, home - 2)) out.push({ from, to: home - 2, piece });
  }

  private legal(m: Move): boolean {
    const b = this.board, victim = m.capturedAt === undefined ? null : b[m.capturedAt]!;
    b[m.from] = null;
    if (m.capturedAt !== undefined) b[m.capturedAt] = null;
    b[m.to] = m.piece;
    const safe = !this.checked(m.piece.c);
    b[m.to] = null;
    if (m.capturedAt !== undefined) b[m.capturedAt] = victim;
    b[m.from] = m.piece;
    return safe;
  }
  movesFrom(s: number): Move[] { return this.board[s]?.c === this.turn ? this.pseudo(s).filter((m) => this.legal(m)) : []; }
  moves(): Move[] { return this.squares(this.turn).flatMap((s) => this.movesFrom(s)); }
  captures(): Move[] { return this.squares(this.turn).flatMap((s) => this.pseudo(s).filter((m) => m.captured && this.legal(m))); }
  /** Legal captures on one square, cheapest piece first; under-promotions left out. */
  takers(s: number): Move[] {
    return this.attackers(s, this.turn)
      .flatMap((from) => this.pseudo(from).filter((m) => m.to === s && m.captured && (!m.promo || m.promo === 'q') && this.legal(m)))
      .sort((a, b) => VALUE[a.piece.t] - VALUE[b.piece.t]);
  }

  move(uci: Uci): Move | null {
    const from = at(uci.slice(0, 2)), to = at(uci.slice(2, 4)), promo = uci[4] as PieceType | undefined;
    return this.movesFrom(from).find((m) => m.to === to && m.promo === promo) ?? null;
  }
  mated(): boolean { return this.checked() && !this.moves().length; }
  stalemated(): boolean { return !this.checked() && !this.moves().length; }

  san(m: Move): string {
    let out: string;
    if (m.piece.t === 'k' && Math.abs(m.to - m.from) === 2) out = m.to > m.from ? 'O-O' : 'O-O-O';
    else if (m.piece.t === 'p') out = `${m.captured ? `${sq(m.from)[0]}x` : ''}${sq(m.to)}${m.promo ? `=${m.promo.toUpperCase()}` : ''}`;
    else {
      const twins = (m.piece.t === 'k' ? [] : this.attackers(m.to, this.turn)).filter((s) => s !== m.from && this.board[s]!.t === m.piece.t && this.movesFrom(s).some((x) => x.to === m.to));
      const name = sq(m.from);
      const mark = !twins.length ? '' : !twins.some((s) => fileOf(s) === fileOf(m.from)) ? name[0]! : !twins.some((s) => rankOf(s) === rankOf(m.from)) ? name[1]! : name;
      out = `${m.piece.t.toUpperCase()}${mark}${m.captured ? 'x' : ''}${sq(m.to)}`;
    }
    const next = this.play(m);
    return out + (next.checked() ? (next.moves().length ? '+' : '#') : '');
  }

  /** What the side to move wins by starting to take on `s`, if both sides stop when it hurts. 0 when taking is not worth it. */
  exchange(s: number): number { return Math.max(0, ...this.takers(s).slice(0, 1).map((m) => this.gain(m))); }
  /** Net value of making this capture (or quiet move onto an attacked square) and letting the exchange run. */
  gain(m: Move): number {
    const won = (m.captured ? VALUE[m.captured.t] : 0) + (m.promo ? VALUE[m.promo] - 1 : 0);
    return won - this.play(m).exchange(m.to);
  }
  /** The best capture for the side to move by exchange value alone. */
  bestCapture(): { move: Move; gain: number } | null {
    let best: { move: Move; gain: number } | null = null;
    for (const move of this.captures()) {
      if (move.promo && move.promo !== 'q') continue;
      const gain = this.gain(move);
      if (gain > 0 && (!best || gain > best.gain)) best = { move, gain };
    }
    return best;
  }

  /** The hostile slider that nails the piece on `s` to its own king, if any. */
  pinnedBy(s: number): number | null {
    const p = this.board[s];
    if (!p || p.t === 'k') return null;
    const k = this.king(p.c);
    const cells = between(k, s);
    if (!cells || cells.some((x) => this.board[x])) return null;
    const step = [Math.sign(fileOf(s) - fileOf(k)), Math.sign(rankOf(s) - rankOf(k))] as const;
    const hit = ray(s, step).find((x) => this.board[x]);
    if (hit === undefined) return null;
    const q = this.board[hit]!;
    const straight = !step[0] || !step[1];
    return q.c !== p.c && (q.t === 'q' || q.t === (straight ? 'r' : 'b')) ? hit : null;
  }

  count(c: Color): Record<PieceType, number> {
    const n = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
    for (const p of this.board) if (p?.c === c) n[p.t]++;
    return n;
  }
}

export const uciOf = (m: Move): Uci => sq(m.from) + sq(m.to) + (m.promo ?? '');

export interface Played { before: Pos; move: Move; after: Pos }
/** Plays engine moves as far as they are legal. */
export function walk(start: Pos, line: readonly Uci[]): Played[] {
  const out: Played[] = [];
  let pos = start;
  for (const uci of line) {
    const move = pos.move(uci);
    if (!move) break;
    const after = pos.play(move);
    out.push({ before: pos, move, after });
    pos = after;
  }
  return out;
}
