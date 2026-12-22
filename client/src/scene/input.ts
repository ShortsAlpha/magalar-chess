/** What a drag, a pinch or the wheel moves. `zoom` below 1 means closer. */
export interface Rig {
  readonly zoom: number;
  pan(x0: number, y0: number, x1: number, y1: number): void;
  orbit(dx: number, dy: number): void;
  zoomBy(factor: number, x: number, y: number): void;
}

export interface InputHandlers {
  tap(x: number, y: number, touch: boolean): void;
  hover(x: number, y: number): void;
  leave(): void;
  moved(): void;
}

const SLOP = { mouse: 6, touch: 12 };
/** A quick press that slips this many times the slop is still a tap. */
const SLIP = 2;
const QUICK_MS = 260;

/** Tells taps from drags: one finger or button turns (or, zoomed in, shifts) the table, two fingers pinch, the wheel zooms. */
export function listen(el: HTMLElement, rig: Rig, on: InputHandlers): () => void {
  const down = new Map<number, { x: number; y: number }>();
  let start = { x: 0, y: 0 };
  let dragging = false;
  let since = 0;
  let strayed = 0;
  let multi = false;
  let pinch = 0;
  let turnOnly = false;

  const at = (e: PointerEvent | WheelEvent) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const pair = () => {
    const [a, b] = [...down.values()];
    return { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    const p = at(e);
    // A new first pointer means that any other one was let go where we could not see it.
    if (e.isPrimary) down.clear();
    down.set(e.pointerId, p);
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic events have no pointer to capture */ }
    if (down.size === 1) {
      start = p;
      since = e.timeStamp;
      strayed = 0;
      dragging = multi = false;
      turnOnly = e.button === 2;
    } else {
      multi = true;
      pinch = pair().d;
    }
  };
  const onMove = (e: PointerEvent) => {
    const p = at(e);
    const last = down.get(e.pointerId);
    if (!last) {
      if (e.pointerType === 'mouse') on.hover(p.x, p.y);
      return;
    }
    if (down.size >= 2) {
      const a = pair();
      down.set(e.pointerId, p);
      const b = pair();
      rig.pan(a.x, a.y, b.x, b.y);
      if (pinch > 0 && b.d > 0) rig.zoomBy(a.d / b.d, b.x, b.y);
      on.moved();
      return;
    }
    const slop = e.pointerType === 'mouse' ? SLOP.mouse : SLOP.touch;
    strayed = Math.max(strayed, Math.hypot(p.x - start.x, p.y - start.y) / slop);
    if (!dragging && !multi && strayed > 1) {
      dragging = true;
      on.leave();
    }
    if (dragging || multi) {
      if (rig.zoom < 0.93 && !turnOnly) rig.pan(last.x, last.y, p.x, p.y);
      else rig.orbit(p.x - last.x, p.y - last.y);
      on.moved();
    }
    down.set(e.pointerId, p);
  };
  const onUp = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    const slipped = strayed < SLIP && e.timeStamp - since < QUICK_MS;
    if (down.size === 0 && (!dragging || slipped) && !multi && e.button === 0) {
      // Where the press began is what was aimed at.
      on.tap(start.x, start.y, e.pointerType !== 'mouse');
    }
  };
  const onCancel = (e: PointerEvent) => {
    down.delete(e.pointerId);
    multi = true;
  };
  const onLeave = () => on.leave();
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = at(e);
    const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    rig.zoomBy(Math.exp(Math.max(-120, Math.min(120, step)) * 0.0016), p.x, p.y);
    on.moved();
  };
  const onMenu = (e: Event) => e.preventDefault();

  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onCancel);
  el.addEventListener('pointerleave', onLeave);
  el.addEventListener('wheel', onWheel, { passive: false });
  el.addEventListener('contextmenu', onMenu);
  return () => {
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onCancel);
    el.removeEventListener('pointerleave', onLeave);
    el.removeEventListener('wheel', onWheel);
    el.removeEventListener('contextmenu', onMenu);
  };
}
