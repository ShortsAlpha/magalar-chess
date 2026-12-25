import type { ComponentChildren } from 'preact';
import type { PieceType, Uci } from '@shared/classic/types';
import { tryMove, type PlayedMove } from '@shared/classic/rules';
import { Icon } from '../../ui/art';
import { Button, cx, VoiceButton } from '../../ui/bits';
import { Portrait } from '../../ui/Portrait';
import { Frame } from '../play/Frame';
import './school.css';

/** Small things every screen of the school uses. */

/** The one button that goes on. Found by `useNextFocus`. */
export const Main = ({ children, onClick, disabled }: { children: ComponentChildren; onClick: () => void; disabled?: boolean }) => <Button data-ana disabled={disabled} onClick={onClick}>{children}</Button>;
export const Back = ({ onClick, label = 'Bir adım geri' }: { onClick: () => void; label?: string }) => (
  <Button kind="ikincil" class="o-geri" aria-label={label} title={label} onClick={onClick}><Icon name="geri" /></Button>
);

/** What Perihan said aloud, above what she writes. */
export const Aloud = ({ text }: { text: string | null }) => (text ? <p class="o-sesli">{text}</p> : null);

/** Page of the school: header with her voice switch. `desk`: a board follows, it takes the height of the window. */
export function School({ title, back, backLabel, desk = false, children }: { title: string; back: () => void; backLabel: string; desk?: boolean; children: ComponentChildren }) {
  return <Frame title={title} back={back} backLabel={backLabel} wide={desk} also="o-okul" tools={<VoiceButton />}>{children}</Frame>;
}

/** Perihan with a sheet of paper: before and after a test, or when something is missing. */
export function Sheet({ title, mood = 'calm', aloud = null, children, actions, exam = false }: {
  title: string; mood?: 'calm' | 'happy'; aloud?: string | null; children?: ComponentChildren; actions?: ComponentChildren; /** Lined, with a red margin. */ exam?: boolean;
}) {
  return (
    <div class="o-sayfa">
      <Portrait cast="ogretmen" size={132} class={cx('o-sayfa-hoca', mood)} />
      <section class={cx('kagit o-kagit', exam && 'o-cizgili')} aria-live="polite">
        <Aloud text={aloud} />
        <h2>{title}</h2>
        {children}
        {actions && <div class="dugmeler">{actions}</div>}
      </section>
    </div>
  );
}
/** Something did not arrive. */
export const Missing = ({ text, onAgain, onOut }: { text: string; onAgain?: () => void; onOut: () => void }) => (
  <Sheet title="Tebeşir kırıldı" actions={<>{onAgain && <Main onClick={onAgain}>Yeniden dene</Main>}<Button kind={onAgain ? 'ikincil' : 'ana'} onClick={onOut}>Sınıfa dön</Button></>}><p>{text}</p></Sheet>
);
export const Waiting = ({ text }: { text: string }) => <p class="bekleme o-bekle" role="status">{text}</p>;

/** Chalk strokes on a strip of slate, one per step. */
export function Progress({ at, of, what }: { at: number; of: number; what: string }) {
  return (
    <div class="o-ilerleme" role="img" aria-label={`${what} ${Math.min(at + 1, of)} / ${of}`}>
      {Array.from({ length: of }, (_, i) => <i key={i} class={i < at ? 'bitti' : i === at ? 'simdi' : undefined} />)}
    </div>
  );
}

const STAR = 'm12 2.6 2.7 6.2 6.7.6-5.1 4.4 1.5 6.6L12 16.9l-5.8 3.5 1.5-6.6-5.1-4.4 6.7-.6Z';
export function StarRow({ stars, big = false }: { stars: number; big?: boolean }) {
  return (
    <span class={cx('o-yildizlar', big && 'buyuk')} role="img" aria-label={`${stars} yıldız`}>
      {[1, 2, 3].map((n) => <svg key={n} viewBox="0 0 24 24" class={n <= stars ? 'dolu' : undefined} aria-hidden="true"><path d={STAR} /></svg>)}
    </span>
  );
}
/** Red pen: right or wrong. */
export const RedMark = ({ right }: { right: boolean }) => (
  <svg viewBox="0 0 24 24" class="o-kirmizi" aria-hidden="true"><path d={right ? 'M4 13.2c1.8 1.6 3.4 3.7 4.6 6C11 12.600 15 7 20.500 3.600' : 'M5 5.500c4.300 3.700 9 8.700 13.600 13.700M18.800 4.800C14 9 9.300 13.800 5.400 19.400'} /></svg>
);

/** Elo before and after, the way it stands on a slip. */
export function EloChange({ rating }: { rating: readonly [number, number] }) {
  const by = rating[1] - rating[0];
  return <p class="k-elo o-elo-fark">Elo <b>{rating[0]}</b> <Icon name="ileri" /> <b>{rating[1]}</b> <span class={by < 0 ? 'eksi' : 'arti'}>{by > 0 ? `+${by}` : by < 0 ? `−${-by}` : '±0'}</span></p>;
}

/** The moves of a line, as far as they are legal. */
export function played(fen: string, line: readonly Uci[]): PlayedMove[] {
  const out: PlayedMove[] = [];
  for (const uci of line) { const m = tryMove(out.at(-1)?.after ?? fen, uci); if (!m) break; out.push(m); }
  return out;
}

/** The piece that stands on the tile of a lesson. */
const PIECE: Record<string, PieceType> = {
  's1-kale-fil': 'r', 's1-vezir-sah': 'q', 's1-at': 'n', 's1-piyon': 'p', 's1-sah-cekmek': 'k', 's1-mat-pat': 'k', 's1-rok': 'r',
  's2-deger': 'q', 's2-bedava': 'b', 's2-tehdit': 'n', 's2-degisim': 'r', 's2-tek-mat': 'q', 's2-acilis': 'p',
  's3-at-catali': 'n', 's3-catal': 'p', 's3-acmaz': 'b', 's3-sis': 'r', 's3-arka-sira': 'r', 's3-vezirle-mat': 'q',
  's4-acarak': 'b', 's4-koruyani-kaldir': 'n', 's4-iki-mat': 'q', 's4-kaleyle-mat': 'r', 's4-piyon-sonu': 'p', 's4-acilis-plani': 'n',
  's5-aday': 'q', 's5-saptirma': 'r', 's5-yuklu-tas': 'q', 's5-acik-hat': 'r', 's5-zayif-kare': 'n', 's5-kale-sonu': 'r',
  's6-ara-hamle': 'n', 's6-h7': 'b', 's6-uc-mat': 'k', 's6-piyon-yapisi': 'p', 's6-iyi-kotu-fil': 'b', 's6-savunma': 'r',
  's7-agac': 'n', 's7-hat-kapama': 'b', 's7-onlem': 'k', 's7-kalite': 'r', 's7-piyon-sonu': 'p', 's7-vezir-sonu': 'q',
  's8-dengesizlik': 'b', 's8-zugzwang': 'k', 's8-kale-teknigi': 'r', 's8-sessiz': 'q', 's8-karmasa': 'n', 's8-kazanca-cevir': 'p',
};
export const pieceOfLesson = (id: string): PieceType => PIECE[id] ?? 'p';
