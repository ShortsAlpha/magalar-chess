import { DurableObject } from 'cloudflare:workers';
import { after } from '@shared/classic/elo';
import {
  MAX_PGN, MAX_REVIEW,
  type ClassicTable, type GameDetail, type GamePage, type GameSummary, type RatingChange, type ReportResponse, type ReviewResponse, type SaveResponse,
} from '@shared/classic/net';
import type { DailyMonth, DailyView, ExamResponse, PlacementResponse, RatingCard, SchoolState } from '@shared/classic/school/net';
import { START_FEN, type ClassicGame, type Color, type Review } from '@shared/classic/types';
import { lobbyOf, nameOf, PLAYER_HEADER, roster, type Env } from '../env';
import type { FaceList } from '../faces';
import { briefOf, checkGame, checkReview, depthOf, movesOf, startOf } from './checks';
import { Daily } from './daily';
import { changeOf, Ratings } from './ratings';
import { regular, School } from './school';
import { isRaw, Refusal } from './sql';

/** Per person; what friends play against each other is always kept. */
const MAX_IMPORTS = 500;
const MAX_BOT_GAMES = 2_000;
const PAGE = 20;
const MAX_PAGE = 50;
const REPORT = 30;
const MAX_REPORT = 100;
/** Characters in one report; the oldest games stay out when it gets too long. */
const MAX_REPORT_SIZE = 2_000_000;
const GAME_ID = /^[a-z0-9]{12}$/;
/** Bytes of a request about lessons or puzzles. */
const MAX_NOTE = 8_000;

/** What we list of a game; names of friends are filled in when it is read. */
type Listed = Omit<GameSummary, 'savedAt' | 'owner' | 'side' | 'change'>;
type Row = { seq: number; saved: number; owner: string | null; side: Color | null; summary: string; change: string };
const ROW = 'seq, saved, owner, side, summary, change';

