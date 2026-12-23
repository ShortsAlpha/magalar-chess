import { signal } from '@preact/signals';
import { archive } from './archive';
import { BOTS, type BotId } from './bots';

/** Whom I have beaten already. The archive knows; this device remembers it, so that the lobby has it at once. */
export const beaten = signal<ReadonlySet<BotId>>(new Set());
let whose = '';
const keyOf = (player: string) => `klasik-yenilen-${player}`;
const idOf = (name: string): BotId | undefined => BOTS.find((b) => b.name === name)?.id;
const keep = (ids: Iterable<BotId>) => {
  beaten.value = new Set(ids);
  try { localStorage.setItem(keyOf(whose), JSON.stringify([...beaten.value])); } catch { /* private mode */ }
};
export function won(player: string, bot: BotId): void {
  if (whose !== player) recall(player);
  if (!beaten.value.has(bot)) keep([...beaten.value, bot]);
}
function recall(player: string): void {
  whose = player;
  let had: unknown = null;
  try { had = JSON.parse(localStorage.getItem(keyOf(player)) ?? 'null'); } catch { /* damaged */ }
  beaten.value = new Set((Array.isArray(had) ? had : []).filter((x): x is BotId => BOTS.some((b) => b.id === x)));
}
/** Asks the archive as well: the games may have been played on another device. */
export async function lookUp(player: string): Promise<void> {
  if (whose !== player) recall(player);
  const found = new Set<BotId>();
  let before: string | undefined;
  // Newest first; a few hundred won games are enough to have met everybody.
  for (let page = 0; page < 5; page++) {
    const { games, next } = await archive.list({ player, source: 'bot', result: 'win', limit: '50', ...(before ? { before } : {}) });
    for (const g of games) { const id = idOf((g.white.id === player ? g.black : g.white).name); if (id) found.add(id); }
    if (!next || found.size === BOTS.length) break;
    before = next;
  }
  if (whose === player && [...found].some((id) => !beaten.value.has(id))) keep([...beaten.value, ...found]);
}
/** The next rung: the weakest one stronger than everybody beaten so far. After the top, whoever was left out. */
export function nextUp(done: ReadonlySet<BotId>): BotId | null {
  const top = BOTS.findLastIndex((b) => done.has(b.id));
  return (BOTS.slice(top + 1).find((b) => !done.has(b.id)) ?? BOTS.find((b) => !done.has(b.id)))?.id ?? null;
}
