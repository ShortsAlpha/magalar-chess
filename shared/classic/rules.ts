import { Chess } from 'chess.js';
import {
  START_FEN,
  type BoardMove, type ClassicGame, type Color, type EndReason, type GameResult, type PromotionType, type Square, type TimeControl, type Uci,
} from './types';

/** The rules of ordinary chess through chess.js, and PGN in both directions. */

/** Origin -> targets for the side to move; empty when the game is over. */
export function legalTargets(fen: string): Map<Square, Square[]> {
  const out = new Map<Square, Square[]>();
  for (const m of new Chess(fen).moves({ verbose: true })) {
    const list = out.get(m.from);
    if (!list) out.set(m.from, [m.to]);
    else if (!list.includes(m.to)) list.push(m.to);
  }
  return out;
}
export const turnOf = (fen: string): Color => (fen.split(' ')[1] === 'b' ? 'b' : 'w');
export function checkSquare(fen: string): Square | null {
  const chess = new Chess(fen);
  return chess.isCheck() ? chess.findPiece({ type: 'k', color: chess.turn() })[0] ?? null : null;
}
export interface PlayedMove { uci: Uci; san: string; from: Square; to: Square; before: string; after: string }
const played = (m: ReturnType<Chess['move']>): PlayedMove => ({ uci: m.lan, san: m.san, from: m.from, to: m.to, before: m.before, after: m.after });

/** null when the move is not legal here. */
export function tryMove(fen: string, move: BoardMove | Uci): PlayedMove | null {
  const m = typeof move === 'string' ? splitUci(move) : move;
  try { return played(new Chess(fen).move({ from: m.from, to: m.to, promotion: m.promotion })); } catch { return null; }
}
export function splitUci(uci: Uci): BoardMove {
  return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, ...(uci[4] ? { promotion: uci[4] as PromotionType } : {}) };
}

// ---- PGN ----

export interface ParsedGame {
  headers: Record<string, string>;
  startFen: string;
  moves: PlayedMove[];
  /** Milliseconds left after each half-move, from `[%clk]`; null where the PGN is silent. */
  clocks: (number | null)[];
  result: GameResult;
}
export type PgnResult = { ok: true; game: ParsedGame } | { ok: false; error: string };

const FIGURINES: Record<string, string> = { '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N', '♙': '', '♚': 'K', '♛': 'Q', '♜': 'R', '♝': 'B', '♞': 'N', '♟': '' };
const RESULTS = ['1-0', '0-1', '1/2-1/2', '*'] as const;

