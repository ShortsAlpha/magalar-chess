import { CAST, castOf, lineKey, type CastId, type CastLine, type FaceId } from '@shared';
import type { Color } from '@shared/classic/types';
import { lobby, me } from '../../net/store';
import { followed } from '../../ui/faces';
import type { Who } from '../../ui/Portrait';
import { Chat } from '../../ui/talk';
import { match } from './botgame';
import { table } from './live';

/** Whose picture stands beside a name. The archive and the clocks know a regular by the full name only. */

const regular = (name: string): CastId | undefined => CAST.find((c) => c.name === name)?.id;

/** Somebody out of the archive, who may also be a stranger from an imported game. */
export function whoPlayed(p: { name: string; id?: string; bot?: boolean; face?: FaceId | null }): Who {
  const cast = p.id ? undefined : regular(p.name);
  if (cast) return { cast };
  return { player: p.id ?? '', name: p.name, ...(p.face === undefined || (p.id && followed(p.id)) ? {} : { face: p.face }) };
}

/** Somebody at the board right now. */
export function whoSits(name: string, you: boolean): Who {
  if (you && me.value) return { player: me.value.id, name };
  const t = table.value;
  const friend = [t?.white, t?.black, ...(lobby.value?.players ?? [])].find((p) => p?.name === name);
  return whoPlayed(friend ?? { name });
}

/** How the game against a regular ended, seen by them; null while it runs and between friends. */
export function botFate(cast: CastId, side: Color): 'won' | 'lost' | 'draw' | null {
  const m = match.value;
  if (!m?.result || m.bot !== cast || m.side === side) return null;
  const { result } = m.result;
  return result === '1-0' || result === '0-1' ? ((result === '1-0') === (side === 'w') ? 'won' : 'lost') : 'draw';
}

/**
 * What a regular says in Klasik. To let one speak, hand a line of shared/cast.ts to `botSays`: the bubble shows in the
 * strip beside the clock and the recording is played, with the manners of audio/voices.ts. `botTalk.clear()` for a new game.
 */
export const botTalk = new Chat();
export const botSays = (cast: CastId, line: CastLine): void =>
  botTalk.hear({ id: cast, name: castOf(cast).short, text: line.text, color: '#8a5a12', bot: true, cast, voice: lineKey(cast, line) });
