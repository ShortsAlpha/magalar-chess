import { MODES, UNFINISHED, type ModeId } from '@shared';

/** The modes one can play. Whatever is still being built is left out of every list and every sentence. */
export const OPEN_MODES = (Object.keys(MODES) as ModeId[]).filter((id) => !UNFINISHED.includes(id));
const NUMBERS = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on'];
/** "yedi oyun" */
export const HOW_MANY = `${NUMBERS[OPEN_MODES.length] ?? OPEN_MODES.length} oyun`;
