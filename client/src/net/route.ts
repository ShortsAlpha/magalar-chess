import { computed, signal } from '@preact/signals';

/** The invite travels in the fragment, so it never reaches a server log. */
const FRAGMENT = /^#davet=([\w.~-]{8,400})$/;
const KEPT = 'davet';

/** The invite this page was opened with. It opens the door instead of the group code. */
export const invite = signal<string | null>(sessionStorage.getItem(KEPT));

/** Reads the invite out of the address bar and wipes it there, also from the history entry. */
function takeInvite(): void {
  const token = FRAGMENT.exec(location.hash)?.[1];
  if (!location.hash.startsWith('#davet=')) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  if (!token) return;
  // Kept for this tab only, so a reload on the name screen does not ask for the code after all.
  sessionStorage.setItem(KEPT, token);
  invite.value = token;
}
takeInvite();

export function dropInvite(): void {
  sessionStorage.removeItem(KEPT);
  invite.value = null;
}

/** Where we are; Klasik reads its places from it. */
export const path = signal(location.pathname);
// Also fires when a link to the same page, with only another fragment, is opened in this tab.
addEventListener('popstate', () => { takeInvite(); path.value = location.pathname; });

export function go(to: string): void {
  // Keep the dev mock's query across screens.
  history.pushState(null, '', to + (import.meta.env.DEV ? location.search : ''));
  path.value = to;
}

/** The table code in `/masa/KODU`, or null anywhere else. */
export const roomCode = computed(() => /^\/masa\/([\w-]{1,24})\/?$/.exec(path.value)?.[1]?.toUpperCase() ?? null);
export const inviteUrl = (code: string | null, token: string) =>
  `${location.origin}${code ? `/masa/${code}` : '/'}#davet=${token}`;
