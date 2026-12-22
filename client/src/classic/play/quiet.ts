import { signal } from '@preact/signals';

/** True while a friend game is being played here: no calls, no visitors. Kept apart, so asking does not load Klasik. */
export const inGame = signal(false);
/** Somebody said yes to an invitation to this address: no need to ask again at the board. */
export const accepted = signal('');
