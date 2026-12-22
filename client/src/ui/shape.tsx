import { boardOutline, cellPolygon, cellToWorld, dirAngle, MODES, type BoardKind, type ModeId } from '@shared';
import { armyPlacements, BOARD_NAMES, boardFor, boardOf, seatSides } from '@shared/setup';
import { cx } from './bits';

/** The board a number of players brings, drawn from the same geometry the game uses. */
interface Shape {
  kind: BoardKind; reach: number; outline: string;
  /** One path per shade of wood. */
  shades: string[];
  men: { x: number; y: number; seat: number; big: boolean }[];
  /** Where each seat sits around the table. */
  angles: number[];
}

const cache = new Map<string, Shape>();
const line = (points: { x: number; z: number }[]) => `M${points.map((p) => `${p.x.toFixed(2)} ${p.z.toFixed(2)}`).join('L')}Z`;

export function shapeOf(mode: ModeId, seatCount: number): Shape {
  const { army } = MODES[mode];
  const key = `${army} ${seatCount}`;
  const known = cache.get(key);
  if (known) return known;
  const board = boardOf(boardFor(mode, seatCount));
  const { kind, size } = board;
  // The rim of the hex board is all teeth; at this size its six corners say more.
  const rim = kind === 'hex'
    ? Array.from({ length: 6 }, (_, i) => ({ x: Math.cos(dirAngle(kind, i)) * (size + 0.7), z: Math.sin(dirAngle(kind, i)) * (size + 0.7) }))
    : boardOutline(board);
  const sides = seatSides(kind, seatCount);
  const shape: Shape = {
    kind, outline: line(rim), reach: Math.max(...rim.map((p) => Math.hypot(p.x, p.z))),
    shades: [0, 1, 2].map((shade) => board.cells.filter((c) => c.shade === shade).map((c) => line(cellPolygon(board, c.id))).join('')),
    men: sides.flatMap((side, seat) => armyPlacements(board, army, side).map((p) => {
      const { x, z } = cellToWorld(board, p.cell);
      return { x, y: z, seat, big: p.type !== 'P' };
    })),
    angles: sides.map((side) => dirAngle(kind, side)),
  };
  cache.set(key, shape);
  return shape;
}

/** Just the outline, with the number of players inside. */
export function ShapeMark({ mode, count }: { mode: ModeId; count: number }) {
  const { kind, outline, reach } = shapeOf(mode, count);
  const r = reach * 1.08;
  return (
    <>
      <span class="sekil">
        <svg viewBox={`${-r} ${-r} ${2 * r} ${2 * r}`} aria-hidden="true"><path d={outline} stroke-width={r * 0.09} stroke-linejoin="round" /></svg>
        <b>{count}</b>
      </span>
      <small>{BOARD_NAMES[kind]}</small>
    </>
  );
}

/** The whole board from above with everybody's army, turned by `turn` radians. */
export function BoardPicture({ mode, count, turn }: { mode: ModeId; count: number; turn: number }) {
  const { kind, outline, reach, shades, men } = shapeOf(mode, count);
  const r = reach * 1.04;
  return (
    <svg key={kind} class={cx('tahta-resmi', kind)} viewBox={`${-r} ${-r} ${2 * r} ${2 * r}`} role="img" aria-label={`Tahta: ${BOARD_NAMES[kind]}`}>
      <g transform={`rotate(${(-turn * 180) / Math.PI})`}>
        <path class="kenar" d={outline} />
        {shades.map((d, i) => d && <path key={i} class={`ton${i}`} d={d} />)}
        {men.map((m) => <circle key={`${m.x} ${m.y}`} class="er" cx={m.x} cy={m.y} r={m.big ? 0.38 : 0.27} style={{ fill: `var(--koltuk-${m.seat})` }} />)}
      </g>
    </svg>
  );
}
