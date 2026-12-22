import type { PieceType } from '@shared/classic/types';
import { Figurine } from '../board/pieces';

const LETTER: Record<string, PieceType> = { K: 'k', Q: 'q', R: 'r', B: 'b', N: 'n' };

/** A move the way a book prints it: figurine instead of the letter. */
export function San({ san }: { san: string }) {
  const t = LETTER[san[0]!];
  const promo = /=([QRBN])/.exec(san);
  const rest = t ? san.slice(1) : san;
  return (
    <span class="k-hamle" aria-label={san}>
      {t && <Figurine t={t} />}
      {promo ? <>{rest.slice(0, rest.indexOf('=') + 1)}<Figurine t={LETTER[promo[1]!]!} />{rest.slice(rest.indexOf('=') + 2)}</> : rest}
    </span>
  );
}

/** Coach text: [[Nxe5]] becomes a printed move. */
export function Text({ text }: { text: string }) {
  return <>{text.split(/\[\[(.+?)\]\]/).map((part, i) => (i % 2 ? <San key={i} san={part} /> : part))}</>;
}
