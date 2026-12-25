import { THEME_NAMES } from '@shared/classic/school/puzzle';
import { andList } from '../../ui/ek';
import type { ThemeScore } from './themes';

const names = (list: ThemeScore[]) => andList(list.slice(0, 3).map((s) => THEME_NAMES[s.theme]));

/** What went well and what did not, by theme. */
export function ThemeLines({ good, weak }: { good: ThemeScore[]; weak: ThemeScore[] }) {
  return (
    <dl class="o-konular">
      {good.length > 0 && <div class="iyi"><dt>Oturmuş</dt><dd>{names(good)}</dd></div>}
      {weak.length > 0 && <div class="zayif"><dt>Üzerinde duralım</dt><dd>{names(weak)}</dd></div>}
    </dl>
  );
}
