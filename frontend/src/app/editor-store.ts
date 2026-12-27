import {Injectable, signal, computed} from '@angular/core';
import {Bounds, CadDocument, Guide, GuideLayer, Shape, ShapeType, TemplateKind, newDocument, newShape, templateShape, positive} from './document';
import {Point, bounds, center, corners, lineEnds, rotate, fitRadii, boundaryDistance, offsetShape, updateContours} from './geometry';
import {decodeDocument} from './document-codec';
import {marqueeLayerIds} from './marquee';
import {normalizeLayers, geometryEditable, validLayerName, reorderLayers} from './layers';

export type Tool = 'cursor' | 'pan' | ShapeType | 'fillet' | 'contour' | 'template' | 'link';
type Gesture = {kind: 'draw' | 'move' | 'resize'; start: Point; original: Shape; before: CadDocument; handle?: number};

/** Owns document mutations and history. Components send commands through this service. */
@Injectable({providedIn: 'root'})
export class EditorStore {
  private readonly documentState=signal<CadDocument | null>(null);
  readonly document=this.documentState.asReadonly();
  readonly tool=signal<Tool>('cursor');
  readonly selected=signal<number | null>(null);
  readonly marqueeSelection=signal<ReadonlySet<number>>(new Set());
  readonly selectedGuide=signal<number | null>(null);
  readonly guideLayerSelected=signal(false);
  readonly guideLayer=computed<GuideLayer>(()=>this.document()?.guide_layer ?? {hidden:false,locked:false});
  readonly guidesEditable=computed(()=>!this.guideLayer().hidden && !this.guideLayer().locked);
  readonly canDeleteSelection=computed(()=>this.selectedGuide()!==null ? this.guidesEditable() :
    !!this.shape() || this.marqueeSelection().size>0);
  readonly shape=computed(()=>this.document()?.objects[this.selected() ?? -1] ?? null);
  readonly canLink = computed(() => {
    const shape = this.shape();
    return !!shape && geometryEditable(shape,this.document()?.objects ?? []) &&
      shape.type !== 'line' && !shape.source_id && !shape.template && shape.direction === 'center';
  });
  readonly invalid=signal<Set<string>>(new Set());
  readonly message=signal('');
  readonly template=signal<TemplateKind>('card');
  readonly filename=signal('Без имени.lcad');
  readonly theme=signal<'dark' | 'light'>('dark');
  readonly gridVisible=signal(true);
  readonly canUndo=signal(false);
  readonly dirty=signal(false);
  style: Pick<Shape,'color'|'thickness'|'direction'|'angle'>={color:'#808080',thickness:2,direction:'center',angle:0};
  radius=0.5;
  offset=3;
  outward=false;
  private history: CadDocument[]=[];
  private colorBefore: CadDocument | null=null;
  private gesture: Gesture | null=null;
  private groupGesture: {start:Point; before:CadDocument; roots:Set<number>} | null=null;
  private linkTarget: number | null=null;

