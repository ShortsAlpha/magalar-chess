import { signal } from '@preact/signals';
import type { EngineLine } from '@shared/classic/types';
import type { Analyse } from '@shared/classic/review';
import licenceUrl from 'stockfish/Copying.txt?url';
import soloWasm from 'stockfish/bin/stockfish-19-lite-single.wasm?url';
import soloJs from 'stockfish/bin/stockfish-19-lite-single.js?url';
import teamWasm from 'stockfish/bin/stockfish-19-lite.wasm?url';
import teamJs from 'stockfish/bin/stockfish-19-lite.js?url';
import { UciEngine, type Found, type Port, type Search } from './uci';

export type { Found, Search } from './uci';

/**
 * Stockfish in Web Workers. It is a separate program (GPL-3.0): its files are shipped exactly as the npm package
 * has them, and we only exchange UCI lines with it.
 */
export const STOCKFISH = {
  name: 'Stockfish 19 (lite)',
  licence: 'GPL-3.0',
  licenceUrl,
  source: 'https://github.com/nmrugg/stockfish.js',
};

export type EngineState =
  | { phase: 'idle' }
  | { phase: 'loading'; /** 0-1 of the download. */ part: number }
  | { phase: 'ready'; workers: number; threads: number }
  | { phase: 'failed'; why: 'wasm' | 'load' };
/** What the engine is doing about itself, for progress and error texts. */
export const engineState = signal<EngineState>({ phase: 'idle' });

const cores = () => navigator.hardwareConcurrency || 2;
const small = () => matchMedia('(pointer: coarse)').matches || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4;
/** Room for one more engine beside a running bot game without anybody noticing. */
export const worksQuietly = () => canRun() && !small() && cores() >= 4;
/** Threads need SharedArrayBuffer, which browsers give only to pages with COOP and COEP headers. */
export const canThread = () => typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated === true;
export const canRun = () => typeof WebAssembly === 'object' && typeof Worker === 'function';

function workerPort(js: string, wasm: string, onLoad?: (part: number) => void): Port {
  const worker = new Worker(`${js}#${encodeURIComponent(new URL(wasm, location.href).href)}`);
  const port: Port = {
    send: (line) => worker.postMessage(line),
    onLine: null, onDeath: null,
    close: () => worker.terminate(),
  };
  worker.onmessage = (e: MessageEvent<unknown>) => { if (typeof e.data === 'string') for (const line of e.data.split('\n')) port.onLine?.(line.trim()); };
  worker.onerror = (e) => { e.preventDefault(); port.onDeath?.(e.message || 'the engine stopped'); };
  if (onLoad) {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e: MessageEvent<{ percent: number }>) => { port.onProgress?.(); onLoad(e.data.percent); if (e.data.percent >= 1) port1.close(); };
    worker.postMessage({ progressPort: port2 }, [port2]);
  }
  return port;
}

interface Task {
  job: Search; signal: AbortSignal | undefined; onInfo: ((lines: EngineLine[], depth: number) => void) | undefined;
  done: (f: Found) => void; fail: (e: unknown) => void; tries: number;
  /** Rather the engine that worked on this lane before: it remembers the neighbouring position. */
  lane: number | undefined;
}

/** A queue in front of one or more engines. Aborted tasks leave the queue or stop their search. */
export class Engine {
  private queue: Task[] = [];
  private free: UciEngine[] = [];
  private all = new Set<UciEngine>();
  private lanes = new WeakMap<UciEngine, number>();
  private closed = false;
  name = STOCKFISH.name;

  private constructor(private open: () => Promise<UciEngine>, readonly workers: number, readonly threads: number) {}

