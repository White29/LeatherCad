import {Bounds, Guide, GuideAxis, Shape} from './document';
import {Point, bounds, center, fitRadii, lineEnds, rotate} from './geometry';
import {roundedPolygonCorners, roundedPolygonLimits} from './polygon-fillet';
import {holeRowParts} from './holes';

/** True extrema of the nominal shape boundary, including rotated rounded arcs. */
export function boundaryLimits(shape: Shape, axis: GuideAxis): [number, number] {
  if(shape.type==='hole-row'){
    const limits=holeRowParts(shape).map(s=>boundaryLimits(s,axis));
    return [Math.min(...limits.map(v=>v[0])),Math.max(...limits.map(v=>v[1]))];
  }
  const component=axis==='x' ? 0 : 1;
  if(shape.type==='polygon')return roundedPolygonLimits(shape.vertices_cm??[],shape.radii_cm??[],component);
  if (shape.type==='polyline') {const values=shape.vertices_cm!.map(p=>p[component]);return [Math.min(...values),Math.max(...values)];}
  const [l,t,r,b]=bounds(shape.coords), origin=center(shape.coords);
  const a=shape.angle*Math.PI/180;
  if (shape.type==='circle') {
    const rx=(r-l)/2, ry=(b-t)/2;
    const radius=component===0 ? Math.hypot(rx*Math.cos(a),ry*Math.sin(a)) :
      Math.hypot(rx*Math.sin(a),ry*Math.cos(a));
    return [origin[component]-radius,origin[component]+radius];
  }
  let points: Point[];
  if (shape.type==='line') points=lineEnds(shape);
  else {
    const radii=fitRadii(shape.radii_cm ?? [],r-l,b-t);
    const centers: Point[]=[[l+radii[0],t+radii[0]],[r-radii[1],t+radii[1]],
      [r-radii[2],b-radii[2]],[l+radii[3],b-radii[3]]];
    const starts=[Math.PI,1.5*Math.PI,0,0.5*Math.PI];
    const extrema=component===0 ? -a : Math.PI/2-a;
    points=[];
    for (let i=0;i<4;i++) {
      const start=starts[i], end=start+Math.PI/2, rad=radii[i], c=centers[i];
      const angles=[start,end];
      for (const candidate of [extrema,extrema+Math.PI]) {
        const normalized=((candidate-start)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)+start;
        if (normalized<=end) angles.push(normalized);
      }
      for (const angle of angles) points.push(rotate([c[0]+rad*Math.cos(angle),c[1]+rad*Math.sin(angle)],origin,shape.angle));
    }
  }
  const values=points.map(point=>point[component]);
  return [Math.min(...values),Math.max(...values)];
}

/** Snap polygon guides to sharp vertices and real axis-parallel straight edges only. */
export function boundarySnapPositions(shape:Shape,axis:GuideAxis):number[] {
  if(shape.type==='hole-row')return holeRowParts(shape).flatMap(s=>boundarySnapPositions(s,axis));
  const component=axis==='x'?0:1;
  if(shape.type==='polygon'){
    const corners=roundedPolygonCorners(shape.vertices_cm??[],shape.radii_cm??[]),values:number[]=[];
    for(let i=0;i<corners.length;i++){
      const c=corners[i],a=c.exit,b=corners[(i+1)%corners.length].enter;
      if(c.radius===0)values.push(c.enter[component]);
      // A surviving straight edge has a fixed coordinate. Do not add its
      // rounded endpoints on the other axis or the extrema of the arc.
      if(Math.hypot(a[0]-b[0],a[1]-b[1])>1e-8&&Math.abs(a[component]-b[component])<=1e-8)
        values.push(a[component]);
    }
    return values;
  }
  if(shape.type==='polyline')return (shape.vertices_cm??[]).map(p=>p[component]);
  return boundaryLimits(shape,axis);
}

