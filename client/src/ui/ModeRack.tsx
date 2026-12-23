import { useRef } from 'preact/hooks';
import { MODES, type ModeId } from '@shared';
import { sound } from '../audio';
import { ModeArt } from './art';
import { cx } from './bits';
import { OPEN_MODES as IDS } from './modes';

/** The modes as okey tiles. A radio group: arrows move, the chosen tile stands taller. */
export function ModeRack({ value, onPick, readOnly }: { value: ModeId; onPick: (mode: ModeId) => void; readOnly?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const pick = (mode: ModeId) => {
    if (readOnly || mode === value) return;
    sound.tile();
    onPick(mode);
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step || readOnly) return;
    e.preventDefault();
    const next = (IDS.indexOf(value) + step + IDS.length) % IDS.length;
    pick(IDS[next]!);
    box.current?.querySelectorAll('button')[next]?.focus();
  };
  return (
    <div ref={box} class={cx('istaka', 'oyun-istakasi', IDS.length > 8 && 'iki-sira')} role="radiogroup" aria-label="Oyun" aria-readonly={readOnly} onKeyDown={keys}>
      {IDS.map((id, i) => (
        <button
          key={id} type="button" role="radio" aria-checked={id === value} tabIndex={id === value ? 0 : -1} style={{ '--i': i }}
          aria-disabled={readOnly && id !== value} class={cx('tas', 'oyun-tasi', id === value && 'secili')} onClick={() => pick(id)}
        >
          <ModeArt mode={id} />
          <span class="isim">{MODES[id].name}</span>
        </button>
      ))}
    </div>
  );
}
