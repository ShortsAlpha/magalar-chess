import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../bits';

/** The second press is an answer only after there was time to read the question. */
const READ_MS = 600;

/** Something that cannot be undone: the button asks once more before it does it. */
export function Twice({ children, again, onSure, kind = 'sade' , ...rest }: { children: ComponentChildren; again: string; onSure: () => void; kind?: 'ikincil' | 'sade'; 'aria-describedby'?: string }) {
  const [asking, setAsking] = useState(false);
  const asked = useRef(0);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(timer);
  }, [asking]);
  const press = () => {
    if (!asking) asked.current = performance.now();
    else if (performance.now() - asked.current < READ_MS) return;
    setAsking(!asking);
    if (asking) onSure();
  };
  // A key held down presses again and again.
  return <Button {...rest} kind={asking ? 'ana' : kind} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }} onClick={press}>{asking ? again : children}</Button>;
}
