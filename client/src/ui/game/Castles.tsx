import { useEffect, useRef } from 'preact/hooks';
import { PieceIcon } from '../art';
import { cellOnScreen } from '../table';
import { castles, picked } from './control';

/** A small rook on the cell where the king castles, so that people discover it. Lies over either table and follows the camera. */
export function Castles() {
  const box = useRef<HTMLDivElement>(null);
  const ways = castles.value;
  const king = picked.value?.cell ?? null;
  useEffect(() => {
    if (!ways.length || king === null) return;
    let raf = 0;
    const place = () => {
      const home = cellOnScreen(king);
      ways.forEach(({ to }, i) => {
        const at = cellOnScreen(to);
        const el = box.current?.children[i] as HTMLElement | undefined;
        if (!at || !home || !el) return;
        // Two cells lie between king and castling cell.
        const size = Math.max(17, Math.min(34, Math.hypot(at.x - home.x, at.y - home.y) * 0.27));
        el.style.cssText = `left:${at.x.toFixed(1)}px;top:${at.y.toFixed(1)}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px`;
      });
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [ways, king]);
  return <div ref={box} class="roklar" aria-hidden="true">{ways.map((w) => <i key={w.to}><PieceIcon type="R" /></i>)}</div>;
}
