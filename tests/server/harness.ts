import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  dropCells, heldTypes, inflateView, legalMoves, pieceAt,
  type Action, type ClientMsg, type GameEvent, type GameView, type LobbyClientMsg, type LobbyServerMsg, type RoomView, type ServerMsg,
} from '@shared';

/** A free port for every test file, so that two runs on one machine never talk to each other's server. */
export const PORT = await new Promise<number>((done, failed) => {
  const probe = createServer().once('error', failed).listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo;
    probe.close(() => done(port));
  });
});
export const BASE = `http://127.0.0.1:${PORT}`;
/** Different for every test file: whoever accepts it is the server started here. */
export const CODE = `test-${crypto.randomUUID().slice(0, 8)}`;
export const NAMES = ['Ada', 'Işıl', 'Gökçe', 'Şule', 'Ömer', 'Çağrı'];
export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The real worker under `wrangler dev`, with its own secrets and its own storage. */
export class Server {
  private readonly dir = mkdtempSync(join(tmpdir(), 'masa-'));
  private child: ChildProcess | null = null;
  log = '';

  /** `waitScale` shortens how long tables wait for people who are away; `extra` are more lines for the settings. */
  constructor(waitScale = 1, extra = '') {
    writeFileSync(
      join(this.dir, 'env'),
      `PLAYERS='${JSON.stringify(NAMES)}'\nGROUP_CODE='${CODE}'\nSESSION_SECRET='only-for-this-test'\nWAIT_SCALE='${waitScale}'\n${extra}`,
    );
  }

  async start(): Promise<void> {
    this.child = spawn(
      process.execPath,
      ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(PORT), '--inspector-port', '0',
        '--persist-to', join(this.dir, 'state'), '--env-file', join(this.dir, 'env')],
      { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }, detached: process.platform !== 'win32' },
    );
    this.child.stdout!.on('data', (x) => (this.log += x));
    this.child.stderr!.on('data', (x) => (this.log += x));
    for (let i = 0; i < 160; i++) {
      if (this.child.exitCode !== null) break;
      const status = await post('/api/login', { code: CODE }).then((r) => r.status, () => 0);
      if (status === 200) return;
      if (status === 401) throw new Error(`another server is listening on port ${PORT}`);
      await sleep(500);
    }
    throw new Error(`wrangler dev did not start:\n${this.log}`);
  }

  async stop(): Promise<void> {
    const pid = this.child?.pid;
    if (!pid) return;
    const closed = new Promise((done) => this.child!.once('close', done));
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
    else process.kill(-pid, 'SIGKILL');
    await Promise.race([closed, sleep(5_000)]);
    this.child = null;
  }

  async dispose(): Promise<void> {
    await this.stop();
    try {
      rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {
      // Windows may still hold a file; it is only a temp folder.
    }
  }
}

export const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(BASE + path, { method: 'POST', headers: { Origin: BASE, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

export async function login(playerId: string): Promise<string> {
  const res = await post('/api/login', { code: CODE, playerId });
  if (!res.ok) throw new Error(`login ${playerId}: ${res.status} ${await res.text()}`);
  return res.headers.get('set-cookie')!.split(';')[0]!;
}

/** Node's WebSocket takes headers as an extra option. */
export function open(path: string, headers: Record<string, string>): WebSocket {
  const Socket = WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => WebSocket;
  return new Socket(`ws://127.0.0.1:${PORT}${path}`, { headers });
}

/** A socket that remembers what came in. */
export class Peer<In extends { t: string }, Out> {
  readonly got: In[] = [];
  readonly raw: string[] = [];
  closed: number | null = null;
  onMessage: (msg: In) => void = () => {};
  readonly ws: WebSocket;

  constructor(path: string, cookie: string, origin = BASE) {
    this.ws = open(path, { Cookie: cookie, Origin: origin });
    this.ws.onmessage = (e) => {
      const msg = JSON.parse(e.data as string) as In;
      this.raw.push(e.data as string);
      this.got.push(msg);
      this.onMessage(msg);
    };
    this.ws.onclose = (e) => (this.closed = e.code);
    this.ws.onerror = () => {};
  }

  send(msg: Out): void {
    this.ws.send(JSON.stringify(msg));
  }

  /** The newest message that fits, waiting for it if need be. `since` skips older ones. */
  async until<T extends In>(fits: (msg: In) => msg is T, since?: number, ms?: number): Promise<T>;
  async until(fits: (msg: In) => boolean, since?: number, ms?: number): Promise<In>;
  async until(fits: (msg: In) => boolean, since = 0, ms = 15_000): Promise<In> {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) {
      const hit = this.got.slice(since).findLast(fits);
      if (hit) return hit;
    }
    throw new Error(`nothing fitting came; last: ${JSON.stringify(this.got.at(-1))?.slice(0, 400)}`);
  }

  async gone(): Promise<number> {
    for (let i = 0; i < 500 && this.closed === null; i++) await sleep(20);
    if (this.closed === null) throw new Error('the socket is still open');
    return this.closed;
  }

  close(): void {
    this.ws.close();
  }
}

export type LobbyPeer = Peer<LobbyServerMsg, LobbyClientMsg>;
export const lobby = (cookie: string): LobbyPeer => new Peer('/api/ws/lobby', cookie);

export class Player extends Peer<ServerMsg, ClientMsg> {
  room: RoomView | null = null;
  view: GameView | null = null;
  readonly events: GameEvent[] = [];
  readonly rejects: string[] = [];
  private ids = 0;

  constructor(readonly id: string, readonly code: string, cookie: string) {
    super(`/api/ws/room/${code}`, cookie);
    this.onMessage = (msg) => {
      if (msg.t === 'room') this.room = msg.room;
      if (msg.t === 'reject') this.rejects.push(msg.error);
      if (msg.t === 'game') {
        this.view = inflateView(msg.view);
        this.events.push(...msg.events);
      }
    };
  }

  get seat(): number {
    return this.view!.seats.find((s) => s.playerId === this.id)!.seat;
  }

  act(action: Action): number {
    this.send({ t: 'act', id: ++this.ids, action });
    return this.ids;
  }

  async when(fits: () => boolean, ms = 15_000): Promise<void> {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) if (fits()) return;
    throw new Error(`waited in vain; rejects: ${this.rejects.join(' | ')}; events: ${JSON.stringify(this.events.slice(-8))}`);
  }

  /** What a hasty beginner would do, worked out from the view alone, as a client would. */
  idea(now: number): Action | null {
    const v = this.view!;
    const mine = v.pieces.filter((p) => p.owner === this.seat);
    let best: { score: number; action: Action } | null = null;
    for (const p of mine) {
      for (const to of legalMoves(v, p.id, now)) {
        const target = pieceAt(v, to);
        const value = target ? { K: 100, Q: 9, R: 5, B: 3, N: 3, P: 1 }[target.type] : 0;
        const score = value + Math.random() - v.board.cells[to]!.ring * (p.type === 'K' ? 1 : 0.2);
        if (!best || score > best.score) best = { score, action: { type: 'move', piece: p.id, to } };
      }
    }
    // Esir: a prisoner in hand is put down at once.
    for (const type of heldTypes(v, this.seat)) {
      const to = dropCells(v, this.seat, type);
      if (to.length) return { type: 'drop', piece: type, to: to[Math.floor(Math.random() * to.length)]! };
    }
    return best?.action ?? null;
  }
}
