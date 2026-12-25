import { START_ELO, type RatingChange } from '@shared/classic/net';
import type { EloSource } from '@shared/classic/elo';
import type { RatingCard, RatingStep } from '@shared/classic/school/net';
import type { Sql } from './sql';

const LOG = 100;
type Step = { at: number; elo: number; change: number; why: EloSource; rival: string | null; ref: string | null };

/** A stored change; null when there is none or it cannot be read. One odd old row must not stop anything. */
export function changeOf(text: unknown): RatingChange | null {
  const isPair = (x: unknown) => Array.isArray(x) && x.length === 2 && x.every(Number.isFinite);
  try {
    const change = JSON.parse(text as string) as RatingChange | null;
    return change && isPair(change.w) && isPair(change.b) ? change : null;
  } catch {
    return null;
  }
}

/** One Elo per player and the log of everything that moved it. */
export class Ratings {
  constructor(private readonly sql: Sql, private readonly nameOf: (player: string) => string) {}

  /** Call it once `games` exists, within a transaction. */
  setUp(): void {
    this.sql.exec('CREATE TABLE IF NOT EXISTS ratings (player TEXT PRIMARY KEY, elo REAL)');
    if (this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'steps'").toArray().length) return;
    // `rival` is a player's id for friend games, otherwise what is to be shown. `ref` is a game.
    this.sql.exec(`
      CREATE TABLE steps (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, player TEXT, at INTEGER, elo REAL, change INTEGER, why TEXT, rival TEXT, ref TEXT
      )
    `);
    this.sql.exec('CREATE INDEX steps_by_player ON steps (player, seq)');
    this.recall();
  }

  /** Friend games were rated before there was a log. The ratings themselves are right and stay. */
  private recall(): void {
    const games = this.sql
      .exec<{ id: string; white: string | null; black: string | null; saved: number; change: string | null }>(
        'SELECT id, white, black, saved, change FROM games WHERE rated = 1 ORDER BY seq',
      )
      .toArray();
    for (const { id, white, black, saved, change: text } of games) {
      const change = changeOf(text);
      if (!change || !white || !black) continue;
      const { w, b } = change;
      this.log(white, w, w[1], { at: saved, why: 'friend', rival: black, ref: id });
      this.log(black, b, b[1], { at: saved, why: 'friend', rival: white, ref: id });
    }
  }

  of(player: string): number {
    return this.sql.exec<{ elo: number }>('SELECT elo FROM ratings WHERE player = ?', player).toArray()[0]?.elo ?? START_ELO;
  }

  /** Rated games so far, per player. The level test and the exams move the Elo but are no games. */
  counts(): Map<string, number> {
    const rows = this.sql.exec<{ player: string; n: number }>("SELECT player, COUNT(*) AS n FROM steps WHERE why IN ('friend', 'bot') GROUP BY player");
    return new Map(rows.toArray().map((r) => [r.player, r.n]));
  }
  results(player: string): number {
    return this.sql
      .exec<{ n: number }>("SELECT COUNT(*) AS n FROM steps WHERE player = ? AND why IN ('friend', 'bot')", player).toArray()[0]!.n;
  }

  /** Before and after, as shown. */
  move(player: string, elo: number, step: { at: number; why: EloSource; rival?: string; ref?: string }): [number, number] {
    const change: [number, number] = [Math.round(this.of(player)), Math.round(elo)];
    this.sql.exec('INSERT OR REPLACE INTO ratings VALUES (?, ?)', player, elo);
    this.log(player, change, elo, step);
    return change;
  }

  private log(player: string, [from, to]: [number, number], elo: number, x: { at: number; why: EloSource; rival?: string; ref?: string }): void {
    this.sql.exec(
      'INSERT INTO steps (player, at, elo, change, why, rival, ref) VALUES (?, ?, ?, ?, ?, ?, ?)',
      player, x.at, elo, to - from, x.why, x.rival ?? null, x.ref ?? null,
    );
  }

  card(player: string): RatingCard {
    const elo = Math.round(this.of(player));
    const { best } = this.sql.exec<{ best: number | null }>('SELECT MAX(elo) AS best FROM steps WHERE player = ?', player).toArray()[0]!;
    // Where one began counts too, unless the level test came first: then one began with its result.
    const [first] = this.sql.exec<Step>('SELECT at, elo, change, why, rival, ref FROM steps WHERE player = ? ORDER BY seq LIMIT 1', player).toArray();
    const start = !first ? elo : Math.round(first.elo) - (first.why === 'placement' ? 0 : first.change);
    const steps = this.sql
      .exec<Step>('SELECT at, elo, change, why, rival, ref FROM steps WHERE player = ? ORDER BY seq DESC LIMIT ?', player, LOG).toArray().reverse();
    const log = steps.map((s): RatingStep => ({
      at: s.at, elo: Math.round(s.elo), change: s.change, why: s.why,
      ...(s.rival === null ? {} : { rival: s.why === 'friend' ? this.nameOf(s.rival) : s.rival }), ...(s.ref === null ? {} : { ref: s.ref }),
    }));
    return { elo, results: this.results(player), peak: Math.max(start, Math.round(best ?? elo)), log };
  }
}
