import type {Point} from '../../../core/geometry';
export {PIXELS_PER_CM} from '../../../core/units';

// Fit is a viewport operation, independent of the legacy physical stroke conversion.
const FIT_MARGIN = 12;

export class CadViewport {
  private width = 0;
  private height = 0;
  private sheetWidth = 1;
  private sheetHeight = 1;
  private fitScale = 1;
  private zoom = 1;
  private pan: Point = [0, 0];

  resize(width: number, height: number, sheetWidth: number, sheetHeight: number): void {
    if (sheetWidth !== this.sheetWidth || sheetHeight !== this.sheetHeight) this.reset();
    this.width = width;
    this.height = height;
    this.sheetWidth = sheetWidth;
    this.sheetHeight = sheetHeight;
    this.fitScale = Math.min(
      Math.max(1, width - FIT_MARGIN * 2) / sheetWidth,
      Math.max(1, height - FIT_MARGIN * 2) / sheetHeight
    );
  }

  get scale(): number { return this.fitScale * this.zoom; }

  get origin(): Point {
    return [
      (this.width - this.sheetWidth * this.scale) / 2 + this.pan[0],
      (this.height - this.sheetHeight * this.scale) / 2 + this.pan[1]
    ];
  }

  toModel([x, y]: Point): Point {
    const [left, top] = this.origin;
    return [(x - left) / this.scale, (y - top) / this.scale];
  }

  toScreen([x, y]: Point): Point {
    const [left, top] = this.origin;
    return [left + x * this.scale, top + y * this.scale];
  }

  panBy(dx: number, dy: number): void {
    this.pan = [this.pan[0] + dx, this.pan[1] + dy];
  }

  zoomAt(anchor: Point, factor: number): void {
    const point = this.toModel(anchor);
    this.zoom = Math.max(0.01, Math.min(100, this.zoom * factor));
    const [x, y] = this.toScreen(point);
    this.panBy(anchor[0] - x, anchor[1] - y);
  }

  reset(): void {
    this.zoom = 1;
    this.pan = [0, 0];
  }
}

export interface RulerTick {
  position: number;
  millimetres: number;
  level: 'major' | 'half' | 'minor';
}

/** The document uses cm. Both rulers and the grid use the same numbered mm ticks. */
export function rulerTicks(origin: number, pixelsPerCm: number, length: number): RulerTick[] {
  const pixelsPerMm = pixelsPerCm / 10;
  const minimumStep = 6 / pixelsPerMm;
  const decade = 10 ** Math.floor(Math.log10(minimumStep));
  const step = ([1, 2, 5, 10].find(factor => factor * decade >= minimumStep) ?? 10) * decade;
  const spacing = step * pixelsPerMm;
  const first = Math.ceil(-origin / spacing);
  const last = Math.floor((length - origin) / spacing);
  const ticks: RulerTick[] = [];
  for (let index = first; index <= last; index++) {
    ticks.push({
      position: origin + index * spacing,
      millimetres: Number((index * step).toPrecision(12)) || 0,
      level: index % 10 === 0 ? 'major' : index % 5 === 0 ? 'half' : 'minor'
    });
  }
  return ticks;
}
