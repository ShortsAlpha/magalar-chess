import type { MoveClass } from '@shared/classic/types';

/** The symbols of the move classes: always a shape, never colour alone. */
const DOT = (x: number) => `M${x} 14.9a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z`;
const BANG = (x: number) => `M${x - 1.35} 5.3h2.7l-.45 7.9h-1.8Z${DOT(x)}`;
const ASK = (x: number) => `M${x - 3} 8.3C${x - 2.9} 6.3 ${x - 1.6} 5.1 ${x + .1} 5.1c1.8 0 3 1.1 3 2.7 0 1.3-.7 2-1.5 2.7-.7.6-.9.9-.9 1.8v.7h-2v-.9c0-1.6.6-2.3 1.5-3 .6-.5.9-.8.9-1.3 0-.6-.4-1-1.1-1-.7 0-1.1.5-1.2 1.5Z${DOT(x - .2)}`;
const GLYPH: Record<MoveClass, string> = {
  brilliant: BANG(7.9) + BANG(14.1),
  great: BANG(11),
  best: 'm11 4.3 1.95 4.3 4.7.5-3.5 3.15 1 4.6L11 14.5l-4.15 2.35 1-4.6L4.35 9.1l4.7-.5Z',
  excellent: 'm5.3 11.6 1.7-1.7 2.7 2.7 5.5-5.9 1.7 1.6-7.2 7.7Z',
  good: 'M11 7.2a3.8 3.8 0 1 1 0 7.6 3.8 3.8 0 0 1 0-7.6Z',
  book: 'M10.3 7.3C8.7 6.2 6.8 5.9 4.9 6.1v9c1.9-.2 3.8.1 5.4 1.2Zm1.4 0c1.6-1.1 3.5-1.4 5.4-1.2v9c-1.9-.2-3.8.1-5.4 1.2Z',
  inaccuracy: ASK(7.6) + BANG(14.6),
  mistake: ASK(11),
  miss: 'm6.2 7.9 1.7-1.7L11 9.3l3.1-3.1 1.7 1.7-3.1 3.1 3.1 3.1-1.7 1.7-3.1-3.1-3.1 3.1-1.7-1.7L9.3 11Z',
  blunder: ASK(7.4) + ASK(14.6),
  forced: 'M4.8 9.9h6.7V6.7l5.7 4.3-5.7 4.3v-3.2H4.8Z',
};

export function ClassMark({ cls, class: extra }: { cls: MoveClass; class?: string }) {
  return (
    <svg viewBox="0 0 22 22" class={`k-isaret ${cls}${extra ? ` ${extra}` : ''}`} aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="10.3" class="k-isaret-zemin" />
      <path d={GLYPH[cls]} class="k-isaret-sekil" />
    </svg>
  );
}