/** Snap only to visible, valid boundaries; locked layers are still reference geometry. */
export function snapGuide(axis: GuideAxis, position: number, shapes: Shape[], invalid: ReadonlySet<string>,
  tolerance: number): number {
  let nearest=position, distance=tolerance;
  for (const shape of shapes) {
    if (shape.layer_hidden || invalid.has(shape.shape_id ?? '')) continue;
    for (const edge of boundarySnapPositions(shape,axis)) {
      const d=Math.abs(edge-position);
      if (d<=distance) {nearest=edge; distance=d;}
    }
  }
  return nearest;
}

/** Independent nearest boundary snaps for the shared intersection of a new guide pair. */
export function snapGuidePair(point:Point,shapes:Shape[],invalid:ReadonlySet<string>,tolerance:number):Point {
  return [snapGuide('x',point[0],shapes,invalid,tolerance),snapGuide('y',point[1],shapes,invalid,tolerance)];
}

/** Ordinary clicks prefer a selectable figure; Alt moves the guide, Ctrl duplicates it. */
export function guideHasPriority(index:number|null,shapeHit:boolean,ctrl=false,alt=false,shift=false):boolean {
  return index!==null&&!shift&&(ctrl||alt||!shapeHit);
}

/** Find the nearest eligible guide without deciding priority over shapes. */
export function hitGuide(guides: readonly Guide[], p: Point, tolerance: number, eligible:(g:Guide,i:number)=>boolean=()=>true): number | null {
  let result: number | null=null, distance=tolerance;
  guides.forEach((g,i)=>{
    if(!eligible(g,i))return;
    const d=Math.abs(g.position_cm-p[g.axis==='x' ? 0 : 1]);
    if (d<=distance) {result=i; distance=d;}
  });
  return result;
}

/** The nearest visible guide on each axis; both axes produce an exact intersection. */
export function snapPointToGuides(point: Point,guides: readonly Guide[],tolerance: number):
    {point:Point; snappedX:boolean; snappedY:boolean} {
  const result:Point=[...point],dist=[tolerance,tolerance],snapped=[false,false];
  if (tolerance>=0) for(const guide of guides){
    const i=guide.axis==='x' ? 0 : 1,d=Math.abs(guide.position_cm-point[i]);
    if (d<=dist[i]) {result[i]=guide.position_cm;dist[i]=d;snapped[i]=true;}
  }
  return {point:result,snappedX:snapped[0],snappedY:snapped[1]};
}
/** Snap translated vertices without deforming an entire shape or group. Prefer one intersection. */
export function snapTranslationToGuides(vertices: readonly Point[],delta: Point,guides: readonly Guide[],tolerance: number): Point {
  let bestX=0,bestY=0,distX=Infinity,distY=Infinity,intersection:Point|null=null,bestIntersection=Infinity;
  for(const v of vertices){
    const p:Point=[v[0]+delta[0],v[1]+delta[1]],s=snapPointToGuides(p,guides,tolerance);
    const dx=s.point[0]-p[0],dy=s.point[1]-p[1];
    if(s.snappedX&&s.snappedY&&Math.hypot(dx,dy)<bestIntersection){
      intersection=[dx,dy];bestIntersection=Math.hypot(dx,dy);
    }
    if(s.snappedX&&Math.abs(dx)<distX){bestX=dx;distX=Math.abs(dx);}
    if(s.snappedY&&Math.abs(dy)<distY){bestY=dy;distY=Math.abs(dy);}
  }
  return [delta[0]+(intersection?.[0]??bestX),delta[1]+(intersection?.[1]??bestY)];
}

/** Positive input follows the drag direction, negative input reverses it. */
export function guideOffsetPosition(initial:number,direction:number,text:string):number|null {
  const value=text.trim().replace(',','.');
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))return null;
  const position=initial+(direction<0?-1:1)*Number(value)/10;
  return Number.isFinite(position)&&Math.abs(position)<=1000000?position:null;
}

/** A copy remembers its source and keeps the last reference if the source is removed. */
export function guideReference(guide:Guide,guides:readonly Guide[]):number|null {
  if(guide.copy_origin_cm===undefined)return null;
  return (guide.copy_source_id?guides.find(g=>g.guide_id===guide.copy_source_id&&g.axis===guide.axis)?.position_cm:undefined)??guide.copy_origin_cm;
}

