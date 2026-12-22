import type { ChatLine } from '@shared';

const KEEP = 50;
const MAX_TEXT = 200;
/** Messages per person within the window. */
const MANY = 5;
const WINDOW_MS = 10_000;
/** Lines wait this long and are then written together; a restart in between costs only the last few seconds of talk. */
const SAVE_MS = 5_000;

/** Plain text in one line; empty when nothing is left. Joiners stay, emoji need them. */
export function tidy(text: string): string {
  const plain = text.replace(/\p{Cs}/gu, '').replace(/[\p{Zl}\p{Zp}\p{Cc}]+/gu, ' ').replace(/(?!\u200d)\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
  return [...plain].slice(0, MAX_TEXT).join('').trim();
}

/** The part of a storage that is needed here. */
export interface Kv { get<T>(key: string): T | undefined; put(key: string, value: unknown): void }

/** The talk at one table: the last lines, kept over hibernation with as few writes as possible. */
export class Chat {
  private lines: ChatLine[];
  private next: number;
  private readonly times = new Map<string, number[]>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly kv: Kv;

  constructor(kv: Kv) {
    this.kv = kv;
    const saved = kv.get<{ next: number; lines: ChatLine[] }>('chat');
    this.lines = saved?.lines ?? [];
    this.next = saved?.next ?? 1;
  }

  /** Whether this person may say something now; being allowed counts. */
  allow(who: string, now: number): boolean {
    const times = (this.times.get(who) ?? []).filter((at) => now - at < WINDOW_MS);
    const ok = times.length < MANY;
    this.times.set(who, ok ? [...times, now] : times);
    return ok;
  }

  add(line: Omit<ChatLine, 'id'>): ChatLine {
    const said = { id: this.next++, ...line };
    this.lines = [...this.lines.slice(1 - KEEP), said];
    this.saveSoon();
    return said;
  }

  heardBy(may: (line: ChatLine) => boolean): ChatLine[] {
    return this.lines.filter(may);
  }

  /** For a new game. Ids go on counting, so that nobody takes a new line for an old one. */
  clear(): void {
    if (!this.lines.length) return;
    this.lines = [];
    this.saveSoon();
  }

  /** The table is gone: nothing may be written any more. */
  drop(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.lines = [];
  }

  private saveSoon(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.kv.put('chat', { next: this.next, lines: this.lines });
    }, SAVE_MS);
  }
}
