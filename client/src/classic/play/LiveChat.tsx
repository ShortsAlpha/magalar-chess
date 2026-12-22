import { computed, signal } from '@preact/signals';
import type { ChatLine, ClassicRoomNews } from '@shared';
import type { ClassicRoomView } from '@shared/classic/net';
import { me, say } from '../../net/store';
import { ChatButton, ChatPanel, slipShown } from '../../ui/Chat';
import { Chat, type Line } from '../../ui/talk';

/** The chat of a live game: in the waiting room, during the game and after it. Bot games have none. */
export const chat = new Chat();
/** The server greets with the chat, even an empty one. One that does not know it stays silent, and then nothing is offered. */
const known = signal(false);
export const talking = computed(() => import.meta.env.VITE_SOHBET !== 'kapali' && known.value);
export const chatShown = () => talking.value && slipShown();
/** Beside a board as high as the window there may be no room for a column of its own: then the chat shares one with the moves. */
const narrow = () => innerWidth - innerHeight * 0.87 < 740;
export const tight = signal(narrow());
addEventListener('resize', () => { tight.value = narrow(); });

const COLORS = { w: '#8a5a12', b: '#2b1c14', none: '#4a5a6b' } as const;
let last = 0;

const toLine = (l: ChatLine, room: ClassicRoomView | null): Line => ({
  id: l.by, name: l.name, text: l.text, mine: l.by === me.peek()?.id,
  color: COLORS[room?.white?.id === l.by ? 'w' : room?.black?.id === l.by ? 'b' : 'none'],
  ...(l.scope === 'watchers' ? { aside: 'izleyenlere' } : {}),
});
/** `quiet`: it is my turn, no sound now. */
export function heard(msg: Extract<ClassicRoomNews, { t: 'chat' }>, room: ClassicRoomView | null, quiet: boolean): void {
  known.value = true;
  if (!msg.fresh) {
    last = msg.lines.at(-1)?.id ?? last;
    if (msg.lines.length) chat.recall(msg.lines.map((l) => toLine(l, room))); else chat.clear();
    return;
  }
  for (const l of msg.lines) {
    if (l.id <= last) continue;
    last = l.id;
    chat.hear(toLine(l, room), quiet);
  }
}
export function hush(): void {
  known.value = false;
  last = 0;
  chat.clear();
  chat.open.value = false;
}

/** The server takes five in ten seconds. Asking here first keeps its refusal away from the moves on the same line. */
const MANY = 5, WITHIN = 10_000;
let sentAt: number[] = [];
export function mayWrite(now: number): boolean {
  sentAt = sentAt.filter((t) => now - t < WITHIN);
  if (sentAt.length >= MANY) return false;
  sentAt.push(now);
  return true;
}

export const LiveChatButton = () => (talking.value ? <ChatButton chat={chat} /> : null);

export function LiveChat({ room, online, send, alert }: { room: ClassicRoomView; online: boolean; send: (text: string) => boolean; alert?: string | false }) {
  if (!talking.value) return null;
  const id = me.value?.id;
  const here = [room.white ?? room.host, ...(room.black ? [room.black] : []), ...room.watchers];
  const people = here.filter((p, i) => p.id !== id && here.findIndex((x) => x.id === p.id) === i).map((p) => ({ id: p.id, name: p.name }));
  const watching = room.status === 'playing' && room.white?.id !== id && room.black?.id !== id;
  return (
    <div class="k-sohbet">
      <ChatPanel
        chat={chat} people={people} alert={alert ?? false} note={watching && 'Yazdıkların oyun bitene kadar yalnız izleyenlere görünür.'}
        onSend={(text) => {
          if (!online) { say('Bağlantı yok. Gelince yeniden dene.'); return false; }
          if (!mayWrite(Date.now())) { say('Biraz soluklan, sonra yazarsın.'); return false; }
          return send(text);
        }}
      />
    </div>
  );
}
