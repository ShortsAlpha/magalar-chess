import type { ComponentChildren } from 'preact';
import type { BoardProps } from '@shared/classic/types';
import { cx } from '../../ui/bits';
import { Portrait } from '../../ui/Portrait';
import { Board } from '../board/Board';
import '../review/review.css';
import './puzzle.css';

/**
 * Board and teacher: the board at full height, beside it a panel with what Perihan says; on a phone the board on top and the
 * buttons below. Stands directly inside `Frame` (play/Frame.tsx), with `wide`.
 */
export function Desk({ board, says, mood = 'calm', children, actions }: {
  board: BoardProps; /** Perihan's bubble. */ says: ComponentChildren; mood?: 'calm' | 'happy' | 'sad'; children?: ComponentChildren; /** Buttons. */ actions?: ComponentChildren;
}) {
  return (
    <div class="k-masa k-sira">
      <div class="k-tahta-yani"><div class="k-tahta duz"><Board {...board} /></div></div>
      <div class="k-yan">
        <section class={cx('k-hoca', mood)}>
          <Portrait cast="ogretmen" size={76} lost={mood === 'sad'} />
          <div class="kagit k-balon" aria-live="polite">{says}</div>
        </section>
        {children && <div class="k-sira-ic">{children}</div>}
        {actions && <div class="k-sira-tuslar">{actions}</div>}
      </div>
    </div>
  );
}
