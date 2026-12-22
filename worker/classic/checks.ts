import { BOT_TIMES, MAX_PGN, MAX_PLIES, TIMES } from '@shared/classic/net';
import { gameFromPgn, gameStatus, parsePgn, writePgn } from '@shared/classic/rules';
import {
  MOVE_CLASSES, REVIEW_VERSION, START_FEN,
  type ClassicGame, type Color, type EndReason, type GameResult, type PlyReview, type Review, type TimeControl,
} from '@shared/classic/types';

/** Checks what browsers want to store. Games are replayed; nothing that is not a game of chess gets in. */

type Raw = Record<string, unknown>;
const isRaw = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNumber = (x: unknown, low: number, high: number): x is number => typeof x === 'number' && x >= low && x <= high;
const isInt = (x: unknown, low: number, high: number): x is number => Number.isInteger(x) && isNumber(x, low, high);
const isSide = (x: unknown): x is Color => x === 'w' || x === 'b';
const isText = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
/** Control and direction characters have no place in a name. */
const tidy = (name: string): string => name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 40);

type Checked = { ok: true; game: ClassicGame; moves: string[]; side: Color | null } | { ok: false; error: string };
const no = (error: string): Checked => ({ ok: false, error });

export function movesOf(game: ClassicGame): string[] {
  const parsed = parsePgn(game.pgn);
  if (!parsed.ok) throw new Error(`cannot read the game back: ${parsed.error}`);
  return parsed.game.moves.map((m) => m.uci);
}

export function startOf(game: ClassicGame): string {
  const parsed = parsePgn(game.pgn);
  return parsed.ok ? parsed.game.startFen : START_FEN;
}

/** Endings that do not show on the board. */
const SAID: readonly EndReason[] = ['resign', 'time', 'abandoned', 'timeMaterial', 'agreement', 'unknown'];

export function checkGame(body: unknown, id: string, me: { id: string; name: string }): Checked {
  if (!isRaw(body) || typeof body.pgn !== 'string') return no('Bu istek anlaşılmadı.');
  if (new TextEncoder().encode(body.pgn).length > MAX_PGN) return no(`Bu PGN çok uzun, en çok ${MAX_PGN / 1024} KB olabilir.`);
  const parsed = parsePgn(body.pgn);
  if (!parsed.ok) return parsed;
  const { startFen, moves: played, result: written } = parsed.game;
  const moves = played.map((m) => m.uci);
  if (moves.length > MAX_PLIES) return no(`Bu maç çok uzun, en çok ${MAX_PLIES / 2} hamle olabilir.`);

  if (body.source === 'import') {
    if (body.side !== undefined && !isSide(body.side)) return no('Bu istek anlaşılmadı.');
    const read = gameFromPgn(id, body.pgn);
    if (!read.ok) return read;
    const { game } = read;
    game.white.name = tidy(game.white.name) || 'Beyaz';
    game.black.name = tidy(game.black.name) || 'Siyah';
    for (const p of [game.white, game.black]) if (p.rating !== undefined && !isInt(p.rating, 1, 9_999)) delete p.rating;
    if (game.date && Number.isNaN(Date.parse(game.date))) delete game.date;
    return { ok: true, game, moves, side: body.side ?? null };
  }

  if (body.source !== 'bot' || !isSide(body.side) || !isRaw(body.bot) || typeof body.bot.name !== 'string') return no('Bu istek anlaşılmadı.');
  const name = tidy(body.bot.name);
  if (!name || (body.bot.rating !== undefined && !isInt(body.bot.rating, 1, 9_999))) return no('Bu istek anlaşılmadı.');
  const time = timeOf(body.timeControl);
  const clocks = clocksOf(body.clocks, moves.length);
  if (time === undefined || clocks === undefined) return no('Bu istek anlaşılmadı.');

  // What the board says goes before what the browser says.
  const seen = gameStatus(startFen, moves);
  const said = { result: (body.result ?? written) as GameResult, reason: (body.reason ?? 'unknown') as EndReason };
  if (!seen.reason) {
    const decided = said.result === '1-0' || said.result === '0-1';
    if (!decided && said.result !== '1/2-1/2') return no('Bu maç daha bitmemiş.');
    if (!SAID.includes(said.reason) || (said.reason === 'agreement' || said.reason === 'timeMaterial' ? decided : !decided && said.reason !== 'unknown')) {
      return no('Bu sonuç tahtadaki konuma uymuyor.');
    }
  }
  const { result, reason } = seen.reason ? { result: seen.result, reason: seen.reason } : said;
  const human = { name: me.name, id: me.id };
  const bot = { name, bot: true, ...(body.bot.rating !== undefined ? { rating: body.bot.rating } : {}) };
  const [white, black] = body.side === 'w' ? [human, bot] : [bot, human];
  return {
    ok: true, moves, side: body.side,
    game: {
      id, source: 'bot', white, black, result, reason, timeControl: time,
      // The moment of saving would make the same game sent twice look like two.
      ...(dayOf(parsed.game.headers.Date) ?? {}),
      ...(clocks ? { clocks } : {}),
      pgn: writePgn({
        headers: { Event: 'Klasik', Site: '?', Date: parsed.game.headers.Date?.slice(0, 10) ?? '????.??.??', Round: '-', White: white.name, Black: black.name },
        startFen, sans: played.map((m) => m.san), result,
      }),
    },
  };
}

