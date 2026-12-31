import type {EditorReactivity} from './reactivity';
import {DEFAULT_STROKE_THICKNESS, DEFAULT_CONTOUR_THICKNESS} from '../core/units';
import {Bounds, CadDocument, Guide, GuideLayer, GuideStyle, GUIDE_STYLES, guideAppearance, DEFAULT_SHAPE_COLOR, Shape, ShapeType, TemplateKind, newDocument, newShape, templateShape, positive, displayMillimetres, isContour, HoleKind, HoleRowSpec} from '../core/document';
import {Point, bounds, center, corners, rectangleAsPolygon, removeShapeVertices, dependentContourIds, selectedVertexRadii, lineEnds, rotate, fitRadii, boundaryDistance, outlinePickDistance, hitOutlineIndex, offsetShape, updateContours} from '../core/geometry';
import {CadProject, decodeProject, MAX_PROJECT_PAGES} from '../core/project-codec';
import {marqueeLayerIds, toggleLayerSelection} from '../core/marquee';
import {insertPolygonVertex, polygonBounds, polygonCentroid, validPolygon, snapPolygonVertex, nearestVertexIndex, vertexSelectionAfterClick, MAX_VERTICES} from '../core/polygon';
import {fitPolygonRadii, insertRoundedPolygonVertex} from '../core/polygon-fillet';
import {validPolyline, polylineCenter, sameVertex, snapLineEndpoint, movePolylineVertex, closedPolylineVertices} from '../core/polyline';
import {snapPointToGuides, snapTranslationToGuides, duplicateGuideAt, moveGuideAt, snapDrawingPoint, ellipseDragBounds} from '../core/guides';
import {normalizeLayers, geometryEditable, validLayerName, reorderLayers} from '../core/layers';
import {hitGuideDimension} from '../core/dimensions';
import {KnifeTrim,knifeTrim,knifeFragments} from '../core/knife';
import {hitGuide,followFittedGuides} from '../core/guides';
import {symmetryShape} from '../core/symmetry';
import {DEFAULT_HOLE_ROW} from '../core/holes';
import {measureHolePath,uniformHolePlacements} from '../core/hole-layout';
import {HoleFitMode,holeStepFit,holeFitEdge,fitHoleContour,canFitHoleContour,HoleAdjustment} from '../core/hole-fit';
import {createContourHoleRow} from '../core/holes';

export type Tool = 'cursor' | 'pan' | Exclude<ShapeType,'polygon'|'polyline'|'hole-row'> | 'fillet' | 'contour' | 'template' | 'link' | 'dimension' | 'knife' | 'holes' | 'symmetry';
export type ShapeContextTarget={layerId:number;action:'convert'|'deleteVertices'|'detachContour';sourceId?:string;vertices:readonly number[];enabled:boolean;radiiMm:{order:number;radius:number}[]};
type HoleSession={
  id:string;beforeProject:string;dirtyBefore:boolean;savedSnapshot?:string;
  geometryBefore:Map<number,Shape>;guidesBefore:Map<number,Guide>;snapshots:WeakSet<CadDocument>;
};
type Gesture = {kind: 'draw' | 'move' | 'resize' | 'vertex'; start: Point; original: Shape; before: CadDocument; handle?: number; circleSnapSide?:number; moved?:boolean};

