import { MODES, UNFINISHED, type ModeId } from '@shared';

/** The modes one can play. Whatever is still being built is left out of every list and every sentence. */
export const OPEN_MODES = (Object.keys(MODES) as ModeId[]).filter((id) => !UNFINISHED.includes(id));
/** A page that has been open since before an update may hear of a mode it does not know. */
export const knows = (id: string): id is ModeId => Object.hasOwn(MODES, id);
export const NEW_MODE = 'Yeni bir mod, sayfayı yenile';
export const modeName = (id: string): string => (knows(id) ? MODES[id].name : NEW_MODE);
const NUMBERS = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on'];
/** "yedi oyun" */
export const HOW_MANY = `${NUMBERS[OPEN_MODES.length] ?? OPEN_MODES.length} oyun`;
