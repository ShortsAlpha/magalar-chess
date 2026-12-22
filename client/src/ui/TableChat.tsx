import { me, mySeat, room, roomLink, say } from '../net/store';
import { ChatButton, ChatPanel, slipShown } from './Chat';
import { chat, lively, speak } from './social';

export const TableChatButton = () => (lively.value ? <ChatButton chat={chat} /> : null);
/** The slip lies open and needs its place at the side. */
export const chatShown = () => lively.value && slipShown();

/** The chat of an arcade table, in the waiting room as well as in the game. */
export function TableChat({ alert }: { alert?: string | false }) {
  const r = room.value;
  if (!r || !lively.value) return null;
  const people = [
    ...r.seats.flatMap((s) => (s.playerId && s.playerId !== me.value?.id ? [{ id: s.playerId, name: s.name ?? '' }] : [])),
    ...r.spectators.filter((p) => p.playerId !== me.value?.id).map((p) => ({ id: p.playerId, name: p.name })),
  ];
  const sides = r.config.teams !== 'ffa' && r.config.mode !== 'caydanlik' && mySeat.value !== null && r.status === 'playing';
  return (
    <ChatPanel
      chat={chat} people={people} bots={r.seats.some((s) => s.bot)} aside={sides && 'Takım'} alert={alert ?? false}
      onSend={(text, aside) => {
        if (roomLink.state.peek() === 'open') return speak(text, aside);
        say('Bağlantı yok. Gelince yeniden dene.');
        return false;
      }}
    />
  );
}
