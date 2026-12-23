import {
  BOT_PACE, DRINKS, isCast, MODES, TURN_MS_CHOICES, type Action, type BotPace, type ClientMsg, type DrinkKind, type EmoteId, type ModeId, type PieceType, type RoomConfig,
  type TableGesture, type ThrownGesture,
} from '@shared';

export const MAX_MESSAGE = 2_000;
const EMOTES: readonly EmoteId[] = ['cay', 'eyvah', 'helal', 'hadi', 'kahkaha', 'nazar'];

const THROWN: readonly ThrownGesture[] = ['terlik', 'gul', 'domates', 'seker', 'nazarlik', 'ucak'];
const FOR_ALL: readonly TableGesture[] = ['tas', 'alkis', 'sapka'];

type Raw = Record<string, unknown>;
const isRaw = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;

/** Turns what a client sent into a message we understand, copying only known fields; null for anything else. */
export function parseMessage(text: string): ClientMsg | null {
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRaw(m)) return null;
  switch (m.t) {
    case 'stand':
    case 'start':
    case 'again':
    case 'finish':
    case 'next':
    case 'endNight':
    case 'sip':
      return { t: m.t };
    case 'sit':
      return isInt(m.seat) ? { t: 'sit', seat: m.seat } : null;
    case 'bet':
      return isInt(m.on) ? { t: 'bet', on: m.on } : null;
    case 'night': {
      if (m.program === null) return { t: 'night', program: null };
      const known = Array.isArray(m.program) && m.program.length <= 20 && m.program.every((x) => typeof x === 'string' && Object.hasOwn(MODES, x));
      return known ? { t: 'night', program: [...(m.program as ModeId[])] } : null;
    }
    case 'bot':
      return isInt(m.seat) && typeof m.on === 'boolean' && (m.cast === undefined || isCast(m.cast))
        ? { t: 'bot', seat: m.seat, on: m.on, ...(m.cast ? { cast: m.cast } : {}) } : null;
    case 'team':
      return isInt(m.seat) && isInt(m.team) ? { t: 'team', seat: m.seat, team: m.team } : null;
    case 'config': {
      const patch = isRaw(m.patch) ? parsePatch(m.patch) : null;
      return patch && { t: 'config', patch };
    }
    case 'act': {
      const action = isRaw(m.action) ? parseAction(m.action) : null;
      return action && isInt(m.id) ? { t: 'act', id: m.id, action } : null;
    }
    case 'emote':
      return EMOTES.includes(m.id as EmoteId) ? { t: 'emote', id: m.id as EmoteId } : null;
    case 'drink':
      return DRINKS.includes(m.kind as DrinkKind) ? { t: 'drink', kind: m.kind as DrinkKind } : null;
    case 'chat':
      return typeof m.text === 'string' ? { t: 'chat', text: m.text, ...(m.team === true ? { team: true } : {}) } : null;
    case 'order':
      return isInt(m.to) && (m.kind === 'simit' || DRINKS.includes(m.kind as DrinkKind))
        ? { t: 'order', to: m.to, kind: m.kind as DrinkKind | 'simit' } : null;
    case 'answer':
      return typeof m.yes === 'boolean' ? { t: 'answer', yes: m.yes } : null;
    case 'throw':
      return isInt(m.to) && THROWN.includes(m.kind as ThrownGesture) ? { t: 'throw', kind: m.kind as ThrownGesture, to: m.to } : null;
    case 'gesture':
      return FOR_ALL.includes(m.kind as TableGesture) ? { t: 'gesture', kind: m.kind as TableGesture } : null;
    case 'ping':
      return typeof m.c === 'number' ? { t: 'ping', c: m.c } : null;
    default:
      return null;
  }
}

function parseAction(a: Raw): Action | null {
  switch (a.type) {
    case 'move':
      return isInt(a.piece) && isInt(a.to) ? { type: 'move', piece: a.piece, to: a.to } : null;
    case 'drop':
      return isInt(a.to) && ['P', 'N', 'B', 'R', 'Q'].includes(a.piece as string) ? { type: 'drop', piece: a.piece as PieceType, to: a.to } : null;
    case 'unplan':
      return isInt(a.piece) ? { type: 'unplan', piece: a.piece } : null;
    case 'tile':
      return isInt(a.uid) && Array.isArray(a.picks) && a.picks.length <= 2 && a.picks.every(isInt)
        ? { type: 'tile', uid: a.uid, picks: a.picks as number[] }
        : null;
    case 'ready':
    case 'resign':
      return { type: a.type };
    default:
      return null;
  }
}

/** A `board` from an older client is ignored: the room works it out. */
function parsePatch(p: Raw): Partial<Omit<RoomConfig, 'board'>> | null {
  const out: Partial<Omit<RoomConfig, 'board'>> = {};
  if (p.mode !== undefined) {
    if (typeof p.mode !== 'string' || !Object.hasOwn(MODES, p.mode)) return null;
    out.mode = p.mode as RoomConfig['mode'];
  }
  if (p.teams !== undefined) {
    if (p.teams !== 'ffa' && p.teams !== '2v2' && p.teams !== '3v3' && p.teams !== '2v2v2') return null;
    out.teams = p.teams;
  }
  if (p.turnMs !== undefined) {
    const turnMs = TURN_MS_CHOICES.find((x) => x === p.turnMs);
    if (!turnMs) return null;
    out.turnMs = turnMs;
  }
  if (p.botPace !== undefined) {
    if (typeof p.botPace !== 'string' || !Object.hasOwn(BOT_PACE, p.botPace)) return null;
    out.botPace = p.botPace as BotPace;
  }
  if (p.seatCount !== undefined) {
    if (!isInt(p.seatCount) || p.seatCount < 1 || p.seatCount > 6) return null;
    out.seatCount = p.seatCount;
  }
  return out;
}
