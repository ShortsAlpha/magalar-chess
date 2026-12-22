import type { Color, PieceType } from '@shared/classic/types';

/** The flat Staunton set of the classic side, drawn for this project on a 45 grid, base line at 39.5. */
interface Drawing { /** Outline, filled. */ body: string; /** Lines inside, drawn in the detail colour. */ lines?: string; /** Small filled details. */ dots?: string }
export const SHAPES: Record<PieceType, Drawing> = {
  p: {
    body: 'M22.5 8.8a5.7 5.7 0 0 0-3.4 10.3c-2.3.8-3.7 1.9-4 3.6h3.8c-.3 4.7-2.1 8-6 10.7-1.1.8-1.7 1.9-1.7 3.2v2.9h22.6v-2.9c0-1.3-.6-2.4-1.7-3.2-3.9-2.7-5.7-6-6-10.7h3.8c-.3-1.7-1.7-2.8-4-3.6a5.7 5.7 0 0 0-3.4-10.3Z',
    lines: 'M13.4 34.6h18.2',
  },
  r: {
    body: 'M10.7 7.8v7.6l3.9 3.3-1 12.6-3.3 2.9v5.3h24.4v-5.3l-3.3-2.9-1-12.6 3.9-3.3V7.8h-5.2v3.3h-3.8V7.8h-5.6v3.3h-3.8V7.8Z',
    lines: 'M14.6 18.7h15.8M13.6 31.3h17.8M11 34.6h23',
  },
  n: {
    body: 'M21.6 5.6 19.4 9c-6.1 2.3-9.9 7.7-12 15.2-.5 1.9-.1 3.6 1.3 4.7 1.5 1.2 3.4 1 4.9-.2l3.1-2.5c2.3.2 4.4-.3 6.1-1.6-1.1 4.3-8.4 5.4-8.9 12.1l-.1 2.8h22.4c1.6-14.5-1-27.9-13.3-31.2Z',
    lines: 'M24.6 11.6c6.1 3.3 8.1 12 7.2 22.9M16.7 26.2c1-.8 1.8-1.9 2.2-3.3M14.2 35.4h21.6',
    dots: 'M17 15.2a1.5 1.5 0 1 1-.1 3 1.5 1.5 0 0 1 .1-3ZM10.7 24.4a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8Z',
  },
  b: {
    body: 'M22.5 4.6a2.7 2.7 0 0 0-1.6 4.9c-4.4 3.1-7.3 7.7-7.3 12 0 2.9 1.4 5.2 3.7 6.7-.5 2.5-2.5 4.1-6 5-1.2.3-2 1.3-2 2.6v3.7h26.4v-3.7c0-1.3-.8-2.3-2-2.6-3.5-.9-5.5-2.5-6-5 2.3-1.5 3.7-3.8 3.7-6.7 0-4.3-2.9-8.9-7.3-12a2.7 2.7 0 0 0-1.6-4.9Z',
    lines: 'm26.6 13.3-5.2 7M17.3 28.2h10.4M16.2 31.5h12.6',
  },
  q: {
    body: 'M22.5 5.1a2.6 2.6 0 0 0-1.3 4.8l-3.3 10-4.6-8.7a2.5 2.5 0 1 0-2.6 1l1 9.9-5-6.6a2.4 2.4 0 1 0-2 1.1l5.6 14.6c.5 1.5.5 2.6 0 4.1l-.5 1.3v2.9h25.4v-2.9l-.5-1.3c-.5-1.5-.5-2.6 0-4.1l5.6-14.6a2.4 2.4 0 1 0-2-1.1l-5 6.6 1-9.9a2.5 2.5 0 1 0-2.6-1l-4.6 8.7-3.3-10a2.6 2.6 0 0 0-1.3-4.8Z',
    lines: 'M10.4 30.7c7.8-2.5 16.4-2.5 24.2 0M10.3 35.4c7.8-1.9 16.6-1.9 24.4 0',
  },
  k: {
    body: 'M21 2.9v2.7h-2.8v3H21v2.9c-1 .6-1.7 1.6-2 2.9-6.3-3.1-12.5.7-12.5 6.6 0 4 2.7 6.7 5 8.7.6 1.6.6 2.9 0 4.4l-.6 1.4v4h23.2v-4l-.6-1.4c-.6-1.5-.6-2.8 0-4.4 2.3-2 5-4.7 5-8.7 0-5.9-6.2-9.7-12.5-6.6-.3-1.3-1-2.3-2-2.9V8.6h2.8v-3H24V2.9Z',
    lines: 'M22.5 15.6v11.2M11.5 29.7c7-2.3 15-2.3 22 0M11.2 35.4c7-1.8 15.6-1.8 22.6 0',
  },
};

export function PieceSvg({ c, t }: { c: Color; t: PieceType }) {
  const s = SHAPES[t];
  return (
    <svg viewBox="0 0 45 45" class={`kt-sekil ${c === 'w' ? 'beyaz' : 'siyah'}`} aria-hidden="true" focusable="false">
      <path d={s.body} class="govde" />
      {s.lines && <path d={s.lines} class="cizgi" />}
      {s.dots && <path d={s.dots} class="nokta" />}
    </svg>
  );
}

/** The piece as a letter in running text: one colour, as tall as the text. */
export function Figurine({ t }: { t: PieceType }) {
  return <svg viewBox="4 2 37 39" class="k-figur" aria-hidden="true" focusable="false"><path d={SHAPES[t].body} /></svg>;
}
