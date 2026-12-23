import { signal } from '@preact/signals';
import { castOf, type CastId } from '@shared';
import { cx } from './bits';
import { colorOf, faceOf, type FaceId } from './faces';
import './portrait.css';

/*
 * One round picture for everybody, bots and people (docs/CAST.md, sections 3 and 6):
 *
 *   <Portrait cast="cirak" size={40} />                    // a bot
 *   <Portrait cast="cirak" size={84} lost />               // the picture for whoever has just lost
 *   <Portrait player={id} name={name} size={40} />         // a person: finds the character they chose by itself
 *
 * `size` is the usual width in CSS pixels and decides which file is fetched; a stylesheet may set `--boy` instead. Until the
 * picture is there, and where there is none, one sees the initial. `ring`: a rim in this colour, for instance of the seat.
 * The name always stands beside it, so for a screen reader it does not exist.
 */

export type Who = { cast: CastId } | { player: string; name: string; face?: FaceId | null | undefined };
type Props = Who & { size: number; lost?: boolean; ring?: string; color?: string | undefined; class?: string | undefined };

const ROOT = '/kadro/';
/** Files that did not come. For one that does not exist the server sends the page, which is no picture either. */
const missing = signal<ReadonlySet<string>>(new Set());
const saving = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

const fileOf = (who: Who): string | null => {
  if ('cast' in who) return who.cast;
  const face = who.face === undefined ? faceOf(who.player) : who.face;
  return face && `oyuncu-${face}`;
};
/** The address of the small picture, 128 px; null for somebody without one. */
export const smallPicture = (who: Who): string | null => {
  const file = fileOf(who);
  return file && `${ROOT}${file}-kucuk.webp`;
};

function pictureOf(who: Who, size: number, lost: boolean): string | null {
  const file = fileOf(who);
  if (!file) return null;
  const small = `${ROOT}${file}-kucuk.webp`;
  const all = [
    lost && 'cast' in who ? `${ROOT}${file}-yenildi.webp` : '',
    size * devicePixelRatio > 190 && !saving() ? `${ROOT}${file}.webp` : '',
    small,
  ];
  return all.find((src) => src && !missing.value.has(src)) ?? null;
}

export function Portrait({ size, lost = false, ring, color, class: cls, ...who }: Props) {
  const src = pictureOf(who, size, lost);
  const bot = 'cast' in who;
  const name = bot ? castOf(who.cast).short : who.name;
  return (
    <span
      class={cx('portre', bot && 'portre-bot', !!ring && 'cerceveli', cls)} aria-hidden="true"
      style={{ '--olcu': `${size}px`, ...(bot ? {} : { '--zemin': color ?? colorOf(who.player) }), ...(ring ? { '--cerceve': ring } : {}) }}
    >
      <svg viewBox="0 0 40 40"><text x="20" y="21" text-anchor="middle" dominant-baseline="central">{[...name.trim()][0]?.toLocaleUpperCase('tr')}</text></svg>
      {src && <img key={src} src={src} alt="" width="128" height="128" decoding="async" draggable={false} onError={() => { missing.value = new Set([...missing.value, src]); }} />}
    </span>
  );
}
