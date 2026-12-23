import { signal } from '@preact/signals';
import type { CastId } from '@shared';
import { sound } from '../audio';
import { hushVoices, speakLine } from '../audio/voices';

/** One thing somebody said. `id`: the person, or for a bot its own fixed name. */
export interface Line {
  id: string; name: string; text: string;
  /** The colour of the name, as a CSS value. */
  color: string;
  mine?: boolean; bot?: boolean;
  /** Which bot, and the name of its recording. */
  cast?: CastId; voice?: string;
  /** Only for the own side, or only among spectators. */
  aside?: string;
}
export interface Said extends Line { n: number }
export interface Focusable { focus(): void; isConnected: boolean }

const KEEP = 120;
const BUBBLE_MS = 6000;
export const MAX_TEXT = 200;

// ---- who is muted, on this device ----

const KEY = 'susturulan';
/** Stands for every bot at once. */
export const BOTS = 'botlar';
function read(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}
export const muted = signal<string[]>(read());
export function mute(id: string, on: boolean): void {
  muted.value = on ? [...new Set([...muted.value, id])] : muted.value.filter((x) => x !== id);
  try { localStorage.setItem(KEY, JSON.stringify(muted.value)); } catch { /* private mode */ }
}
const silenced = (line: Line) => !line.mine && muted.value.includes(line.bot ? BOTS : line.id);

/** What is said at one table. Knows nothing about the game played there. */
export class Chat {
  private readonly all = signal<Said[]>([]);
  /** The last words of each person, for a few seconds, for the bubble at their name. */
  readonly bubbles = signal<Record<string, Said>>({});
  readonly unread = signal(0);
  /** Opened by hand; where there is room for the slip it is always in sight. */
  readonly open = signal(false);
  /** Set by the panel: the lines are being looked at. */
  watched = false;
  /** The field gets the cursor as soon as it is there. */
  private writing = false;
  private from: Focusable | null = null;
  private count = 0;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  /** Somebody opens the chat. With a mouse the next thing is writing; on a touch screen that would bring up the keyboard. */
  summon(from: Focusable | null, write: boolean): void {
    this.from = from;
    this.writing = write;
  }
  /** Asked once by the field when it appears. */
  takeFocus(): boolean {
    const { writing } = this;
    this.writing = false;
    return writing;
  }
  /** Who had the focus before the chat was opened. */
  giveBack(): Focusable | null {
    const { from } = this;
    this.from = null;
    return from;
  }

  get lines(): Said[] {
    return this.all.value.filter((l) => !silenced(l));
  }

  hear(line: Line, quiet = false): void {
    const said = { ...line, n: ++this.count };
    this.all.value = [...this.all.value.slice(1 - KEEP), said];
    // My own words need no bubble at my own name.
    if (silenced(line) || line.mine) return;
    clearTimeout(this.timers.get(line.id));
    this.bubbles.value = { ...this.bubbles.value, [line.id]: said };
    this.timers.set(line.id, setTimeout(() => {
      if (this.bubbles.value[line.id] !== said) return;
      const { [line.id]: _, ...rest } = this.bubbles.value;
      this.bubbles.value = rest;
    }, BUBBLE_MS));
    if (!this.watched || document.hidden) this.unread.value++;
    if (!(line.voice && speakLine(line.voice)) && !quiet) sound.said();
  }

  /** What was said before I came, for instance after a reload: to read, without bubbles and sounds. */
  recall(lines: Line[]): void {
    this.clear();
    this.all.value = lines.slice(-KEEP).map((l) => ({ ...l, n: ++this.count }));
  }

  clear(): void {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    hushVoices();
    this.all.value = [];
    this.bubbles.value = {};
    this.unread.value = 0;
  }
}

/** For people who are busy with their move. */
export const QUICK = [
  'Çayın soğudu', 'Acele etme', 'Güzel hamle', 'Bunu unutmam', 'Beni kovalama', 'Barışalım mı?', 'Eyvah, görmedim',
  'Eline sağlık', 'Sıra kimde?', 'Bir el daha?', 'Hadi hayırlısı', 'Dur bir düşüneyim',
] as const;
