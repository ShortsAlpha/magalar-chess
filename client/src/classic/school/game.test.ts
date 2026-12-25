import { beforeEach, expect, it, vi } from 'vitest';

/** One browser, two players: storage, login and the match are stand-ins. */
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
const { login, me, match } = vi.hoisted(() => {
  const hear: ((who: { id: string } | null) => void)[] = [];
  return {
    login: (id: string | null) => { for (const f of hear) f(id === null ? null : { id }); },
    me: { subscribe: (f: (who: { id: string } | null) => void) => { hear.push(f); f(null); } },
    match: { value: null as { key: string; saved: string | null } | null },
  };
});
vi.mock('../../net/store', () => ({ me }));
vi.mock('../play/botgame', () => ({ match }));
const { isLessonGame, lessonGame, lessonGameSeen, setLessonGame } = await import('./game');

const first = { grade: 1, bot: 'tekir', key: 'aaaa' } as const, second = { grade: 4, bot: 'bakkal', key: 'bbbb' } as const;
beforeEach(() => { login(null); store.clear(); });

it('keeps the game of each player, whoever sits down in between', () => {
  login('p1'); setLessonGame(first);
  login('p2'); expect(lessonGame.value).toBeNull();
  setLessonGame(second);
  login(null); expect(lessonGame.value).toBeNull();
  login('p1'); expect(lessonGame.value).toEqual(first);
  setLessonGame(null);
  login('p2'); expect(lessonGame.value).toEqual(second);
});
it('knows the review she sent me to, and that I have opened it', () => {
  login('p1'); setLessonGame(first);
  match.value = { key: 'aaaa', saved: null }; expect(isLessonGame('x1')).toBe(false);
  match.value = { key: 'aaaa', saved: 'x1' }; expect([isLessonGame('x1'), isLessonGame('x2')]).toEqual([true, false]);
  lessonGameSeen(); expect(lessonGame.value?.seen).toBe('aaaa'); expect(isLessonGame('x1')).toBe(true);
  match.value = { key: 'cccc', saved: 'x1' }; expect(isLessonGame('x1')).toBe(false);
});
