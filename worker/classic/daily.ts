import { dailyPuzzle, dayOf, FIRST_DAY } from '@shared/classic/school/daily';
import type { DailyMonth, DailyResult, DailyView } from '@shared/classic/school/net';
import { isInt, isRaw, Refusal, unclear, type Sql } from './sql';

/** Somebody may leave a puzzle open for days. */
const LONGEST_MS = 1e10;
type Row = { day: string; solved: number; wrong: number; hints: number; ms: number; on_time: number };

/** Days are Istanbul's, `now` is always handed in. */
export class Daily {
  constructor(private readonly sql: Sql) {}

  setUp(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS daily (
        player TEXT, day TEXT, solved INTEGER, wrong INTEGER, hints INTEGER, ms INTEGER, on_time INTEGER, at INTEGER, PRIMARY KEY (player, day)
      )
    `);
    this.sql.exec('CREATE INDEX IF NOT EXISTS daily_by_day ON daily (day, at)');
    // The streak reads only these, however many old days somebody has solved.
    this.sql.exec('CREATE INDEX IF NOT EXISTS daily_on_time ON daily (player, day) WHERE solved = 1 AND on_time = 1');
  }

  /** `friends` tells whom to show, in no order. */
  view(me: string, asked: string | null, now: number, friends: readonly { id: string; name: string }[]): DailyView {
    const today = dayOf(now);
    const day = asked || today;
    const puzzle = this.puzzle(day, today);
    const mine = this.sql.exec<Row>('SELECT * FROM daily WHERE player = ? AND day = ?', me, day).toArray()[0];
    const solvers = this.sql
      .exec<{ player: string; wrong: number; hints: number }>('SELECT player, wrong, hints FROM daily WHERE day = ? AND solved = 1 ORDER BY at, rowid', day)
      .toArray()
      .flatMap(({ player, wrong, hints }) => friends.filter((f) => f.id === player).map((f) => ({ ...f, clean: !wrong && !hints })));
    return {
      day, today, puzzle, solvers, streak: this.streak(me, today),
      mine: mine ? { solved: mine.solved === 1, wrong: mine.wrong, hints: mine.hints, ms: mine.ms } : null,
    };
  }

  /** The first result of a day stays. Returns the day it was for. */
  store(me: string, body: unknown, now: number): string {
    if (!isRaw(body)) throw unclear();
    const { day, solved, wrong, hints, ms } = body;
    if (typeof day !== 'string' || typeof solved !== 'boolean' || !isInt(wrong, 0, 9_999) || !isInt(hints, 0, 99)) throw unclear();
    if (typeof ms !== 'number' || !(ms >= 0 && ms <= LONGEST_MS)) throw unclear();
    const today = dayOf(now);
    this.puzzle(day, today);
    const result: DailyResult = { solved, wrong, hints, ms: Math.round(ms) };
    this.sql.exec(
      'INSERT OR IGNORE INTO daily (player, day, solved, wrong, hints, ms, on_time, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      me, day, result.solved ? 1 : 0, result.wrong, result.hints, result.ms, day === today ? 1 : 0, now,
    );
    return day;
  }

  month(me: string, asked: string | null, now: number): DailyMonth {
    const present = dayOf(now).slice(0, 7);
    const month = asked || present;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Refusal(400, 'Böyle bir ay yok.');
    if (month > present) throw new Refusal(403, 'O ay daha gelmedi.');
    if (month < FIRST_DAY.slice(0, 7)) throw new Refusal(404, 'O ay için bulmaca yok.');
    const days: DailyMonth['days'] = {};
    for (const r of this.sql.exec<Row>('SELECT * FROM daily WHERE player = ? AND day BETWEEN ? AND ? ORDER BY day', me, `${month}-01`, `${month}-31`).toArray()) {
      days[r.day] = !r.solved ? 'seen' : !r.on_time ? 'late' : r.wrong || r.hints ? 'solved' : 'clean';
    }
    return { month, days };
  }

  private puzzle(day: string, today: string): DailyView['puzzle'] {
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || numberOf(day) === null) throw new Refusal(400, 'Böyle bir gün yok.');
    if (day > today) throw new Refusal(403, 'O günün bulmacası daha açılmadı.');
    const puzzle = dailyPuzzle(day);
    if (!puzzle) throw new Refusal(404, 'O gün için bulmaca yok.');
    return puzzle;
  }

  /** Yesterday's end still counts: today is not over. */
  private streak(me: string, today: string): DailyView['streak'] {
    const days = this.sql.exec<{ day: string }>('SELECT day FROM daily WHERE player = ? AND solved = 1 AND on_time = 1 ORDER BY day', me).toArray();
    let best = 0, run = 0, last = -Infinity;
    for (const { day } of days) {
      const n = numberOf(day)!;
      run = n === last + 1 ? run + 1 : 1;
      best = Math.max(best, run);
      last = n;
    }
    return { now: last >= numberOf(today)! - 1 ? run : 0, best };
  }
}

/** Days since 1970; null when the calendar has no such day. */
function numberOf(day: string): number | null {
  const time = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== day ? null : time / 86_400_000;
}
