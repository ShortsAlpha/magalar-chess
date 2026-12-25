import type { Theme } from '@shared/classic/school/puzzle';

/** What a test or an exam showed, theme by theme. */

export interface Answer { ok: boolean; themes: readonly Theme[] }
/** `count`: how often it was asked, `right`: how often it was solved. The most telling first. */
export interface ThemeScore { theme: Theme; right: number; count: number }

export function themeScores(answers: readonly Answer[]): { good: ThemeScore[]; weak: ThemeScore[] } {
  const all = new Map<Theme, ThemeScore>();
  for (const { ok, themes } of answers) for (const theme of new Set(themes)) {
    const s = all.get(theme) ?? { theme, right: 0, count: 0 };
    all.set(theme, { theme, right: s.right + (ok ? 1 : 0), count: s.count + 1 });
  }
  const list = [...all.values()];
  return {
    good: list.filter((s) => s.right * 2 > s.count).sort((a, b) => b.right - a.right),
    weak: list.filter((s) => s.right * 2 <= s.count).sort((a, b) => (b.count - b.right) - (a.count - a.right) || a.right - b.right),
  };
}
