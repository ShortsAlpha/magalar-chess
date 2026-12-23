import { useEffect } from 'preact/hooks';
import { lineFor, lineKey, type Moment } from '@shared';
import { Pos, VALUE } from '@shared/classic/pos';
import { START_FEN, type Uci } from '@shared/classic/types';
import { leftOf, match, opinion, turnOfMatch, type BotMatch } from './botgame';
import { botSays, botTalk } from './who';

/**
 * When a regular opens his mouth in Klasik (docs/CAST.md, section 4). He talks about what everybody can see on the board. What
 * he thinks of my move comes only after his reply, and of a mistake only when that reply has already made the most of it:
 * otherwise the remark would be a hint.
 */

/** At most one line in this time, whoever is quick. The end of the game always gets its word. */
const QUIET_MS = 25_000;
/** Nobody talks into somebody's last seconds. */
const HUSH_MS = 10_000;
const LONG_MS = 45_000;
const CHANCE: Partial<Record<Moment, number>> = {
  hello: 1, capture: 0.4, captured: 0.4, check: 0.35, mate: 1, castle: 0.6, waiting: 0.5, good: 0.5, blunder: 0.5, draw: 1, win: 1, loss: 1,
};
const LAST: readonly Moment[] = ['mate', 'draw', 'win', 'loss'];

/** What the last half-move, or the end, gives to talk about; the most telling first. */
export function momentsOf(m: BotMatch, seen: typeof opinion.value): Moment[] {
  const n = m.moves.length;
  if (m.result) {
    const { result, reason } = m.result;
    if (result === '1/2-1/2') return ['draw'];
    if (result === '*') return [];
    return (result === '1-0') === (m.side === 'w') ? ['loss'] : [reason === 'mate' ? 'mate' : 'win'];
  }
  if (!n) return [];
  const { taken, checks, castled } = lastMove(m.moves);
  if (turnOfMatch(m) !== m.side) return taken >= 3 ? ['captured'] : [];
  // The bot has just replied, so now it may also speak about the move before.
  const about = seen?.ply === n - 2 ? seen : null;
  return [
    ...(about && about.lost >= 18 && about.used ? ['blunder' as const] : []),
    ...(taken >= 3 ? ['capture' as const] : []),
    ...(checks ? ['check' as const] : []),
    ...(castled ? ['castle' as const] : []),
    ...(about && about.lost <= -8 ? ['good' as const] : []),
  ];
}
function lastMove(moves: readonly Uci[]): { taken: number; checks: boolean; castled: boolean } {
  let pos = Pos.from(START_FEN);
  for (const u of moves.slice(0, -1)) pos = pos.play(pos.move(u)!);
  const move = pos.move(moves.at(-1)!)!, after = pos.play(move);
  return { taken: move.captured ? VALUE[move.captured.t] : 0, checks: after.checked(), castled: move.piece.t === 'k' && Math.abs(move.to - move.from) === 2 };
}

/** What is remembered during one game. */
let game = { key: '', lately: [] as string[], at: -Infinity, seen: -1, ended: false, waited: 0 };
function speak(m: BotMatch, moments: readonly Moment[], random: () => number = Math.random): boolean {
  const now = performance.now();
  for (const moment of moments) {
    const end = LAST.includes(moment);
    if (!end && (now - game.at < QUIET_MS || (m.left && Math.min(leftOf(m, 'w')!, leftOf(m, 'b')!) < HUSH_MS))) return false;
    if (random() >= (CHANCE[moment] ?? 0)) continue;
    const line = lineFor(m.bot, moment, game.lately, random());
    if (!line) continue;
    game.lately.push(lineKey(m.bot, line));
    game.at = now;
    botSays(m.bot, line);
    return true;
  }
  return false;
}
const still = (key: string) => match.value?.key === key;

/** Lets the bot of this game talk. Used by the screen, so nobody speaks to an empty chair. */
export function useRemarks(m: BotMatch): void {
  const n = m.moves.length, ended = !!m.result;
  useEffect(() => {
    if (game.key === m.key) return;
    botTalk.clear();
    // Coming back to a running game is no reason to begin again.
    game = { key: m.key, lately: [], at: -Infinity, seen: n, ended, waited: 0 };
    if (n > 1 || ended) return;
    const t = setTimeout(() => { if (still(m.key)) speak(match.value!, ['hello']); }, 900);
    return () => clearTimeout(t);
  }, [m.key]);
  useEffect(() => () => botTalk.clear(), []);
  useEffect(() => {
    if (game.key !== m.key || (game.seen === n && game.ended === ended)) return;
    game.seen = n;
    game.ended = ended;
    const moments = momentsOf(m, opinion.value);
    if (!moments.length) return;
    // After the sound of the move, not over it.
    const t = setTimeout(() => { if (still(m.key)) speak(m, moments); }, ended ? 700 : 450);
    return () => clearTimeout(t);
  }, [m.key, n, ended]);
  // I sit there for a long time.
  useEffect(() => {
    if (ended || n < 6 || turnOfMatch(m) !== m.side || game.waited >= 2) return;
    const t = setTimeout(() => { if (still(m.key) && !document.hidden && speak(match.value!, ['waiting'])) game.waited++; }, LONG_MS);
    return () => clearTimeout(t);
  }, [m.key, n, ended]);
}
