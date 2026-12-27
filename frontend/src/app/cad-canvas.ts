import {AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, effect, inject} from '@angular/core';
import {EditorStore} from './editor-store';
import {Shape} from './document';
import {Point, bounds, center, corners, lineEnds, strokePlacement} from './geometry';
import {CadViewport, PIXELS_PER_CM, rulerTicks} from './cad-viewport';
import {drawingColours, drawingContext, drawRuler, drawSheet} from './canvas-rulers';

@Component({
  selector: 'lc-canvas',
  standalone: true,
  template: `
    <span class="ruler-corner" title="Линейки в миллиметрах">мм</span>
    <canvas #horizontal class="horizontal-ruler" aria-label="Горизонтальная линейка, мм"></canvas>
    <canvas #vertical class="vertical-ruler" aria-label="Вертикальная линейка, мм"></canvas>
    <canvas #canvas class="drawing" aria-label="Холст редактора" [attr.data-tool]="store.tool()"
      (pointerdown)="down($event)" (pointermove)="move($event)"
      (pointerup)="up($event)" (pointercancel)="up($event)"
      (lostpointercapture)="up($event)" (wheel)="wheel($event)"></canvas>`,
  styles: [`
    :host { display: grid; flex: 1; min-width: 0; min-height: 0;
      grid-template: var(--ruler-size) minmax(0, 1fr) / var(--ruler-size) minmax(0, 1fr); }
    canvas { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; }
    .ruler-corner { display: grid; place-items: center; color: var(--muted);
      font-size: 10px; background: var(--ruler); user-select: none; }
    .ruler-corner, .vertical-ruler { border-right: 1px solid var(--rule); }
    .ruler-corner, .horizontal-ruler { border-bottom: 1px solid var(--rule); }
    .drawing { touch-action: none; cursor: crosshair; }
    .drawing[data-tool=cursor] { cursor: default; }
    .drawing[data-tool=pan] { cursor: grab; }
    .drawing[data-tool=pan]:active { cursor: grabbing; }
  `]
})
export class CadCanvas implements AfterViewInit, OnDestroy {
  @ViewChild('canvas') private canvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('horizontal') private horizontal!: ElementRef<HTMLCanvasElement>;
  @ViewChild('vertical') private vertical!: ElementRef<HTMLCanvasElement>;
  protected readonly store = inject(EditorStore);
  private readonly viewport = new CadViewport();
  private observer?: ResizeObserver;
  private frame = 0;
  private activePointer: number | null = null;
  private panFrom: Point | null = null;
  private palette?: {theme: string; colours: ReturnType<typeof drawingColours>};

  constructor() {
    effect(() => {
      this.store.document(); this.store.selected(); this.store.tool(); this.store.invalid(); this.store.theme();
      this.store.gridVisible();
      this.schedule();
    });
  }

  ngAfterViewInit(): void {
    this.observer = new ResizeObserver(() => this.schedule());
    this.observer.observe(this.canvas.nativeElement);
    this.schedule();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
  }

