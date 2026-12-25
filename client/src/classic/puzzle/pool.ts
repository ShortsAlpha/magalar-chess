import { eloOf, readPuzzles, type Puzzle, type Theme } from '@shared/classic/school/puzzle';

/** The pool for lessons, exams and weak spots: one file per theme, fetched when somebody needs it. */
const FILES = import.meta.glob<string>('./pool/*.txt', { query: '?raw', import: 'default' });
const loaded = new Map<Theme, Promise<Puzzle[]>>();

function load(theme: Theme): Promise<Puzzle[]> {
  let list = loaded.get(theme);
  if (!list) {
    list = FILES[`./pool/${theme}.txt`]?.().then(readPuzzles) ?? Promise.resolve([]);
    loaded.set(theme, list);
    // A lost connection must not stay lost.
    list.catch(() => loaded.delete(theme));
  }
  return list;
}

/** By chance, without changing the list it is given. */
function shuffled<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * `count` puzzles about these themes, as evenly as possible, from easy to hard. `elo` is playing strength, not Lichess's rating.
 * Where there are too few in that range, the nearest ones outside join; puzzles in `avoid` come only when nothing else is left.
 * Fails when the files cannot be fetched.
 */
export async function draw(themes: Theme[], elo: { from: number; to: number }, count: number, avoid?: ReadonlySet<string>): Promise<Puzzle[]> {
  const away = (p: Puzzle) => { const e = eloOf(p.rating); return Math.ceil(Math.max(0, elo.from - e, e - elo.to) / 50) + (avoid?.has(p.id) ? 1000 : 0); };
  const wanted = shuffled([...new Set(themes)]);
  // Sorting keeps the shuffled order among equals.
  const lists = (await Promise.all(wanted.map(load))).map((list) => shuffled(list).map((p) => ({ p, far: away(p) })).sort((a, b) => a.far - b.far));
  const out: Puzzle[] = [];
  while (out.length < count) {
    const open = lists.filter((l) => l.length);
    if (!open.length) break;
    // One each in turn, but nobody has to give a far one while another theme still has near ones.
    const least = Math.min(...open.map((l) => l[0]!.far));
    for (const l of open) if (l[0]!.far === least && out.length < count) out.push(l.shift()!.p);
  }
  return out.sort((a, b) => a.rating - b.rating);
}
