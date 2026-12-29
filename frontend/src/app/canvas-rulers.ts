import type {RulerTick} from './cad-viewport';
import type {Point} from '../../../core/geometry';

export function drawingContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return null;
  const ratio = window.devicePixelRatio || 1;
  const bitmapWidth = Math.round(width * ratio), bitmapHeight = Math.round(height * ratio);
  if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
  if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(bitmapWidth / width, 0, 0, bitmapHeight / height, 0, 0);
  return ctx;
}

export function drawingColours(canvas: HTMLCanvasElement) {
  const css = getComputedStyle(canvas);
  const colour = (name: string) => css.getPropertyValue('--' + name).trim();
  return {
    desk: colour('desk'), sheet: colour('sheet'), grid: colour('grid'),
    guide: colour('guide'), border: colour('rule'), ruler: colour('ruler'),
    tick: colour('tick'), label: colour('muted'), selection: colour('selection'),
    fontFamily: css.fontFamily
  };
}
type Colours = ReturnType<typeof drawingColours>;
const millimetres = new Intl.NumberFormat('ru-RU', {useGrouping: false, maximumFractionDigits: 6});

export function drawRuler(canvas: HTMLCanvasElement, ticks: RulerTick[], vertical: boolean, colours: Colours): void {
  const ctx = drawingContext(canvas);
  if (!ctx) return;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  ctx.fillStyle = colours.ruler;
  ctx.fillRect(0, 0, width, height);
  ctx.font = '10px '+colours.fontFamily;
  ctx.textBaseline = 'alphabetic';
  for (const tick of ticks) {
    const position = Math.round(tick.position);
    const length = tick.level === 'major' ? 10 : tick.level === 'half' ? 7 : 4;
    ctx.fillStyle = colours.tick;
    if (vertical) ctx.fillRect(width - length, position, length, 1);
    else ctx.fillRect(position, height - length, 1, length);
    if (tick.level !== 'major') continue;
    const label = millimetres.format(tick.millimetres);
    ctx.fillStyle = colours.label;
    if (vertical) {
      ctx.save();
      ctx.translate(width - 13, position - 3);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(label, 0, 0);
      ctx.restore();
    } else {
      ctx.fillText(label, position + 3, height - 12);
    }
  }
}

export function drawSheet(ctx: CanvasRenderingContext2D, width: number, height: number,
  origin: Point, sheetSize: Point, xTicks: RulerTick[], yTicks: RulerTick[], colours: Colours,
  showGrid: boolean): void {
  const [left, top] = origin, [sheetWidth, sheetHeight] = sheetSize;
  ctx.fillStyle = colours.desk;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = colours.sheet;
  ctx.fillRect(left, top, sheetWidth, sheetHeight);

  if (showGrid) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, sheetWidth, sheetHeight);
    ctx.clip();
    ctx.fillStyle = colours.grid;
    for (const tick of xTicks) {
      if (tick.level === 'major') ctx.fillRect(Math.round(tick.position), 0, 1, height);
    }
    for (const tick of yTicks) {
      if (tick.level === 'major') ctx.fillRect(0, Math.round(tick.position), width, 1);
    }
    ctx.restore();
  }

  ctx.strokeStyle = colours.border;
  ctx.lineWidth = 1;
  ctx.strokeRect(left, top, sheetWidth, sheetHeight);
  if (showGrid) {
    ctx.fillStyle = colours.guide;
    ctx.fillRect(Math.round(left), 0, 1, height);
    ctx.fillRect(0, Math.round(top), width, 1);
  }
}
