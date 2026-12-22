import { useEffect, useRef } from 'preact/hooks';
import type { PlayedMove } from '@shared/classic/rules';
import type { MoveClass, Review } from '@shared/classic/types';
import { className } from '@shared/classic/coach';
import { ClassMark } from '../board/marks';
import { San } from './Text';

/** Only these carry their symbol in the list; a mark on every move would say nothing. */
const SHOWN: MoveClass[] = ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder', 'book'];

export function MoveList({ moves, startFen, review, at, onGo }: {
  moves: readonly Pick<PlayedMove, 'san'>[]; startFen: string; review: Review | null; at: number; onGo: (at: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const show = () => {
      const row = box.querySelector<HTMLElement>('[aria-current]');
      // Only the list itself scrolls, never the page.
      if (!row) { box.scrollTop = 0; return; }
      const top = row.offsetTop - box.offsetTop;
      if (top < box.scrollTop + 34 || top > box.scrollTop + box.clientHeight - 68) box.scrollTop = top - box.clientHeight / 2;
    };
    show();
    // The coach's text above comes and grows; the list gives way and must not lose the move.
    const watch = new ResizeObserver(show);
    watch.observe(box);
    return () => watch.disconnect();
  }, [at]);

  const [, turn, , , , full] = startFen.split(' ');
  const shift = turn === 'b' ? 1 : 0;
  const rows = Math.ceil((moves.length + shift) / 2);
  const cell = (i: number) => {
    const m = moves[i];
    if (!m) return <span class="k-bos">{i < 0 ? '…' : ''}</span>;
    const cls = review?.plies[i]?.cls;
    return (
      <button type="button" class={cls && SHOWN.includes(cls) && cls !== 'book' ? `k-satir-hamle ${cls} belli` : 'k-satir-hamle'} aria-current={at === i + 1 ? 'step' : undefined} onClick={() => onGo(i + 1)}>
        <San san={m.san} />
        {cls && SHOWN.includes(cls) && <><ClassMark cls={cls} /><span class="gizli-yazi">{className(cls)}</span></>}
      </button>
    );
  };
  return (
    <ol class="k-liste" ref={list} aria-label="Hamleler">
      {Array.from({ length: rows }, (_, r) => (
        <li key={r}><span class="k-no">{(Number(full) || 1) + r}</span>{cell(r * 2 - shift)}{cell(r * 2 + 1 - shift)}</li>
      ))}
    </ol>
  );
}