export function duplicateGuideAt(guides:readonly Guide[],index:number,position:number,sourceId:string,copyId:string):Guide[] {
  const source=guides[index];
  if(!source||!Number.isFinite(position)||Math.abs(position)>1000000||Math.abs(position-source.position_cm)<=1e-8)return [...guides];
  const id=source.guide_id??sourceId;
  return [...guides.map((g,i)=>i===index?{...g,guide_id:id}:g),
    {axis:source.axis,position_cm:position,guide_id:copyId,copy_source_id:id,copy_origin_cm:source.position_cm}];
}

/** Preserve identity and update the remembered origin of direct copies. */
export function moveGuideAt(guides:readonly Guide[],index:number,position:number):Guide[] {
  const old=guides[index];
  if(!old||!Number.isFinite(position)||Math.abs(position)>1000000)return [...guides];
  return guides.map((g,i)=>i===index?{...g,position_cm:position}:
    old.guide_id&&g.copy_source_id===old.guide_id?{...g,copy_origin_cm:position}:g);
}


/** Pair corresponding snap anchors rather than re-snapping a moved ruler to
 * whichever object happens to be nearest. No attachment is inferred by distance. */
function pairedSnapPositions(before:Shape,after:Shape,axis:GuideAxis):[number,number][] {
  if(before.type!==after.type||before.type==='hole-row')return [];
  const c=axis==='x'?0:1;
  if(before.type==='polyline'){
    const a=before.vertices_cm??[],b=after.vertices_cm??[];
    return a.length===b.length?a.map((v,i)=>[v[c],b[i][c]]):[];
  }
  if(before.type==='polygon'){
    const a=roundedPolygonCorners(before.vertices_cm??[],before.radii_cm??[]),b=roundedPolygonCorners(after.vertices_cm??[],after.radii_cm??[]);
    if(a.length!==b.length)return [];
    const pairs:[number,number][]=[];
    for(let i=0;i<a.length;i++){
      const n=(i+1)%a.length;
      if(a[i].radius===0&&b[i].radius===0)pairs.push([a[i].enter[c],b[i].enter[c]]);
      if(Math.hypot(a[i].exit[0]-a[n].enter[0],a[i].exit[1]-a[n].enter[1])>1e-8&&
        Math.hypot(b[i].exit[0]-b[n].enter[0],b[i].exit[1]-b[n].enter[1])>1e-8&&
        Math.abs(a[i].exit[c]-a[n].enter[c])<=1e-8&&Math.abs(b[i].exit[c]-b[n].enter[c])<=1e-8)
        pairs.push([a[i].exit[c],b[i].exit[c]]);
    }
    return pairs;
  }
  const a=boundaryLimits(before,axis),b=boundaryLimits(after,axis);
  return [[a[0],b[0]],[a[1],b[1]]];
}
/**
 * For an explicit hole fitting operation, move only guides already coincident
 * with a snap anchor on a changed visible shape. Preserve ids and copy origins.
 * The selected contour wins over another affected figure; ambiguous anchors
 * within the same priority stay put instead of jumping to an arbitrary side.
 */
export function followFittedGuides(guides:readonly Guide[],before:readonly Shape[],after:readonly Shape[],selectedLayerId:number):Guide[] {
  const EPS=1e-7;
  const changed=before.flatMap(old=>{
    if(old.layer_hidden||old.type==='hole-row')return [];
    const next=after.find(s=>s.layer_id===old.layer_id);
    if(!next||JSON.stringify([old.type,old.coords,old.angle,old.vertices_cm,old.radii_cm])===
      JSON.stringify([next.type,next.coords,next.angle,next.vertices_cm,next.radii_cm]))return [];
    return [{old,next,priority:old.layer_id===selectedLayerId?0:1,
      pairs:{x:pairedSnapPositions(old,next,'x'),y:pairedSnapPositions(old,next,'y')}}];
  });
  const targets=guides.map(g=>{
    const candidates=changed.flatMap(s=>s.pairs[g.axis].filter(([a])=>Math.abs(a-g.position_cm)<=EPS).map(([,b])=>({b,priority:s.priority})));
    if(!candidates.length)return g.position_cm;
    const priority=Math.min(...candidates.map(c=>c.priority)),nearest=candidates.filter(c=>c.priority===priority);
    return nearest.every(c=>Math.abs(c.b-nearest[0].b)<=EPS)?nearest[0].b:g.position_cm;
  });
  let result=[...guides];
  targets.forEach((p,i)=>{if(Math.abs(p-guides[i].position_cm)>EPS)result=moveGuideAt(result,i,p);});
  return result;
}

