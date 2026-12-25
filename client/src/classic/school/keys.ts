import { useEffect } from 'preact/hooks';

/** Whoever works with the keyboard finds the next thing already in focus; nobody else notices. */
let typing = false;
addEventListener('keydown', () => { typing = true; }, { capture: true, passive: true });
addEventListener('pointerdown', () => { typing = false; }, { capture: true, passive: true });

const WHERE = { board: '.k-masa .kt', main: '[data-ana]', choice: '.o-siklar button:not(:disabled)' } as const;
/** The board, the main button (`data-ana`), the first answer still open, or nothing; again whenever `when` changes. */
export function useNextFocus(what: keyof typeof WHERE | null, when: unknown): void {
  useEffect(() => {
    if (!what || !typing) return;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>(WHERE[what])?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [what, when]);
}