/** One instance: every finished classic game with its review, the ratings, the class and the daily puzzle. */
export class Archive extends DurableObject<Env> {
  private readonly sql = this.ctx.storage.sql;
  private readonly ratings = new Ratings(this.sql, (id) => nameOf(this.env, id));
  private readonly school = new School(this.sql, this.ratings);
  private readonly daily = new Daily(this.sql);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // white and black hold friends' ids. `mark` tells the same game sent twice; `moves` is what a review has to match.
    // `rated` is for timed games between friends only; `change` is there for rated games against bots too.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS games (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, mark TEXT UNIQUE, source TEXT, white TEXT, black TEXT, result TEXT,
        rated INTEGER, saved INTEGER, owner TEXT, side TEXT, summary TEXT, moves TEXT, game TEXT, change TEXT
      );
      CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, version INTEGER, depth REAL, review TEXT);
      CREATE TABLE IF NOT EXISTS briefs (id TEXT PRIMARY KEY, brief TEXT);
    `);
    ctx.storage.transactionSync(() => {
      this.ratings.setUp();
      this.school.setUp();
      this.daily.setUp();
    });
  }

  // ---- called by the rooms ----

  /** Safe to call again with the same game: it then only repeats the answer. */
  save(game: ClassicGame): RatingChange | null {
    const known = this.sql.exec<{ change: string }>('SELECT change FROM games WHERE id = ?', game.id).toArray()[0];
    if (known) return changeOf(known.change);
    return this.ctx.storage.transactionSync(() => {
      const [w, b] = [game.white.id!, game.black.id!];
      const [eloW, eloB] = [this.ratings.of(w), this.ratings.of(b)];
      game.white.rating = Math.round(eloW);
      game.black.rating = Math.round(eloB);
      let change: RatingChange | null = null;
      if (game.timeControl && game.result !== '*') {
        const score = game.result === '1-0' ? 1 : game.result === '0-1' ? 0 : 0.5;
        const at = Date.now(), ref = game.id;
        const [newW, newB] = [
          after(eloW, eloB, score, 'friend', this.ratings.results(w)), after(eloB, eloW, (1 - score) as typeof score, 'friend', this.ratings.results(b)),
        ];
        change = {
          w: this.ratings.move(w, newW, { at, why: 'friend', rival: b, ref }), b: this.ratings.move(b, newB, { at, why: 'friend', rival: w, ref }),
        };
      }
      this.insert(game, movesOf(game), { mark: null, white: w, black: b, owner: null, side: null, change, rated: change !== null });
      return change;
    });
  }

  private insert(
    game: ClassicGame, moves: string[],
    x: {
      mark: string | null; white: string | null; black: string | null; owner: string | null; side: Color | null;
      change: RatingChange | null; rated: boolean;
    },
  ): void {
    const { id, source, white, black, result, reason, date, timeControl } = game;
    const listed: Listed = {
      id, source, white, black, result, reason, ...(date ? { date } : {}), timeControl: timeControl ?? null, plies: moves.length,
      accuracy: null, opening: null,
    };
    this.sql.exec(
      `INSERT INTO games (id, mark, source, white, black, result, rated, saved, owner, side, summary, moves, game, change)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, x.mark, source, x.white, x.black, result, x.rated ? 1 : 0, Date.now(), x.owner, x.side,
      JSON.stringify(listed), moves.join(' '), JSON.stringify(game), JSON.stringify(x.change),
    );
  }

  // ---- over HTTP; the worker has checked the session and the origin ----

  override async fetch(request: Request): Promise<Response> {
    try {
      return await this.route(request, request.headers.get(PLAYER_HEADER)!);
    } catch (e) {
      if (e instanceof Refusal) return Response.json({ error: e.message }, { status: e.status });
      throw e;
    }
  }

  private async route(request: Request, me: string): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/klasik\//, '');
    const sent = async (limit: number): Promise<unknown> => {
      const body = await readJson(request, limit);
      // Somebody else has logged in in another tab since that page was opened: nothing of it is theirs.
      if (isRaw(body) && body.by !== undefined && body.by !== me) throw new Refusal(401, 'Bu tarayıcıda artık başka biri giriş yapmış. Sayfayı yenile.');
      return body;
    };
    const note = () => sent(MAX_NOTE);
    const whole = <T>(change: () => T): T => this.ctx.storage.transactionSync(change);
    switch (`${request.method} ${path}`) {
      case 'GET puan': return Response.json(this.card(url.searchParams.get('oyuncu') || me) satisfies RatingCard);
      case 'GET okul': return Response.json(this.school.state(me) satisfies SchoolState);
      case 'POST okul/yerlestirme': {
        const body = await note();
        return Response.json(whole(() => this.school.place(me, body, Date.now())) satisfies PlacementResponse);
      }
      case 'POST okul/ders': {
        const body = await note();
        return Response.json(whole(() => this.school.lesson(me, body, Date.now())) satisfies SchoolState);
      }
      case 'POST okul/sinav': {
        const body = await note();
        return Response.json(whole(() => this.school.exam(me, body, Date.now())) satisfies ExamResponse);
      }
      case 'GET bulmaca': return this.puzzle(me, url.searchParams.get('gun'));
      case 'POST bulmaca': return this.puzzle(me, this.daily.store(me, await note(), Date.now()));
      case 'GET bulmaca/ay': return Response.json(this.daily.month(me, url.searchParams.get('ay'), Date.now()) satisfies DailyMonth);
    }
    const [what, id, part, ...rest] = path.split('/');
    const key = `${request.method} ${what}${id === undefined ? '' : '/ID'}${part === undefined ? '' : `/${part}`}`;
    if (!rest.length && (id === undefined || GAME_ID.test(id))) {
      switch (key) {
        case 'GET games': return Response.json(this.list(url.searchParams, await this.faces()) satisfies GamePage);
        case 'POST games': return this.add(await sent(MAX_PGN * 2), me);
        case 'GET games/ID': return Response.json(this.detail(id!, me, await this.faces()) satisfies GameDetail);
        case 'DELETE games/ID': return this.remove(id!, me);
        case 'PUT games/ID/review': return this.review(id!, await sent(MAX_REVIEW));
        case 'GET report': return this.report(url.searchParams.get('limit'), me);
        case 'GET table': return Response.json(this.table(await this.faces()) satisfies ClassicTable);
      }
    }
    throw new Refusal(404, 'Böyle bir adres yok.');
  }

  /** As they are now, not as they were when the game was played. The archive works without them too. */
  private faces(): Promise<FaceList> {
    return lobbyOf(this.env).faces().catch(() => ({}));
  }

  private card(player: string): RatingCard {
    if (!roster(this.env).some((x) => x.id === player)) throw new Refusal(400, 'Bu isim listede yok.');
    return this.ratings.card(player);
  }

  private async puzzle(me: string, day: string | null): Promise<Response> {
    const faces = await this.faces();
    const friends = roster(this.env).map((x) => ({ ...x, face: faces[x.id] ?? null }));
    return Response.json(this.daily.view(me, day, Date.now(), friends) satisfies DailyView);
  }

  private list(q: URLSearchParams, faces: FaceList): GamePage {
    const where: string[] = [];
    const args: (string | number)[] = [];
    const add = (sql: string, ...values: (string | number)[]) => { where.push(sql); args.push(...values); };
    const one = <T extends string>(name: string, allowed: readonly T[]): T | null => {
      const value = q.get(name);
      if (value === null || value === '') return null;
      if (!(allowed as readonly string[]).includes(value)) throw new Refusal(400, 'Bu süzgeç anlaşılmadı.');
      return value as T;
    };
    const number = (name: string): number | null => {
      const value = q.get(name);
      if (value === null || value === '') return null;
      if (!/^\d{1,12}$/.test(value)) throw new Refusal(400, 'Bu süzgeç anlaşılmadı.');
      return Number(value);
    };
    const ids = roster(this.env).map((x) => x.id);
    const [player, opponent] = [one('player', ids), one('opponent', ids)];
    const color = one('color', ['w', 'b']);
    const result = one('result', ['win', 'loss', 'draw']);
    const source = one('source', ['friend', 'bot', 'import']);
    const reviewed = one('reviewed', ['1', '0']);
    const before = number('before');

    if (player) {
      if (color) add(`${color === 'w' ? 'white' : 'black'} = ?`, player);
      // An import counts as its owner's even when they did not say which side they were.
      else add('(white = ? OR black = ? OR owner = ?)', player, player, player);
    }
    if (opponent) add('(white = ? OR black = ?)', opponent, opponent);
    if (result === 'draw') add("result = '1/2-1/2'");
    else if (result) {
      if (!player) throw new Refusal(400, 'Kimin kazandığı ya da kaybettiği maçlar? Bir oyuncu seç.');
      const [asWhite, asBlack] = result === 'win' ? ['1-0', '0-1'] : ['0-1', '1-0'];
      add('((white = ? AND result = ?) OR (black = ? AND result = ?))', player, asWhite, player, asBlack);
    }
    if (source) add('source = ?', source);
    if (reviewed) add(`id ${reviewed === '1' ? '' : 'NOT '}IN (SELECT id FROM reviews)`);
    if (before !== null) add('seq < ?', before);
    const limit = Math.min(MAX_PAGE, Math.max(1, number('limit') ?? PAGE));
    const rows = this.sql
      .exec<Row>(
        `SELECT ${ROW} FROM games ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY seq DESC LIMIT ?`,
        ...args, limit + 1,
      )
      .toArray();
    const page = rows.slice(0, limit);
    return { games: page.map((r) => this.summary(r, faces)), next: rows.length > limit ? String(page.at(-1)!.seq) : null };
  }

  private summary(r: Row, faces: FaceList): GameSummary {
    const face = (id: string | undefined) => ({ face: (id && faces[id]) || null });
    const owner = r.owner === null ? null : { id: r.owner, name: nameOf(this.env, r.owner), ...face(r.owner) };
    const { white, black, ...rest } = JSON.parse(r.summary) as Listed;
    return {
      ...rest, white: { ...white, ...face(white.id) }, black: { ...black, ...face(black.id) }, savedAt: r.saved, owner, side: r.side,
      change: changeOf(r.change),
    };
  }

  private rowOf(id: string): Row & { source: string; moves: string; game: string } {
    const row = this.sql
      .exec<Row & { source: string; moves: string; game: string }>(
        `SELECT ${ROW}, source, moves, game FROM games WHERE id = ?`, id,
      )
      .toArray()[0];
    if (!row) throw new Refusal(404, 'Bu maç arşivde yok. Silinmiş olabilir.');
    return row;
  }

  private detail(id: string, me: string, faces: FaceList): GameDetail {
    const row = this.rowOf(id);
    const review = this.sql.exec<{ review: string }>('SELECT review FROM reviews WHERE id = ?', id).toArray()[0];
    return {
      game: JSON.parse(row.game) as ClassicGame, review: review ? (JSON.parse(review.review) as Review) : null,
      summary: this.summary(row, faces), mine: row.source === 'import' && row.owner === me,
    };
  }

  private async add(body: unknown, me: string): Promise<Response> {
    const id = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => (x % 36).toString(36)).join('');
    const checked = checkGame(body, id, { id: me, name: nameOf(this.env, me) });
    if (!checked.ok) throw new Refusal(400, checked.error);
    const { game, moves, side } = checked;
    const text = JSON.stringify([me, side, { ...game, id: '' }]);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    const mark = [...new Uint8Array(hash)].map((x) => x.toString(16).padStart(2, '0')).join('');
    const known = this.sql.exec<{ id: string; change: string }>('SELECT id, change FROM games WHERE mark = ?', mark).toArray()[0];
    const answer = (id: string, change: RatingChange | null): SaveResponse =>
      ({ id, ...(game.source === 'bot' ? { rating: change && change[side!] } : {}) });
    if (known) return Response.json(answer(known.id, changeOf(known.change)));

    const { n } = this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM games WHERE owner = ? AND source = ?', me, game.source).one();
    if (n >= (game.source === 'import' ? MAX_IMPORTS : MAX_BOT_GAMES)) {
      throw new Refusal(409, game.source === 'import' ? `En çok ${MAX_IMPORTS} maç yükleyebilirsin. Önce eskilerden birini sil.` : 'Bota karşı maçların için yer kalmadı.');
    }
    const change = this.ctx.storage.transactionSync(() => {
      const change = game.source === 'bot' ? this.rate(game, moves, me, side!) : null;
      this.insert(game, moves, {
        mark, white: side === 'w' ? me : null, black: side === 'b' ? me : null, owner: me, side, change, rated: false,
      });
      return change;
    });
    return Response.json(answer(id, change), { status: 201 });
  }

  /** A timed game against one of the regulars, from the usual position, in which both have moved. */
  private rate(game: ClassicGame, moves: string[], me: string, side: Color): RatingChange | null {
    const player = side === 'w' ? game.black : game.white;
    const bot = regular(player.name);
    if (!bot) return null;
    player.rating = bot.elo;
    if (!game.timeControl || moves.length < 2 || game.result === '*' || startOf(game) !== START_FEN) return null;
    const score = game.result === '1/2-1/2' ? 0.5 : (game.result === '1-0') === (side === 'w') ? 1 : 0;
    const elo = after(this.ratings.of(me), bot.elo, score, 'bot', this.ratings.results(me));
    const mine = this.ratings.move(me, elo, { at: Date.now(), why: 'bot', rival: bot.name, ref: game.id });
    const its: [number, number] = [bot.elo, bot.elo];
    return side === 'w' ? { w: mine, b: its } : { w: its, b: mine };
  }

  private remove(id: string, me: string): Response {
    const row = this.rowOf(id);
    if (row.source !== 'import') throw new Refusal(403, 'Yalnız yüklediğin maçlar silinebilir.');
    if (row.owner !== me) throw new Refusal(403, 'Bu maçı sen yüklemedin.');
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM reviews WHERE id = ?', id);
      this.sql.exec('DELETE FROM briefs WHERE id = ?', id);
      this.sql.exec('DELETE FROM games WHERE id = ?', id);
    });
    return Response.json({ ok: true });
  }

  /** Keeps the better of two reviews: the newer format, then the one that looked deeper. */
  private review(id: string, body: unknown): Response {
    const row = this.rowOf(id);
    const review = checkReview(body, startOf(JSON.parse(row.game) as ClassicGame), row.moves.split(' '));
    if (!review) throw new Refusal(400, 'Bu analiz maça uymuyor.');
    const depth = depthOf(review);
    const [stored] = this.sql.exec<{ review: string }>('SELECT review FROM reviews WHERE id = ?', id).toArray();
    if (stored) {
      const old = JSON.parse(stored.review) as Review;
      if (review.version < old.version || (review.version === old.version && depth <= depthOf(old))) {
        return Response.json({ stored: false } satisfies ReviewResponse);
      }
    }
    const listed: Listed = {
      ...(JSON.parse(row.summary) as Listed),
      accuracy: { w: review.white.accuracy, b: review.black.accuracy }, opening: review.opening?.name ?? null,
    };
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT OR REPLACE INTO reviews VALUES (?, ?, ?, ?)', id, review.version, depth, JSON.stringify(review));
      this.sql.exec('INSERT OR REPLACE INTO briefs VALUES (?, ?)', id, JSON.stringify(briefOf(review)));
      this.sql.exec('UPDATE games SET summary = ? WHERE id = ?', JSON.stringify(listed), id);
    });
    return Response.json({ stored: true } satisfies ReviewResponse);
  }

  private report(limit: string | null, me: string): Response {
    if (limit !== null && !/^\d{1,4}$/.test(limit)) throw new Refusal(400, 'Bu süzgeç anlaşılmadı.');
    const n = Math.min(MAX_REPORT, Math.max(1, Number(limit ?? REPORT)));
    const rows = this.sql.exec<{ white: string | null; game: string; brief: string }>(
      `SELECT games.white, games.game, briefs.brief FROM games JOIN briefs ON briefs.id = games.id
       WHERE games.white = ? OR games.black = ? ORDER BY games.seq DESC LIMIT ?`, me, me, n,
    );
    const games: ReportResponse['games'] = [];
    let size = 0;
    for (const row of rows) {
      const { clocks: _, ...game } = JSON.parse(row.game) as ClassicGame;
      game.pgn = '';
      game[row.white === me ? 'white' : 'black'].id = me;
      size += row.brief.length;
      if (size > MAX_REPORT_SIZE) break;
      games.push({ game, review: JSON.parse(row.brief) as Review });
    }
    return Response.json({ games } satisfies ReportResponse);
  }

  private table(faces: FaceList): ClassicTable {
    const [results, grades] = [this.ratings.counts(), this.school.grades()];
    const players = roster(this.env).map((x) => ({
      ...x, face: faces[x.id] ?? null, elo: Math.round(this.ratings.of(x.id)), games: 0, wins: 0, draws: 0, losses: 0,
      results: results.get(x.id) ?? 0, grade: grades.get(x.id) ?? null,
    }));
    const duels = new Map<string, ClassicTable['duels'][number]>();
    const rows = this.sql
      .exec<{ white: string; black: string; result: string; n: number }>(
        'SELECT white, black, result, COUNT(*) AS n FROM games WHERE rated = 1 GROUP BY white, black, result',
      )
      .toArray();
    for (const { white, black, result, n } of rows) {
      const [a, b] = [white, black].sort() as [string, string];
      const duel = duels.get(`${a} ${b}`) ?? { a, b, aWins: 0, bWins: 0, draws: 0 };
      duels.set(`${a} ${b}`, duel);
      const winner = result === '1-0' ? white : result === '0-1' ? black : null;
      if (winner === null) duel.draws += n;
      else duel[winner === a ? 'aWins' : 'bWins'] += n;
      for (const p of players) {
        if (p.id !== white && p.id !== black) continue;
        p.games += n;
        p[winner === null ? 'draws' : winner === p.id ? 'wins' : 'losses'] += n;
      }
    }
    return { players: players.sort((a, b) => b.elo - a.elo), duels: [...duels.values()] };
  }
}

/** Keeps at most `limit` bytes, whatever the sender claims. A little more is read and dropped, so the refusal gets through. */
async function readJson(request: Request, limit: number): Promise<unknown> {
  const tooBig = () => new Refusal(413, 'Bu çok büyük, saklanamaz.');
  if (Number(request.headers.get('Content-Length') ?? 0) > limit * 4) throw tooBig();
  const parts: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    for await (const part of request.body as ReadableStream<Uint8Array>) {
      size += part.byteLength;
      if (size > limit * 4) throw tooBig();
      if (size <= limit) parts.push(part);
    }
  }
  if (size > limit) throw tooBig();
  try {
    return JSON.parse(await new Blob(parts).text());
  } catch {
    throw new Refusal(400, 'Bu istek anlaşılmadı.');
  }
}
