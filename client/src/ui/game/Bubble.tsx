import { emotes } from '../../net/store';
import { EmoteArt, EMOTES, GestureArt } from '../art';
import { Says } from '../Chat';
import { chat, landed, personAt } from '../social';

/** What somebody has just said, done or got thrown at them, at their name for a moment. Only the newest shows. */
export function Bubble({ playerId, seat }: { playerId: string | null; seat: number }) {
  const said = chat.bubbles.value[personAt(playerId, seat)];
  if (said) return <Says said={said} />;
  const emote = playerId ? emotes.value.find((e) => e.playerId === playerId) : undefined;
  if (emote) {
    return (
      <span key={emote.n} class="tas balon" role="status">
        <EmoteArt id={emote.id} /><span>{EMOTES.find((e) => e.id === emote.id)?.text}</span>
      </span>
    );
  }
  const hit = landed.value[seat];
  return hit ? <span key={hit.n} class="isabet" aria-hidden="true"><GestureArt id={hit.kind} /></span> : null;
}
