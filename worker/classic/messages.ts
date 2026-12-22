import { DRINKS, type ClassicRoomMsg, type DrinkKind } from '@shared';
import { TIMES, type ColorWish, type TimeId } from '@shared/classic/net';

/** Room for 200 characters of chat, however they are written. */
export const MAX_MESSAGE = 1_500;
const isInt = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

export const isTime = (x: unknown): x is TimeId => typeof x === 'string' && Object.hasOwn(TIMES, x);
export const isWish = (x: unknown): x is ColorWish => x === 'w' || x === 'b' || x === 'random';

/** Copies only known fields; null for anything we do not understand. */
export function parseMessage(text: string): ClassicRoomMsg | { t: 'ping' } | null {
  let m: Record<string, unknown> | null;
  try {
    m = JSON.parse(text) as typeof m;
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const { t, game, ply, c } = m;
  const answer = m.do;
  switch (t) {
    case 'join':
    case 'close':
    case 'open':
    case 'ping':
    case 'sip':
      return { t };
    case 'drink':
      return DRINKS.includes(m.kind as DrinkKind) ? { t, kind: m.kind as DrinkKind } : null;
    case 'chat':
      return typeof m.text === 'string' ? { t, text: m.text } : null;
    case 'sync':
      return typeof c === 'number' && Number.isFinite(c) ? { t, c } : null;
    case 'resign':
      return isInt(game) ? { t, game } : null;
    case 'move':
      return isInt(game) && isInt(ply) && typeof m.move === 'string' && /^([a-h][1-8]){2}[qrbn]?$/.test(m.move)
        ? { t, game, ply, move: m.move } : null;
    case 'draw':
    case 'takeback':
      return isInt(game) && isInt(ply) && (answer === 'offer' || answer === 'accept' || answer === 'decline')
        ? { t, game, ply, do: answer } : null;
    case 'rematch':
      return isInt(game) && (answer === 'offer' || answer === 'decline') ? { t, game, do: answer } : null;
    default:
      return null;
  }
}
