import type { Seat } from '@shared';
import { tintOf } from './colors';
import { symbol } from './glyphs';

const SIDE = 256;
const COLUMNS = 3;
const ROWS = 2;
/** An address that did not work is not asked for again before this has passed. */
const RETRY_MS = 15_000;

type Faces = Partial<Record<Seat, string | null>>;

/** The pictures of all seats on one sheet. The browser decodes them beside the page's own work; until then the seat's symbol is there. */
export class Portraits {
  readonly sheet: HTMLCanvasElement;
  /** Goes up whenever the picture of a seat has changed. */
  readonly version = new Uint32Array(COLUMNS * ROWS);
  private readonly g: CanvasRenderingContext2D;
  private readonly wanted: (string | null)[] = new Array<string | null>(COLUMNS * ROWS).fill(null);
  private readonly failed = new Map<string, number>();
  private readonly cuts: { key: string; canvas: HTMLCanvasElement }[] = [];
  private disposed = false;

  constructor(private readonly changed: () => void) {
    this.sheet = document.createElement('canvas');
    this.sheet.width = SIDE * COLUMNS;
    this.sheet.height = SIDE * ROWS;
    this.g = this.sheet.getContext('2d')!;
    this.g.imageSmoothingQuality = 'high';
    this.wanted.forEach((_, seat) => this.sign(seat));
  }

  set(faces: Faces): void {
    this.wanted.forEach((old, seat) => {
      const url = faces[seat] ?? null;
      const again = url !== null && performance.now() - (this.failed.get(url) ?? Infinity) > RETRY_MS;
      if (url === old && !again) return;
      this.wanted[seat] = url;
      // Somebody else's face never stands there while the new one is on its way.
      if (url !== old) {
        this.sign(seat);
        this.changed();
      }
      if (url !== null) void this.load(seat, url);
    });
  }

  private async load(seat: number, url: string): Promise<void> {
    this.failed.delete(url);
    try {
      const answer = await fetch(url);
      if (!answer.ok) throw new Error(String(answer.status));
      const bitmap = await shrunk(await answer.blob());
      if (!this.disposed && this.wanted[seat] === url) {
        const [x, y] = this.corner(seat);
        const s = Math.min(bitmap.width, bitmap.height);
        // Transparent pictures stand on the green of the felt.
        this.g.fillStyle = '#0E4B3A';
        this.g.fillRect(x, y, SIDE, SIDE);
        this.g.drawImage(bitmap, (bitmap.width - s) / 2, (bitmap.height - s) / 2, s, s, x, y, SIDE, SIDE);
        this.ring(seat);
        this.version[seat]!++;
        this.changed();
      }
      bitmap.close();
    } catch {
      this.failed.set(url, performance.now());
    }
  }

  /** In the colour of the seat, so that a picture belongs to its pieces. */
  private ring(seat: number): void {
    const { g } = this;
    const [x, y] = this.corner(seat);
    g.beginPath();
    g.arc(x + SIDE / 2, y + SIDE / 2, SIDE * 0.47, 0, Math.PI * 2);
    g.lineWidth = SIDE * 0.055;
    g.strokeStyle = tintOf(seat).body;
    g.stroke();
  }

  corner(seat: number): [x: number, y: number] {
    return [(seat % COLUMNS) * SIDE, Math.floor(seat / COLUMNS) * SIDE];
  }

  /** The seat's symbol on a disc in its colour. */
  private sign(seat: number): void {
    const { g } = this;
    const [x, y] = this.corner(seat);
    const { body, ink } = tintOf(seat);
    g.save();
    g.translate(x, y);
    g.fillStyle = body;
    g.fillRect(0, 0, SIDE, SIDE);
    const shine = g.createRadialGradient(SIDE * 0.4, SIDE * 0.3, 0, SIDE / 2, SIDE / 2, SIDE * 0.6);
    shine.addColorStop(0, 'rgba(255,255,255,0.28)');
    shine.addColorStop(0.6, 'rgba(255,255,255,0)');
    shine.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = shine;
    g.fillRect(0, 0, SIDE, SIDE);
    g.translate(SIDE / 2, SIDE / 2);
    g.scale(SIDE * 0.56, SIDE * 0.56);
    g.fillStyle = ink;
    g.fill(symbol(seat));
    g.restore();
    this.version[seat]!++;
  }

  /** Paints the picture of a seat as a round one with radius `r` around 0, 0. It is cut out once for each size. */
  draw(g: CanvasRenderingContext2D, seat: number, r: number): void {
    const side = Math.max(1, Math.round(r * 2 * g.getTransform().a));
    const key = `${this.version[seat]},${side}`;
    let cut = this.cuts[seat];
    if (cut?.key !== key) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = side;
      const c = canvas.getContext('2d')!;
      const [x, y] = this.corner(seat);
      c.beginPath();
      c.arc(side / 2, side / 2, side / 2, 0, Math.PI * 2);
      c.clip();
      c.imageSmoothingQuality = 'high';
      c.drawImage(this.sheet, x + 1, y + 1, SIDE - 2, SIDE - 2, 0, 0, side, side);
      cut = this.cuts[seat] = { key, canvas };
    }
    g.drawImage(cut.canvas, -r, -r, r * 2, r * 2);
  }

  dispose(): void {
    this.disposed = true;
    this.sheet.width = this.sheet.height = 1;
  }
}

/** Decoded and made smaller away from the page. Some browsers cannot make it smaller there. */
async function shrunk(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { resizeWidth: SIDE, resizeHeight: SIDE, resizeQuality: 'high' });
  } catch {
    return createImageBitmap(blob);
  }
}
