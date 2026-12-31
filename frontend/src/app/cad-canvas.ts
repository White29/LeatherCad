import {AfterViewInit, Component, ElementRef, HostListener, OnDestroy, ViewChild, effect, inject, signal} from '@angular/core';
import {EditorStore, ShapeContextTarget} from './editor-store';
import {Guide, GuideAxis, guideDash, selectedGuideColor, Shape} from '../../../core/document';
import {hitGuide, snapGuide, snapGuidePair, guideOffsetPosition, guideReference, guideHasPriority} from '../../../core/guides';
import {dimensionGeometry} from '../../../core/dimensions';
import {knifePreviewVertices} from '../../../core/knife';
import {holeRowParts} from '../../../core/holes';
import {uniquePolylineVertices, sameVertex} from '../../../core/polyline';
import {roundedPolygonCorners} from '../../../core/polygon-fillet';
import {isCrossingMarquee} from '../../../core/marquee';
import {Point, bounds, center, corners, lineEnds, strokePlacement} from '../../../core/geometry';
import {CadViewport, rulerTicks} from './cad-viewport';
import {strokeThicknessCm} from '../../../core/units';
import {drawingColours, drawingContext, drawRuler, drawSheet} from './canvas-rulers';

// Pointer hit testing and virtual axes stay at 8px; real guide attraction is slightly wider.
const GUIDE_SNAP_SCREEN_PX=12;

@Component({
  selector: 'lc-canvas',
  standalone: true,
  template: `
    <span class="ruler-corner" title="Линейки в миллиметрах. Потяни ЛКМ для двух направляющих"
      [class.guide-pair-enabled]="store.guidesEditable()"
      (pointerdown)="startGuide($event,'both')" (pointermove)="moveGuide($event)"
      (pointerup)="finishGuide($event)" (pointercancel)="cancelGuide($event)"
      (lostpointercapture)="cancelGuide($event)" (contextmenu)="suppressContext($event)">мм</span>
    <canvas #horizontal class="horizontal-ruler" aria-label="Горизонтальная линейка, мм"
      (pointerdown)="startGuide($event,'y')" (pointermove)="moveGuide($event)"
      (pointerup)="finishGuide($event)" (pointercancel)="cancelGuide($event)"
      (lostpointercapture)="cancelGuide($event)" (contextmenu)="suppressContext($event)"></canvas>
    <canvas #vertical class="vertical-ruler" aria-label="Вертикальная линейка, мм"
      (pointerdown)="startGuide($event,'x')" (pointermove)="moveGuide($event)"
      (pointerup)="finishGuide($event)" (pointercancel)="cancelGuide($event)"
      (lostpointercapture)="cancelGuide($event)" (contextmenu)="suppressContext($event)"></canvas>
    <canvas #canvas class="drawing" aria-label="Холст редактора" [attr.data-tool]="store.tool()"
      (pointerdown)="down($event)" (pointermove)="move($event)" (pointerleave)="leaveCanvas()" (dblclick)="doubleClick($event)"
      (pointerup)="up($event)" (pointercancel)="up($event)"
      (lostpointercapture)="up($event)" (wheel)="wheel($event)" (contextmenu)="openContextMenu($event)"></canvas>
    <div #guideBox class="guide-offset" hidden>
      <input #guideInput type="text" inputmode="decimal" aria-label="Guide offset, mm"
        (input)="editGuideOffset()" (keydown)="guideOffsetKey($event)" (blur)="finishOffsetInput()" />
      <span>\u043c\u043c</span>
    </div>
    @if (contextMenu(); as menu) {
      <div class="shape-context-menu" role="menu" [style.left.px]="menu.x" [style.top.px]="menu.y"
        (contextmenu)="suppressContext($event)">
        <button type="button" role="menuitem" [disabled]="!menu.target.enabled"
          [title]="menu.target.enabled?'':'Нельзя удалить вершины: останется некорректный контур'"
          (click)="runContextAction(menu.target)">{{menu.target.action==='detachContour'?'Отвязать контур':menu.target.action==='convert'?'Преобразовать в многоугольник':menu.target.vertices.length===1?'Удалить вершину':'Удалить вершины'}}</button>
        @if (menu.target.radiiMm.length) {
          <div class="shape-context-info" role="note">
            @if(menu.target.vertices.length===1){
              Радиус скругления: {{menu.target.radiiMm[0].radius===0?'&lt; 0.001':menu.target.radiiMm[0].radius}} мм
            } @else {
              <div class="shape-context-radius-title">Радиусы скругления</div>
              @for (item of menu.target.radiiMm; track item.order) {
                <div class="shape-context-radius-row">Вершина {{item.order}}: {{item.radius===0?'&lt; 0.001':item.radius}} мм</div>
              }
            }
          </div>
        }
      </div>
    }`,
  styles: [`
    :host { display: grid; flex: 1; min-width: 0; min-height: 0;
      grid-template: var(--ruler-size) minmax(0, 1fr) / var(--ruler-size) minmax(0, 1fr); }
    canvas { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; }
    .ruler-corner { display: grid; place-items: center; color: var(--muted);
      font-size: 10px; background: var(--ruler); user-select: none; touch-action: none; }
    .ruler-corner.guide-pair-enabled { cursor: crosshair; }
    .ruler-corner, .vertical-ruler { border-right: 1px solid var(--rule); }
    .ruler-corner, .horizontal-ruler { border-bottom: 1px solid var(--rule); }
    .horizontal-ruler, .vertical-ruler { touch-action: none; }
    .drawing { touch-action: none; cursor: crosshair; }
    .drawing[data-tool=cursor], .drawing[data-tool=holes] { cursor: default; }
    .drawing[data-tool=pan] { cursor: grab; }
    .drawing[data-tool=pan]:active { cursor: grabbing; }
    .guide-offset { position: fixed; z-index: 20; display: flex; align-items: center;
      gap: 4px; padding: 3px 5px; background: var(--ruler); color: var(--muted);
      border: 1px solid var(--rule); border-radius: 4px; font-size: 11px; pointer-events: none; }
    .shape-context-menu { position: fixed; z-index: 31; width: 232px; max-width: calc(100vw - 8px); max-height: calc(100vh - 8px); overflow-y: auto;
      padding: 4px; background: var(--panel); color: var(--text); border: 1px solid var(--rule);
      border-radius: 10px; box-shadow: 0 4px 14px #0004; }
    .shape-context-menu button { display: block; width: 100%; padding: 7px 8px; text-align: left;
      white-space: nowrap; border: 0; border-radius: 6px; background: transparent; color: inherit; cursor: pointer; }
    .shape-context-menu button:hover:not(:disabled), .shape-context-menu button:focus-visible { background: var(--hover); }
    .shape-context-menu button:disabled { opacity: .45; cursor: default; }
    /* Informational footer: commands always belong above it. */
    .shape-context-info { margin-top: 3px; border-top: 1px solid var(--rule); padding: 6px 8px 4px;
      color: var(--muted); font-size: 12px; cursor: default; user-select: none; }
    .shape-context-radius-title { margin-bottom: 4px; }
    .shape-context-radius-row { padding: 2px 0; }
    .guide-offset[hidden] { display: none; }
    .guide-offset input { width: 65px; min-width: 0; height: 22px; box-sizing: border-box;
      padding: 2px 4px; color: inherit; background: transparent; border: 1px solid var(--rule); font: inherit; }
    .guide-offset input[aria-invalid=true] { border-color: #db6565; }
  `]
})
export class CadCanvas implements AfterViewInit, OnDestroy {
  @ViewChild('canvas') private canvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('horizontal') private horizontal!: ElementRef<HTMLCanvasElement>;
  @ViewChild('vertical') private vertical!: ElementRef<HTMLCanvasElement>;
  @ViewChild('guideBox') private guideBox!: ElementRef<HTMLDivElement>;
  @ViewChild('guideInput') private guideInput!: ElementRef<HTMLInputElement>;
  protected readonly store = inject(EditorStore);
  readonly contextMenu=signal<{x:number;y:number;target:ShapeContextTarget}|null>(null);
  private readonly viewport = new CadViewport();
  private observer?: ResizeObserver;
  private frame = 0;
  private activePointer: number | null = null;
  private circlePointer:Point|null=null;
  private contourHoverClient:Point|null=null;
  private dimensionHoverClient:Point|null=null;
  private knifeHoverClient:Point|null=null;
  private guideDrag: {pointerId:number; capture:HTMLElement; index:number | null;
    guide:Guide; secondary?:Guide; initial:number; start:Point; moved:boolean; duplicate:boolean; manual:boolean; direction:number; valid:boolean} | null=null;
  private offsetEditor:{id:string;origin:number;direction:number;position:number}|null=null;
  private panFrom: Point | null = null;
  private marquee: {start:Point; startScreen:Point; end:Point; moved:boolean} | null=null;
  private palette?: {theme: string; colours: ReturnType<typeof drawingColours>};