/** Reads the main line of the first game. Tolerates what real exports contain: comments, variations, NAGs, `1...`, 0-0, figurines. */
export function parsePgn(text: string): PgnResult {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\u00a0\u200b]/g, ' ');
  const headers: Record<string, string> = {};
  let at = 0;
  const header = /\s*\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/y;
  for (let m = header.exec(source); m; m = header.exec(source)) {
    headers[m[1]!] = m[2]!.replace(/\\(["\\])/g, '$1');
    at = header.lastIndex;
  }
  const startFen = headers.FEN?.trim() || START_FEN;
  let chess: Chess;
  try { chess = new Chess(startFen); } catch { return { ok: false, error: 'PGN içindeki başlangıç konumu (FEN) okunamadı.' }; }

  const moves: PlayedMove[] = [];
  const clocks: (number | null)[] = [];
  let result: GameResult | null = null;
  let depth = 0;
  while (at < source.length && !result) {
    const ch = source[at]!;
    if (ch === '{') {
      const end = source.indexOf('}', at);
      const comment = source.slice(at + 1, end < 0 ? undefined : end);
      const clock = /\[%clk\s+(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\s*\]/.exec(comment);
      if (clock && !depth && moves.length) clocks[moves.length - 1] = Math.round((Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000);
      at = end < 0 ? source.length : end + 1;
      continue;
    }
    if (ch === ';' || (ch === '%' && source[at - 1] === '\n')) { const end = source.indexOf('\n', at); at = end < 0 ? source.length : end + 1; continue; }
    if (ch === '(') { depth++; at++; continue; }
    if (ch === ')') { depth = Math.max(0, depth - 1); at++; continue; }
    // A second game starts: the first one is what we were asked for.
    if (ch === '[' && !depth && moves.length) break;
    if (/\s/.test(ch)) { at++; continue; }
    const token = /^[^\s{}();]+/.exec(source.slice(at, at + 40))![0];
    at += token.length;
    if (depth) continue;
    if ((RESULTS as readonly string[]).includes(token)) { result = token as GameResult; continue; }
    if (token === '½-½') { result = '1/2-1/2'; continue; }
    if (/^(\$\d+|[!?]+|e\.p\.|\d+\.*|\.+)$/.test(token)) continue;
    const written = token.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
    if (!written) continue;
    if (moves.length === 600) return { ok: false, error: 'Bu maç çok uzun, en çok 300 hamle olabilir.' }; // MAX_PLIES in net.ts
    const san = [...written].map((c) => FIGURINES[c] ?? c).join('').replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O').replace(/^([KQRBN])\1/, '$1');
    try {
      moves.push(played(chess.move(san, { strict: false })));
      clocks.push(null);
    } catch {
      const n = `${chess.moveNumber()}${chess.turn() === 'w' ? '.' : '…'}`;
      return { ok: false, error: moves.length ? `${n} hamle okunamadı: “${token.slice(0, 12)}”. Oraya kadarki hamleler doğru.` : 'Bu metinde satranç hamlesi bulamadım. chess.com’dan “PGN” sekmesini kopyala.' };
    }
  }
  if (!moves.length) return { ok: false, error: 'Bu metinde satranç hamlesi bulamadım. chess.com’dan “PGN” sekmesini kopyala.' };
  const named = RESULTS.find((r) => r === headers.Result);
  return { ok: true, game: { headers, startFen, moves, clocks, result: result && result !== '*' ? result : named ?? finalResult(chess).result } };
}

/** How the position itself ends the game, if it does. */
function finalResult(chess: Chess): { result: GameResult; reason: EndReason | null } {
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', reason: 'mate' };
  if (chess.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'material' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'threefold' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'fifty' };
  return { result: '*', reason: null };
}

export function gameStatus(startFen: string, moves: readonly Uci[]): { result: GameResult; reason: EndReason | null } {
  const chess = new Chess(startFen);
  for (const uci of moves) chess.move(splitUci(uci));
  return finalResult(chess);
}

function reasonOf(game: ParsedGame): EndReason {
  const end = gameStatus(game.startFen, game.moves.map((m) => m.uci));
  if (end.reason) return end.reason;
  const said = (game.headers.Termination ?? '').toLowerCase();
  if (/resign|terk/.test(said)) return 'resign';
  if (/insufficient/.test(said)) return /time/.test(said) ? 'timeMaterial' : 'material';
  if (/abandon/.test(said)) return 'abandoned';
  if (/time|süre/.test(said)) return 'time';
  if (/agree|anlaş/.test(said)) return 'agreement';
  if (/repetition/.test(said)) return 'threefold';
  if (/50|fifty/.test(said)) return 'fifty';
  return 'unknown';
}

function timeControlOf(tag: string | undefined): TimeControl | null {
  const m = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(tag?.trim() ?? '');
  return m ? { base: Number(m[1]), increment: Number(m[2] ?? 0) } : null;
}

/** A pasted PGN as a game of ours. The id is the caller's business. */
export function gameFromPgn(id: string, text: string): { ok: true; game: ClassicGame } | { ok: false; error: string } {
  const parsed = parsePgn(text);
  if (!parsed.ok) return parsed;
  const { headers: h, clocks, result } = parsed.game;
  const player = (name: string | undefined, elo: string | undefined, fallback: string) => ({
    name: name && name !== '?' ? name.slice(0, 40) : fallback,
    ...(Number(elo) > 0 ? { rating: Number(elo) } : {}),
  });
  const day = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(h.UTCDate ?? h.Date ?? '');
  return {
    ok: true,
    game: {
      id, source: 'import', pgn: text.trim(), result,
      white: player(h.White, h.WhiteElo, 'Beyaz'), black: player(h.Black, h.BlackElo, 'Siyah'),
      reason: result === '*' ? 'unknown' : reasonOf(parsed.game),
      ...(day ? { date: `${day[1]}-${day[2]}-${day[3]}` } : {}),
      timeControl: timeControlOf(h.TimeControl),
      ...(clocks.some((c) => c !== null) ? { clocks } : {}),
    },
  };
}

/** Milliseconds spent on each half-move, where the clocks tell. */
export function timeSpent(game: ClassicGame): (number | null)[] {
  const clocks = game.clocks ?? [];
  const tc = game.timeControl;
  return clocks.map((left, i) => {
    const before = i < 2 ? (tc ? tc.base * 1000 : null) : clocks[i - 2] ?? null;
    return left === null || before === null ? null : Math.max(0, before - left + (tc?.increment ?? 0) * 1000);
  });
}

const escape = (s: string) => s.replace(/(["\\])/g, '\\$1');
/** Writes a PGN; `after` may carry comments and variations already in PGN form, one string per half-move. */
export function writePgn(opts: {
  headers?: Record<string, string>; startFen?: string; sans: readonly string[]; result?: GameResult; after?: readonly (string | undefined)[];
}): string {
  const { headers = {}, startFen = START_FEN, sans, result = '*', after = [] } = opts;
  const tags: Record<string, string> = { ...headers, Result: result, ...(startFen !== START_FEN ? { SetUp: '1', FEN: startFen } : {}) };
  const head = Object.entries(tags).map(([k, v]) => `[${k} "${escape(v)}"]`).join('\n');
  const parts: string[] = [];
  let number = Number(startFen.split(' ')[5]) || 1;
  let white = turnOf(startFen) === 'w';
  let broken = true;
  sans.forEach((san, i) => {
    if (white) parts.push(`${number}.`);
    else if (broken) parts.push(`${number}...`);
    parts.push(san);
    broken = !!after[i];
    if (after[i]) parts.push(after[i]!);
    if (!white) number++;
    white = !white;
  });
  parts.push(result);
  const lines: string[] = [''];
  for (const p of parts.join(' ').split(' ')) {
    if (lines.at(-1)!.length + p.length > 78) lines.push('');
    lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + p;
  }
  return `${head}\n\n${lines.join('\n')}\n`;
}
