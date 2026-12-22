import { signal } from '@preact/signals';
import { backend, type Wire } from './backend';
import { whoAmI } from './api';

/**
 * connecting: first try. retrying: was open or will try again shortly. down: several tries failed, still trying.
 * missing: the address does not exist. expired: the session is gone. Both of these stop the retries.
 */
export type LinkState = 'idle' | 'connecting' | 'open' | 'retrying' | 'down' | 'missing' | 'expired';

const BACKOFF = [300, 700, 1500, 3000, 6000, 10_000];
const DOWN_AFTER = 3;
const OPEN_TIMEOUT = 8000;
/** Both sockets greet with the full state; without it the line is dead, whatever the browser says. */
const GREETING_TIMEOUT = 6000;
/** A phone that slept this long has probably lost its connection without noticing. */
const SLEPT_MS = 20_000;
/** How long an answer to a ping may take. */
const ANSWER_MS = 8000;
/** After waking up, the first check is due at once; give the answer a moment to arrive. */
const WAKE_MS = 3000;

interface Handlers<In> {
  onMessage(msg: In): void;
  onOpen?(): void;
  /** The connection is gone; whatever was sent and not answered may or may not have arrived. */
  onLost?(): void;
  /** Sends a ping and says when the next one is due. Without it only the greeting is checked. */
  ping?(): number;
}

/** A typed JSON socket that keeps itself alive. Only the newest wire is ever listened to. */
export class Link<In, Out> {
  readonly state = signal<LinkState>('idle');
  private wire: Wire | null = null;
  private generation = 0;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private path = '';
  private beat: ReturnType<typeof setTimeout> | undefined;
  private answer: ReturnType<typeof setTimeout> | undefined;
  private probing = false;

  constructor(private readonly on: Handlers<In>) {
    addEventListener('online', () => this.nudge());
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > SLEPT_MS) this.wake();
      this.nudge();
    });
  }

  start(path: string): void {
    this.stop();
    this.path = path;
    this.failures = 0;
    this.state.value = 'connecting';
    this.open();
  }

  stop(): void {
    this.drop();
    this.path = '';
    this.state.value = 'idle';
  }

  /** False when there is no open connection; nothing is queued, the caller tells the player. */
  send(msg: Out): boolean {
    if (this.state.value !== 'open' || !this.wire) return false;
    this.wire.send(JSON.stringify(msg));
    return true;
  }

  /** Try now instead of waiting for the backoff. */
  nudge(): void {
    if (this.state.value === 'retrying' || this.state.value === 'down') this.open();
  }

  /** The other end went silent: throw the wire away and reconnect. */
  restart(): void {
    if (this.state.value !== 'open') return;
    this.lost();
  }

  /** The page was away for a while: make sure somebody is still on the line. */
  private wake(): void {
    if (this.state.value !== 'open') return;
    if (!this.on.ping) return this.restart();
    this.forgetPing();
    this.on.ping();
    this.expect(WAKE_MS);
  }

  private pulse(): void {
    if (!this.on.ping) return;
    const next = this.on.ping();
    this.expect(ANSWER_MS);
    this.beat = setTimeout(() => this.pulse(), next);
  }

  /**
   * Only silence after a question counts: a quiet room says nothing for minutes, and a hidden tab
   * may ask only once a minute. A check that comes late means the page itself was asleep, so the
   * answer may be waiting behind it.
   */
  private expect(ms: number, last = false): void {
    if (this.answer !== undefined) return;
    const due = Date.now() + ms;
    this.answer = setTimeout(() => {
      this.answer = undefined;
      if (!last && Date.now() - due > 1000) this.expect(WAKE_MS, true);
      else this.restart();
    }, ms);
  }

  private forgetPing(): void {
    clearTimeout(this.answer);
    this.answer = undefined;
  }

  private drop(): void {
    this.generation++;
    clearTimeout(this.timer);
    clearTimeout(this.beat);
    this.forgetPing();
    const wire = this.wire;
    this.wire = null;
    if (wire) {
      wire.onopen = wire.onmessage = wire.onclose = null;
      try { wire.close(); } catch { /* already gone */ }
    }
  }

  private open(): void {
    this.drop();
    const mine = this.generation;
    const wire = backend.open(this.path);
    this.wire = wire;
    this.timer = setTimeout(() => mine === this.generation && this.failed(), OPEN_TIMEOUT);
    wire.onopen = () => {
      if (mine !== this.generation) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => mine === this.generation && this.lost(), GREETING_TIMEOUT);
      this.state.value = 'open';
      this.on.onOpen?.();
      this.pulse();
    };
    wire.onmessage = (e) => {
      if (mine !== this.generation) return;
      clearTimeout(this.timer);
      this.forgetPing();
      this.failures = 0;
      let msg: In;
      try { msg = JSON.parse(e.data as string) as In; } catch { return; }
      this.on.onMessage(msg);
    };
    wire.onclose = (e) => {
      if (mine !== this.generation) return;
      if (e.code === 4404) this.end('missing');
      else if (e.code === 4401) this.end('expired');
      else if (this.state.value === 'open') this.lost();
      else this.failed();
    };
  }

  private lost(): void {
    this.failures++;
    this.state.value = 'retrying';
    this.on.onLost?.();
    this.retry();
  }

  private end(state: 'missing' | 'expired'): void {
    this.drop();
    this.state.value = state;
  }

  private failed(): void {
    this.failures++;
    this.state.value = this.failures >= DOWN_AFTER ? 'down' : 'retrying';
    // First the next try, then the question why: the line must not wait for an answer that may never come.
    this.retry();
    void this.probe();
  }

  /** Browsers do not say why an upgrade was refused, so ask over plain HTTP. */
  private async probe(): Promise<void> {
    if (this.probing) return;
    this.probing = true;
    const { path } = this;
    const current = () => path === this.path && this.state.value !== 'open';
    try {
      if ((await whoAmI()) === null) {
        if (current()) this.end('expired');
        return;
      }
      const res = await backend.request(path);
      if (res.status === 404 && current()) this.end('missing');
    } catch {
      if (!current()) return;
      this.failures = Math.max(this.failures, DOWN_AFTER);
      this.state.value = 'down';
    } finally {
      this.probing = false;
    }
  }

  private retry(): void {
    this.drop();
    const wait = BACKOFF[Math.min(this.failures, BACKOFF.length - 1)]!;
    this.timer = setTimeout(() => this.open(), wait * (0.8 + Math.random() * 0.4));
  }
}