  private screen(event: MouseEvent): Point {
    const rect = this.canvas.nativeElement.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  down(event: PointerEvent): void {
    if (this.activePointer !== null || (event.button !== 0 && event.button !== 1)) return;
    event.preventDefault();
    const point = this.screen(event);
    this.activePointer = event.pointerId;
    this.canvas.nativeElement.setPointerCapture(event.pointerId);
    if (event.button === 1 || this.store.tool() === 'pan') {
      this.panFrom = point;
    } else {
      this.store.pointerDown(this.viewport.toModel(point), 8 / this.viewport.scale);
    }
  }

  move(event: PointerEvent): void {
    if (event.pointerId !== this.activePointer) return;
    const point = this.screen(event);
    if (this.panFrom) {
      this.viewport.panBy(point[0] - this.panFrom[0], point[1] - this.panFrom[1]);
      this.panFrom = point;
      this.schedule();
    } else {
      this.store.pointerMove(this.viewport.toModel(point));
    }
  }

  up(event: PointerEvent): void {
    if (event.pointerId !== this.activePointer) return;
    if (!this.panFrom) this.store.endGesture();
    this.activePointer = null;
    this.panFrom = null;
    const canvas = this.canvas.nativeElement;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }

  wheel(event: WheelEvent): void {
    event.preventDefault();
    if (!event.deltaY) return;
    this.viewport.zoomAt(this.screen(event), event.deltaY < 0 ? 1.2 : 1 / 1.2);
    this.schedule();
  }

  resetView(): void {
    this.viewport.reset();
    this.schedule();
  }

  private draw(): void {
    if (!this.canvas) return;
    const el = this.canvas.nativeElement, doc = this.store.document();
    const ctx = drawingContext(el);
    if (!ctx || !doc) return;
    const width = el.clientWidth, height = el.clientHeight;
    this.viewport.resize(width, height, doc.width_cm, doc.height_cm);
    const {scale, origin} = this.viewport;
    const xTicks = rulerTicks(origin[0], scale, width), yTicks = rulerTicks(origin[1], scale, height);
    const theme = this.store.theme();
    if (this.palette?.theme !== theme) this.palette = {theme, colours: drawingColours(el)};
    const {colours} = this.palette;
    drawRuler(this.horizontal.nativeElement, xTicks, false, colours);
    drawRuler(this.vertical.nativeElement, yTicks, true, colours);
    drawSheet(ctx, width, height, origin, [doc.width_cm * scale, doc.height_cm * scale],
      xTicks, yTicks, colours, this.store.gridVisible());
    ctx.translate(...origin);
    ctx.scale(scale, scale);
    const selected=this.store.selected(), invalid=this.store.invalid();
    doc.objects.forEach((s,i)=>{
      if (!s.layer_hidden && !invalid.has(s.shape_id ?? '')) this.paint(ctx,s,i===selected,colours.selection);
    });
    doc.objects.forEach((s,i)=>{
      if (s.layer_hidden || s.layer_locked || s.source_id || s.template || invalid.has(s.shape_id ?? '')) return;
      let handles: Point[]=[];
      if (this.store.tool()==='fillet' && s.type==='rectangle') handles=corners(s);
      else if (this.store.tool()==='cursor' && i===selected) {
        handles=s.type==='rectangle' ? corners(s) : s.type==='line' ? lineEnds(s) : [];
      }
      handles.forEach(([x,y], cornerIndex)=>{
        ctx.beginPath(); ctx.arc(x,y,5/this.viewport.scale,0,Math.PI*2);
        const rounded = this.store.tool()==='fillet' && (s.radii_cm?.[cornerIndex] ?? 0)>0;
        ctx.fillStyle=rounded ? colours.selection : colours.sheet; ctx.fill();
        ctx.strokeStyle=colours.selection; ctx.lineWidth=2/this.viewport.scale; ctx.stroke();
      });
    });
  }
  private paint(ctx: CanvasRenderingContext2D,s: Shape,selected: boolean,selectionColour: string): void {
    const [l,t,r,b]=bounds(s.coords), [cx,cy]=center(s.coords);
    ctx.save();
    ctx.translate(cx,cy); ctx.rotate(s.angle*Math.PI/180); ctx.translate(-cx,-cy);
    const stroke=strokePlacement(s,s.thickness/PIXELS_PER_CM);
    const path=(inset: number)=>{
      ctx.beginPath();
      if (s.type==='line') {
        ctx.moveTo(s.coords[0],s.coords[1]); ctx.lineTo(s.coords[2],s.coords[3]);
      } else {
        const x=l+inset,y=t+inset,w=Math.max(0,r-l-2*inset),h=Math.max(0,b-t-2*inset);
        if (s.type==='circle') ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2);
        else {
          const radii=(s.radii_cm ?? [0,0,0,0]).map(v=>Math.max(0,v ? v-inset : 0));
          ctx.roundRect(x,y,w,h,radii);
        }
      }
    };
    path(s.template ? 0 : stroke.inset);
    if (s.template) {
      ctx.fillStyle=s.color; ctx.fill();
      if (selected) {
        ctx.fillStyle=selectionColour;
        const radius=3/this.viewport.scale, gap=5/this.viewport.scale;
        for (const [x,y] of [[l-gap,t-gap],[r+gap,t-gap],[r+gap,b+gap],[l-gap,b+gap]]) {
          ctx.beginPath(); ctx.arc(x,y,radius,0,Math.PI*2); ctx.fill();
        }
      }
      ctx.restore();
      return;
    }
    if (stroke.width>0) {
      ctx.strokeStyle=s.color; ctx.lineWidth=stroke.width; ctx.stroke();
    }
    if (selected && this.store.tool()!=='fillet') {
      path(0); ctx.strokeStyle=selectionColour; ctx.lineWidth=2/this.viewport.scale; ctx.stroke();
    }
    ctx.restore();
  }
}
