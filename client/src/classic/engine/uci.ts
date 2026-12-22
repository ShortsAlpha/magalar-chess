import type { EngineLine, Uci } from '@shared/classic/types';

/** One engine process that speaks UCI, wherever it runs: a Web Worker here, a child process in the tests. */
export interface Port {
  send(line: string): void;
  onLine: ((line: string) => void) | null;
  onDeath: ((why: string) => void) | null;
  /** Still downloading: whoever waits for the first answer waits longer. */
  onProgress?: () => void;
  close(): void;
}

export interface Search {
  startFen: string;
  moves?: Uci[];
  /** MultiPV, 1 when absent. */
  lines?: number;
  /** At least one limit, or `infinite` until aborted. */
  nodes?: number;
  ms?: number;
  depth?: number;
  infinite?: boolean;
  /** Look only at these moves. */
  only?: Uci[];
  /** Extra UCI options for this search, e.g. { 'Skill Level': 3 }. They go back to their default afterwards. */
  options?: Record<string, string | number | boolean>;
}
export interface Found { best: Uci | null; lines: EngineLine[]; nps: number }

const DEFAULTS: Record<string, string | number | boolean> = { 'Skill Level': 20, UCI_LimitStrength: false, UCI_Elo: 3190 };

export class UciEngine {
  /** Set when the process is gone; the pool replaces it. */
  dead: string | null = null;
  /** From `id name`, e.g. "Stockfish 19 Lite". */
  name = 'Stockfish';
  private waiting: { until: (line: string) => boolean; done: () => void; fail: (e: Error) => void } | null = null;
  private lastOptions: Record<string, string | number | boolean> = {};

  private constructor(private port: Port) {
    port.onLine = (line) => {
      if (line.startsWith('id name ')) this.name = line.slice(8).trim();
      const w = this.waiting;
      if (w?.until(line)) { this.waiting = null; w.done(); }
    };
    port.onDeath = (why) => {
      this.dead = why;
      const w = this.waiting;
      this.waiting = null;
      w?.fail(new Error(why));
    };
  }

  static async open(port: Port, options: Record<string, string | number> = {}, patience = 25_000): Promise<UciEngine> {
    const engine = new UciEngine(port);
    const watch = () => setTimeout(() => port.onDeath?.('no answer from the engine'), patience);
    let late = watch();
    port.onProgress = () => { clearTimeout(late); late = watch(); };
    try {
      await engine.expect(() => port.send('uci'), (l) => l === 'uciok');
      for (const [k, v] of Object.entries(options)) port.send(`setoption name ${k} value ${v}`);
      await engine.expect(() => port.send('isready'), (l) => l === 'readyok');
      return engine;
    } catch (e) {
      port.close();
      throw e;
    } finally { clearTimeout(late); delete port.onProgress; }
  }

  private expect(start: () => void, until: (line: string) => boolean): Promise<void> {
    if (this.dead) return Promise.reject(new Error(this.dead));
    return new Promise((done, fail) => { this.waiting = { until, done, fail }; start(); });
  }

  /** One search at a time; the pool sees to that. Rejects with the signal's reason when aborted. */
  async search(job: Search, signal?: AbortSignal, onInfo?: (lines: EngineLine[], depth: number) => void): Promise<Found> {
    signal?.throwIfAborted();
    const wanted = { ...job.options, MultiPV: job.lines ?? 1 };
    for (const k of Object.keys(this.lastOptions)) if (!(k in wanted) && k in DEFAULTS) this.port.send(`setoption name ${k} value ${DEFAULTS[k]}`);
    for (const [k, v] of Object.entries(wanted)) if (this.lastOptions[k] !== v) this.port.send(`setoption name ${k} value ${v}`);
    this.lastOptions = wanted;

    const blackToMove = (job.startFen.split(' ')[1] === 'b') !== ((job.moves?.length ?? 0) % 2 === 1);
    const lines: EngineLine[] = [];
    let best: Uci | null = null, nps = 0;
    const limits = [
      job.infinite ? 'infinite' : '', job.nodes ? `nodes ${Math.round(job.nodes)}` : '', job.ms ? `movetime ${Math.round(job.ms)}` : '',
      job.depth ? `depth ${job.depth}` : '', job.only?.length ? `searchmoves ${job.only.join(' ')}` : '',
    ].filter(Boolean).join(' ');
    const stop = () => this.port.send('stop');
    signal?.addEventListener('abort', stop, { once: true });
    try {
      await this.expect(() => {
        this.port.send(`position fen ${job.startFen}${job.moves?.length ? ` moves ${job.moves.join(' ')}` : ''}`);
        this.port.send(`go ${limits}`);
      }, (line) => {
        if (line.startsWith('bestmove')) { const m = line.split(' ')[1]; best = m && m !== '(none)' ? m : null; return true; }
        const info = readInfo(line, blackToMove);
        if (!info) return false;
        if (info.bound && lines[info.rank - 1]) return false;
        lines[info.rank - 1] = info.line;
        nps = info.nps || nps;
        if (onInfo && !signal?.aborted && info.rank === Math.min(job.lines ?? 1, lines.length)) onInfo(lines.filter(Boolean).slice(), info.line.depth);
        return false;
      });
    } finally { signal?.removeEventListener('abort', stop); }
    signal?.throwIfAborted();
    return { best, lines: lines.filter(Boolean), nps };
  }

  /** Forget the hash: a new game. */
  reset(): Promise<void> {
    return this.expect(() => { this.port.send('ucinewgame'); this.port.send('isready'); }, (l) => l === 'readyok');
  }
  close(): void { this.dead ??= 'closed'; this.port.close(); }
}

/** Scores come from the side to move; everything of ours is from White's side. */
export function readInfo(line: string, blackToMove: boolean): { rank: number; bound: boolean; nps: number; line: EngineLine } | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
  const word = (key: string) => { const m = new RegExp(` ${key} (-?\\d+)`).exec(line); return m ? Number(m[1]) : null; };
  const cp = word('score cp'), mate = word('score mate');
  if (cp === null && mate === null) return null;
  const sign = blackToMove ? -1 : 1;
  return {
    rank: word('multipv') ?? 1,
    bound: / (lower|upper)bound /.test(line),
    nps: word('nps') ?? 0,
    line: {
      score: mate !== null ? { mate: sign * mate } : { cp: sign * cp! || 0 },
      depth: word('depth') ?? 0,
      pv: line.slice(line.indexOf(' pv ') + 4).trim().split(/\s+/),
    },
  };
}
