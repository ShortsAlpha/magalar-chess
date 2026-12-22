import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { sound } from '../audio';
import { cx, RoundButton } from './bits';
import { chooseLook, graphics, lightTable } from './graphics';

/** "Görünüm": the table in 3D, or flat from above for slower computers. Remembered on this device. */
export function LookButton({ down }: { /** Opens downwards, in a page header. */ down?: boolean }) {
  const open = useSignal(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open.value) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) open.value = false; };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') open.value = false; };
    document.addEventListener('pointerdown', away, true);
    addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away, true); removeEventListener('keydown', key); };
  }, [open.value]);
  const light = lightTable.value;
  const pick = (to: 'full' | 'light') => { sound.tile(); chooseLook(to); open.value = false; };
  return (
    <div ref={box} class={cx('gorunum', down && 'asagi')}>
      <RoundButton icon="goz" label="Görünüm" expanded={open.value} onClick={() => { open.value = !open.value; }} />
      {open.value && (
        <div class="kagit gorunum-menu" role="group" aria-label="Görünüm">
          <button type="button" class={cx('tas', !light && 'secili')} aria-pressed={!light} disabled={graphics() === 'none'} onClick={() => pick('full')}><b>3B masa</b></button>
          <button type="button" class={cx('tas', light && 'secili')} aria-pressed={light} onClick={() => pick('light')}><b>Hafif</b></button>
          <p>{graphics() === 'card' ? 'Oyun takılıyorsa Hafif’i dene.' : 'Tarayıcında grafik hızlandırma kapalı, 3B burada yavaş kalır.'}</p>
        </div>
      )}
    </div>
  );
}
