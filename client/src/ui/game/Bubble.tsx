import { emotes } from '../../net/store';
import { EmoteArt, EMOTES } from '../art';

/** An emote, standing next to whoever said it for a moment. */
export function Bubble({ playerId }: { playerId: string | null }) {
  const said = emotes.value.find((e) => e.playerId === playerId);
  if (!said || !playerId) return null;
  return (
    <span key={said.n} class="tas balon" role="status">
      <EmoteArt id={said.id} /><span>{EMOTES.find((e) => e.id === said.id)?.text}</span>
    </span>
  );
}
