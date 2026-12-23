import { signal } from '@preact/signals';
import { sound } from '../audio';
import { keepQuiet } from '../audio/voices';

/**
 * Nobody misses their turn: chime, vibration, a reminder and ticking, and, while the page is out of sight, the title,
 * the icon and a system notification. Knows nothing about a game, so arcade and Klasik use the same.
 */
export interface Turn {
  /** For the title and the notification. */
  title?: string;
  body?: string;
  /** Milliseconds left right now, and how many there were. Without them neither reminder nor ticking. */
  left?: () => number | null;
  total?: number;
  /** Something has been done already: no reminder needed. */
  acted?: () => boolean;
}

const TITLE = 'Sıra sende';
const TICK_FROM = 5;
/** No bot begins to talk in my last seconds. */
const HUSH_MS = 10_000;
const CHIME_MS = 1200;
const ASKED = 'haber-soruldu';

let over: (() => void) | null = null;

/** Calls the player. The result ends the call; a new call ends the one before by itself. */
export function callTurn(turn: Turn): () => void {
  over?.();
  keepQuiet(CHIME_MS, true);
  sound.turn();
  // Browsers complain about a vibration before the first touch.
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.([90, 70, 90]);

  let reminded = false;
  let ticked = TICK_FROM + 1;
  const watch = setInterval(() => {
    const left = turn.left?.();
    if (left == null || !turn.total) return;
    if (left < HUSH_MS) keepQuiet(250);
    const seconds = Math.ceil(left / 1000);
    if (seconds > 0 && seconds < ticked && seconds <= TICK_FROM) {
      ticked = seconds;
      sound.tock(seconds);
    } else if (!reminded && left < turn.total / 2 && seconds > TICK_FROM) {
      reminded = true;
      if (!turn.acted?.()) sound.reminder();
    }
  }, 120);

  let note: Notification | null = null;
  const look = () => {
    mark(document.hidden ? `● ${turn.title ?? TITLE}` : null);
    if (!document.hidden) {
      note?.close();
      note = null;
    }
  };
  document.addEventListener('visibilitychange', look);
  look();
  if (document.hidden) {
    note = notify(turn);
    if (!note && canAsk()) wantsToAsk = true;
  }

  const end = () => {
    if (over !== end) return;
    over = null;
    clearInterval(watch);
    document.removeEventListener('visibilitychange', look);
    note?.close();
    mark(null);
  };
  over = end;
  return end;
}

// ---- title and icon ----

const DOT = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="6" y="4" width="52" height="56" rx="9" fill="#f6edd8" stroke="#8a6a3c" stroke-width="3"/><circle cx="32" cy="32" r="18" fill="#d62839"/></svg>')}`;
let before: { title: string; icons: [HTMLLinkElement, string][] } | null = null;

function mark(title: string | null): void {
  if (title === null) {
    if (!before) return;
    document.title = before.title;
    for (const [link, href] of before.icons) link.href = href;
    before = null;
    return;
  }
  before ??= {
    title: document.title,
    icons: [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')].map((link) => [link, link.href]),
  };
  document.title = title;
  for (const [link] of before.icons) link.href = DOT;
}

// ---- system notification ----

/** Asked once, after somebody really was elsewhere when their turn came. */
export const offerNotes = signal(false);
let wantsToAsk = false;
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !wantsToAsk) return;
    wantsToAsk = false;
    offerNotes.value = canAsk();
  });
}

function canAsk(): boolean {
  // Android shows them only through a service worker, which we do not have.
  if (typeof Notification === 'undefined' || /Android/.test(navigator.userAgent) || Notification.permission !== 'default') return false;
  try { return localStorage.getItem(ASKED) !== '1'; } catch { return false; }
}

export function answerNotes(yes: boolean): void {
  offerNotes.value = false;
  try { localStorage.setItem(ASKED, '1'); } catch { /* private mode */ }
  if (yes) void Notification.requestPermission();
}

function notify({ title = TITLE, body }: Turn): Notification | null {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return null;
  try {
    const note = new Notification(title, { body, tag: 'sira', icon: '/icon-192.png', silent: true });
    note.onclick = () => { window.focus(); note.close(); };
    return note;
  } catch { return null; }
}