  /**
   * `many`: many short searches (a game review). One single-threaded engine per core beats one engine with many threads there,
   * and it works without any special headers. `one`: a single position at a time (free board, bot), with threads where allowed.
   */
  static async start(use: 'many' | 'one', force?: { workers?: number; threads?: number; /** Work nobody has asked for yet: says nothing about itself. */ quiet?: boolean }): Promise<Engine> {
    const tell = (s: EngineState) => { if (!force?.quiet) engineState.value = s; };
    if (!canRun()) { engineState.value = { phase: 'failed', why: 'wasm' }; throw new Error('no WebAssembly'); }
    const workers = force?.workers ?? (use === 'many' ? Math.min(Math.max(1, cores() - 1), small() ? 2 : 4) : 1);
    const threads = canThread() ? force?.threads ?? (use === 'one' ? Math.min(Math.max(1, cores() - 1), small() ? 2 : 4) : 1) : 1;
    tell({ phase: 'loading', part: 0 });
    const progress = (part: number) => { if (engineState.value.phase === 'loading') tell({ phase: 'loading', part }); };
    const make = (n: number, first: boolean) => UciEngine.open(
      n > 1 ? workerPort(teamJs, teamWasm, first ? progress : undefined) : workerPort(soloJs, soloWasm, first ? progress : undefined),
      n > 1 ? { Threads: n, Hash: 64 } : { Hash: 32 },
    );
    let used = threads;
    let head: UciEngine;
    try { head = await make(threads, true); } catch (e) {
      // Threads refused although the page looked ready for them: the plain build still works.
      if (threads === 1) { tell({ phase: 'failed', why: 'load' }); throw e; }
      used = 1;
      try { head = await make(1, true); } catch (again) { tell({ phase: 'failed', why: 'load' }); throw again; }
    }
    const engine = new Engine(() => make(used, false), workers, used);
    engine.name = head.name;
    engine.add(head);
    tell({ phase: 'ready', workers, threads: used });
    // The others join when they are ready; work begins with the first.
    for (let i = 1; i < workers; i++) void engine.open().then((e) => engine.add(e), () => undefined);
    return engine;
  }

  private add(e: UciEngine): void {
    if (this.closed) { e.close(); return; }
    this.all.add(e);
    this.free.push(e);
    this.next();
  }

  search(job: Search & { lane?: number }, signal?: AbortSignal, onInfo?: (lines: EngineLine[], depth: number) => void): Promise<Found> {
    return new Promise((done, fail) => {
      if (this.closed) return fail(new Error('engine closed'));
      if (signal?.aborted) return fail(signal.reason);
      this.queue.push({ job, signal, onInfo, done, fail, tries: 0, lane: job.lane });
      this.next();
    });
  }
  /** In the form the review pipeline wants. */
  analyse: Analyse = async (job, signal) => (await this.search(job, signal as AbortSignal | undefined)).lines;

  private next(): void {
    while (this.free.length && this.queue.length) {
      const task = this.queue.shift()!;
      if (task.signal?.aborted) { task.fail(task.signal.reason); continue; }
      const own = task.lane === undefined ? -1 : this.free.findIndex((e) => this.lanes.get(e) === task.lane);
      const e = this.free.splice(own < 0 ? this.free.length - 1 : own, 1)[0]!;
      if (task.lane !== undefined) this.lanes.set(e, task.lane);
      void this.run(e, task);
    }
  }
  private async run(e: UciEngine, task: Task): Promise<void> {
    try { task.done(await e.search(task.job, task.signal, task.onInfo)); } catch (error) {
      if (e.dead && !this.closed && !task.signal?.aborted && task.tries++ < 1) this.queue.unshift(task);
      else task.fail(error);
    }
    if (this.closed) return;
    if (!e.dead) { this.free.push(e); this.next(); return; }
    // A crashed worker is replaced; if that fails and nobody is left, everything waiting hears about it.
    this.all.delete(e);
    e.close();
    try { this.add(await this.open()); } catch {
      if (this.all.size) return;
      engineState.value = { phase: 'failed', why: 'load' };
      for (const t of this.queue.splice(0)) t.fail(new Error('engine lost'));
    }
  }

  close(): void {
    this.closed = true;
    for (const t of this.queue.splice(0)) t.fail(new Error('engine closed'));
    for (const e of this.all) e.close();
    if (engineState.value.phase === 'ready') engineState.value = { phase: 'idle' };
  }
}
