import { signal } from '@preact/signals';
import type { DrinkKind, GameEvent } from '@shared';

/** Every sound is made here from oscillators and noise; there are no audio files. */

const KEY = 'ses-kapali';
export const muted = signal(readMuted());

function readMuted(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function toggleMute(): void {
  muted.value = !muted.value;
  try { localStorage.setItem(KEY, muted.value ? '1' : '0'); } catch { /* private mode */ }
  if (out) out.master.gain.setTargetAtTime(muted.value ? 0 : LEVEL, out.ctx.currentTime, 0.02);
  if (!muted.value) sound.tile();
}

const LEVEL = 0.55;
const MAX_VOICES = 14;
let out: { ctx: AudioContext; master: GainNode; noise: AudioBuffer } | null = null;
let voices = 0;
/** Share of the usual volume for whatever starts now, see `quietly`. */
let loudness = 1;

function unlock(): void {
  if (!out) {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    const master = ctx.createGain();
    master.gain.value = muted.value ? 0 : LEVEL;
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.ratio.value = 6;
    squash.attack.value = 0.002;
    master.connect(squash).connect(ctx.destination);
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    out = { ctx, master, noise };
  }
  if (out.ctx.state !== 'running') void out.ctx.resume();
}
// Phones suspend the context when the page goes to the background, so every gesture may wake it.
for (const gesture of ['pointerdown', 'keydown'] as const) addEventListener(gesture, unlock, { passive: true });

/** Shared envelope: quick attack, exponential tail. Quiet when muted, locked or too busy. */
function voice(source: AudioScheduledSourceNode, through: AudioNode[], at: number, peak: number, length: number): void {
  if (!out) return;
  const { ctx, master } = out;
  const start = ctx.currentTime + at;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(peak * loudness, 0.0002), start + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  [source, ...through, gain, master].reduce((a, b) => (a.connect(b), b));
  voices++;
  source.onended = () => { voices--; gain.disconnect(); };
  source.start(start);
  source.stop(start + length + 0.02);
}
const silent = () => !out || muted.value || out.ctx.state !== 'running' || voices > MAX_VOICES;

function tone(type: OscillatorType, from: number, peak: number, length: number, at = 0, to = from): void {
  if (silent()) return;
  const osc = out!.ctx.createOscillator();
  const start = out!.ctx.currentTime + at;
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  voice(osc, [], at, peak, length);
}

function hiss(filter: BiquadFilterType, from: number, q: number, peak: number, length: number, at = 0, to = from): void {
  if (silent()) return;
  const { ctx, noise } = out!;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  source.loopStart = Math.random() * 0.5;
  const band = ctx.createBiquadFilter();
  const start = ctx.currentTime + at;
  band.type = filter;
  band.Q.value = q;
  band.frequency.setValueAtTime(from, start);
  if (to !== from) band.frequency.exponentialRampToValueAtTime(to, start + length);
  voice(source, [band], at, peak, length);
}

const vary = (x: number, by = 0.06) => x * (1 + (Math.random() * 2 - 1) * by);

/** A lacquered piece on the board. Heavier pieces sound lower and longer. */
function clack(weight: number, volume = 1, at = 0): void {
  const w = Math.min(1, Math.max(0, weight));
  tone('triangle', vary(620 - 330 * w), 0.42 * volume, 0.05 + 0.06 * w, at, vary(330 - 170 * w));
  tone('sine', vary(210 - 90 * w), (0.18 + 0.3 * w) * volume, 0.07 + 0.08 * w, at);
  hiss('bandpass', vary(2300 - 900 * w), 1.2, 0.3 * volume, 0.018, at);
}

function crack(strength: number): void {
  hiss('highpass', 2600, 0.7, 0.42, 0.05);
  hiss('bandpass', vary(1300), 2.5, 0.5, 0.09);
  tone('triangle', vary(300), 0.4, 0.09, 0, 110);
  const chips = 3 + Math.round(strength * 3);
  for (let i = 0; i < chips; i++) {
    tone('triangle', vary(2300, 0.35), 0.09, 0.02, 0.05 + Math.random() * 0.17);
  }
}

function glass(at: number, volume: number): void {
  const base = vary(2480, 0.015);
  tone('sine', base, 0.2 * volume, 0.7, at);
  tone('sine', base * 2.32, 0.1 * volume, 0.4, at);
  tone('sine', base * 3.87, 0.05 * volume, 0.2, at);
  hiss('highpass', 6000, 0.7, 0.08 * volume, 0.012, at);
}

/** Plays the same sounds softer: Klasik is the quiet table. */
export function quietly(share: number, play: () => void): void {
  loudness = share;
  try { play(); } finally { loudness = 1; }
}

export const sound = {
  /** Teaspoon on the rim: it is your turn. */
  spoon(): void { glass(0, 1); glass(0.13, 0.75); },
  /** It is your turn, and nothing else: two clear strokes of the spoon, louder than anything on the board. */
  turn(): void {
    for (const [f, at] of [[1174.7, 0], [1760, 0.2]] as const) {
      tone('sine', f, 0.62, 0.95, at);
      tone('triangle', f / 2, 0.2, 0.5, at);
      tone('sine', f * 2.76, 0.16, 0.5, at);
      tone('sine', f * 5.4, 0.06, 0.2, at);
      hiss('highpass', 6000, 0.7, 0.16, 0.012, at);
    }
  },
  /** Half of the time is gone: one soft stroke. */
  reminder(): void { tone('sine', 1174.7, 0.17, 0.7); tone('sine', 1174.7 * 2.76, 0.04, 0.3); },
  /** The last seconds of a turn. */
  tock(left: number): void {
    tone('triangle', left % 2 ? 1050 : 880, 0.24, 0.04);
    hiss('bandpass', 2600, 2, 0.12, 0.012);
  },
  /** An okey tile clicking into the rack. */
  tile(): void {
    tone('triangle', vary(1500), 0.22, 0.028, 0, 900);
    hiss('highpass', 3500, 0.7, 0.16, 0.012);
    tone('sine', vary(420), 0.16, 0.04, 0.012);
  },
  /** That does not go. */
  no(): void { tone('triangle', 190, 0.25, 0.06); tone('triangle', 160, 0.2, 0.07, 0.075); },
  page(): void { hiss('bandpass', 1500, 0.8, 0.16, 0.26, 0, 5200); },
  pop(): void { tone('sine', 420, 0.2, 0.09, 0, 780); },
  /** A quiet sip, then the glass or the cup back on its saucer. Timed like the picture in ui/Drink.tsx. */
  sip(kind: DrinkKind, volume: number): void {
    hiss('bandpass', vary(1100), 2.6, 0.16 * volume, 0.26, 0.56, 2700);
    if (kind === 'cay') { glass(1.3, 0.34 * volume); return; }
    const base = vary(1720, 0.02);
    tone('sine', base, 0.13 * volume, 0.16, 1.3);
    tone('triangle', base * 1.74, 0.05 * volume, 0.09, 1.3);
    hiss('bandpass', 3400, 1.4, 0.1 * volume, 0.014, 1.3);
    tone('sine', base * 0.985, 0.05 * volume, 0.1, 1.36);
  },
  /** My king is attacked: two hard knocks and a clash of notes. Nothing else sounds like it. */
  check(): void {
    for (const at of [0, 0.19]) {
      clack(1, 1, at);
      tone('sawtooth', 311.1, 0.13, 0.16, at + 0.02);
      tone('triangle', 440, 0.32, 0.17, at + 0.02);
    }
  },
  /** The last seconds before mate, higher as they run out. */
  second(left: number): void {
    tone('square', left <= 2 ? 1180 : 860, 0.09, 0.035);
    if (left <= 2) tone('square', 1180, 0.09, 0.035, 0.12);
  },
  /** My king is down. */
  mate(): void { [261.6, 207.7, 155.6].forEach((f, i) => tone('triangle', f, 0.3, 0.5, i * 0.2, f * 0.97)); clack(1, 1, 0.62); },
  win(): void {
    [392, 493.9, 587.3, 784].forEach((f, i) => {
      tone('triangle', f, 0.26, 0.5, i * 0.13);
      tone('sine', f * 2, 0.08, 0.35, i * 0.13);
    });
    glass(0.62, 0.8);
  },
  lose(): void {
    [392, 349.2, 311.1, 233.1].forEach((f, i) => tone('triangle', f, 0.22, 0.42, i * 0.19, f * 0.985));
    glass(0.95, 0.5);
  },
};

/** Shortest gap between two sounds of a kind, so six players at once stay readable. */
const GAP: Partial<Record<GameEvent['e'], number>> = { move: 60, launch: 90, land: 60, capture: 50, collapse: 400, crack: 400, spawn: 200, hill: 900 };
const lastPlayed = new Map<string, number>();

/** Called by the scene at the moment a thing is seen. */
export function playBeat(e: GameEvent['e'], strength: number): void {
  const now = performance.now();
  if (now - (lastPlayed.get(e) ?? -1e9) < (GAP[e] ?? 30)) return;
  lastPlayed.set(e, now);
  switch (e) {
    case 'move': case 'land': clack(strength); break;
    case 'launch': hiss('bandpass', 900, 1, 0.12, 0.16, 0, 2400); break;
    case 'capture': crack(strength); break;
    case 'clash': crack(1); clack(1, 0.8, 0.03); break;
    case 'hit': clack(0.8); hiss('bandpass', 2100, 4, 0.3, 0.07); break;
    case 'bounce': tone('triangle', 880, 0.22, 0.2, 0, 640); clack(0.4, 0.8, 0.02); break;
    case 'promote': [523.3, 659.3, 784].forEach((f, i) => tone('triangle', f, 0.16, 0.2, i * 0.07)); break;
    case 'petrify': hiss('bandpass', 420, 1.4, 0.4, 0.35, 0, 190); clack(1, 0.7, 0.26); break;
    case 'eliminate': clack(1); tone('sine', 98, 0.4, 0.6, 0.04, 55); break;
    case 'crack': hiss('bandpass', 700, 3, 0.35, 0.08); hiss('bandpass', 1100, 3, 0.3, 0.06, 0.1); hiss('bandpass', 560, 3, 0.3, 0.12, 0.19); break;
    case 'collapse':
      hiss('lowpass', 900, 0.8, 0.42, 0.7, 0, 90);
      for (let i = 0; i < 4; i++) clack(0.4 + 0.15 * i, 0.4, 0.05 + i * 0.09 + Math.random() * 0.04);
      break;
    case 'freeze': [3100, 3900, 4700].forEach((f, i) => tone('sine', vary(f), 0.07, 0.35, i * 0.04)); break;
    case 'thaw': tone('sine', 2100, 0.07, 0.2, 0, 1200); break;
    case 'shield': tone('sine', 740, 0.18, 0.4); tone('sine', 1112, 0.1, 0.3); break;
    case 'teleport': tone('sine', 300, 0.2, 0.22, 0, 1500); hiss('bandpass', 1200, 2, 0.14, 0.2, 0, 4200); break;
    case 'swap': clack(0.4); clack(0.6, 0.9, 0.11); break;
    case 'convert': tone('triangle', 440, 0.2, 0.12, 0, 330); tone('triangle', 554, 0.2, 0.2, 0.12); break;
    case 'bomb': tone('square', 1250, 0.06, 0.018); tone('square', 980, 0.06, 0.018, 0.22); break;
    case 'explode':
      hiss('lowpass', 1500, 0.6, 0.9, 0.75, 0, 60);
      tone('sine', 120, 0.8, 0.6, 0, 34);
      hiss('highpass', 3000, 0.7, 0.25, 0.06);
      break;
    case 'spawn': tone('sine', 260, 0.16, 0.12, 0, 420); clack(0.3, 0.5, 0.08); break;
    case 'wave': tone('sawtooth', 110, 0.1, 0.5, 0, 98); tone('sine', 73.4, 0.4, 0.6); break;
    case 'pot': tone('triangle', 880, 0.3, 0.6, 0, 850); tone('sine', 1420, 0.2, 0.4); clack(1, 0.7); break;
    case 'hill': tone('sine', 880, 0.05, 0.07); break;
    case 'tile': case 'draw': sound.tile(); break;
    case 'reveal': sound.page(); break;
    default: break;
  }
}
