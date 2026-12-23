import { computed, signal } from '@preact/signals';
import type { FaceId } from '@shared';
import { lobby, lobbyLink, me, room, say } from '../net/store';

/** The characters the players chose for themselves. The server knows who has which; here is the one place that looks it up. */

export type { FaceId };
export const FACE_NAMES: Record<FaceId, string> = {
  astronot: 'Astronot', korsan: 'Korsan', dedektif: 'Dedektif', ninja: 'Ninja', sovalye: 'Şövalye', buyucu: 'Büyücü',
  robot: 'Robot', rockci: 'Rockçı', asci: 'Aşçı', kaptan: 'Kaptan', baykus: 'Baykuş', panda: 'Panda',
};

/** Everybody I know of. During a game the lobby is quiet and the room knows better. */
const faces = computed(() => {
  const all = new Map<string, FaceId | null>();
  const add = (id: string | null | undefined, face: FaceId | null | undefined) => { if (id && face !== undefined) all.set(id, face); };
  add(me.value?.id, me.value?.face);
  for (const p of lobby.value?.players ?? []) add(p.id, p.face);
  for (const s of room.value?.seats ?? []) add(s.playerId, s.face);
  for (const s of room.value?.spectators ?? []) add(s.playerId, s.face);
  return all;
});
export const faceOf = (player: string): FaceId | null => faces.value.get(player) ?? null;
/** Whether I hear of changes of this one. Otherwise what a list said when it was fetched has to do. */
export const followed = (player: string): boolean => faces.value.has(player);
/** The colour of somebody without a character: the one of their tile in the rack. */
export function colorOf(player: string): string {
  const n = lobby.value?.players.findIndex((p) => p.id === player) ?? -1;
  return `var(--yazi-${(n < 0 ? 3 : n) % 6})`;
}

/** Whether there is anything to choose: an older server does not send the field, and without a line nothing would arrive. */
export const canChoose = computed(() => lobbyLink.state.value === 'open' && !!lobby.value?.players.some((p) => p.id === me.value?.id && p.face !== undefined));
export const choosing = signal(false);
export function chooseFace(id: FaceId | null): void {
  if (!lobbyLink.send({ t: 'face', id })) say('Bağlantı yok. Gelince yeniden dene.');
}

// ---- the question after the first login ----

const key = () => `karakter-soruldu-${me.peek()?.id}`;
export function wasAsked(): boolean {
  try { return localStorage.getItem(key()) === '1'; } catch { return true; }
}
export function rememberAsked(): void {
  try { localStorage.setItem(key(), '1'); } catch { /* private mode */ }
}