  create(width: number, height: number): void {
    if (!positive(width) || !positive(height)) throw new Error('Некорректный размер холста');
    this.replace(newDocument(width,height),'Без имени.lcad');
  }
  open(text: string, name: string): void {
    this.replace(decodeDocument(text),name);
  }
  private replace(doc: CadDocument, name: string): void {
    this.colorBefore=null;
    this.clearGuideSelection();
    this.clearMarqueeSelection();
    this.groupGesture=null;
    doc.objects=normalizeLayers(doc.objects);
    this.history=[];
    this.gesture=null;
    this.linkTarget=null;
    this.documentState.set(doc);
    this.invalid.set(updateContours(doc));
    this.selected.set(null);
    this.tool.set('cursor');
    this.filename.set(name);
    this.dirty.set(false);
    this.canUndo.set(false);
    this.message.set('');
  }
  private publish(doc: CadDocument): void {
    doc.objects=normalizeLayers(doc.objects);
    this.invalid.set(updateContours(doc));
    this.documentState.set({...doc,objects:doc.objects.map(s=>({...s,coords:[...s.coords],radii_cm:s.radii_cm ? [...s.radii_cm] : undefined}))});
  }
  private commit(before: CadDocument): void {
    if (JSON.stringify(before)===JSON.stringify(this.document())) return;
    this.history.push(before);
    if (this.history.length>300) this.history.shift();
    this.canUndo.set(true);
    this.dirty.set(true);
  }
  undo(): void {
    this.clearGuideSelection();
    this.clearMarqueeSelection();
    if (this.groupGesture) {
      this.publish(this.groupGesture.before);
      this.groupGesture=null;
      this.selected.set(null);
      return;
    }
    this.finishColorEdit();
    if (this.gesture) {
      this.publish(this.gesture.before);
      this.gesture=null;
      this.selected.set(null);
      return;
    }
    const before=this.history.pop();
    if (!before) return;
    this.publish(before);
    this.selected.set(null);
    this.tool.set('cursor');
    this.canUndo.set(this.history.length>0);
    this.dirty.set(true);
  }
  chooseTool(tool: Tool): void {
    this.clearGuideSelection();
    this.clearMarqueeSelection();
    this.finishColorEdit();
    this.endGesture();
    this.tool.set(tool);
    this.selected.set(null);
    this.message.set('');
    this.linkTarget=null;
  }
  beginLink(): void {
    this.finishColorEdit();
    const index=this.selected();
    if (index===null || !this.canLink()) return;
    this.linkTarget=index;
    this.tool.set('link');
    this.message.set('Выберите базовую фигуру');
  }
  private hit(p: Point, tolerance: number, closed=false, exclude=-1): number {
    const doc=this.document();
    if (!doc) return -1;
    let best=-1, distance=Infinity;
    doc.objects.forEach((s,i)=>{
      if (i===exclude || s.layer_hidden || s.layer_locked || (closed && s.type==='line') || this.invalid().has(s.shape_id ?? '')) return;
      const d=boundaryDistance(s,p);
      if (d<=tolerance && d<=distance) {best=i; distance=d;}
    });
    if (best>=0 || closed) return best;
    for (let i=doc.objects.length-1;i>=0;i--) {
      const s=doc.objects[i];
      if (i===exclude || s.layer_hidden || s.layer_locked || s.type==='line' || s.source_id || this.invalid().has(s.shape_id ?? '')) continue;
      const [x,y]=rotate(p,center(s.coords),-s.angle), [l,t,r,b]=bounds(s.coords);
      if (s.type==='rectangle' && x>=l && x<=r && y>=t && y<=b) return i;
      if (s.type==='circle' && r>l && b>t &&
          ((x-(l+r)/2)/((r-l)/2))**2+((y-(t+b)/2)/((b-t)/2))**2<=1) return i;
    }
    return -1;
  }
  private identify(shape: Shape): string {
    return shape.shape_id ??= crypto.randomUUID();
  }
  pointerDown(p: Point, tolerance: number): boolean | void {
    this.clearGuideSelection();
    this.finishColorEdit();
    const doc=this.document();
    if (!doc) return;
    const tool=this.tool();
    if (tool==='pan') return;
    const hit=this.hit(p,tolerance);
    if (tool==='fillet') {
      const index=doc.objects.findIndex(s=>this.canEdit(s) && s.type==='rectangle' && !s.source_id && !s.template &&
        corners(s).some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<=tolerance)), s=doc.objects[index];
      if (!s || s.type!=='rectangle' || s.source_id || s.template) return;
      const points=corners(s);
      const i=points.findIndex(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<=tolerance);
      if (i<0) return;
      const before=structuredClone(doc), [l,t,r,b]=bounds(s.coords);
      const radii=[...(s.radii_cm ?? [0,0,0,0])];
      radii[i]=radii[i] ? 0 : this.radius;
      s.radii_cm=fitRadii(radii,r-l,b-t);
      this.publish(doc); this.commit(before);
      return;
    }
    if (tool==='contour') {
      const source=doc.objects[this.hit(p,tolerance,true)];
      if (!source) return;
      try {
        const contour=offsetShape(source,this.offset,this.outward,this.style.thickness);
        const before=structuredClone(doc);
        contour.source_id=this.identify(source);
        contour.shape_id=crypto.randomUUID();
        contour.offset_mm=this.offset;
        contour.offset_outward=this.outward;
        doc.objects.push(contour);
        this.selected.set(doc.objects.length-1);
        this.publish(doc); this.commit(before);
        this.message.set('Контур создан');
      } catch (error) {
        console.warn('Не удалось создать контур',error);
        this.message.set(error instanceof Error ? error.message : 'Ошибка контура');
      }
      return;
    }
    if (tool==='link') {this.completeLink(p,tolerance); return;}
    if (tool==='template') {
      if (!this.inside(p)) return;
      const before=structuredClone(doc);
      doc.objects.push(templateShape(this.template(),...p));
      this.selected.set(doc.objects.length-1);
      this.tool.set('cursor');
      this.publish(doc); this.commit(before);
      return;
    }
    if (tool==='cursor') {
      const group=this.marqueeSelection();
      if (hit>=0 && group.has(doc.objects[hit].layer_id ?? -1)) {
        const roots=new Set(doc.objects.filter(s=>group.has(s.layer_id ?? -1) && !s.source_id &&
          this.canEdit(s)).map(s=>s.layer_id!));
        if (roots.size) this.groupGesture={start:p,before:structuredClone(doc),roots};
        return;
      }
      this.clearMarqueeSelection();
      const selected=this.shape();
      if (selected && this.canEdit(selected) && !selected.template && !selected.source_id && selected.type!=='circle') {
        const handles=selected.type==='rectangle' ? corners(selected) : lineEnds(selected);
        const handle=handles.findIndex(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<=tolerance);
        if (handle>=0) {
          this.gesture={kind:'resize',start:p,original:structuredClone(selected),before:structuredClone(doc),handle};
          return;
        }
      }
      this.selected.set(hit>=0 ? hit : null);
      if (hit>=0 && !doc.objects[hit].source_id && this.canEdit(doc.objects[hit])) {
        this.gesture={kind:'move',start:p,original:structuredClone(doc.objects[hit]),before:structuredClone(doc)};
      }
      return hit<0;
    }
    if (!this.inside(p)) return;
    const before=structuredClone(doc);
    const shape={...newShape(tool,[...p,...p] as Bounds),...this.style};
    doc.objects.push(shape);
    this.selected.set(doc.objects.length-1);
    this.gesture={kind:'draw',start:p,original:structuredClone(shape),before};
    this.publish(doc);
  }
  private inside([x,y]: Point): boolean {
    const doc=this.document();
    return !!doc && x>=0 && y>=0 && x<=doc.width_cm && y<=doc.height_cm;
  }
  pointerMove(p: Point): void {
    if (this.groupGesture) {
      const doc=this.document(), g=this.groupGesture;
      if (!doc) return;
      const dx=p[0]-g.start[0],dy=p[1]-g.start[1];
      const original=new Map(g.before.objects.map(s=>[s.layer_id,s]));
      for (const s of doc.objects) {
        if (!g.roots.has(s.layer_id ?? -1)) continue;
        const before=original.get(s.layer_id);
        if (!before) continue;
        const [a,b,c,d]=before.coords;
        s.coords=[a+dx,b+dy,c+dx,d+dy];
      }
      this.publish(doc);
      return;
    }
    const doc=this.document(), g=this.gesture, index=this.selected();
    if (!doc || !g || index===null) return;
    const s=doc.objects[index];
    if (!s) return;
    if (g.kind==='move') {
      const dx=p[0]-g.start[0], dy=p[1]-g.start[1];
      const [a,b,c,d]=g.original.coords;
      s.coords=[a+dx,b+dy,c+dx,d+dy];
    } else if (g.kind==='draw') {
      const x=Math.max(0,Math.min(doc.width_cm,p[0])), y=Math.max(0,Math.min(doc.height_cm,p[1]));
      const [sx,sy]=g.start;
      if (s.type==='circle') {
        const side=Math.min(Math.abs(x-sx),Math.abs(y-sy));
        s.coords=[sx,sy,sx+(x<sx ? -side : side),sy+(y<sy ? -side : side)];
      } else s.coords=[sx,sy,x,y];
    } else if (s.type==='line') {
      const ends=lineEnds(g.original);
      ends[g.handle!]=p;
      s.coords=[...ends[0],...ends[1]];
      s.angle=0;
    } else {
      const points=corners(g.original), anchor=points[(g.handle!+2)%4];
      const origin=center(g.original.coords);
      const a=rotate(anchor,origin,-g.original.angle), q=rotate(p,origin,-g.original.angle);
      const localCenter: Point=[(a[0]+q[0])/2,(a[1]+q[1])/2];
      const nextCenter=rotate(localCenter,origin,g.original.angle);
      const w=Math.abs(q[0]-a[0])/2, h=Math.abs(q[1]-a[1])/2;
      s.coords=[nextCenter[0]-w,nextCenter[1]-h,nextCenter[0]+w,nextCenter[1]+h];
      s.radii_cm=fitRadii(s.radii_cm ?? [],2*w,2*h);
    }
    this.publish(doc);
  }
  endGesture(): void {
    if (this.groupGesture) {
      const before=this.groupGesture.before;
      this.groupGesture=null;
      this.commit(before);
      return;
    }
    if (!this.gesture) return;
    const gesture=this.gesture;
    const before=gesture.before;
    this.gesture=null;
    const doc=this.document(), index=this.selected();
    if (gesture.kind==='draw' && doc && index!==null) {
      const shape=doc.objects[index];
      if (shape) {
        const [l,t,r,b]=bounds(shape.coords);
        const degenerate=shape.type==='line' ? Math.hypot(r-l,b-t)<1e-6 : r-l<1e-6 || b-t<1e-6;
        if (degenerate) {
          this.publish(before);
          this.selected.set(null);
          return;
        }
      }
    }
    this.commit(before);
  }
  edit(change: Partial<Shape>): void {
    this.finishColorEdit();
    const doc=this.document(), index=this.selected();
    if (!doc || index===null) {Object.assign(this.style,change); return;}
    const s=doc.objects[index];
    if (!s || s.template || s.layer_hidden || s.layer_locked) return;
    if (('coords' in change || 'angle' in change || 'radii_cm' in change || 'offset_mm' in change ||
      'offset_outward' in change) && !this.canEdit(s)) return;
    const before=structuredClone(doc);
    Object.assign(s,change);
    this.publish(doc); this.commit(before);
  }
  setSelectedColor(color: string): void {
    const doc=this.document(), index=this.selected();
    const shape=index===null ? null : doc?.objects[index];
    if (!doc || !shape || shape.template || shape.layer_hidden || shape.layer_locked ||
        !/^#[0-9a-f]{6}$/i.test(color) || shape.color.toLowerCase()===color.toLowerCase()) return;
    this.colorBefore ??= structuredClone(doc);
    shape.color=color.toLowerCase();
    this.publish(doc);
    this.dirty.set(true);
  }
  finishColorEdit(): void {
    const before=this.colorBefore;
    this.colorBefore=null;
    if (before) this.commit(before);
  }
  setSize(width: number,height: number): void {
    const shape=this.shape();
    if (!shape || shape.template || shape.source_id || !positive(width) || !positive(height)) return;
    const [cx,cy]=center(shape.coords);
    this.edit({coords:[cx-width/2,cy-height/2,cx+width/2,cy+height/2],
      radii_cm:shape.type==='rectangle' ? fitRadii(shape.radii_cm ?? [],width,height) : undefined});
  }
  chooseTemplate(kind: TemplateKind): void {
    this.chooseTool('template');
    this.template.set(kind);
  }
  resize(width: number,height: number): void {
    this.finishColorEdit();
    const doc=this.document();
    if (!doc || !positive(width) || !positive(height)) throw new Error('Некорректный размер холста');
    const before=structuredClone(doc);
    doc.width_cm=width; doc.height_cm=height;
    this.publish(doc); this.commit(before);
  }
  selectMarquee(from: Point,to: Point): void {
    const doc=this.document();
    if (!doc) return;
    this.selected.set(null);
    this.clearGuideSelection();
    this.marqueeSelection.set(marqueeLayerIds(from,to,doc.objects,this.invalid()));
  }
  clearMarqueeSelection(): void {
    this.marqueeSelection.set(new Set());
  }
  isObjectSelected(index: number): boolean {
    const id=this.document()?.objects[index]?.layer_id;
    return this.selected()===index || (id!==undefined && this.marqueeSelection().has(id));
  }
  private deleteMarqueeSelection(): void {
    this.finishColorEdit(); this.endGesture();
    const doc=this.document(), group=this.marqueeSelection();
    if (!doc) return;
    const ids=new Set<number>(), shapeIds=new Set<string>();
    for (const s of doc.objects) {
      if (!group.has(s.layer_id ?? -1) || !this.canEdit(s)) continue;
      ids.add(s.layer_id!);
      if (s.shape_id) shapeIds.add(s.shape_id);
    }
    if (!ids.size) return;
    let changed=true;
    while (changed) {
      changed=false;
      for (const s of doc.objects) {
        if (s.source_id && shapeIds.has(s.source_id) && s.shape_id && !shapeIds.has(s.shape_id)) {
          shapeIds.add(s.shape_id); changed=true;
        }
      }
    }
    const before=structuredClone(doc);
    this.clearMarqueeSelection();
    this.publish({...doc,objects:doc.objects.filter(s=>!ids.has(s.layer_id ?? -1) && !shapeIds.has(s.shape_id ?? ''))});
    this.commit(before);
  }
  deleteSelected(): void {
    if (this.marqueeSelection().size) {this.deleteMarqueeSelection(); return;}
    const guide=this.selectedGuide();
    if (guide!==null) {this.setGuide(guide,null); return;}
    this.finishColorEdit();
    const doc=this.document(), index=this.selected();
    if (!doc || index===null) return;
    const before=structuredClone(doc);
    const removed=new Set<string>();
    const first=doc.objects[index];
    if (!this.canEdit(first)) return;
    if (first.shape_id) removed.add(first.shape_id);
    let changed=true;
    while (changed) {
      changed=false;
      for (const s of doc.objects) {
        if (s.source_id && removed.has(s.source_id) && s.shape_id && !removed.has(s.shape_id)) {
          removed.add(s.shape_id); changed=true;
        }
      }
    }
    doc.objects=doc.objects.filter((s,i)=>i!==index && !removed.has(s.shape_id ?? ''));
    this.selected.set(null);
    this.publish(doc); this.commit(before);
  }
  private canEdit(shape: Shape): boolean {
    return geometryEditable(shape,this.document()?.objects ?? []);
  }
  selectLayer(index: number): void {
    const shape=this.document()?.objects[index];
    if (!shape || shape.layer_hidden) return;
    this.chooseTool('cursor');
    this.selected.set(index);
  }
  renameLayer(id: number, name: string): void {
    this.finishColorEdit();
    const doc=this.document(), shape=doc?.objects.find(s=>s.layer_id===id);
    const trimmed=name.trim();
    if (!doc || !shape || (trimmed && !validLayerName(trimmed)) || (shape.layer_name ?? '')===trimmed) return;
    const before=structuredClone(doc);
    if (trimmed) shape.layer_name=trimmed;
    else delete shape.layer_name;
    this.publish(doc); this.commit(before);
  }
  moveLayer(sourceId: number,targetId: number,after: boolean): void {
    this.finishColorEdit();
    this.endGesture();
    const doc=this.document();
    if (!doc) return;
    const objects=reorderLayers(doc.objects,sourceId,targetId,after);
    if (objects===doc.objects) return;
    const before=structuredClone(doc), selectedId=this.shape()?.layer_id;
    this.linkTarget=null;
    if (this.tool()==='link') this.tool.set('cursor');
    const selected=objects.findIndex(s=>s.layer_id===selectedId);
    this.selected.set(selected<0 ? null : selected);
    this.publish({...doc,objects}); this.commit(before);
  }
  clearGuideSelection(): void {
    this.selectedGuide.set(null);
    this.guideLayerSelected.set(false);
  }
  selectGuide(index: number | null): void {
    const doc=this.document();
    if (!doc || (index!==null && (this.guideLayer().hidden || !doc.guides?.[index]))) return;
    this.chooseTool('cursor');
    this.guideLayerSelected.set(true);
    this.selectedGuide.set(index);
  }
  toggleGuideLayer(flag: keyof GuideLayer): void {
    this.finishColorEdit(); this.endGesture();
    const doc=this.document();
    if (!doc) return;
    const before=structuredClone(doc), layer={...this.guideLayer()};
    layer[flag]=!layer[flag];
    const next={...doc,guide_layer:layer};
    if (layer.hidden) this.selectedGuide.set(null);
    this.publish(next); this.commit(before);
  }
  setGuide(index: number | null, guide: Guide | null): void {
    this.finishColorEdit();
    this.endGesture();
    const doc=this.document();
    if (!doc || !this.guidesEditable() || (guide && (!Number.isFinite(guide.position_cm) || Math.abs(guide.position_cm)>1000000))) return;
    const guides=[...(doc.guides ?? [])];
    if (index!==null && (index<0 || index>=guides.length)) return;
    if (index===null) {if (!guide) return; guides.push(guide);}
    else if (guide) {
      if (guides[index].axis===guide.axis && guides[index].position_cm===guide.position_cm) return;
      guides[index]=guide;
    } else guides.splice(index,1);
    const before=structuredClone(doc), next={...doc};
    if (guides.length) next.guides=guides;
    else delete next.guides;
    if (!next.guide_layer) next.guide_layer={hidden:false,locked:false};
    this.publish(next); this.commit(before);
    this.selectGuide(guide ? (index ?? guides.length-1) : null);
  }
  toggleLayer(index: number, flag: 'layer_hidden' | 'layer_locked'): void {
    this.finishColorEdit();
    const doc=this.document(), shape=doc?.objects[index];
    if (!doc || !shape) return;
    const before=structuredClone(doc);
    shape[flag]=!shape[flag];
    if (shape.layer_hidden || shape.layer_locked) {
      const group=new Set(this.marqueeSelection());
      group.delete(shape.layer_id ?? -1); this.marqueeSelection.set(group);
    }
    if (this.selected()===index && (shape.layer_hidden || shape.layer_locked)) this.selected.set(null);
    this.publish(doc); this.commit(before);
  }
  private completeLink(p: Point,tolerance: number): void {
    const doc=this.document(), target=this.linkTarget;
    if (!doc || target===null) return;
    const sourceIndex=this.hit(p,tolerance,true,target);
    if (sourceIndex<0) return;
    const a=doc.objects[target], b=doc.objects[sourceIndex];
    const ac=center(a.coords), bc=center(b.coords);
    const [al,at,ar,ab]=bounds(a.coords), [bl,bt,br,bb]=bounds(b.coords);
    const d=((ar-al)-(br-bl))/2, dy=((ab-at)-(bb-bt))/2;
    let parent: Shape | undefined=b;
    while (parent) {
      if (parent===a) {this.message.set('Циклическая связь недопустима'); return;}
      parent=doc.objects.find(s=>s.shape_id && s.shape_id===parent?.source_id);
    }
    try {
      if (a.type!==b.type || Math.hypot(ac[0]-bc[0],ac[1]-bc[1])>1e-6 ||
          Math.abs(d)<1e-9 || Math.abs(d-dy)>1e-6 || Math.abs(a.angle-b.angle)>1e-6) throw new Error('Фигуры не образуют одинаковый отступ');
      const expected=offsetShape(b,Math.abs(d)*10,d>0,a.thickness);
      if (a.type==='rectangle' && (a.radii_cm ?? [0,0,0,0]).some((r,i)=>Math.abs(r-(expected.radii_cm?.[i] ?? 0))>1e-6)) {
        throw new Error('Радиусы углов не совпадают');
      }
      const before=structuredClone(doc);
      a.source_id=this.identify(b); this.identify(a);
      a.offset_mm=Math.abs(d)*10; a.offset_outward=d>0; a.direction='center';
      this.tool.set('cursor'); this.selected.set(target); this.linkTarget=null;
      this.publish(doc); this.commit(before); this.message.set('');
    } catch (error) {
      console.warn('Не удалось связать контур',error);
      this.message.set(error instanceof Error ? error.message : 'Ошибка связи');
    }
  }
}