/** Owns document mutations and history. No Angular or DOM dependency. */
export function createEditorStore({signal, computed}: EditorReactivity) {
  return new class EditorStore {
  private readonly documentState=signal<CadDocument | null>(null);
  readonly document=this.documentState.asReadonly();
  private readonly activePageState=signal(0);
  readonly activePage=this.activePageState.asReadonly();
  private readonly pageCountState=signal(0);
  readonly pageCount=this.pageCountState.asReadonly();
  readonly pageIndices=computed(()=>Array.from({length:this.pageCount()},(_,i)=>i));
  readonly canAddPage=computed(()=>this.pageCount()>0&&this.pageCount()<MAX_PROJECT_PAGES);
  private pageSessions:{document:CadDocument;history:CadDocument[]}[]=[];
  readonly tool=signal<Tool>('cursor');
  readonly selected=signal<number | null>(null);
  private readonly symmetryLayer=signal<number|null>(null);
  readonly symmetrySource=computed(()=>{
    if(this.tool()!=='symmetry'||this.symmetryLayer()===null)return null;
    const shape=this.document()?.objects.find(s=>s.layer_id===this.symmetryLayer());
    return shape&&!shape.layer_hidden&&!shape.layer_locked&&!this.invalid().has(shape.shape_id??'')?shape:null;
  });
  private readonly holesLayer=signal<number|null>(null);
  /** The current panel owns its draft row and all contour adjustments until finishing. */
  private holeSession:HoleSession|null=null;
  readonly holeKind=signal<HoleKind>(DEFAULT_HOLE_ROW.kind);
  readonly holeSpacing=signal(String(DEFAULT_HOLE_ROW.spacing_mm));
  readonly holeFitMode=signal<HoleFitMode|null>(null);
  readonly holeFollowGuides=signal(false);
  /** A temporary choice for the future hole-placement settings, never a drawing mutation. */
  readonly holesContour=computed(()=>{
    if(this.tool()!=='holes'||this.holesLayer()===null)return null;
    const candidate=this.document()?.objects.find(s=>s.layer_id===this.holesLayer());
    return candidate&&this.holesEligible(candidate)?candidate:null;
  });
  readonly holePath=computed(()=>{const shape=this.holesContour();return shape?measureHolePath(shape):null;});
  readonly holeFit=computed(()=>{const path=this.holePath();return path?holeStepFit(path,Number(this.holeSpacing())):null;});
  readonly holeCount=computed(()=>String(this.holeFit()?.count??''));
  readonly holeParameters=computed<null|HoleRowSpec>(()=>{
    const fit=this.holeFit();
    return fit?.count?{kind:this.holeKind(),spacing_mm:fit.spacing_mm,count:fit.count}:null;
  });
  readonly holeFitEditable=computed(()=>{
    const doc=this.document(),shape=this.holesContour();
    return !!doc&&!!shape&&canFitHoleContour(doc,shape.layer_id!)&&(!this.holeSession||!doc.objects.some(s=>s.shape_id===this.holeSession!.id&&s.layer_locked));
  });
  readonly holeFitHasEdges=computed(()=>this.holePath()?.segments.some(s=>s.segment.kind==='line')??false);
  private readonly vertexSelection=signal<ReadonlySet<number>>(new Set());
  readonly selectedVertices=this.vertexSelection.asReadonly();
  readonly marqueeSelection=signal<ReadonlySet<number>>(new Set());
  readonly linePreview=signal<{from:Point;to:Point}|null>(null);
  readonly lineSnapMarker=signal<Point|null>(null);
  readonly lineAlignment=signal<Guide[]>([]);
  readonly vertexAlignment=signal<Guide[]>([]);
  private lineChain: {layerId:number|null;last:Point}|null=null;
  private linePressed=false;
  readonly selectedGuide=signal<number | null>(null);
  readonly selectedDimension=signal<string|null>(null);
  readonly dimensionFirst=signal<number|null>(null);
  readonly guideLayerSelected=signal(false);
  readonly guideLayer=computed<GuideLayer>(()=>this.document()?.guide_layer ?? {hidden:false,locked:false});
  readonly guideAppearance=computed(()=>guideAppearance(this.guideLayer()));
  readonly guidesEditable=computed(()=>!this.guideLayer().hidden && !this.guideLayer().locked);
  readonly canDeleteSelection=computed(()=>this.selectedDimension()!==null ? !this.guideLayer().hidden : this.selectedGuide()!==null ? this.guidesEditable() :
    !!this.shape() || this.marqueeSelection().size>0);
  readonly shape=computed(()=>this.document()?.objects[this.selected() ?? -1] ?? null);
  readonly canLink = computed(() => {
    const shape = this.shape();
    return !!shape && geometryEditable(shape,this.document()?.objects ?? []) &&
      shape.type !== 'line' && shape.type !== 'polyline' && shape.type !== 'polygon' && shape.type!=='hole-row' && !shape.source_id && !shape.template && shape.direction === 'center';
  });
  readonly invalid=signal<Set<string>>(new Set());
  readonly message=signal('');
  readonly template=signal<TemplateKind>('card');
  readonly filename=signal('Без имени.lcad');
  readonly theme=signal<'dark' | 'light'>('dark');
  readonly gridVisible=signal(true);
  readonly canUndo=signal(false);
  readonly dirty=signal(false);
  style: Pick<Shape,'color'|'thickness'|'direction'|'angle'>={color:DEFAULT_SHAPE_COLOR,thickness:DEFAULT_STROKE_THICKNESS,direction:'inside',angle:0};
  contourThickness=DEFAULT_CONTOUR_THICKNESS;
  radius=1; // 10 mm in the centimetre model.
  offset=3;
  outward=false;
  private history: CadDocument[]=[];
  private colorBefore: CadDocument | null=null;
  private thicknessBefore: CadDocument | null=null;
  private guideEditBefore: CadDocument | null=null;
  private gesture: Gesture | null=null;
  private groupGesture: {start:Point; before:CadDocument; roots:Set<number>} | null=null;
  private linkTarget: number | null=null;

  create(width: number, height: number): void {
    if (!positive(width) || !positive(height)) throw new Error('Некорректный размер холста');
    this.replace({pages:[newDocument(width,height)],activePage:0},'Без имени.lcad');
  }
  open(text: string, name: string): void {
    this.replace(decodeProject(text),name);
  }
  /** The active sheet's current document plus all inactive sheets (history is session-only). */
  project():CadProject|null {
    const active=this.document(),index=this.activePage();
    if(!active||!this.pageSessions.length)return null;
    return {pages:this.pageSessions.map((session,i)=>i===index?active:session.document),activePage:index};
  }
  /** A successful save records the exact snapshot, even if an open hole session later changes. */
  markSaved(snapshot:string):void {
    if(this.holeSession)this.holeSession.savedSnapshot=snapshot;
    this.dirty.set(JSON.stringify(this.project())!==snapshot);
  }
  private rememberPage():void {
    const doc=this.document(),index=this.activePage();
    if(doc&&this.pageSessions[index])this.pageSessions[index]={document:doc,history:this.history};
  }
  private activatePage(index:number):void {
    this.holeSession=null;
    this.holesLayer.set(null);this.holeFitMode.set(null);this.holeFollowGuides.set(false);
    this.symmetryLayer.set(null);
    const session=this.pageSessions[index];
    this.activePageState.set(index);
    this.history=session.history;
    this.documentState.set(session.document);
    this.invalid.set(updateContours(session.document));
    this.setSelected(null);
    this.tool.set('cursor');
    this.canUndo.set(this.history.length>0);
    this.message.set('');
  }
  switchPage(index:number):boolean {
    if(!Number.isInteger(index)||index<0||index>=this.pageSessions.length||index===this.activePage())return false;
    this.cancelCurrentAction();this.rememberPage();
    this.activatePage(index);
    return true;
  }
  addPage():boolean {
    const doc=this.document();
    if(!doc||!this.canAddPage())return false;
    this.cancelCurrentAction();this.rememberPage();
    // Inherit only the sheet's dimensions, not any drawing, guide, or history.
    this.pageSessions.push({document:newDocument(doc.width_cm,doc.height_cm),history:[]});
    this.pageCountState.set(this.pageSessions.length);
    this.activatePage(this.pageSessions.length-1);
    this.dirty.set(true);
    return true;
  }
  canDeletePage(index:number):boolean {
    return this.pageSessions.length>1&&Number.isInteger(index)&&index>=0&&index<this.pageSessions.length;
  }
  pageHasContent(index:number):boolean {
    const doc=index===this.activePage()?this.document():this.pageSessions[index]?.document;
    return !!doc&&(doc.objects.length>0||(doc.guides?.length??0)>0);
  }
  /** Removing a sheet never changes the history of surviving sheets. */
  deletePage(index:number,confirmed=false):boolean {
    if(!this.canDeletePage(index)||(!confirmed&&this.pageHasContent(index)))return false;
    const active=this.activePage();
    this.cancelCurrentAction();this.rememberPage();
    this.pageSessions.splice(index,1);
    this.pageCountState.set(this.pageSessions.length);
    if(index===active)this.activatePage(Math.min(index,this.pageSessions.length-1));
    else if(index<active)this.activePageState.set(active-1);
    this.dirty.set(true);
    return true;
  }
  private replace(project:CadProject, name: string): void {
    this.colorBefore=null;
    this.thicknessBefore=null;
    this.guideEditBefore=null;
    this.finishLine();
    this.clearGuideSelection();
    this.clearMarqueeSelection();
    this.groupGesture=null;
    this.pageSessions=project.pages.map(document=>{
      document.objects=normalizeLayers(document.objects);
      return {document,history:[]};
    });
    this.pageCountState.set(this.pageSessions.length);
    this.gesture=null;
    this.linkTarget=null;
    this.activatePage(project.activePage);
    this.filename.set(name);
    this.dirty.set(false);
  }
  private publish(doc: CadDocument): void {
    doc.objects=normalizeLayers(doc.objects);
    const selected=doc.objects[this.selected()??-1];
    if(!selected||!geometryEditable(selected,doc.objects))this.clearVertexSelection();
    this.invalid.set(updateContours(doc));
    if(this.holesLayer()!==null&&!doc.objects.some(s=>s.layer_id===this.holesLayer()&&this.holesEligible(s)))this.holesLayer.set(null);
    this.documentState.set({...doc,objects:doc.objects.map(s=>({...s,coords:[...s.coords],radii_cm:s.radii_cm ? [...s.radii_cm] : undefined,vertices_cm:s.vertices_cm?.map(v=>[...v] as Point)}))});
  }
  private commit(before: CadDocument): void {
    if (JSON.stringify(before)===JSON.stringify(this.document())) return;
    this.holeSession?.snapshots.add(before);
    this.history.push(before);
    if (this.history.length>300) this.history.shift();
    this.canUndo.set(true);
    this.dirty.set(true);
    // Hiding or locking the target may close its panel; preserve the last applied row.
    if(this.holeSession&&this.holesLayer()===null)this.finalizeHoleSession();
  }
  undo(): void {
    if(this.holeSession&&this.holesLayer()!==null){this.cancelHoles();return;}
    this.finalizeHoleSession();
    this.symmetryLayer.set(null);
    this.clearVertexSelection();
    this.finishLine();
    this.clearGuideSelection();
    this.clearMarqueeSelection();
    if (this.groupGesture) {
      this.publish(this.groupGesture.before);
      this.groupGesture=null;
      this.setSelected(null);
      return;
    }
    this.finishColorEdit();
    if (this.gesture) {
      this.publish(this.gesture.before);
      this.gesture=null;
      this.setSelected(null);
      return;
    }
    const before=this.history.pop();
    if (!before) return;
    this.publish(before);
    this.setSelected(null);
    this.tool.set('cursor');
    this.canUndo.set(this.history.length>0);
    this.dirty.set(true);
  }
  /** Cancel a live gesture, not a finished history entry; keep the chosen drawing tool. */
  cancelCurrentAction():void {
    this.symmetryLayer.set(null);
    this.finalizeHoleSession();
    const before=this.gesture?.before??this.groupGesture?.before;
    this.gesture=null;this.groupGesture=null;
    this.finishLine();
    this.clearGuideSelection();this.clearMarqueeSelection();this.finishColorEdit();
    if(before)this.publish(before);
    this.setSelected(null);
    this.linkTarget=null;this.message.set('');
    // Linking is a one-off command with a selected target, not a drawing tool.
    if(this.tool()==='link')this.tool.set('cursor');
  }
  /** User Escape ends the gesture and selects the cursor; internal cancellation stays tool-neutral. */
  escapeToCursor():void {
    if(this.tool()==='holes'&&this.holesLayer()!==null){this.cancelHoles();return;}
    this.cancelCurrentAction();this.chooseTool('cursor');
  }
  chooseTool(tool: Tool): void {
    this.symmetryLayer.set(null);
    this.finalizeHoleSession();
    this.finishLine();
    this.clearGuideSelection();
    this.clearMarqueeSelection();
    this.finishColorEdit();
    this.endGesture();
    this.tool.set(tool);
    this.setSelected(null);
    this.message.set('');
    this.linkTarget=null;
  }
  beginLink(): void {
    this.finishColorEdit();
    const index=this.selected();
    if (index===null || !this.canLink()) return;
    this.linkTarget=index;
    this.clearVertexSelection();
    this.tool.set('link');
    this.message.set('Выберите базовую фигуру');
  }
  private hit(p: Point, tolerance: number, closed=false, exclude=-1): number {
    const doc=this.document();
    if (!doc) return -1;
    return hitOutlineIndex(doc.objects,p,tolerance,this.invalid(),closed,exclude);
  }
  /** For hover and click alike: nearest eligible closed outline, with the cursor's painted-stroke hit zone. */
  contourTarget(p:Point,tolerance:number):number {
    const doc=this.document();
    if(!doc||this.tool()!=='contour')return -1;
    return hitOutlineIndex(doc.objects,p,tolerance,this.invalid(),true,-1,false);
  }
  /** The source and then a visible reference guide are selected in separate stages. */
  symmetryTarget(p:Point,tolerance:number):number {
    if(this.tool()!=='symmetry'||this.symmetrySource())return -1;
    return this.hit(p,tolerance);
  }
  symmetryGuideTarget(p:Point,tolerance:number):number|null {
    if(this.tool()!=='symmetry'||!this.symmetrySource()||this.guideLayer().hidden)return null;
    return hitGuide(this.document()?.guides??[],p,tolerance);
  }
  pickSymmetry(p:Point,tolerance:number):void {
    const doc=this.document();
    if(!doc||this.tool()!=='symmetry')return;
    const source=this.symmetrySource();
    if(!source){
      const index=this.symmetryTarget(p,tolerance);
      if(index>=0){this.symmetryLayer.set(doc.objects[index].layer_id!);this.message.set('');}
      return;
    }
    const guideIndex=this.symmetryGuideTarget(p,tolerance);
    if(guideIndex===null)return;
    const result=symmetryShape(source,doc.guides![guideIndex]);
    if(result.kind==='unchanged'){this.message.set('Фигура уже лежит на оси симметрии');return;}
    if(result.kind==='invalid'){this.message.set('Невозможно построить симметричный контур');return;}
    if(result.kind==='merge'&&!this.canEdit(source)){this.message.set('Слой заблокирован');return;}
    this.finishColorEdit();
    const before=structuredClone(doc);
    if(result.kind==='copy')result.shape.shape_id=crypto.randomUUID();
    const objects=result.kind==='merge'?doc.objects.map(s=>s.layer_id===source.layer_id?result.shape:s):[...doc.objects,result.shape];
    this.symmetryLayer.set(null);this.message.set('');
    this.publish({...doc,objects});this.commit(before);this.chooseTool('cursor');
  }
  private holesEligible(shape:Shape):boolean {
    return isContour(shape)&&!shape.layer_hidden&&!shape.layer_locked&&!this.invalid().has(shape.shape_id??'');
  }
  /** The same 8-screen-pixel stroke hit zone used by the contour tool, but only real contours. */
  holesTarget(p:Point,tolerance:number):number {
    const doc=this.document();
    if(!doc||this.tool()!=='holes'||this.holesContour())return -1;
    let index=-1,distance=tolerance;
    doc.objects.forEach((shape,i)=>{
      if(!this.holesEligible(shape))return;
      const d=outlinePickDistance(shape,p);
      if(d<=distance){index=i;distance=d;}
    });
    return index;
  }
  pickHolesContour(p:Point,tolerance:number):void {
    if(this.holeFitMode()){this.applyHoleFitAt(p,tolerance);return;}
    const index=this.holesTarget(p,tolerance);
    if(index>=0){this.finalizeHoleSession();this.holesLayer.set(this.document()!.objects[index].layer_id!);}
  }
  setHoleSpacing(value:string):void {this.holeSpacing.set(value);this.holeFitMode.set(null);this.message.set('');}
  /** Directional modes wait for a straight edge; global modes and circles are immediate. */
  chooseHoleFit(mode:HoleFitMode):void {
    const fit=this.holeFit(),shape=this.holesContour();
    if(!fit||!shape||!this.holeFitEditable())return;
    const option=mode==='add'||mode==='expand'?fit.add:fit.remove;
    if(!option)return;
    if(mode==='expand'||mode==='compress'||shape.type==='circle'){
      const doc=this.document()!,result=fitHoleContour(doc,shape.layer_id!,option.length_cm,mode);
      if(result)this.commitHoleFit(result);else this.message.set('Невозможно изменить контур на заданную длину');
      return;
    }
    this.holeFitMode.set(this.holeFitMode()===mode?null:mode);this.message.set('');
  }
  holeFitPreview(p:Point,tolerance:number):HoleAdjustment|null {
    const mode=this.holeFitMode(),fit=this.holeFit(),shape=this.holesContour(),doc=this.document();
    if(!mode||!fit||!shape||!doc||!this.holeFitEditable())return null;
    const option=mode==='add'?fit.add:fit.remove,edge=holeFitEdge(shape,p,tolerance);
    return option&&edge?fitHoleContour(doc,shape.layer_id!,option.length_cm,mode,edge):null;
  }
  private applyHoleFitAt(p:Point,tolerance:number):void {
    const result=this.holeFitPreview(p,tolerance);
    if(result)this.commitHoleFit(result);
    else if(this.holesContour()&&holeFitEdge(this.holesContour()!,p,tolerance))this.message.set('Здесь нельзя изменить длину без нарушения геометрии');
  }
  private commitHoleFit(result:HoleAdjustment):void {
    this.finishColorEdit();
    const doc=this.document();if(!doc)return;
    const session=this.beginHoleSession(),before=structuredClone(doc);
    const hadRow=doc.objects.some(s=>s.shape_id===session.id);
    // Capture the original geometry once per affected layer. Layer name,
    // visibility and lock changes made independently during the panel survive.
    for(const shape of before.objects){
      const next=result.objects.find(s=>s.layer_id===shape.layer_id);
      if(next&&JSON.stringify(next)!==JSON.stringify(shape)&&!session.geometryBefore.has(shape.layer_id!))
        session.geometryBefore.set(shape.layer_id!,shape);
    }
    let guides=doc.guides;
    if(this.holeFollowGuides()&&this.guidesEditable()&&guides?.length){
      const adjusted=followFittedGuides(guides,doc.objects,result.objects,result.contour.layer_id!);
      for(let i=0;i<guides.length;i++){
        if(JSON.stringify(adjusted[i])!==JSON.stringify(guides[i])&&!session.guidesBefore.has(i))
          session.guidesBefore.set(i,structuredClone(guides[i]));
      }
      guides=adjusted;
    }
    this.holeFitMode.set(null);
    this.publish({...doc,objects:result.objects,guides});this.commit(before);
    // If Apply was already used, replace that draft on the corrected contour,
    // keeping its stable layer. Do not generate marks just from fitting.
    if(hadRow&&this.holeParameters())this.applyHoleRow();
    this.message.set('');
  }
  private beginHoleSession():HoleSession {
    if(!this.holeSession)this.holeSession={id:crypto.randomUUID(),beforeProject:JSON.stringify(this.project()),
      dirtyBefore:this.dirty(),geometryBefore:new Map(),guidesBefore:new Map(),snapshots:new WeakSet()};
    return this.holeSession;
  }
  /** Undo only geometry owned by this panel, not unrelated layer changes. */
  private withoutHoleDraft(doc:CadDocument,session:HoleSession,rollback:boolean):CadDocument {
    const guides=rollback&&session.guidesBefore.size?doc.guides?.map((guide,i)=>{
      const old=session.guidesBefore.get(i);
      return old&&old.axis===guide.axis&&old.guide_id===guide.guide_id?{...old}:guide;
    }):doc.guides;
    return {...doc,guides,objects:doc.objects.filter(s=>s.shape_id!==session.id).map(s=>{
      const original=rollback?session.geometryBefore.get(s.layer_id!):undefined;
      if(!original||s.shape_id!==original.shape_id)return s;
      return {...s,coords:[...original.coords],vertices_cm:original.vertices_cm?.map(v=>[...v] as Point),
        radii_cm:original.radii_cm?.slice(),angle:original.angle,type:original.type,direction:original.direction,
        contour_origin:original.contour_origin?structuredClone(original.contour_origin):undefined,
        is_contour:original.is_contour,source_id:original.source_id,offset_mm:original.offset_mm,offset_outward:original.offset_outward};
    })};
  }
  /** Remove the draft row and, on cancellation, provisional corrections from
   * snapshots created during this panel only. Retain earlier undo history. */
  private stripHoleHistory(session:HoleSession,without:CadDocument,rollback=false):void {
    const snapshots=this.history.map(d=>this.withoutHoleDraft(d,session,rollback&&session.snapshots.has(d)));
    this.history=snapshots.filter((d,i)=>JSON.stringify(d)!==JSON.stringify(snapshots[i+1]??without));
    this.canUndo.set(this.history.length>0);
  }
  /** Commit the last applied geometry once, on closing the panel or leaving its tool. */
  private finalizeHoleSession():void {
    const session=this.holeSession,doc=this.document();
    this.holeSession=null;this.holesLayer.set(null);this.holeFitMode.set(null);this.holeFollowGuides.set(false);
    if(!session||!doc)return;
    const without=this.withoutHoleDraft(doc,session,false);
    this.stripHoleHistory(session,without);
    if(without.objects.length!==doc.objects.length){
      const dirty=this.dirty();
      this.commit(structuredClone(without));
      this.dirty.set(dirty); // A saved, unchanged row stays saved after finishing.
    }
  }
  /** The header cross leaves the last applied row and returns to the cursor. */
  finishHoles():void {this.chooseTool('cursor');}
  /** Roll back this entire panel: row, contour/base corrections and interim history. */
  cancelHoles():void {
    const session=this.holeSession,doc=this.document();
    this.holeSession=null;this.holesLayer.set(null);this.holeFitMode.set(null);this.holeFollowGuides.set(false);
    if(session&&doc){
      const without=this.withoutHoleDraft(doc,session,true);
      this.stripHoleHistory(session,without,true);
      this.publish(without);
      const current=JSON.stringify(this.project());
      this.dirty.set(session.savedSnapshot!==undefined?current!==session.savedSnapshot:
        session.dirtyBefore||current!==session.beforeProject);
    }
    this.chooseTool('cursor');
  }
  /** First apply creates a provisional layer; repeated applies update its geometry in place. */
  applyHoleRow():boolean {
    const doc=this.document(),spec=this.holeParameters(),path=this.holePath();
    if(!doc||!this.holesContour()||!spec||!path)return false;
    const placements=uniformHolePlacements(path,spec.count);
    const row=createContourHoleRow(spec.kind,spec.spacing_mm,placements);
    this.finishColorEdit();
    const index=this.holeSession?doc.objects.findIndex(s=>s.shape_id===this.holeSession!.id):-1;
    if(index>=0){
      const old=doc.objects[index];
      if(old.layer_locked){this.message.set('Слой отверстий заблокирован');return false;}
      // Preserve the exact layer identity, order, name and visibility; replace only its geometry.
      doc.objects[index]={...old,...row,shape_id:old.shape_id};
    }else{
      const session=this.beginHoleSession();
      doc.objects.push({...row,shape_id:session.id});
    }
    this.publish(doc);
    this.canUndo.set(true);this.dirty.set(true);
    this.message.set('');
    return true;
  }
  /** Click and preview use identical eligibility and guide-cell trimming. */
  knifeTarget(p:Point,tolerance:number):{index:number;trim:KnifeTrim}|null {
    const target=this.resolveKnifeTarget(p,tolerance);
    return target&&'trim' in target?target:null;
  }
  /** Includes linked targets for a non-destructive red hover warning. */
  resolveKnifeTarget(p:Point,tolerance:number):{index:number;trim:KnifeTrim}|{index:number;blocked:'linked'}|null {
    const doc=this.document();
    if(!doc||this.tool()!=='knife')return null;
    const guides=this.visibleGuides(),candidates:{index:number;distance:number;nominal:number}[]=[];
    for(let i=0;i<doc.objects.length;i++){
      const s=doc.objects[i];
      if(s.type==='hole-row'||s.layer_hidden||this.invalid().has(s.shape_id??'')||(!s.source_id&&!this.canEdit(s)))continue;
      const d=outlinePickDistance(s,p);
      if(d<=tolerance)candidates.push({index:i,distance:d,nominal:boundaryDistance(s,p)});
      // Never pick a closed figure from its interior: only the stroke hit zone counts.
    }
    // Resolve the nearest physical outline before rejecting a linked contour,
    // otherwise a click on a thin nearby offset could accidentally cut its base.
    candidates.sort((a,b)=>a.distance===b.distance?(a.nominal===b.nominal?b.index-a.index:a.nominal-b.nominal):a.distance-b.distance);
    for(const {index} of candidates){
      const shape=doc.objects[index];
      if(shape.source_id)return {index,blocked:'linked'};
      const trim=knifeTrim(shape,guides,p);
      if(!trim)continue;
      // Fixed-size reference templates may be deleted but never partially edited.
      if(shape.template&&!trim.whole)continue;
      // Do not turn a temporarily invalid dependent offset into stale visible geometry.
      if(!trim.whole&&Array.from(dependentContourIds(doc.objects,shape.shape_id)).some(id=>this.invalid().has(id)))continue;
      if(!trim.whole&&!knifeFragments(shape,trim).length)continue;
      return {index,trim};
    }
    return null;
  }
  private applyKnife(p:Point,tolerance:number):void {
    const doc=this.document(),target=this.resolveKnifeTarget(p,tolerance);
    if(!doc||!target)return;
    if('blocked' in target){this.message.set('Сначала отвяжите контур от фигуры');return;}
    const {index,trim}=target,shape=doc.objects[index],before=structuredClone(doc);
    let objects:Shape[],detached=false;
    if(trim.whole){
      const descendants=dependentContourIds(doc.objects,shape.shape_id);
      objects=doc.objects.filter((s,i)=>i!==index&&!descendants.has(s.shape_id??''));
    }else{
      const fragments=knifeFragments(shape,trim);
      if(!fragments.length)return;
      // Open paths cannot serve as closed offset parents. Preserve existing
      // valid direct offsets as independent figures.
      objects=doc.objects.flatMap((s,i)=>{
        if(i===index)return fragments;
        if(shape.shape_id&&s.source_id===shape.shape_id){
          detached=true;
          const next={...s,is_contour:true,contour_origin:{shape_id:s.source_id!,offset_mm:s.offset_mm!,outward:s.offset_outward!}};delete next.source_id;delete next.offset_mm;delete next.offset_outward;return [next];
        }
        return [s];
      });
    }
    this.setSelected(null);this.message.set(detached?'Связь контура снята при обрезке':'');
    this.publish({...doc,objects});this.commit(before);
  }
  private setSelected(index:number|null):void {
    if(index===null||this.selected()!==index)this.clearVertexSelection();
    this.selected.set(index);
  }
  clearVertexSelection():void {
    if(this.vertexSelection().size)this.vertexSelection.set(new Set());
  }
  /** First click outside the selected outline clears only its vertex selection. */
  shouldClearVertexSelection(p:Point,tolerance:number):boolean {
    const shape=this.shape();
    return this.tool()==='cursor'&&!!shape&&this.vertexSelection().size>0&&
      !this.hasSelectedVertex(p,tolerance)&&outlinePickDistance(shape,p)>tolerance;
  }
  private identify(shape: Shape): string {
    return shape.shape_id ??= crypto.randomUUID();
  }
  private visibleGuides(): Guide[] {
    return this.guideLayer().hidden ? [] : this.document()?.guides ?? [];
  }
  private snapPoint(p:Point,tolerance:number): Point {
    return snapPointToGuides(p,this.visibleGuides(),tolerance).point;
  }
  private shapeVertices(shape: Shape): Point[] {
    if(shape.type==='polygon'||shape.type==='polyline') return shape.vertices_cm ?? [];
    if(shape.type==='rectangle') return corners(shape);
    return shape.type==='line' ? lineEnds(shape) : [];
  }
  /** Ordinary clicks use the same selectable geometry as the cursor tool itself. */
  hasSelectableShape(p:Point,tolerance:number):boolean {
    return this.hasSelectedVertex(p,tolerance)||this.hasSelectedOutline(p,tolerance)||this.hit(p,tolerance)>=0;
  }
  /** Handles of the selected object take precedence over coincident guides. */
  hasSelectedVertex(p:Point,tolerance:number): boolean {
    const s=this.shape();
    return !!s&&!s.template&&!s.source_id&&this.canEdit(s)&&
      this.shapeVertices(s).some(v=>Math.hypot(v[0]-p[0],v[1]-p[1])<=tolerance);
  }
  /** A selected editable blue outline remains available for vertex insertion over guides. */
  hasSelectedOutline(p:Point,tolerance:number):boolean {
    const s=this.shape();
    return !!s&&!s.template&&!s.source_id&&this.canEdit(s)&&
      (s.type==='rectangle'||s.type==='polygon')&&boundaryDistance(s,p)<=tolerance;
  }
  private linePoint(p:Point,tolerance:number,clamp:boolean,guideTolerance=tolerance): Point {
    const doc=this.document();
    if(!doc)return p;
    const candidate:Point=clamp ? [Math.max(0,Math.min(doc.width_cm,p[0])),Math.max(0,Math.min(doc.height_cm,p[1]))] : p;
    const guides=this.visibleGuides().filter(g=>g.position_cm>=0&&g.position_cm<=(g.axis==='x'?doc.width_cm:doc.height_cm));
    const s=snapPointToGuides(candidate,guides,guideTolerance);
    const chain=this.lineChain,vertices=doc.objects.filter(s=>!s.layer_hidden&&!this.invalid().has(s.shape_id??''))
      .flatMap(s=>this.shapeVertices(s)).filter(v=>this.inside(v));
    if(chain)vertices.push(chain.last);
    const result=snapLineEndpoint(s,chain?.last??null,vertices,tolerance);
    this.lineAlignment.set(result.alignment);
    this.lineSnapMarker.set(s.snappedX||s.snappedY||result.vertex||result.alignment.length?result.point:null);
    return result.point;
  }
  hoverLine(p:Point,tolerance:number,guideTolerance=tolerance): void {
    if(this.tool()!=='line')return;
    const point=this.linePoint(p,tolerance,this.lineChain!==null,guideTolerance);
    this.linePreview.set(this.lineChain ? {from:this.lineChain.last,to:point} : null);
  }
  /** Preview the exact guide position even before pressing the drawing tool. */
  hoverShape(p:Point,tolerance:number):void {
    const doc=this.document();
    if(!doc||(this.tool()!=='rectangle'&&this.tool()!=='circle'))return;
    const result=snapDrawingPoint(p,this.visibleGuides(),tolerance,doc.width_cm,doc.height_cm);
    this.lineSnapMarker.set(result.snappedX||result.snappedY?result.point:null);
  }
  leaveLine(): void {
    if(this.linePressed)return;
    this.lineSnapMarker.set(null);this.linePreview.set(null);this.lineAlignment.set([]);this.vertexAlignment.set([]);
  }
  private startLine(p:Point,tolerance:number,guideTolerance=tolerance): void {
    const doc=this.document();
    if(!doc)return;
    if(!this.lineChain){
      const point=this.linePoint(p,tolerance,false,guideTolerance);
      if(!this.inside(point))return;
      this.lineChain={layerId:null,last:point};
      this.setSelected(null);
    }
    this.linePressed=true;this.hoverLine(p,tolerance,guideTolerance);
  }
  finishLineSegment(p:Point,tolerance:number,guideTolerance=tolerance): void {
    const doc=this.document(),chain=this.lineChain;
    if(!this.linePressed||!doc||!chain)return;
    this.linePressed=false;
    const point=this.linePoint(p,tolerance,true,guideTolerance);
    if(sameVertex(point,chain.last)){
      this.linePreview.set({from:chain.last,to:point});return;
    }
    const before=structuredClone(doc);
    if(chain.layerId===null){
      const vertices_cm:Point[]=[chain.last,point];
      const shape:Shape={...newShape('polyline',polygonBounds(vertices_cm)),...this.style,
        vertices_cm,angle:0,direction:'center'};
      doc.objects.push(shape);const index=doc.objects.length-1;
      this.setSelected(index);this.publish(doc);
      chain.layerId=this.document()!.objects[index].layer_id!;
    }else{
      const index=doc.objects.findIndex(s=>s.layer_id===chain.layerId),shape=doc.objects[index];
      if(!shape||shape.type!=='polyline'||!this.canEdit(shape)){this.finishLine();return;}
      const vertices_cm=[...shape.vertices_cm!,point],closed=closedPolylineVertices(vertices_cm);
      if(closed){
        shape.type='polygon';shape.vertices_cm=closed;shape.coords=polygonBounds(closed);shape.direction='inside';
        this.setSelected(index);this.publish(doc);this.commit(before);
        this.finishLine();this.tool.set('cursor');this.message.set('');
        return;
      }
      if(vertices_cm.length>MAX_VERTICES){this.message.set('Достигнут предел числа вершин');this.finishLine();return;}
      if(!validPolyline(vertices_cm))return;
      shape.vertices_cm=vertices_cm;shape.coords=polygonBounds(vertices_cm);
      this.setSelected(index);this.publish(doc);
    }
    chain.last=point;this.commit(before);
    this.lineAlignment.set([]);this.linePreview.set({from:point,to:point});
  }
  cancelLinePointer(): void {
    this.linePressed=false;this.linePreview.set(null);this.lineSnapMarker.set(null);this.lineAlignment.set([]);this.vertexAlignment.set([]);
  }
  finishLine(): void {
    this.lineChain=null;this.cancelLinePointer();
  }

  pointerDown(p: Point, tolerance: number, guideTolerance=tolerance,additiveVertex=false): boolean | void {
    const tool=this.tool();
    if(tool==='dimension'){this.pickDimensionGuide(p,tolerance);return;}
    if(tool==='symmetry'){this.pickSymmetry(p,tolerance);return;}
    if(tool==='holes'){this.pickHolesContour(p,tolerance);return;}
    this.clearGuideSelection();
    this.finishColorEdit();
    const doc=this.document();
    if (!doc) return;
    if (tool==='pan') return;
    if(tool==='knife'){this.applyKnife(p,tolerance);return;}
    if (tool==='line') {this.startLine(p,tolerance,guideTolerance);return;}
    const hit=this.hit(p,tolerance);
    if (tool==='fillet') {
      const index=doc.objects.findIndex(s=>this.canEdit(s) && !s.layer_hidden && (s.type==='rectangle'||s.type==='polygon') && !s.source_id && !s.template &&
        this.shapeVertices(s).some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<=tolerance)), s=doc.objects[index];
      if (!s || (s.type!=='rectangle'&&s.type!=='polygon') || s.source_id || s.template) return;
      const points=this.shapeVertices(s);
      const i=points.findIndex(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<=tolerance);
      if (i<0) return;
      const before=structuredClone(doc), [l,t,r,b]=bounds(s.coords);
      const radii=points.map((_,j)=>s.radii_cm?.[j]??0);
      radii[i]=radii[i] ? 0 : this.radius;
      const fitted=s.type==='polygon'?fitPolygonRadii(points,radii):fitRadii(radii,r-l,b-t);
      if(radii[i]>0&&fitted[i]<=1e-8){this.message.set('Этот угол нельзя скруглить');return;}
      s.radii_cm=fitted;this.message.set('');
      this.publish(doc); this.commit(before);
      return;
    }
    if (tool==='contour') {
      const source=doc.objects[this.contourTarget(p,tolerance)];
      if (!source) return;
      try {
        const contour=offsetShape(source,this.offset,this.outward,this.contourThickness);
        contour.color=this.style.color;
        const before=structuredClone(doc);
        contour.source_id=this.identify(source);
        contour.shape_id=crypto.randomUUID();
        contour.offset_mm=this.offset;
        contour.offset_outward=this.outward;
        doc.objects.push(contour);
        this.setSelected(doc.objects.length-1);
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
      this.setSelected(doc.objects.length-1);
      this.tool.set('cursor');
      this.publish(doc); this.commit(before);
      return;
    }
    if (tool==='cursor') {
      // Shift on a visible handle is still vertex selection. Otherwise it toggles
      // the contour's layer in the existing movable/deletable object group.
      if(additiveVertex&&!this.hasSelectedVertex(p,tolerance)){
        if(hit>=0)this.toggleObjectSelection(hit);
        return hit<0;
      }
      if(this.shouldClearVertexSelection(p,tolerance)){
        this.clearVertexSelection();return hit<0;
      }
      if(hit<0&&!this.hasSelectedVertex(p,tolerance)&&!this.guideLayer().hidden){
        const id=hitGuideDimension(doc.guide_dimensions??[],doc.guides??[],p,tolerance);
        if(id!==null){this.clearMarqueeSelection();this.setSelected(null);this.selectedDimension.set(id);return;}
      }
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
        const handles=this.shapeVertices(selected);
        const handle=nearestVertexIndex(handles,p,tolerance);
        if (handle>=0) {
          this.vertexSelection.set(vertexSelectionAfterClick(this.vertexSelection(),handle,additiveVertex));
          if(!additiveVertex)this.gesture={kind:selected.type==='polygon'||selected.type==='polyline' ? 'vertex' : 'resize',start:p,original:structuredClone(selected),before:structuredClone(doc),handle};
          return;
        }
      }
      this.clearVertexSelection();
      this.setSelected(hit>=0 ? hit : null);
      if (hit>=0 && !doc.objects[hit].source_id && this.canEdit(doc.objects[hit])) {
        this.gesture={kind:'move',start:p,original:structuredClone(doc.objects[hit]),before:structuredClone(doc)};
      }
      return hit<0;
    }
    if (tool==='rectangle'||tool==='circle'){
      const result=snapDrawingPoint(p,this.visibleGuides(),guideTolerance,doc.width_cm,doc.height_cm);
      p=result.point;this.lineSnapMarker.set(result.snappedX||result.snappedY?p:null);
    }
    if (!this.inside(p)) return;
    const before=structuredClone(doc);
    const shape={...newShape(tool,[...p,...p] as Bounds),...this.style};
    doc.objects.push(shape);
    this.setSelected(doc.objects.length-1);
    this.gesture={kind:'draw',start:p,original:structuredClone(shape),before};
    this.publish(doc);
  }
  /** A context click on a corner takes precedence over the body of the figure. */
  shapeContextTarget(p:Point,tolerance:number):ShapeContextTarget|null {
    const doc=this.document();
    if(!doc||this.tool()!=='cursor'||this.gesture||this.groupGesture)return null;
    const editable=(s:Shape|undefined):s is Shape=>!!s&&!s.template&&!s.source_id&&
      (s.type==='rectangle'||s.type==='polygon'||s.type==='line'||s.type==='polyline')&&this.canEdit(s)&&!this.invalid().has(s.shape_id??'');
    const vertex=(s:Shape):number=>nearestVertexIndex(this.shapeVertices(s),p,tolerance);
    let index=this.selected()??-1,shape=doc.objects[index],handle=-1;
    if(editable(shape))handle=vertex(shape);
    // A selected vertex keeps priority. Otherwise a linked contour is a distinct context action.
    const hit=this.hit(p,tolerance),linked=doc.objects[hit];
    if((handle<0||!this.vertexSelection().has(handle))&&linked?.source_id){
      if(!this.canEdit(linked)||linked.template||this.invalid().has(linked.shape_id??''))return null;
      this.clearGuideSelection();this.clearMarqueeSelection();this.finishColorEdit();
      this.setSelected(hit);
      return {layerId:linked.layer_id!,action:'detachContour',sourceId:linked.source_id,vertices:[],enabled:true,radiiMm:[]};
    }
    if(handle<0){index=hit;shape=doc.objects[index];if(!editable(shape))return null;handle=vertex(shape);}
    if(handle>=0&&(index!==this.selected()||!this.vertexSelection().has(handle)))return null;
    if(handle<0&&shape.type!=='rectangle')return null;
    this.clearGuideSelection();this.clearMarqueeSelection();this.finishColorEdit();
    this.setSelected(index);
    const vertices=handle<0?[]:[...this.vertexSelection()];
    const radiiMm=selectedVertexRadii(shape,vertices).map(({order,radiusCm})=>({order,radius:displayMillimetres(radiusCm)}));
    return {layerId:shape.layer_id!,action:vertices.length===0?'convert':'deleteVertices',vertices,
      enabled:vertices.length===0?!!rectangleAsPolygon(shape):removeShapeVertices(shape,vertices).kind!=='invalid',
      radiiMm};
  }

  applyShapeContext(target:ShapeContextTarget):void {
    const doc=this.document(),index=this.selected(),shape=this.shape();
    if(!doc||index===null||!shape||shape.layer_id!==target.layerId||!target.enabled||this.tool()!=='cursor'||
      this.gesture||this.groupGesture||shape.template||!this.canEdit(shape)||this.invalid().has(shape.shape_id??''))return;
    if(target.action==='detachContour'){
      if(!shape.source_id||shape.source_id!==target.sourceId)return;
      this.detachContour(doc,index,shape);
      return;
    }
    if(shape.source_id)return;
    if(target.action==='convert'){
      const next=rectangleAsPolygon(shape);
      if(next)this.commitVertexShapeChange(doc,index,shape,next);
      return;
    }
    if(target.action!=='deleteVertices'||!target.vertices.length)return;
    const selected=[...this.vertexSelection()];
    if(selected.length!==target.vertices.length||selected.some((v,i)=>v!==target.vertices[i]))return;
    const removal=removeShapeVertices(shape,target.vertices);
    if(removal.kind==='delete')this.deleteSelected();
    else if(removal.kind==='replace')this.commitVertexShapeChange(doc,index,shape,removal.shape);
  }

  /** Detach only the parent link, leaving the current geometry, layer and child links intact. */
  private detachContour(doc:CadDocument,index:number,shape:Shape):void {
    const before=structuredClone(doc),detached={...shape};
    detached.is_contour=true;
    detached.contour_origin={shape_id:shape.source_id!,offset_mm:shape.offset_mm!,outward:shape.offset_outward!};
    delete detached.source_id;
    delete detached.offset_mm;
    delete detached.offset_outward;
    doc.objects[index]=detached;
    this.clearVertexSelection();
    this.publish(doc);this.commit(before);
    this.message.set('Контур отвязан');
  }

  /** Double-click a straight edge to insert a vertex, never convert by clicking a corner. */
  addVertex(p: Point,tolerance: number): void {
    this.finishColorEdit(); this.endGesture();
    const doc=this.document(), index=this.selected(), shape=this.shape();
    if (!doc || index===null || !shape || this.tool()!=='cursor' || !this.canEdit(shape) ||
        shape.template || shape.source_id || (shape.type!=='rectangle' && shape.type!=='polygon')) return;
    const converted=shape.type==='rectangle'?rectangleAsPolygon(shape):null;
    if(shape.type==='rectangle'&&!converted)return;
    const original=converted?.vertices_cm??shape.vertices_cm??[];
    if(original.some(v=>Math.hypot(v[0]-p[0],v[1]-p[1])<=tolerance))return;
    if(converted&&shape.radii_cm?.some(r=>r>1e-8)){
      this.message.set('Преобразуйте скруглённый прямоугольник через ПКМ');return;
    }
    const rounded=shape.type==='polygon'&&shape.radii_cm!==undefined;
    const inserted=rounded?(insertRoundedPolygonVertex(original,shape.radii_cm!,this.snapPoint(p,tolerance),tolerance)??
      insertRoundedPolygonVertex(original,shape.radii_cm!,p,tolerance)):null;
    const points=rounded?inserted?.vertices:insertPolygonVertex(original,this.snapPoint(p,tolerance),tolerance)??insertPolygonVertex(original,p,tolerance);
    if (!points) return;
    const next:Shape={...shape,type:'polygon',vertices_cm:points,coords:polygonBounds(points)};
    if(inserted)next.radii_cm=inserted.radii;else delete next.radii_cm;
    this.commitVertexShapeChange(doc,index,shape,next);
  }

  private commitVertexShapeChange(doc:CadDocument,index:number,shape:Shape,next:Shape):void {
    const before=structuredClone(doc);
    this.clearVertexSelection();
    if (shape.type==='rectangle'&&next.type==='polygon') {
      // Preserve the last valid boundary of linked contours, even if an offset
      // temporarily fails; updateContours will regenerate them from the new shape.
      const parents=new Set<string>();
      if (shape.shape_id) parents.add(shape.shape_id);
      let changed=true;
      while(changed) {
        changed=false;
        for(const child of doc.objects) {
          if (!child.source_id || !parents.has(child.source_id) || child.type!=='rectangle') continue;
          const previous=rectangleAsPolygon(child);
          if(previous)Object.assign(child,previous);
          else{
            child.type='polygon';child.vertices_cm=next.vertices_cm!.map(v=>[...v] as Point);
            child.coords=polygonBounds(child.vertices_cm);delete child.radii_cm;
          }
          if(child.shape_id)parents.add(child.shape_id);
          changed=true;
        }
      }
    }
    doc.objects[index]=next;
    // A segment cannot have a closed offset. Remove its dependent contours in
    // the same history entry, preserving the source identity and remaining geometry.
    if(next.type==='line'){
      const descendants=dependentContourIds(doc.objects,shape.shape_id);
      doc.objects=doc.objects.filter(s=>!descendants.has(s.shape_id??''));
      this.setSelected(doc.objects.indexOf(next));
    }
    this.publish(doc);this.commit(before);
    this.message.set('');
  }

  private inside([x,y]: Point): boolean {
    const doc=this.document();
    return !!doc && x>=0 && y>=0 && x<=doc.width_cm && y<=doc.height_cm;
  }
  pointerMove(p: Point,tolerance=0,freeEllipse=false,guideTolerance=tolerance): void {
    if(this.tool()==='line'){this.hoverLine(p,tolerance,guideTolerance);return;}
    if (this.groupGesture) {
      const doc=this.document(), g=this.groupGesture;
      if (!doc) return;
      const vertices=g.before.objects.filter(s=>g.roots.has(s.layer_id??-1)).flatMap(s=>this.shapeVertices(s));
      const [dx,dy]=snapTranslationToGuides(vertices,[p[0]-g.start[0],p[1]-g.start[1]],this.visibleGuides(),guideTolerance);
      const original=new Map(g.before.objects.map(s=>[s.layer_id,s]));
      for (const s of doc.objects) {
        if (!g.roots.has(s.layer_id ?? -1)) continue;
        const before=original.get(s.layer_id);
        if (!before) continue;
        const [a,b,c,d]=before.coords;
        s.coords=[a+dx,b+dy,c+dx,d+dy];
        if (before.type==='polygon'||before.type==='polyline') s.vertices_cm=before.vertices_cm!.map(([x,y])=>[x+dx,y+dy]);
      }
      this.publish(doc);
      return;
    }
    const doc=this.document(), g=this.gesture, index=this.selected();
    if (!doc || !g || index===null) return;
    const s=doc.objects[index];
    if (!s) return;
    if((g.kind==='vertex'||g.kind==='resize')&&!g.moved){
      if(Math.hypot(p[0]-g.start[0],p[1]-g.start[1])<tolerance*.375)return;
      g.moved=true;
    }
    if (g.kind==='move') {
      const [dx,dy]=snapTranslationToGuides(this.shapeVertices(g.original),[p[0]-g.start[0],p[1]-g.start[1]],this.visibleGuides(),guideTolerance);
      const [a,b,c,d]=g.original.coords;
      s.coords=[a+dx,b+dy,c+dx,d+dy];
      if (g.original.type==='polygon'||g.original.type==='polyline') s.vertices_cm=g.original.vertices_cm!.map(([x,y])=>[x+dx,y+dy]);
    } else if (g.kind==='vertex') {
      let points=g.original.vertices_cm!.map(v=>[...v] as Point);
      const v=points[g.handle!],raw:Point=[v[0]+p[0]-g.start[0],v[1]+p[1]-g.start[1]];
      const real=snapPointToGuides(raw,this.visibleGuides(),guideTolerance);
      if(s.type==='polyline') points=movePolylineVertex(points,g.handle!,real.point,tolerance);
      else {
        const snapped=snapPolygonVertex(points,g.handle!,real,tolerance);
        this.vertexAlignment.set(snapped?.alignment??[]);
        this.lineSnapMarker.set(null); // The vertex handle itself marks the snapped position.
        if(!snapped){this.message.set('Некорректное положение вершины');return;}
        points=snapped.vertices;
      }
      if(s.type==='polyline'&&points.length!==g.original.vertices_cm!.length)this.clearVertexSelection();
      if (s.type==='polyline'&&!validPolyline(points)) {this.message.set('Некорректное положение вершины');return;}
      this.message.set('');
      s.vertices_cm=points;s.coords=polygonBounds(points);
      if(s.type==='polygon'&&g.original.radii_cm)s.radii_cm=fitPolygonRadii(points,g.original.radii_cm);
    } else if (g.kind==='draw') {
      const [sx,sy]=g.start;
      if(s.type==='circle'){
        const result=ellipseDragBounds(g.start,p,this.visibleGuides(),guideTolerance,doc.width_cm,doc.height_cm,freeEllipse,g.circleSnapSide);
        g.circleSnapSide=freeEllipse?undefined:result.snapSide;
        s.coords=result.coords;
        this.lineSnapMarker.set(result.snappedX||result.snappedY?result.point:null);
      }else{
        const result=snapDrawingPoint(p,this.visibleGuides(),guideTolerance,doc.width_cm,doc.height_cm,true);
        s.coords=[sx,sy,...result.point];
        this.lineSnapMarker.set(result.snappedX||result.snappedY?result.point:null);
      }
    } else if (s.type==='line') {
      const ends=lineEnds(g.original);
      ends[g.handle!]=this.snapPoint(p,guideTolerance);
      s.coords=[...ends[0],...ends[1]];
      s.angle=0;
    } else {
      const points=corners(g.original), anchor=points[(g.handle!+2)%4];
      const origin=center(g.original.coords);
      const a=rotate(anchor,origin,-g.original.angle), q=rotate(this.snapPoint(p,guideTolerance),origin,-g.original.angle);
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
    if(gesture.kind==='vertex'){this.vertexAlignment.set([]);this.lineSnapMarker.set(null);}
    const doc=this.document(), index=this.selected();
    if(gesture.kind==='vertex'&&gesture.original.type==='polyline'&&doc&&index!==null){
      const shape=doc.objects[index],closed=shape?.vertices_cm&&closedPolylineVertices(shape.vertices_cm);
      if(closed){this.clearVertexSelection();shape.type='polygon';shape.vertices_cm=closed;shape.coords=polygonBounds(closed);
        shape.direction='inside';this.publish(doc);}
    }
    if (gesture.kind==='draw' && doc && index!==null) {
      this.lineSnapMarker.set(null);
      const shape=doc.objects[index];
      if (shape) {
        const [l,t,r,b]=bounds(shape.coords);
        const degenerate=shape.type==='line' ? Math.hypot(r-l,b-t)<1e-6 : r-l<1e-6 || b-t<1e-6;
        if (degenerate) {
          this.publish(before);
          this.setSelected(null);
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
    if (!s || s.template || s.type==='hole-row' || s.layer_hidden || s.layer_locked) return;
    if (('coords' in change || 'angle' in change || 'radii_cm' in change || 'offset_mm' in change ||
      'offset_outward' in change) && !this.canEdit(s)) return;
    const before=structuredClone(doc);
    if ((s.type==='polygon'||s.type==='polyline') && change.angle!==undefined && s.vertices_cm) {
      const origin=s.type==='polygon'?polygonCentroid(s.vertices_cm):polylineCenter(s.vertices_cm),delta=change.angle-s.angle;
      const points=s.vertices_cm.map(v=>rotate(v,origin,delta));
      if (!(s.type==='polygon'?validPolygon(points):validPolyline(points))) return;
      s.vertices_cm=points;s.coords=polygonBounds(points);
    }
    Object.assign(s,change);
    this.publish(doc); this.commit(before);
  }
  /** Live stroke edits are coalesced into one history step per input session. */
  setLiveThickness(value:number):void {
    if(!Number.isFinite(value)||value<0.000001||value>100000)return;
    const doc=this.document(),index=this.selected();
    if(!doc||index===null||this.tool()==='contour'){
      this.finishColorEdit();
      if(this.tool()==='contour')this.contourThickness=value;
      else this.style.thickness=value;
      return;
    }
    const shape=doc.objects[index];
    if(!shape||shape.template||shape.type==='hole-row'||shape.layer_hidden||shape.layer_locked||shape.thickness===value)return;
    if(this.colorBefore||this.guideEditBefore)this.finishColorEdit();
    this.thicknessBefore??=structuredClone(doc);
    shape.thickness=value;
    this.publish(doc);
    this.dirty.set(true);this.canUndo.set(true);
  }
  finishThicknessEdit():void {
    const before=this.thicknessBefore;
    this.thicknessBefore=null;
    if(before){this.commit(before);this.canUndo.set(this.history.length>0);}
  }
  setSelectedColor(color: string): void {
    this.finishThicknessEdit();
    if(this.guideLayerSelected()){this.setGuideLayerColor(color);return;}
    const doc=this.document(), index=this.selected();
    const shape=index===null ? null : doc?.objects[index];
    if (!doc || !shape || shape.template || shape.type==='hole-row' || shape.layer_hidden || shape.layer_locked ||
        !/^#[0-9a-f]{6}$/i.test(color) || shape.color.toLowerCase()===color.toLowerCase()) return;
    this.colorBefore ??= structuredClone(doc);
    shape.color=color.toLowerCase();
    this.publish(doc);
    this.dirty.set(true);
  }
  finishColorEdit(): void {
    this.finishThicknessEdit();
    this.finishGuideOffsetEdit();
    const before=this.colorBefore;
    this.colorBefore=null;
    if (before) this.commit(before);
  }
  setSize(width: number,height: number): void {
    const shape=this.shape();
    if (!shape || shape.template || shape.source_id || (shape.type==='polygon'||shape.type==='polyline'||shape.type==='hole-row') || !positive(width) || !positive(height)) return;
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
  private toggleObjectSelection(index:number):void {
    const doc=this.document(),shape=doc?.objects[index];
    if(!doc||shape?.layer_id===undefined||shape.layer_hidden||shape.layer_locked||
      this.invalid().has(shape.shape_id??''))return;
    const next=toggleLayerSelection(this.marqueeSelection(),this.shape()?.layer_id,shape.layer_id);
    this.clearVertexSelection();
    this.setSelected(null);
    if(next.size===1){
      this.clearMarqueeSelection();
      const id=next.values().next().value;
      const single=doc.objects.findIndex(s=>s.layer_id===id);
      if(single>=0)this.setSelected(single);
    }else this.marqueeSelection.set(next);
  }
  selectMarquee(from: Point,to: Point): void {
    const doc=this.document();
    if (!doc) return;
    this.setSelected(null);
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
    this.finishLine();
    const dimension=this.selectedDimension();
    if(dimension!==null){this.deleteGuideDimension(dimension);return;}
    if (this.marqueeSelection().size) {this.deleteMarqueeSelection(); return;}
    const guide=this.selectedGuide();
    if (guide!==null) {this.setGuide(guide,null); return;}
    this.finishColorEdit();
    const doc=this.document(), index=this.selected();
    if (!doc || index===null) return;
    const before=structuredClone(doc);
    const first=doc.objects[index];
    if (!this.canEdit(first)) return;
    const removed=dependentContourIds(doc.objects,first.shape_id);
    doc.objects=doc.objects.filter((s,i)=>i!==index && !removed.has(s.shape_id ?? ''));
    this.setSelected(null);
    this.publish(doc); this.commit(before);
  }
  private canEdit(shape: Shape): boolean {
    return geometryEditable(shape,this.document()?.objects ?? []);
  }
  selectLayer(index: number): void {
    const shape=this.document()?.objects[index];
    if (!shape || shape.layer_hidden) return;
    this.chooseTool('cursor');
    this.setSelected(index);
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
    this.setSelected(selected<0 ? null : selected);
    this.publish({...doc,objects}); this.commit(before);
  }
  clearGuideSelection(): void {
    this.finishGuideOffsetEdit();
    this.dimensionFirst.set(null);
    this.selectedDimension.set(null);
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
  /** One shared appearance for all current and future guides, persisted with the layer. */
  setGuideLayerColor(color:string):void {
    this.finishThicknessEdit();
    const doc=this.document();
    if(!doc||!this.guideLayerSelected()||
       !/^#[0-9a-f]{6}$/i.test(color)||color.toLowerCase()===this.guideAppearance().color.toLowerCase())return;
    this.finishGuideOffsetEdit();
    this.colorBefore??=structuredClone(doc);
    this.publish({...doc,guide_layer:{...this.guideLayer(),color:color.toLowerCase()}});
    this.dirty.set(true);
  }
  setGuideLayerStyle(style:GuideStyle):void {
    this.finishColorEdit();
    const doc=this.document();
    if(!doc||!this.guideLayerSelected()||!GUIDE_STYLES.includes(style)||
       style===this.guideAppearance().style)return;
    const before=structuredClone(doc);
    this.publish({...doc,guide_layer:{...this.guideLayer(),style}});
    this.commit(before);
  }
  toggleGuideLayer(flag: 'hidden'|'locked'): void {
    this.finishColorEdit(); this.endGesture();
    const doc=this.document();
    if (!doc) return;
    const before=structuredClone(doc), layer={...this.guideLayer()};
    layer[flag]=!layer[flag];
    const next={...doc,guide_layer:layer};
    if(layer.hidden){this.selectedGuide.set(null);this.dimensionFirst.set(null);this.selectedDimension.set(null);}
    this.publish(next); this.commit(before);
  }
  setGuide(index: number | null, guide: Guide | null): void {
    this.finishColorEdit();
    this.endGesture();
    const doc=this.document();
    if (!doc || !this.guidesEditable() || (guide && (!Number.isFinite(guide.position_cm) || Math.abs(guide.position_cm)>1000000))) return;
    let guides=[...(doc.guides ?? [])];
    if (index!==null && (index<0 || index>=guides.length)) return;
    if (index===null) {if (!guide) return; guides.push(guide);}
    else if (guide) {
      if (guides[index].axis===guide.axis && guides[index].position_cm===guide.position_cm) return;
      guides=moveGuideAt(guides,index,guide.position_cm);
    } else {
      const removed=guides[index];
      guides=guides.filter((_,i)=>i!==index).map(g=>removed.guide_id&&g.copy_source_id===removed.guide_id?
        {...g,copy_origin_cm:removed.position_cm}:g);
    }
    const before=structuredClone(doc), next={...doc};
    if (guides.length) next.guides=guides;
    else delete next.guides;
    if(next.guide_dimensions){
      const ids=new Set(guides.map(g=>g.guide_id));
      next.guide_dimensions=next.guide_dimensions.filter(d=>ids.has(d.first_guide_id)&&ids.has(d.second_guide_id));
      if(!next.guide_dimensions?.length)delete next.guide_dimensions;
    }
    if (!next.guide_layer) next.guide_layer={hidden:false,locked:false};
    this.publish(next); this.commit(before);
    this.selectGuide(guide ? (index ?? guides.length-1) : null);
  }
  /** Share hover and click resolution; after the first click only a distinct parallel guide is eligible. */
  dimensionTarget(p:Point,tolerance:number):number|null {
    const doc=this.document();
    if(!doc||this.tool()!=='dimension'||this.guideLayer().hidden)return null;
    const guides=doc.guides??[],first=this.dimensionFirst(),a=first===null?undefined:guides[first];
    return hitGuide(guides,p,tolerance,(g,i)=>!a||(i!==first&&a.axis===g.axis&&Math.abs(a.position_cm-g.position_cm)>1e-8));
  }
  /** First click chooses a guide, second click places a dimension at that cursor coordinate. */
  pickDimensionGuide(p:Point,tolerance:number):void {
    const doc=this.document();
    if(!doc||this.tool()!=='dimension'||this.guideLayer().hidden)return;
    const guides=doc.guides??[],index=this.dimensionTarget(p,tolerance);
    if(index===null){
      if(this.dimensionFirst()!==null&&hitGuide(guides,p,tolerance)!==null)this.message.set('Выберите другую параллельную направляющую');
      return;
    }
    const first=this.dimensionFirst();
    if(first===null||!guides[first]){
      this.dimensionFirst.set(index);this.message.set('');return;
    }
    const a=guides[first],b=guides[index];
    const position=p[a.axis==='x'?1:0];
    if(!Number.isFinite(position)||Math.abs(position)>1000000)return;
    this.finishColorEdit();
    const before=structuredClone(doc);
    const firstId=a.guide_id??crypto.randomUUID(),secondId=b.guide_id??crypto.randomUUID();
    const identified=guides.map((g,i)=>i===first?{...g,guide_id:firstId}:i===index?{...g,guide_id:secondId}:g);
    const dimension={dimension_id:crypto.randomUUID(),first_guide_id:firstId,second_guide_id:secondId,position_cm:position};
    this.publish({...doc,guides:identified,guide_dimensions:[...(doc.guide_dimensions??[]),dimension]});
    this.commit(before);
    this.dimensionFirst.set(null);this.message.set('');
  }
  deleteGuideDimension(id:string):void {
    const doc=this.document();
    if(!doc||this.guideLayer().hidden||!doc.guide_dimensions?.some(d=>d.dimension_id===id))return;
    this.finishColorEdit();
    const before=structuredClone(doc),next:CadDocument={...doc,guide_dimensions:doc.guide_dimensions.filter(d=>d.dimension_id!==id)};
    if(!next.guide_dimensions?.length)delete next.guide_dimensions;
    this.selectedDimension.set(null);this.publish(next);this.commit(before);
  }
  /** Both guides are created atomically, on the active page and in one undo step. */
  addGuidePair(point:Point):void {
    this.finishColorEdit();this.endGesture();
    const doc=this.document();
    if(!doc||!this.guidesEditable()||point.some(value=>!Number.isFinite(value)||Math.abs(value)>1000000))return;
    const guides:Guide[]=[...(doc.guides??[]),{axis:'x',position_cm:point[0]},{axis:'y',position_cm:point[1]}];
    const before=structuredClone(doc);
    this.publish({...doc,guides,guide_layer:doc.guide_layer??{hidden:false,locked:false}});this.commit(before);
    this.selectGuide(null);
  }
  duplicateGuide(index:number,position:number):void {
    this.finishColorEdit();this.endGesture();
    const doc=this.document();
    if(!doc||!this.guidesEditable())return;
    const guides=duplicateGuideAt(doc.guides??[],index,position,crypto.randomUUID(),crypto.randomUUID());
    if(guides.length===(doc.guides?.length??0))return;
    const before=structuredClone(doc);
    this.publish({...doc,guides,guide_layer:doc.guide_layer??{hidden:false,locked:false}});this.commit(before);
    this.selectGuide(guides.length-1);
  }
  editGuideOffset(index:number,position:number):void {
    this.finishThicknessEdit();
    const doc=this.document(),guide=doc?.guides?.[index];
    if(!doc||!guide||guide.copy_origin_cm===undefined||this.selectedGuide()!==index||!this.guidesEditable()||
      !Number.isFinite(position)||Math.abs(position)>1000000||position===guide.position_cm)return;
    this.guideEditBefore??=structuredClone(doc);
    this.publish({...doc,guides:moveGuideAt(doc.guides!,index,position)});
    this.dirty.set(true);
  }
  finishGuideOffsetEdit():void {
    const before=this.guideEditBefore;this.guideEditBefore=null;
    if(before)this.commit(before);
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
    if (this.selected()===index && (shape.layer_hidden || shape.layer_locked)) this.setSelected(null);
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
      a.source_id=this.identify(b); this.identify(a); a.is_contour=true;delete a.contour_origin;
      a.offset_mm=Math.abs(d)*10; a.offset_outward=d>0; a.direction='center';
      this.tool.set('cursor'); this.setSelected(target); this.linkTarget=null;
      this.publish(doc); this.commit(before); this.message.set('');
    } catch (error) {
      console.warn('Не удалось связать контур',error);
      this.message.set(error instanceof Error ? error.message : 'Ошибка связи');
    }
  }
  };
}
