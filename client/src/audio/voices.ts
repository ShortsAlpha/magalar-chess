import { signal } from '@preact/signals';
import { onAir, sound } from './index';

/**
 * What the bots say, as recordings under `/ses/` (docs/CAST.md, section 4). Knows nothing about a game: arcade and Klasik
 * hand over the name of a line, `cirak/capture-1`, and this decides whether it may be heard. A recording is fetched when it
 * is needed, some 20 KB each. One that does not exist is silence, never an error.
 */

const KEY = 'bot-sesleri-kapali';
export const voicesOff = signal((() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })());
export function toggleVoices(): void {
  voicesOff.value = !voicesOff.value;
  try { localStorage.setItem(KEY, voicesOff.value ? '1' : '0'); } catch { /* private mode */ }
  if (voicesOff.value) hushVoices();
  sound.tile();
}

/** Beside the other sounds; the recordings are all equally loud. */
const LEVEL = 0.95;
/** Later than this after the words appeared a voice only confuses. */
const LATE_MS = 3000;
const missing = new Set<string>();
/** One at a time, from the request to the last word. */
let busy = false;
/** Nobody begins to speak before this moment. */
let quietUntil = 0;
let playing: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
/** Goes up when everything asked for so far is no longer wanted. */
let round = 0;

/** Ends whatever is being said, softly. */
export function hushVoices(): void {
  round++;
  if (!playing) return;
  const { source, gain } = playing;
  const now = source.context.currentTime;
  gain.gain.setTargetAtTime(0, now, 0.03);
  source.stop(now + 0.15);
}

/** Nobody begins to speak for so long. `now`: whoever is speaking stops too, because something more important is heard. */
export function keepQuiet(ms: number, now = false): void {
  quietUntil = Math.max(quietUntil, performance.now() + ms);
  if (now && playing) hushVoices();
}

/** Says a line, `lineKey()` in shared/cast.ts. False: it is certain already that nothing will be heard. */
export function speakLine(key: string): boolean {
  if (busy || voicesOff.value || missing.has(key) || document.hidden || !onAir() || !/^[a-z]+\/[a-z]+-\d+$/.test(key)) return false;
  busy = true;
  void say(key).catch(() => undefined).finally(() => { busy = false; playing = null; });
  return true;
}

async function say(key: string): Promise<void> {
  const asked = performance.now();
  const mine = round;
  const answer = await fetch(`/ses/${key}.mp3`);
  // For a file that is not there the server sends the page itself.
  if (!answer.ok || answer.headers.get('content-type')?.startsWith('text/')) { missing.add(key); return; }
  const data = await answer.arrayBuffer();
  const buffer = await onAir()?.ctx.decodeAudioData(data);
  for (let wait; (wait = quietUntil - performance.now()) > 0;) {
    if (performance.now() + wait - asked > LATE_MS) return;
    await new Promise((done) => setTimeout(done, wait));
  }
  const out = onAir();
  if (!buffer || !out || voicesOff.value || mine !== round || performance.now() - asked > LATE_MS) return;
  const source = out.ctx.createBufferSource();
  const gain = out.ctx.createGain();
  source.buffer = buffer;
  gain.gain.value = LEVEL;
  source.connect(gain).connect(out.master);
  playing = { source, gain };
  await new Promise<void>((done) => {
    source.onended = () => done();
    // A phone that puts the page to sleep in the middle of a sentence does not always say so.
    setTimeout(done, buffer.duration * 1000 + 1500);
    source.start();
  });
  gain.disconnect();
}
