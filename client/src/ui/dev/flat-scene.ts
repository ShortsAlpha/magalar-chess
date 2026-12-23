import { boardOutline, cellPolygon, cellToWorld, type CellId, type GameEvent, type GameView, type Seat } from '@shared';
import type { Beat, Insets, SceneOptions, Selection, TableScene } from '../../scene/types';
import { pieceShape } from '../art';

/** Development only: the table as a flat drawing, for working on the HUD without the 3D scene (`?duz`). */
const SEATS = ['#d62839', '#2563eb', '#f5b700', '#23262d', '#f472b6', '#14b8a6'];

export function createScene(_options?: SceneOptions): TableScene {
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d')!;
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
  let view: GameView | null = null;
  let turn = 0;
  let sel: Selection | null = null;
  let insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  let onTap: (c: CellId | null) => void = () => undefined;
  let onBeat: (b: Beat) => void = () => undefined;
  let scale = 20;
  let cx = 0;
  let cy = 0;

  const turned = (p: { x: number; z: number }) => ({ x: p.x * Math.cos(turn) - p.z * Math.sin(turn), y: p.x * Math.sin(turn) + p.z * Math.cos(turn) });
  const place = (cell: CellId) => {
    const p = turned(cellToWorld(view!.board, cell));
    return { x: cx + p.x * scale, y: cy + p.y * scale };
  };
  const spot = (cell: CellId, r: number) => {
    const p = place(cell);
    g.beginPath();
    g.arc(p.x, p.y, r * scale, 0, 7);
  };

  function draw(): void {
    const [w, h, d] = [canvas.clientWidth, canvas.clientHeight, devicePixelRatio];
    canvas.width = w * d;
    canvas.height = h * d;
    g.setTransform(d, 0, 0, d, 0, 0);
    const glow = g.createRadialGradient(w / 2, h * 0.4, 20, w / 2, h * 0.4, Math.max(w, h) * 0.7);
    glow.addColorStop(0, '#1b6e56');
    glow.addColorStop(1, '#07281f');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
    if (!view) return;
    const area = { w: w - insets.left - insets.right, h: h - insets.top - insets.bottom };
    const rim = boardOutline(view.board).map(turned);
    const [xs, ys] = [rim.map((p) => p.x), rim.map((p) => p.y)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    scale = Math.max(1, Math.min(area.w / (right - left + 0.6), area.h / (bottom - top + 0.6)));
    cx = insets.left + area.w / 2 - ((left + right) / 2) * scale;
    cy = insets.top + area.h / 2 - ((top + bottom) / 2) * scale;
    const tone = ['#efe2c6', '#7c4a2c', '#be8850'];
    for (const c of view.board.cells) {
      if (view.holes.includes(c.id)) continue;
      g.fillStyle = view.cracked.includes(c.id) ? '#8a3a20' : tone[c.shade]!;
      g.beginPath();
      for (const corner of cellPolygon(view.board, c.id)) {
        const p = turned(corner);
        g.lineTo(cx + p.x * scale, cy + p.y * scale);
      }
      g.closePath();
      g.fill();
      if (view.hill.includes(c.id)) {
        g.strokeStyle = '#d9a441';
        g.lineWidth = 3;
        g.stroke();
      }
    }
    for (const p of view.pieces) {
      if (p.cell === null) continue;
      const at = place(p.cell);
      const path = new Path2D(pieceShape(p.type));
      g.save();
      g.translate(at.x, at.y);
      g.scale(scale / 26, scale / 26);
      g.translate(-12, -12);
      g.fillStyle = p.owner === -1 ? '#8e8c86' : p.owner === -2 ? '#1d1412' : SEATS[p.owner]!;
      g.strokeStyle = p.owner === -2 ? '#ff6a1f' : '#1c1008';
      g.lineWidth = 1.2;
      g.fill(path);
      g.stroke(path);
      g.restore();
    }
    if (sel) marks(sel);
  }

  function marks(s: Selection): void {
    const ring = (cells: CellId[], color: string, r: number, fill = false) => {
      for (const c of cells) {
        spot(c, r);
        g.strokeStyle = g.fillStyle = color;
        g.lineWidth = 3;
        if (fill) g.fill();
        else g.stroke();
      }
    };
    if (s.piece !== null) ring([s.piece], '#ffd36b', 0.47);
    ring(s.moves, '#ffd36b', 0.16, true);
    ring(s.captures, '#ff4a2a', 0.46);
    ring(s.picks, '#4fe8d6', 0.44);
    for (const { from, to } of s.plans) {
      const [a, b] = [place(from), place(to)];
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.strokeStyle = '#ffd36b';
      g.lineWidth = 4;
      g.stroke();
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!view) return;
    let best: CellId | null = null;
    let near = scale * 0.6;
    for (const c of view.board.cells) {
      const p = place(c.id);
      const d = Math.hypot(p.x - e.clientX, p.y - e.clientY);
      if (d < near && !view.holes.includes(c.id)) {
        near = d;
        best = c.id;
      }
    }
    onTap(best);
  });
  addEventListener('resize', draw);

  const beats = (events: GameEvent[]) => events.forEach((e, i) => setTimeout(() => onBeat({ e: e.e, strength: 0.5 }), i * 60));
  return {
    mount(el) { el.append(canvas); draw(); },
    dispose() { canvas.remove(); },
    idle() { view = null; draw(); },
    load(v: GameView, seat: Seat | null) {
      view = v;
      turn = seat === null ? 0 : Math.PI / 2 - v.seats[seat]!.angle;
      draw();
    },
    play(events, v) { view = v; beats(events); draw(); },
    select(s) { sel = s; draw(); },
    setServerOffset() { /* no clock on paper */ },
    setCamera() { /* always from above */ },
    onTap(cb) { onTap = cb; },
    onHover() { /* no hover on paper */ },
    onBeat(cb) { onBeat = cb; },
    toScreen: (cell) => (view ? place(cell) : { x: 0, y: 0 }),
    setReducedMotion() { /* nothing moves */ },
    setInsets(i) { insets = i; draw(); },
    busy: () => false,
    stats: () => ({ fps: 60, drawCalls: 0, triangles: 0, quality: 1, pixelRatio: devicePixelRatio }),
  };
}
