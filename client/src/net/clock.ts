import { signal } from '@preact/signals';

/** serverNow = Date.now() + offset */
export const offset = signal(0);
let samples: { rtt: number; offset: number }[] = [];

export const serverNow = () => Date.now() + offset.value;

/** The quickest of the last few round trips is the most honest one. */
export function pong(sentAt: number, now: number): void {
  const at = Date.now();
  const rtt = Math.max(0, at - sentAt);
  samples = [...samples.slice(-7), { rtt, offset: now + rtt / 2 - at }];
  const best = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
  if (Math.abs(best.offset - offset.value) > 5) offset.value = Math.round(best.offset);
}

/** Rough start value until the first pong. */
export function hint(now: number): void {
  if (!samples.length) offset.value = now - Date.now();
}

export function resetClock(): void {
  samples = [];
}

/** Ticks four times a second, for countdown numerals and cooldowns. */
export const tick = signal(0);
setInterval(() => document.hidden || tick.value++, 250);