/** Use only guides inside the sheet; preserve the exact snapped coordinate. */
export function snapDrawingPoint(point:Point,guides:readonly Guide[],tolerance:number,width:number,height:number,clamp=false) {
  const p:Point=clamp?[Math.max(0,Math.min(width,point[0])),Math.max(0,Math.min(height,point[1]))]:point;
  return snapPointToGuides(p,guides.filter(g=>g.position_cm>=0&&g.position_cm<=(g.axis==='x'?width:height)),tolerance);
}


/** Fixed initial corner; working pointer stays on a square diagonal. */
export function snapCircleEnd(start:Point,p:Point,guides:readonly Guide[],tolerance:number,width:number,height:number,
  previousSide?:number):{point:Point;snappedX:boolean;snappedY:boolean;coords:Bounds;snapSide?:number} {
  const result=snapDrawingPoint(p,guides,tolerance,width,height,true),[x,y]=result.point,[sx,sy]=start;
  const dx=x<sx?-1:1,dy=y<sy?-1:1;
  const isSnapped=(axis:GuideAxis,value:number)=>guides.some(g=>g.axis===axis&&Math.abs(g.position_cm-value)<=1e-8);
  const limit=Math.max(0,Math.min(dx<0?sx:width-sx,dy<0?sy:height-sy));
  const rawX=Math.max(0,Math.min(width,p[0])),rawY=Math.max(0,Math.min(height,p[1]));
  const base=Math.min((Math.abs(rawX-sx)+Math.abs(rawY-sy))/2,limit);
  const candidates=guides.flatMap(g=>{
    const side=g.axis==='x'?(g.position_cm-sx)*dx:(g.position_cm-sy)*dy;
    return side>1e-8&&side<=limit+1e-8?[Math.min(side,limit)]:[];
  }).map(side=>({side,distance:Math.abs(side-base),
    count:Number(isSnapped('x',sx+dx*side))+Number(isSnapped('y',sy+dy*side))}));
  const nearby=candidates.filter(c=>c.distance<=tolerance)
    .sort((a,b)=>b.count-a.count||a.distance-b.distance||a.side-b.side);
  const held=previousSide===undefined?undefined:candidates.find(c=>Math.abs(c.side-previousSide)<=1e-8&&c.distance<=tolerance*1.35);
  const chosen=held&&(!nearby[0]||held.count>=nearby[0].count)?held:nearby[0];
  const side=chosen?.side??base,point:Point=[sx+dx*side,sy+dy*side];
  return {point,snappedX:isSnapped('x',point[0]),snappedY:isSnapped('y',point[1]),coords:[sx,sy,...point],
    ...(chosen?{snapSide:chosen.side}:{})};
}

/** Shift suspends the square constraint, preserving the initial corner and guide snapping. */
export function ellipseDragBounds(start:Point,p:Point,guides:readonly Guide[],tolerance:number,width:number,height:number,
  free:boolean,previousSide?:number):{point:Point;snappedX:boolean;snappedY:boolean;coords:Bounds;snapSide?:number} {
  if(!free)return snapCircleEnd(start,p,guides,tolerance,width,height,previousSide);
  const result=snapDrawingPoint(p,guides,tolerance,width,height,true);
  return {...result,coords:[...start,...result.point]};
}