function dayOf(tag: string | undefined): { date: string } | null {
  const date = /^\d{4}\.\d\d\.\d\d$/.test(tag ?? '') ? tag!.replace(/\./g, '-') : '';
  return Number.isNaN(Date.parse(date)) ? null : { date };
}

/** undefined: not acceptable. */
function timeOf(x: unknown): TimeControl | null | undefined {
  if (x === undefined || x === null) return null;
  if (!isRaw(x)) return undefined;
  const id = BOT_TIMES.find((t) => TIMES[t]?.base === x.base && TIMES[t]?.increment === x.increment);
  return id && TIMES[id];
}
function clocksOf(x: unknown, plies: number): (number | null)[] | null | undefined {
  if (x === undefined || x === null) return null;
  if (!Array.isArray(x) || x.length !== plies || !x.every((c) => c === null || isNumber(c, 0, 1e9))) return undefined;
  return x as (number | null)[];
}

// ---- reviews ----

/** Stockfish counts no further; it gets there where a position is decided. */
const MAX_DEPTH = 245;
/** Beyond this a greater depth says nothing about how good the review is. */
const DEEP = 30;

const isScore = (x: unknown): boolean =>
  isRaw(x) && (x.mate === undefined ? isNumber(x.cp, -1e6, 1e6) : isInt(x.mate, -1_000, 1_000));
const isMove = (x: unknown): boolean => typeof x === 'string' && /^([a-h][1-8]){2}[qrbn]?$/.test(x);
const isLine = (x: unknown): boolean =>
  isRaw(x) && isScore(x.score) && isInt(x.depth, 0, MAX_DEPTH) && Array.isArray(x.pv) && x.pv.length <= 300 && x.pv.every(isMove);
const isPercent = (x: unknown): boolean => isNumber(x, 0, 100);
const isCount = (x: unknown): boolean => isInt(x, 0, MAX_PLIES);

function isPlyReview(x: unknown, uci: string): x is PlyReview {
  return isRaw(x) && x.uci === uci && isText(x.san, 12) && (MOVE_CLASSES as readonly unknown[]).includes(x.cls)
    && isPercent(x.before) && isPercent(x.after) && isPercent(x.loss) && isPercent(x.accuracy)
    && (x.motif === undefined || isText(x.motif, 20)) && (x.taken === undefined || isLine(x.taken));
}
function isSideReview(x: unknown): boolean {
  if (!isRaw(x) || !isPercent(x.accuracy) || !isRaw(x.counts) || !isRaw(x.phases)) return false;
  const strength = x.strength === null || (isRaw(x.strength) && isNumber(x.strength.low, 0, 9_999) && isNumber(x.strength.high, 0, 9_999));
  return strength && Object.values(x.counts).every(isCount) && Object.values(x.phases).every(isPercent);
}

/** Friends open stored reviews, so one that is not about this game or would break their screen must not get in. Only known fields are kept. */
export function checkReview(x: unknown, start: string, moves: readonly string[]): Review | null {
  if (!isRaw(x) || !isInt(x.version, 1, REVIEW_VERSION) || !isText(x.engine, 100) || !isText(x.madeAt, 40) || x.startFen !== start) return null;
  const { plies, lines, moments, opening } = x;
  const isPly = (n: unknown): boolean => isInt(n, 0, moves.length);
  if (!Array.isArray(plies) || plies.length !== moves.length || !plies.every((p, i) => isPlyReview(p, moves[i]!))) return null;
  if (!Array.isArray(lines) || lines.length !== moves.length + 1) return null;
  if (!lines.every((l) => Array.isArray(l) && l.length <= 5 && l.every(isLine))) return null;
  if (!Array.isArray(moments) || moments.length > 20 || new Set(moments).size !== moments.length || !moments.every((i) => isInt(i, 0, moves.length - 1))) return null;
  if (opening !== null && !(isRaw(opening) && isText(opening.eco, 10) && isText(opening.name, 200) && isPly(opening.plies))) return null;
  if (![x.middlegame, x.endgame].every((p) => p === null || isPly(p)) || !isSideReview(x.white) || !isSideReview(x.black)) return null;
  const { version, engine, madeAt, startFen, middlegame, endgame, white, black } = x;
  return { version, engine, madeAt, startFen, plies, lines, opening, middlegame, endgame, white, black, moments } as Review;
}

/** What the personal report reads of a review, a small part of the whole. */
export function briefOf(review: Review): Review {
  const short = (n: number) => Math.round(n * 10) / 10;
  return {
    ...review, lines: [],
    plies: review.plies.map(({ taken: _, ...p }) => ({
      ...p, before: short(p.before), after: short(p.after), loss: short(p.loss), accuracy: short(p.accuracy),
    })),
  };
}

/** How deep the engine looked on average, decided positions not counting for more than `DEEP`. */
export function depthOf(review: Review): number {
  const depths = review.lines.flatMap((l) => (l[0] ? [Math.min(DEEP, l[0].depth)] : []));
  return depths.reduce((a, b) => a + b, 0) / Math.max(1, depths.length);
}

