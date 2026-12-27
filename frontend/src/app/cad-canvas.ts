import {AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, effect, inject} from '@angular/core';
import {EditorStore} from './editor-store';
import {Guide, GuideAxis, Shape} from './document';
import {hitGuide, snapGuide} from './guides';
import {Point, bounds, center, corners, lineEnds, strokePlacement} from './geometry';
import {CadViewport, PIXELS_PER_CM, rulerTicks} from './cad-viewport';
import {drawingColours, drawingContext, drawRuler, drawSheet} from './canvas-rulers';

@Component({
  selector: 'lc-canvas',
  standalone: true,
  template: `
    <span class="ruler-corner" title="Линейки в миллиметрах">мм</span>
    <canvas #horizontal class="horizontal-ruler" aria-label="Горизонтальная линейка, мм"
      (pointerdown)="startGuide($event,'y')" (pointermove)="moveGuide($event)"
      (pointerup)="finishGuide($event)" (pointercancel)="cancelGuide($event)"
      (lostpointercapture)="cancelGuide($event)"></canvas>
    <canvas #vertical class="vertical-ruler" aria-label="Вертикальная линейка, мм"
      (pointerdown)="startGuide($event,'x')" (pointermove)="moveGuide($event)"
      (pointerup)="finishGuide($event)" (pointercancel)="cancelGuide($event)"
      (lostpointercapture)="cancelGuide($event)"></canvas>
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
    .horizontal-ruler, .vertical-ruler { touch-action: none; }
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
  private guideDrag: {pointerId:number; capture:HTMLCanvasElement; index:number | null;
    guide:Guide; initial:number; start:Point; moved:boolean} | null=null;
  private panFrom: Point | null = null;
  private marquee: {start:Point; startScreen:Point; end:Point; moved:boolean} | null=null;
  private palette?: {theme: string; colours: ReturnType<typeof drawingColours>};

  constructor() {
    effect(() => {
      this.store.document(); this.store.selected(); this.store.tool(); this.store.invalid(); this.store.theme();
      this.store.gridVisible(); this.store.selectedGuide(); this.store.guideLayer(); this.store.marqueeSelection();
      this.schedule();
    });
  }

  ngAfterViewInit(): void {
    this.observer = new ResizeObserver(() => this.schedule());
    this.observer.observe(this.canvas.nativeElement);
    this.schedule();
  }

  ngOnDestroy(): void {
    this.cancelGuide();
    this.cancelMarquee();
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

  startGuide(event: PointerEvent, axis: GuideAxis, index: number | null=null): void {
    if (this.activePointer!==null || this.guideDrag || event.button!==0 || !this.store.guidesEditable()) return;
    const doc=this.store.document();
    if (!doc) return;
    event.preventDefault();
    const capture=event.currentTarget as HTMLCanvasElement, start=this.screen(event);
    const position=this.viewport.toModel(start)[axis==='x' ? 0 : 1];
    const initial=index===null ? position : doc.guides?.[index]?.position_cm;
    if (initial===undefined) return;
    if (index!==null) this.store.selectGuide(index);
    this.guideDrag={pointerId:event.pointerId,capture,index,guide:{axis,position_cm:initial},initial,start,moved:false};
    capture.setPointerCapture(event.pointerId);
    this.schedule();
  }

  moveGuide(event: PointerEvent): void {
    const drag=this.guideDrag, doc=this.store.document();
    if (!drag || drag.pointerId!==event.pointerId || !doc) return;
    if (!this.store.guidesEditable()) {this.cancelGuide(event);return;}
    const axis=drag.guide.axis, point=this.screen(event), component=axis==='x' ? 0 : 1;
    const delta=point[component]-drag.start[component];
    if (!drag.moved && Math.abs(delta)<3) return;
    drag.moved=true;
    const position=drag.initial+delta/this.viewport.scale;
    drag.guide={axis,position_cm:snapGuide(axis,position,doc.objects,this.store.invalid(),8/this.viewport.scale)};
    this.schedule();
  }

  finishGuide(event: PointerEvent): void {
    const drag=this.guideDrag;
    if (!drag || drag.pointerId!==event.pointerId) return;
    this.moveGuide(event);
    if (!this.guideDrag || !drag.moved) {this.cancelGuide();return;}
    const [x,y]=this.screen(event), canvas=this.canvas.nativeElement;
    const inside=x>=0 && y>=0 && x<canvas.clientWidth && y<canvas.clientHeight;
    if (inside) this.store.setGuide(drag.index,drag.guide);
    else if (drag.index!==null) {
      const ruler=drag.guide.axis==='x' ? this.vertical.nativeElement : this.horizontal.nativeElement;
      const rect=ruler.getBoundingClientRect();
      if (event.clientX>=rect.left && event.clientX<=rect.right &&
          event.clientY>=rect.top && event.clientY<=rect.bottom) this.store.setGuide(drag.index,null);
    }
    this.cancelGuide();
  }

  cancelGuide(event?: PointerEvent): void {
    const drag=this.guideDrag;
    if (!drag || (event && drag.pointerId!==event.pointerId)) return;
    this.guideDrag=null;
    if (drag.capture.hasPointerCapture(drag.pointerId)) drag.capture.releasePointerCapture(drag.pointerId);
    this.schedule();
  }

  down(event: PointerEvent): void {
    if (this.guideDrag || this.activePointer !== null || (event.button !== 0 && event.button !== 1)) return;
    if (event.button===0 && !event.shiftKey && this.store.tool()==='cursor' && !this.store.guideLayer().hidden) {
      const doc=this.store.document();
      const index=hitGuide(doc?.guides ?? [],this.viewport.toModel(this.screen(event)),6/this.viewport.scale);
      if (doc && index!==null) {
        if (this.store.guidesEditable()) this.startGuide(event,doc.guides![index].axis,index);
        else this.store.selectGuide(index);
        return;
      }
    }
    event.preventDefault();
    const point = this.screen(event);
    this.activePointer = event.pointerId;
    this.canvas.nativeElement.setPointerCapture(event.pointerId);
    if (event.button === 1 || this.store.tool() === 'pan') {
      this.panFrom = point;
    } else {
      const model=this.viewport.toModel(point);
      if (this.store.pointerDown(model,8/this.viewport.scale)) {
        this.marquee={start:model,startScreen:point,end:model,moved:false};
        this.schedule();
      }
    }
  }

  private updateMarquee(point: Point): void {
    const area=this.marquee;
    if (!area) return;
    if (!area.moved && Math.hypot(point[0]-area.startScreen[0],point[1]-area.startScreen[1])<3) return;
    area.moved=true;
    area.end=this.viewport.toModel(point);
    this.store.selectMarquee(area.start,area.end);
    this.schedule();
  }

  cancelMarquee(): void {
    if (!this.marquee) return;
    this.marquee=null;
    this.store.clearMarqueeSelection();
    const id=this.activePointer;
    this.activePointer=null;
    if (id!==null && this.canvas.nativeElement.hasPointerCapture(id)) this.canvas.nativeElement.releasePointerCapture(id);
    this.schedule();
  }

  move(event: PointerEvent): void {
    if (this.guideDrag) {this.moveGuide(event); return;}
    if (event.pointerId !== this.activePointer) return;
    const point = this.screen(event);
    if (this.marquee) {this.updateMarquee(point); return;}
    if (this.panFrom) {
      this.viewport.panBy(point[0] - this.panFrom[0], point[1] - this.panFrom[1]);
      this.panFrom = point;
      this.schedule();
    } else {
      this.store.pointerMove(this.viewport.toModel(point));
    }
  }

  up(event: PointerEvent): void {
    if (this.guideDrag) {
      if (event.type==='pointerup') this.finishGuide(event);
      else this.cancelGuide(event);
      return;
    }
    if (event.pointerId !== this.activePointer) return;
    if (this.marquee) {
      if (event.type!=='pointerup') {this.cancelMarquee();return;}
      this.updateMarquee(this.screen(event));
      this.marquee=null;
      this.schedule();
    } else if (!this.panFrom) this.store.endGesture();
    this.activePointer = null;
    this.panFrom = null;
    const canvas = this.canvas.nativeElement;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }

  wheel(event: WheelEvent): void {
    event.preventDefault();
    if (!event.deltaY || this.marquee) return;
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
    ctx.save();
    ctx.translate(...origin);
    ctx.scale(scale, scale);
    const selected=this.store.selected(), invalid=this.store.invalid();
    doc.objects.forEach((s,i)=>{
      if (!s.layer_hidden && !invalid.has(s.shape_id ?? '')) this.paint(ctx,s,this.store.isObjectSelected(i),colours.selection);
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
    ctx.restore();
    this.drawGuides(ctx,width,height);
    this.drawMarquee(ctx,colours.selection);
  }
  private drawMarquee(ctx: CanvasRenderingContext2D,selectionColour: string): void {
    const area=this.marquee;
    if (!area?.moved) return;
    const [x1,y1]=this.viewport.toScreen(area.start),[x2,y2]=this.viewport.toScreen(area.end);
    const x=Math.min(x1,x2),y=Math.min(y1,y2),w=Math.abs(x1-x2),h=Math.abs(y1-y2);
    ctx.save();ctx.globalAlpha=0.13;ctx.fillStyle=selectionColour;ctx.fillRect(x,y,w,h);
    ctx.globalAlpha=1;ctx.strokeStyle=selectionColour;ctx.lineWidth=1;ctx.strokeRect(x,y,w,h);ctx.restore();
  }

  private drawGuides(ctx: CanvasRenderingContext2D,width: number,height: number): void {
    if (this.store.guideLayer().hidden) return;
    const guides=this.store.document()?.guides ?? [];
    const selectedColour=this.store.theme()==='dark' ? '#e0e0e0' : '#909090';
    const draw=(guide: Guide, selected=false)=>{
      ctx.fillStyle=selected ? selectedColour : '#b8b8b8';
      const screen=this.viewport.toScreen(guide.axis==='x' ? [guide.position_cm,0] : [0,guide.position_cm]);
      if (guide.axis==='x') ctx.fillRect(Math.round(screen[0]),0,1,height);
      else ctx.fillRect(0,Math.round(screen[1]),width,1);
    };
    guides.forEach((guide,i)=>{if (this.guideDrag?.index!==i) draw(guide,i===this.store.selectedGuide());});
    if (this.guideDrag) draw(this.guideDrag.guide,true);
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
        ctx.strokeStyle=selectionColour;
        ctx.lineWidth=2/this.viewport.scale;
        ctx.stroke();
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