  constructor() {
    effect(() => {
      this.store.document(); this.store.selected(); if(this.store.tool()!=='contour'&&this.store.tool()!=='holes'&&this.store.tool()!=='symmetry')this.contourHoverClient=null; if(this.store.tool()!=='dimension'||this.store.guideLayer().hidden)this.dimensionHoverClient=null; if(this.store.tool()!=='knife')this.knifeHoverClient=null; this.store.invalid(); this.store.theme();
      this.store.gridVisible(); this.store.selectedGuide(); this.store.dimensionFirst(); this.store.selectedDimension(); this.store.guideLayer(); this.store.marqueeSelection();
      this.store.holesContour(); this.store.holeFit(); this.store.holeFitMode(); this.store.symmetrySource(); this.store.linePreview(); this.store.lineSnapMarker(); this.store.lineAlignment(); this.store.vertexAlignment();this.store.selectedVertices();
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
    this.hideGuideOffset();
    this.cancelMarquee();
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  private schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); this.refreshSelectedGuideOffset(); });
  }

  private screen(event: MouseEvent): Point {
    const rect = this.canvas.nativeElement.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  startGuide(event: PointerEvent, axis: GuideAxis | 'both', index: number | null=null): void {
    if (this.activePointer!==null || this.guideDrag || event.button!==0 || this.store.tool()==='symmetry' || !this.store.guidesEditable()) return;
    const doc=this.store.document();
    if (!doc) return;
    event.preventDefault();
    const capture=event.currentTarget as HTMLElement, start=this.screen(event);
    const model=this.viewport.toModel(start), primaryAxis:GuideAxis=axis==='both'?'x':axis;
    const position=model[primaryAxis==='x' ? 0 : 1];
    const initial=index===null ? position : doc.guides?.[index]?.position_cm;
    if (initial===undefined) return;
    // A single click only selects a guide. Keep an already-open editor for
    // this same selection, but never open a closed editor on pointer-down.
    const keepEditor=index!==null&&!event.ctrlKey&&this.store.selectedGuide()===index&&
      !!this.offsetEditor&&this.offsetEditor.id===doc.guides?.[index]?.guide_id&&!this.guideBox.nativeElement.hidden;
    if(!keepEditor)this.hideGuideOffset();
    if (index!==null) this.store.selectGuide(index);
    this.guideDrag={pointerId:event.pointerId,capture,index,guide:{axis:primaryAxis,position_cm:initial},
      secondary:axis==='both'?{axis:'y',position_cm:model[1]}:undefined,initial,start,moved:false,
      duplicate:index!==null&&event.ctrlKey,manual:false,direction:index!==null&&!event.ctrlKey&&initial<(guideReference(doc.guides![index],doc.guides!)??initial)?-1:1,valid:true};
    capture.setPointerCapture(event.pointerId);
    this.schedule();
  }

  moveGuide(event: PointerEvent): void {
    const drag=this.guideDrag, doc=this.store.document();
    if (!drag || drag.pointerId!==event.pointerId || !doc) return;
    if (!this.store.guidesEditable()) {this.cancelGuide(event);return;}
    const point=this.screen(event);
    if(drag.secondary){
      if(!drag.moved && Math.hypot(point[0]-drag.start[0],point[1]-drag.start[1])<3)return;
      drag.moved=true;
      const [x,y]=snapGuidePair(this.viewport.toModel(point),doc.objects,this.store.invalid(),8/this.viewport.scale);
      drag.guide={axis:'x',position_cm:x};
      drag.secondary={axis:'y',position_cm:y};
      this.schedule();
      return;
    }
    const axis=drag.guide.axis, component=axis==='x' ? 0 : 1;
    const delta=point[component]-drag.start[component];
    if (!drag.moved && Math.abs(delta)<3) return;
    drag.moved=true;
    if(!drag.manual){
      drag.direction=delta<0?-1:1;
      const position=drag.initial+delta/this.viewport.scale;
      drag.guide={axis,position_cm:snapGuide(axis,position,doc.objects,this.store.invalid(),8/this.viewport.scale)};
    }
    if(drag.duplicate||this.dragReference(drag)!==null)this.showGuideOffset(event);
    this.schedule();
  }

  private dragReference(drag:NonNullable<CadCanvas['guideDrag']>):number|null {
    const guides=this.store.document()?.guides??[],source=drag.index===null?null:guides[drag.index];
    return drag.duplicate?drag.initial:source?guideReference(source,guides):null;
  }

  private positionGuideBox(x:number,y:number):void {
    const box=this.guideBox.nativeElement;box.hidden=false;
    const left=x+12+box.offsetWidth<=window.innerWidth-4?x+12:x-box.offsetWidth-12;
    const top=y+16+box.offsetHeight<=window.innerHeight-4?y+16:y-box.offsetHeight-16;
    box.style.left=Math.max(0,Math.min(left,window.innerWidth-box.offsetWidth-4))+'px';
    box.style.top=Math.max(0,Math.min(top,window.innerHeight-box.offsetHeight-4))+'px';
  }

  /** When capture ends, follow the cursor without changing the text or its selection. */
  @HostListener('document:pointermove',['$event'])
  followGuideOffset(event:PointerEvent):void {
    if(this.guideDrag||!this.offsetEditor||!this.guideBox||this.guideBox.nativeElement.hidden||
      this.store.selectedGuide()===null||this.store.guideLayer().hidden)return;
    this.positionGuideBox(event.clientX,event.clientY);
  }

  private hideGuideOffset():void {
    this.offsetEditor=null;
    if(this.guideBox&&!this.guideBox.nativeElement.hidden){
      this.guideInput.nativeElement.blur();this.guideBox.nativeElement.hidden=true;
    }
  }

  /** Refresh an open editor; force is reserved for an explicit open/commit gesture. */
  private refreshSelectedGuideOffset(event?:MouseEvent,force=false):void {
    if(this.guideDrag||!this.guideBox)return;
    const guides=this.store.document()?.guides??[],index=this.store.selectedGuide(),guide=index===null?undefined:guides[index];
    const origin=guide?guideReference(guide,guides):null;
    if(!guide?.guide_id||origin===null||this.store.guideLayer().hidden){this.hideGuideOffset();return;}
    const input=this.guideInput.nativeElement,box=this.guideBox.nativeElement;
    const changed=this.offsetEditor?.id!==guide.guide_id||box.hidden;
    if(changed&&!force){this.hideGuideOffset();return;}
    input.readOnly=!this.store.guidesEditable();
    if(changed||force||this.offsetEditor?.origin!==origin||this.offsetEditor?.position!==guide.position_cm){
      const rect=this.canvas.nativeElement.getBoundingClientRect();
      const screen=this.viewport.toScreen(guide.axis==='x'?[guide.position_cm,0]:[0,guide.position_cm]);
      if(event||changed)this.positionGuideBox(event?.clientX??(guide.axis==='x'?rect.left+screen[0]:rect.left+rect.width/2),
        event?.clientY??(guide.axis==='y'?rect.top+screen[1]:rect.top+rect.height/2));
      this.offsetEditor={id:guide.guide_id,origin,direction:guide.position_cm<origin?-1:1,position:guide.position_cm};
      input.value=String(Number((Math.abs(guide.position_cm-origin)*10).toFixed(3)));
      input.removeAttribute('aria-invalid');
      if((changed||force)&&!input.readOnly){input.focus({preventScroll:true});input.select();}
    }
  }

  private showGuideOffset(event:PointerEvent):void {
    const drag=this.guideDrag,box=this.guideBox.nativeElement,input=this.guideInput.nativeElement;
    if(!drag)return;
    const origin=this.dragReference(drag);
    if(origin===null)return;
    const wasHidden=box.hidden;this.positionGuideBox(event.clientX,event.clientY);
    input.readOnly=false;
    if(!drag.manual){
      drag.direction=drag.guide.position_cm<origin?-1:1;
      input.value=String(Number((Math.abs(drag.guide.position_cm-origin)*10).toFixed(3)));
      input.removeAttribute('aria-invalid');
      if(wasHidden||document.activeElement!==input)input.focus({preventScroll:true});
      input.select();
    }
  }

  editGuideOffset():void {
    const drag=this.guideDrag,input=this.guideInput.nativeElement;
    if(drag){
      const origin=this.dragReference(drag);
      if(origin===null)return;
      drag.manual=true;drag.moved=true;
      const position=guideOffsetPosition(origin,drag.direction,input.value);
      drag.valid=position!==null;
      input.setAttribute('aria-invalid',String(!drag.valid));
      if(position!==null)drag.guide={axis:drag.guide.axis,position_cm:position};
    }else{
      const editor=this.offsetEditor,index=this.store.selectedGuide();
      if(!editor||index===null||!this.store.guidesEditable())return;
      const position=guideOffsetPosition(editor.origin,editor.direction,input.value);
      input.setAttribute('aria-invalid',String(position===null));
      if(position!==null){
        editor.position=position;
        this.store.editGuideOffset(index,position);
      }
    }
    this.schedule();
  }

  finishOffsetInput():void {
    this.store.finishGuideOffsetEdit();
  }

  guideOffsetKey(event:KeyboardEvent):void {
    if(event.ctrlKey&&(event.code==='KeyZ'||event.code==='KeyS'||['z','s','\u044f'].includes(event.key.toLowerCase()))){
      this.finishOffsetInput();return;
    }
    event.stopPropagation();
    if(event.key==='Escape'){
      event.preventDefault();this.cancelInteraction(true);
    }else if(event.key==='Delete'&&!this.guideDrag&&this.offsetEditor){
      const input=this.guideInput.nativeElement;
      const untouched=input.value===String(Number((Math.abs(this.offsetEditor.position-this.offsetEditor.origin)*10).toFixed(3)))&&input.selectionStart===0&&input.selectionEnd===input.value.length;
      if(untouched&&this.store.guidesEditable()){event.preventDefault();this.store.deleteSelected();this.hideGuideOffset();}
    }else if(event.key==='Enter'){
      event.preventDefault();
      const drag=this.guideDrag;
      if(drag&&drag.valid){
        let open=false;
        if(drag.duplicate)open=this.commitGuideDuplicate();
        else if(drag.index!==null){
          open=this.dragReference(drag)!==null;
          this.store.setGuide(drag.index,drag.guide);
        }
        this.cancelGuide(undefined,open);
      }else if(!drag){
        this.finishOffsetInput();this.refreshSelectedGuideOffset(undefined,true);
      }
    }
  }

  private commitGuideDuplicate():boolean {
    const drag=this.guideDrag;
    if(!drag?.duplicate||!drag.valid||!drag.moved||drag.index===null||Math.abs(drag.guide.position_cm-drag.initial)<=1e-8)return false;
    const count=this.store.document()?.guides?.length??0;
    this.store.duplicateGuide(drag.index,drag.guide.position_cm);
    return (this.store.document()?.guides?.length??0)>count;
  }

  finishGuide(event: PointerEvent): void {
    const drag=this.guideDrag;
    if (!drag || drag.pointerId!==event.pointerId) return;
    this.moveGuide(event);
    if (!this.guideDrag || !drag.moved) {this.cancelGuide(event);return;}
    const [x,y]=this.screen(event), canvas=this.canvas.nativeElement;
    const inside=x>=0 && y>=0 && x<canvas.clientWidth && y<canvas.clientHeight;
    let open=false;
    if(drag.duplicate){if(inside)open=this.commitGuideDuplicate();}
    else if (inside && drag.valid) {
      if(drag.secondary) this.store.addGuidePair([drag.guide.position_cm,drag.secondary.position_cm]);
      else {
        open=drag.index!==null&&this.dragReference(drag)!==null;
        this.store.setGuide(drag.index,drag.guide);
      }
    }
    else if (drag.index!==null) {
      const ruler=drag.guide.axis==='x' ? this.vertical.nativeElement : this.horizontal.nativeElement;
      const rect=ruler.getBoundingClientRect();
      if (event.clientX>=rect.left && event.clientX<=rect.right &&
          event.clientY>=rect.top && event.clientY<=rect.bottom) this.store.setGuide(drag.index,null);
    }
    this.cancelGuide(event,open);
  }

  cancelGuide(event?: PointerEvent,open=false): void {
    const drag=this.guideDrag;
    if (!drag || (event && drag.pointerId!==event.pointerId)) return;
    this.guideDrag=null;
    if (drag.capture.hasPointerCapture(drag.pointerId)) drag.capture.releasePointerCapture(drag.pointerId);
    const index=this.store.selectedGuide(),selected=index===null?undefined:this.store.document()?.guides?.[index];
    const keepExisting=!!this.offsetEditor&&selected?.guide_id===this.offsetEditor.id&&!this.guideBox.nativeElement.hidden;
    if(open||keepExisting)this.refreshSelectedGuideOffset(event,open||drag.moved);
    else this.hideGuideOffset();
    this.schedule();
  }

  down(event: PointerEvent): void {
    if(event.button===2)return;
    this.closeContextMenu();
    if (this.guideDrag || this.activePointer !== null || (event.button !== 0 && event.button !== 1)) return;
    if (event.button===0 && !event.shiftKey && this.store.tool()==='cursor' && !this.store.guideLayer().hidden) {
      const doc=this.store.document(), model=this.viewport.toModel(this.screen(event));
      const index=hitGuide(doc?.guides ?? [],model,6/this.viewport.scale);
      if (doc && index!==null && (event.ctrlKey||event.altKey||!this.store.shouldClearVertexSelection(model,8/this.viewport.scale)) && guideHasPriority(index,this.store.hasSelectableShape(model,8/this.viewport.scale),event.ctrlKey,event.altKey,event.shiftKey)) {
        if (this.store.guidesEditable()) this.startGuide(event,doc.guides![index].axis,index);
        else {
          if(this.store.selectedGuide()!==index)this.hideGuideOffset();
          this.store.selectGuide(index);
        }
        return;
      }
    }
    event.preventDefault();
    this.finishOffsetInput();
    const point = this.screen(event);
    this.activePointer = event.pointerId;
    this.canvas.nativeElement.setPointerCapture(event.pointerId);
    if (event.button === 1 || this.store.tool() === 'pan') {
      this.contourHoverClient=null;this.dimensionHoverClient=null;this.knifeHoverClient=null;
      this.panFrom = point;
      this.schedule();
    } else {
      const model=this.viewport.toModel(point);
      if(this.store.tool()==='circle')this.circlePointer=point;
      if(this.store.tool()==='contour'||this.store.tool()==='holes'||this.store.tool()==='symmetry'){this.contourHoverClient=[event.clientX,event.clientY];this.schedule();}
      if(this.store.tool()==='dimension'){this.dimensionHoverClient=[event.clientX,event.clientY];this.schedule();}
      if(this.store.tool()==='knife'){
        const target=this.store.resolveKnifeTarget(model,8/this.viewport.scale);
        this.knifeHoverClient=target&&'blocked' in target?[event.clientX,event.clientY]:null;
        this.schedule();
      }
      if (this.store.pointerDown(model,8/this.viewport.scale,GUIDE_SNAP_SCREEN_PX/this.viewport.scale,event.shiftKey)) {
        this.marquee={start:model,startScreen:point,end:model,moved:false};
        this.schedule();
      }
    }
  }

  doubleClick(event: MouseEvent): void {
    if (event.button!==0 || this.store.tool()!=='cursor' || this.activePointer!==null || this.guideDrag) return;
    event.preventDefault();
    const model=this.viewport.toModel(this.screen(event)),index=this.store.selectedGuide();
    if(index!==null&&!this.store.guideLayer().hidden&&
       hitGuide(this.store.document()?.guides??[],model,6/this.viewport.scale)===index){
      this.refreshSelectedGuideOffset(event,true);
      return;
    }
    this.store.addVertex(model,8/this.viewport.scale);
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

  @HostListener('document:keydown',['$event'])
  @HostListener('document:keyup',['$event'])
  ellipseModifier(event:KeyboardEvent):void {
    if(event.key!=='Shift'||this.store.tool()!=='circle'||this.activePointer===null||this.panFrom||!this.circlePointer)return;
    this.store.pointerMove(this.viewport.toModel(this.circlePointer),8/this.viewport.scale,event.shiftKey,GUIDE_SNAP_SCREEN_PX/this.viewport.scale);
  }

  leaveCanvas():void {
    this.store.leaveLine();
    if(this.contourHoverClient!==null||this.dimensionHoverClient!==null||this.knifeHoverClient!==null){this.contourHoverClient=null;this.dimensionHoverClient=null;this.knifeHoverClient=null;this.schedule();}
  }

  move(event: PointerEvent): void {
    if (this.guideDrag) {this.moveGuide(event); return;}
    if(this.store.tool()==='knife'&&!this.panFrom&&(this.activePointer===null||this.activePointer===event.pointerId)){
      this.knifeHoverClient=[event.clientX,event.clientY];this.schedule();return;
    }
    if(this.store.tool()==='dimension'&&!this.panFrom&&(this.activePointer===null||this.activePointer===event.pointerId)){
      this.dimensionHoverClient=[event.clientX,event.clientY];this.schedule();return;
    }
    if((this.store.tool()==='contour'||this.store.tool()==='holes'||this.store.tool()==='symmetry')&&!this.panFrom&&(this.activePointer===null||this.activePointer===event.pointerId)){
      this.contourHoverClient=[event.clientX,event.clientY];
      this.schedule();
      return;
    }
    if (this.activePointer===null) {
      const tool=this.store.tool(),p=this.viewport.toModel(this.screen(event)),tolerance=8/this.viewport.scale;
      if(tool==='line')this.store.hoverLine(p,tolerance,GUIDE_SNAP_SCREEN_PX/this.viewport.scale);
      else if(tool==='circle'||tool==='rectangle')this.store.hoverShape(p,GUIDE_SNAP_SCREEN_PX/this.viewport.scale);
      return;
    }
    if (event.pointerId !== this.activePointer) return;
    const point = this.screen(event);
    if (this.marquee) {this.updateMarquee(point); return;}
    if (this.panFrom) {
      this.viewport.panBy(point[0] - this.panFrom[0], point[1] - this.panFrom[1]);
      this.panFrom = point;
      this.schedule();
    } else {
      if(this.store.tool()==='circle')this.circlePointer=point;
      this.store.pointerMove(this.viewport.toModel(point),8/this.viewport.scale,event.shiftKey,GUIDE_SNAP_SCREEN_PX/this.viewport.scale);
    }
  }

  suppressContext(event:MouseEvent):void {
    event.preventDefault();
  }

  openContextMenu(event:MouseEvent):void {
    event.preventDefault();
    this.closeContextMenu();
    if(this.activePointer!==null||this.guideDrag||this.store.tool()!=='cursor')return;
    const target=this.store.shapeContextTarget(this.viewport.toModel(this.screen(event)),8/this.viewport.scale);
    if(!target)return;
    this.hideGuideOffset();
    const height=Math.min(window.innerHeight-8,target.radiiMm.length?(target.vertices.length===1?82:82+target.radiiMm.length*22):48);
    const x=Math.max(4,event.clientX-238),y=Math.max(4,Math.min(event.clientY,window.innerHeight-height));
    this.contextMenu.set({x,y,target});
  }

  closeContextMenu():boolean {
    if(!this.contextMenu())return false;
    this.contextMenu.set(null);return true;
  }

  @HostListener('document:pointerdown',['$event'])
  dismissContextMenu(event:PointerEvent):void {
    if(!(event.target instanceof Element)||!event.target.closest('.shape-context-menu'))this.closeContextMenu();
  }

  runContextAction(target:ShapeContextTarget):void {
    this.closeContextMenu();
    this.store.applyShapeContext(target);
  }

  /** Release capture before reverting the draft, preventing a later mouse-up from committing it. */
  cancelInteraction(returnToCursor=false):void {
    this.closeContextMenu();
    this.cancelGuide();this.cancelMarquee();
    const id=this.activePointer;
    this.activePointer=null;this.circlePointer=null;this.panFrom=null;this.contourHoverClient=null;this.dimensionHoverClient=null;this.knifeHoverClient=null;
    if(id!==null&&this.canvas.nativeElement.hasPointerCapture(id))this.canvas.nativeElement.releasePointerCapture(id);
    if(returnToCursor)this.store.escapeToCursor();else this.store.cancelCurrentAction();this.hideGuideOffset();
    const focused=document.activeElement;
    if(focused instanceof HTMLElement&&focused.matches('.rail-button'))focused.blur();
    this.schedule();
  }

  up(event: PointerEvent): void {
    if(event.type==='pointerup'&&event.button===2)return;
    if (this.guideDrag) {
      if (event.type==='pointerup') this.finishGuide(event);
      else this.cancelGuide(event);
      return;
    }
    if (event.pointerId !== this.activePointer) return;
    if(event.type!=='pointerup'){this.cancelInteraction();return;}
    if (this.marquee) {
      if (event.type!=='pointerup') {this.cancelMarquee();return;}
      this.updateMarquee(this.screen(event));
      this.marquee=null;
      this.schedule();
    } else if (!this.panFrom) {
      if(this.store.tool()==='line'){
        if(event.type==='pointerup')this.store.finishLineSegment(this.viewport.toModel(this.screen(event)),8/this.viewport.scale,GUIDE_SNAP_SCREEN_PX/this.viewport.scale);
        else this.store.cancelLinePointer();
      }else {
        if(event.type==='pointerup'&&(this.store.tool()==='rectangle'||this.store.tool()==='circle'))
          this.store.pointerMove(this.viewport.toModel(this.screen(event)),8/this.viewport.scale,event.shiftKey,GUIDE_SNAP_SCREEN_PX/this.viewport.scale);
        this.store.endGesture();
      }
    }
    this.activePointer = null;
    this.circlePointer=null;
    this.panFrom = null;
    const canvas = this.canvas.nativeElement;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }

  wheel(event: WheelEvent): void {
    event.preventDefault();this.closeContextMenu();
    if (!event.deltaY || this.marquee || this.guideDrag) return;
    this.viewport.zoomAt(this.screen(event), event.deltaY < 0 ? 1.2 : 1 / 1.2);
    if((this.store.tool()==='contour'||this.store.tool()==='holes'||this.store.tool()==='symmetry')&&!this.panFrom)this.contourHoverClient=[event.clientX,event.clientY];
    if(this.store.tool()==='dimension'&&!this.panFrom)this.dimensionHoverClient=[event.clientX,event.clientY];
    if(this.store.tool()==='knife'&&!this.panFrom)this.knifeHoverClient=[event.clientX,event.clientY];
    this.schedule();
  }

  resetView(): void {
    this.viewport.reset();
    this.schedule();
  }

  /** Resolve the hover against the current viewport after zoom, resizing or model changes. */
  private hoveredContourIndex(el:HTMLCanvasElement):number {
    const tool=this.store.tool();
    if((tool!=='contour'&&tool!=='holes'&&tool!=='symmetry')||!this.contourHoverClient)return -1;
    const rect=el.getBoundingClientRect(),[x,y]=this.contourHoverClient;
    if(x<rect.left||x>rect.right||y<rect.top||y>rect.bottom)return -1;
    const point=this.viewport.toModel([x-rect.left,y-rect.top]),tolerance=8/this.viewport.scale;
    return tool==='symmetry'?this.store.symmetryTarget(point,tolerance):tool==='holes'?this.store.holesTarget(point,tolerance):this.store.contourTarget(point,tolerance);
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
    const contourMode=this.store.tool()==='contour'||this.store.tool()==='holes'||this.store.tool()==='symmetry',hovered=this.hoveredContourIndex(el),chosen=this.store.holesContour()??this.store.symmetrySource();
    doc.objects.forEach((s,i)=>{
      if (!s.layer_hidden && !invalid.has(s.shape_id ?? '')) this.paint(ctx,s,contourMode?(chosen?chosen.layer_id===s.layer_id:i===hovered):this.store.isObjectSelected(i),colours.selection);
    });
    ctx.restore();
    const knifeVertices=this.drawKnifePreview(ctx,colours.selection);
    this.drawHoleFitPreview(ctx);
    this.drawGuides(ctx,width,height);
    this.drawDimensions(ctx,colours.selection,colours.fontFamily);
    this.drawMarquee(ctx,colours.selection);
    this.drawLineAlignment(ctx,width,height,colours.guide);
    this.drawLinePreview(ctx,colours.selection,colours.sheet);
    for(const point of knifeVertices)this.drawVertexMarker(ctx,this.viewport.toScreen(point),colours.sheet,colours.selection);
    // Interaction handles sit above all geometry and real/virtual guides.
    doc.objects.forEach((s,i)=>{
      if (s.layer_hidden || s.layer_locked || s.source_id || s.template || invalid.has(s.shape_id ?? '')) return;
      let handles: Point[]=[];
      if (this.store.tool()==='fillet' && (s.type==='rectangle'||s.type==='polygon')) handles=s.type==='rectangle'?corners(s):s.vertices_cm??[];
      else if (this.store.tool()==='cursor' && i===selected) {
        handles=s.type==='polyline' ? uniquePolylineVertices(s.vertices_cm ?? []) : s.type==='polygon' ? s.vertices_cm ?? [] : s.type==='rectangle' ? corners(s) : s.type==='line' ? lineEnds(s) : [];
      }
      handles.forEach(([x,y], cornerIndex)=>{
        const rounded = this.store.tool()==='fillet' && (s.radii_cm?.[cornerIndex] ?? 0)>0;
        const index=s.type==='polyline'?(s.vertices_cm??[]).findIndex(v=>sameVertex(v,[x,y])):cornerIndex;
        const active=this.store.tool()==='cursor'&&i===selected&&this.store.selectedVertices().has(index);
        const accent=active?(theme==='dark'?'#0055ff':'#003dcc'):colours.selection;
        this.drawVertexMarker(ctx,this.viewport.toScreen([x,y]),rounded?accent:colours.sheet,accent);
      });
    });
  }

  private drawHoleFitPreview(ctx:CanvasRenderingContext2D):void {
    const mode=this.store.holeFitMode();
    if(this.store.tool()!=='holes'||!mode||!this.contourHoverClient||this.panFrom||this.guideDrag)return;
    const rect=this.canvas.nativeElement.getBoundingClientRect(),[x,y]=this.contourHoverClient;
    if(x<rect.left||x>rect.right||y<rect.top||y>rect.bottom)return;
    const adjustment=this.store.holeFitPreview(this.viewport.toModel([x-rect.left,y-rect.top]),8/this.viewport.scale);
    if(!adjustment)return;
    ctx.save();ctx.strokeStyle=mode==='add'?'#43c781':'#e06b6b';ctx.lineWidth=4;ctx.lineCap='round';
    for(const segment of adjustment.preview){
      ctx.beginPath();ctx.moveTo(...this.viewport.toScreen(segment.a));ctx.lineTo(...this.viewport.toScreen(segment.b));ctx.stroke();
    }
    ctx.restore();
  }

  private drawKnifePreview(ctx:CanvasRenderingContext2D,colour:string):Point[] {
    if(this.store.tool()!=='knife'||!this.knifeHoverClient||this.panFrom||this.guideDrag)return [];
    const rect=this.canvas.nativeElement.getBoundingClientRect(),[x,y]=this.knifeHoverClient;
    if(x<rect.left||x>rect.right||y<rect.top||y>rect.bottom)return [];
    const model=this.viewport.toModel([x-rect.left,y-rect.top]);
    const target=this.store.resolveKnifeTarget(model,8/this.viewport.scale);
    if(!target)return [];
    const shape=this.store.document()?.objects[target.index];
    if(!shape)return [];
    if('blocked' in target){
      const warning=this.store.theme()==='dark'?'#dc7777':'#b84d4d';
      // Draw the same nominal 2px outline used for ordinary selection,
      // but never supply a trim or change the selected shape/document.
      ctx.save();ctx.translate(...this.viewport.origin);ctx.scale(this.viewport.scale,this.viewport.scale);
      this.paint(ctx,shape,true,warning);ctx.restore();return [];
    }
    ctx.save();ctx.strokeStyle=colour;ctx.lineWidth=2;ctx.lineJoin='round';ctx.beginPath();
    for(const points of target.trim.removed){
      ctx.moveTo(...this.viewport.toScreen(points[0]));
      for(const p of points.slice(1))ctx.lineTo(...this.viewport.toScreen(p));
    }
    ctx.stroke();ctx.restore();
    return knifePreviewVertices(shape,target.trim,model);
  }

  private drawVertexMarker(ctx:CanvasRenderingContext2D,[x,y]:Point,fill:string,stroke:string):void {
    ctx.save();ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);
    ctx.fillStyle=fill;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=2;ctx.stroke();ctx.restore();
  }

  private drawLineAlignment(ctx:CanvasRenderingContext2D,width:number,height:number,colour:string):void {
    const line=this.store.lineAlignment(),guides=line.length?line:this.store.vertexAlignment();
    if(!guides.length)return;
    ctx.save();ctx.globalAlpha=.55;ctx.strokeStyle=colour;ctx.lineWidth=1;ctx.setLineDash([5,5]);
    for(const guide of guides){
      const point=this.viewport.toScreen(guide.axis==='x'?[guide.position_cm,0]:[0,guide.position_cm]);
      ctx.beginPath();
      if(guide.axis==='x'){ctx.moveTo(point[0],0);ctx.lineTo(point[0],height);}
      else{ctx.moveTo(0,point[1]);ctx.lineTo(width,point[1]);}
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLinePreview(ctx:CanvasRenderingContext2D,selectionColour:string,sheetColour:string):void {
    const preview=this.store.linePreview(),marker=this.store.lineSnapMarker();
    if(preview){
      const from=this.viewport.toScreen(preview.from),to=this.viewport.toScreen(preview.to);
      ctx.save();ctx.beginPath();ctx.moveTo(...from);ctx.lineTo(...to);
      ctx.strokeStyle=selectionColour;ctx.lineWidth=1.5;ctx.stroke();ctx.restore();
    }
    if(marker){
      this.drawVertexMarker(ctx,this.viewport.toScreen(marker),sheetColour,selectionColour);
    }
  }

  private drawMarquee(ctx: CanvasRenderingContext2D,selectionColour: string): void {
    const area=this.marquee;
    if (!area?.moved) return;
    const [x1,y1]=this.viewport.toScreen(area.start),[x2,y2]=this.viewport.toScreen(area.end);
    const x=Math.min(x1,x2),y=Math.min(y1,y2),w=Math.abs(x1-x2),h=Math.abs(y1-y2);
    const crossing=isCrossingMarquee(area.start,area.end);
    const colour=crossing?(this.store.theme()==='dark'?'#c06a6a':'#ae5656'):selectionColour;
    ctx.save();ctx.globalAlpha=0.13;ctx.fillStyle=colour;ctx.fillRect(x,y,w,h);
    ctx.globalAlpha=1;ctx.strokeStyle=colour;ctx.lineWidth=1;ctx.strokeRect(x,y,w,h);ctx.restore();
  }

  /** Re-evaluate the preview in the actual viewport at the same 8px tolerance as a click. */
  private hoveredDimensionGuide():number|null {
    if(this.store.tool()!=='dimension'||!this.dimensionHoverClient||this.guideDrag||this.panFrom)return null;
    const rect=this.canvas.nativeElement.getBoundingClientRect(),[x,y]=this.dimensionHoverClient;
    if(x<rect.left||x>rect.right||y<rect.top||y>rect.bottom)return null;
    return this.store.dimensionTarget(this.viewport.toModel([x-rect.left,y-rect.top]),8/this.viewport.scale);
  }
  private drawGuides(ctx: CanvasRenderingContext2D,width: number,height: number): void {
    if (this.store.guideLayer().hidden) return;
    const guides=this.store.document()?.guides ?? [];
    const {color,style}=this.store.guideAppearance();
    ctx.save();
    ctx.setLineDash(guideDash(style));ctx.lineCap='butt';ctx.lineWidth=1;
    const draw=(guide: Guide, selected=false)=>{
      ctx.strokeStyle=selected?selectedGuideColor(color):color;
      const pixelOffset=0.5;
      const screen=this.viewport.toScreen(guide.axis==='x' ? [guide.position_cm,0] : [0,guide.position_cm]);
      ctx.beginPath();
      if (guide.axis==='x') {
        const x=Math.round(screen[0])+pixelOffset;
        ctx.moveTo(x,0);ctx.lineTo(x,height);
      } else {
        const y=Math.round(screen[1])+pixelOffset;
        ctx.moveTo(0,y);ctx.lineTo(width,y);
      }
      ctx.stroke();
    };
    let symmetryGuide:number|null=null;
    if(this.store.tool()==='symmetry'&&this.contourHoverClient&&!this.panFrom&&!this.guideDrag){
      const rect=this.canvas.nativeElement.getBoundingClientRect(),[x,y]=this.contourHoverClient;
      if(x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom)
        symmetryGuide=this.store.symmetryGuideTarget(this.viewport.toModel([x-rect.left,y-rect.top]),8/this.viewport.scale);
    }
    const hovered=this.hoveredDimensionGuide();
    guides.forEach((guide,i)=>{if (this.guideDrag?.duplicate || this.guideDrag?.index!==i) draw(guide,(i===this.store.selectedGuide()&&!this.guideDrag?.duplicate)||(this.store.tool()==='dimension'&&(i===this.store.dimensionFirst()||i===hovered))||i===symmetryGuide);});
    if (this.guideDrag) {
      draw(this.guideDrag.guide,true);
      if(this.guideDrag.secondary)draw(this.guideDrag.secondary,true);
    }
    ctx.restore();
  }
  /** Screen-space dimension annotation; its model position and distance follow the guides. */
  private drawDimensions(ctx:CanvasRenderingContext2D,selectionColour:string,fontFamily:string):void {
    const doc=this.store.document();
    if(!doc||this.store.guideLayer().hidden||!doc.guide_dimensions?.length)return;
    const guides=(doc.guides??[]).map((g,i)=>this.guideDrag&&!this.guideDrag.duplicate&&this.guideDrag.index===i?
      {...g,position_cm:this.guideDrag.guide.position_cm}:g);
    const colour=this.store.theme()==='dark'?'#d0d7df':'#46515e';
    for(const dimension of doc.guide_dimensions){
      const geometry=dimensionGeometry(dimension,guides);
      if(!geometry)continue;
      const a=this.viewport.toScreen(geometry.from),b=this.viewport.toScreen(geometry.to);
      const vertical=geometry.axis==='y',length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      const ink=this.store.selectedDimension()===dimension.dimension_id?selectionColour:colour;
      const mx=(a[0]+b[0])/2,my=(a[1]+b[1])/2;
      const tick=Math.min(3.5,Math.max(1.5,length/2));
      ctx.save();ctx.strokeStyle=ink;ctx.fillStyle=ink;
      ctx.lineWidth=1;ctx.lineCap='butt';ctx.lineJoin='miter';
      ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);
      // Architectural-style end ticks instead of arrowheads, in screen pixels.
      for(const [x,y] of length<1?[a]:[a,b]){
        ctx.moveTo(x-tick,y+tick);ctx.lineTo(x+tick,y-tick);
      }
      ctx.stroke();
      const label=new Intl.NumberFormat('ru-RU',{useGrouping:false,maximumFractionDigits:3}).format(geometry.distanceMm)+' мм';
      ctx.font='500 13px '+fontFamily;
      if(vertical){
        const fitsRight=mx+8+ctx.measureText(label).width<=this.canvas.nativeElement.clientWidth-4;
        ctx.textAlign=fitsRight?'left':'right';ctx.textBaseline='middle';
        ctx.fillText(label,mx+(fitsRight?8:-8),my);
      }else{
        const fitsAbove=my>=20;
        ctx.textAlign='center';ctx.textBaseline=fitsAbove?'bottom':'top';
        ctx.fillText(label,mx,my+(fitsAbove?-5:5));
      }
      ctx.restore();
    }
  }
  /** Free outlines store vertices in canvas/model coordinates, not in a resize box. */
  private paintPolygon(ctx: CanvasRenderingContext2D,s: Shape,selected: boolean,selectionColour: string): void {
    const points=s.vertices_cm ?? [];
    if (points.length<3) return;
    const rounded=roundedPolygonCorners(points,s.radii_cm??[]);
    const trace=()=>{
      ctx.moveTo(...rounded[0].enter);
      rounded.forEach((c,i)=>{
        if(i>0)ctx.lineTo(...c.enter);
        if(c.radius>1e-8)ctx.arc(...c.center,c.radius,c.start,c.start+c.sweep,c.sweep<0);
      });
      ctx.closePath();
    };
    const path=()=>{ctx.beginPath();trace();};
    const width=strokeThicknessCm(s.thickness);
    const doubled=s.direction!=='center';
    ctx.save();
    if (s.direction==='inside') {path();ctx.clip();}
    else if (s.direction==='outside') {
      const [l,t,r,b]=bounds(s.coords),pad=Math.max(width*20,1);
      ctx.beginPath();ctx.rect(l-pad,t-pad,r-l+2*pad,b-t+2*pad);trace();ctx.clip('evenodd');
    }
    path();ctx.strokeStyle=s.color;ctx.lineWidth=width*(doubled ? 2 : 1);ctx.stroke();ctx.restore();
    if (selected && this.store.tool()!=='fillet') {
      path();ctx.strokeStyle=selectionColour;ctx.lineWidth=2/this.viewport.scale;ctx.stroke();
    }
  }

  private paintPolyline(ctx:CanvasRenderingContext2D,s:Shape,selected:boolean,selectionColour:string):void {
    const points=s.vertices_cm??[];
    if(points.length<2)return;
    ctx.save();ctx.beginPath();ctx.moveTo(...points[0]);points.slice(1).forEach(v=>ctx.lineTo(...v));
    if(points.length>2&&sameVertex(points[0],points[points.length-1]))ctx.closePath();
    ctx.strokeStyle=s.color;ctx.lineWidth=strokeThicknessCm(s.thickness);ctx.stroke();
    if(selected&&this.store.tool()!=='fillet'){
      ctx.strokeStyle=selectionColour;ctx.lineWidth=2/this.viewport.scale;ctx.stroke();
    }
    ctx.restore();
  }

  private paint(ctx: CanvasRenderingContext2D,s: Shape,selected: boolean,selectionColour: string): void {
    if(s.type==='hole-row'){for(const mark of holeRowParts(s))this.paint(ctx,mark,selected,selectionColour);return;}
    if(s.type==='polyline'){this.paintPolyline(ctx,s,selected,selectionColour);return;}
    if (s.type==='polygon') {this.paintPolygon(ctx,s,selected,selectionColour);return;}
    const [l,t,r,b]=bounds(s.coords), [cx,cy]=center(s.coords);
    ctx.save();
    ctx.translate(cx,cy); ctx.rotate(s.angle*Math.PI/180); ctx.translate(-cx,-cy);
    const stroke=strokePlacement(s,strokeThicknessCm(s.thickness));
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
