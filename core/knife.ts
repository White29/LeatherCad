import type {Guide,Shape} from './document';
import {Point,bounds,center,corners,fitRadii,lineEnds,rotate,distanceToSegment} from './geometry';
import {boundaryLimits} from './guides';
import {roundedPolygonCorners} from './polygon-fillet';
import {polygonBounds,MAX_VERTICES} from './polygon';
import {sameVertex,validPolyline} from './polyline';
import {Segment,outline,at} from './outline';

const EPS=1e-8,TAU=2*Math.PI;
// The current file format stores open curves as polylines. Keep their sagitta
// below 0.02 mm on ordinary sheets and solve the actual guide intersections analytically.
const CURVE_ERROR_CM=.002;
type Run={removed:boolean;points:Point[]};
type Piece=Run&{segment:Segment;start:number;end:number};
type Cell={low:Point;high:Point;cuts:[number[],number[]]};
export interface KnifeTrim {removed:Point[][];remaining:Point[][];whole:boolean;}

function cellFor(shape:Shape,guides:readonly Guide[],p:Point):Cell {
  const low:Point=[-Infinity,-Infinity],high:Point=[Infinity,Infinity],cuts:[number[],number[]]=[[],[]];
  for(const axis of ['x','y'] as const){
    const i=axis==='x'?0:1,[min,max]=boundaryLimits(shape,axis);
    for(const g of guides){
      if(g.axis!==axis||g.position_cm<=min+EPS||g.position_cm>=max-EPS)continue;
      if(g.position_cm<=p[i])low[i]=Math.max(low[i],g.position_cm);
      else high[i]=Math.min(high[i],g.position_cm);
    }
    cuts[i]=[low[i],high[i]].filter(Number.isFinite);
  }
  return {low,high,cuts};
}
function insideCell(p:Point,cell:Cell):boolean {
  return p[0]>=cell.low[0]-EPS&&p[0]<=cell.high[0]+EPS&&p[1]>=cell.low[1]-EPS&&p[1]<=cell.high[1]+EPS;
}
function intersections(s:Segment,i:0|1,value:number):number[] {
  if(s.kind==='line'){
    const delta=s.b[i]-s.a[i];return Math.abs(delta)>EPS?[(value-s.a[i])/delta]:[];
  }
  const a=s.u[i],b=s.v[i],radius=Math.hypot(a,b);
  if(radius<=EPS)return [];
  const ratio=(value-s.center[i])/radius;
  if(ratio>1+EPS||ratio< -1-EPS)return [];
  const phi=Math.atan2(b,a),offset=Math.acos(Math.max(-1,Math.min(1,ratio))),sign=Math.sign(s.sweep);
  return [phi+offset,phi-offset].map(theta=>((sign*(theta-s.start)%TAU+TAU)%TAU)/Math.abs(s.sweep));
}
function sampled(s:Segment,start:number,end:number,cell:Cell):Point[] {
  let n=1;
  if(s.kind==='arc'){
    const radius=Math.max(Math.hypot(...s.u),Math.hypot(...s.v));
    const maxAngle=radius>CURVE_ERROR_CM?2*Math.acos(Math.max(-1,1-CURVE_ERROR_CM/radius)):Math.PI/4;
    n=Math.max(1,Math.min(8192,Math.ceil(Math.abs(s.sweep)*(end-start)/Math.min(Math.PI/12,maxAngle))));
  }
  const points:Point[]=[];
  for(let j=0;j<=n;j++){
    const p=at(s,start+(end-start)*j/n);
    // Eliminate floating point drift at analytically calculated intersections.
    if(j===0||j===n)for(const i of [0,1] as const)for(const v of cell.cuts[i])if(Math.abs(p[i]-v)<=1e-7)p[i]=v;
    if(!points.length||!sameVertex(points[points.length-1],p))points.push(p);
  }
  return points;
}
function addRun(runs:Run[],removed:boolean,points:Point[]):void {
  if(points.length<2)return;
  const last=runs[runs.length-1];
  if(last&&last.removed===removed&&sameVertex(last.points[last.points.length-1],points[0]))last.points.push(...points.slice(1));
  else runs.push({removed,points});
}
/** Actual editable vertices, including collinear inserted vertices.
 * A rounded corner's tangency samples are not independent vertices. */
function knifeVertices(shape:Shape):Point[] {
  let vertices:Point[]=[];
  if(shape.type==='rectangle'){
    const [l,t,r,b]=bounds(shape.coords),radii=fitRadii(shape.radii_cm??[],r-l,b-t);
    vertices=corners(shape).filter((_,i)=>radii[i]<=EPS);
  }else if(shape.type==='polygon'){
    vertices=roundedPolygonCorners(shape.vertices_cm??[],shape.radii_cm??[]).filter(c=>c.radius<=EPS).map(c=>c.enter);
  }else if(shape.type==='polyline'){
    const points=shape.vertices_cm??[],closed=points.length>2&&sameVertex(points[0],points[points.length-1]);
    vertices=closed?points.slice(0,-1):points.slice(1,-1);
  }
  return vertices;
}
function distanceToPath(p:Point,points:readonly Point[]):number {
  let distance=Infinity;
  for(let i=1;i<points.length;i++)distance=Math.min(distance,distanceToSegment(p,points[i-1],points[i]));
  return distance;
}
/** Trim the nearest continuous contour portion in the guide cell under the pointer;
 * no artificial closing edge is inserted. Shared endpoints are exact guide intersections. */
export function knifeTrim(shape:Shape,guides:readonly Guide[],p:Point):KnifeTrim|null {
  if(shape.type==='hole-row')return null; // Rows are kept together; delete as one layer in cursor mode.
  const cell=cellFor(shape,guides,p),path=outline(shape),runs:Run[]=[],pieces:Piece[]=[];
  const collect=(removed:boolean,segment:Segment,start:number,end:number)=>{
    const points=sampled(segment,start,end,cell);
    if(points.length>=2)pieces.push({removed,points,segment,start,end});
  };
  for(const s of path.segments){
    const roots=[0,1,...cell.cuts[0].flatMap(v=>intersections(s,0,v)),...cell.cuts[1].flatMap(v=>intersections(s,1,v))]
      .filter(t=>t>=0&&t<=1&&Number.isFinite(t)).sort((a,b)=>a-b);
    const splits=roots.filter((t,i)=>i===0||t-roots[i-1]>1e-11);
    // If a guide is crossed by a retained edge away from the deleted cell,
    // it must not insert an unrelated new vertex on that edge.
    let start=splits[0],state:boolean|undefined;
    for(let i=1;i<splits.length;i++){
      const a=splits[i-1],b=splits[i],removed=insideCell(at(s,(a+b)/2),cell);
      if(state!==undefined&&state!==removed){collect(state,s,start,a);start=a;}
      state=removed;
    }
    if(state!==undefined)collect(state,s,start,splits[splits.length-1]);
  }
  const vertices=knifeVertices(shape);
  // A guide exactly through a vertex is a delimiter even at the overall bounds.
  const corners=vertices.filter(v=>guides.some(g=>Math.abs(v[g.axis==='x'?0:1]-g.position_cm)<=EPS));
  const isCorner=(v:Point)=>corners.some(c=>sameVertex(c,v));
  const cutCount=cell.cuts[0].length+cell.cuts[1].length;
  // A single dividing guide or two perpendicular guide axes bound a connected
  // contour run. An intermediate bend is not a boundary; only a guide contact
  // is. Include real contacts on outer-limit guides (not just interior cuts).
  const activeAxes=cell.cuts.map(cuts=>cuts.length>0);
  for(const piece of pieces){
    if(!piece.removed)continue;
    for(const v of [piece.points[0],piece.points[piece.points.length-1]]){
      if(!isCorner(v))continue;
      for(const g of guides)if(Math.abs(v[g.axis==='x'?0:1]-g.position_cm)<=EPS)activeAxes[g.axis==='x'?0:1]=true;
    }
  }
  const perpendicular=activeAxes[0]&&activeAxes[1];
  const continuous=cutCount===1||perpendicular;
  // Retain individual-vertex delimiting between parallel guides, and the
  // preceding corner behavior when there is no dividing guide.
  const cornerCell=!continuous&&pieces.some(piece=>piece.removed&&(isCorner(piece.points[0])||isCorner(piece.points[piece.points.length-1])));
  const boundedParallel=!continuous&&cutCount>=2;
  const isVertexDelimiter=(v:Point)=>continuous?isCorner(v):boundedParallel&&vertices.some(c=>sameVertex(c,v));
  const groups:Piece[][]=[];
  const lastPoint=(g:Piece[])=>{const points=g[g.length-1].points;return points[points.length-1];};
  let group:Piece[]|undefined;
  for(const piece of pieces){
    if(!piece.removed){group=undefined;continue;}
    if(cornerCell||!group||!sameVertex(lastPoint(group),piece.points[0])||isVertexDelimiter(piece.points[0])){
      group=[];groups.push(group);
    }
    group.push(piece);
  }
  if(!cornerCell&&path.closed&&groups.length>1&&pieces[0]?.removed&&pieces[pieces.length-1]?.removed){
    const first=groups[0],last=groups[groups.length-1];
    if(sameVertex(lastPoint(last),first[0].points[0])&&!isVertexDelimiter(first[0].points[0])){
      groups[0]=[...last,...first];groups.pop();
    }
  }
  let picked:Piece[]|undefined,nearest=Infinity;
  for(const candidate of groups){
    const d=Math.min(...candidate.map(piece=>distanceToPath(p,piece.points)));
    if(d<nearest){nearest=d;picked=candidate;}
  }
  if(!picked)return null;
  const selected=new Set(picked);
  // Rejoin uncut parts of each original primitive before sampling. The other
  // edges must not acquire new vertices where guides meet them.
  let pending:Piece|undefined;
  const flush=()=>{if(pending)addRun(runs,pending.removed,sampled(pending.segment,pending.start,pending.end,cell));};
  for(const piece of pieces){
    const removed=selected.has(piece);
    if(pending&&pending.segment===piece.segment&&pending.removed===removed&&Math.abs(pending.end-piece.start)<=1e-11){
      pending.end=piece.end;
    }else{
      flush();pending={...piece,removed};
    }
  }
  flush();
  if(path.closed&&runs.length>1){
    const first=runs[0],last=runs[runs.length-1];
    if(first.removed===last.removed&&sameVertex(last.points[last.points.length-1],first.points[0])){
      first.points=[...last.points,...first.points.slice(1)];runs.pop();
    }
  }
  const removed=runs.filter(r=>r.removed).map(r=>r.points),remaining=runs.filter(r=>!r.removed).map(r=>r.points);
  if(!removed.length)return null;
  return {removed,remaining,whole:remaining.length===0};
}

/** A partial trim labels every real vertex of the entire highlighted path,
 * including its cut endpoints. Without a dividing guide, keep the nearest-span
 * markers for a whole-figure deletion. Arc approximation samples never count. */
export function knifePreviewVertices(shape:Shape,trim:KnifeTrim,p:Point):Point[] {
  const vertices=knifeVertices(shape),isVertex=(v:Point)=>vertices.some(c=>sameVertex(c,v));
  if(!trim.whole){
    const markers:Point[]=[];
    for(const path of trim.removed){
      if(path.length<2)continue;
      for(let i=0;i<path.length;i++){
        const point=path[i];
        if((i===0||i===path.length-1||isVertex(point))&&!markers.some(v=>sameVertex(v,point)))markers.push(point);
      }
    }
    return markers;
  }
  let nearest=Infinity,result:Point[]=[];
  for(const path of trim.removed){
    if(path.length<2)continue;
    const closed=sameVertex(path[0],path[path.length-1]);
    let points=path;
    if(closed){
      const start=path.slice(0,-1).findIndex(isVertex);
      if(start<0)continue; // A complete smooth loop has no real endpoint.
      points=[...path.slice(start,-1),...path.slice(0,start+1)];
    }
    let start=0;
    for(let i=1;i<points.length;i++){
      if(i!==points.length-1&&!isVertex(points[i]))continue;
      const d=distanceToPath(p,points.slice(start,i+1));
      if(d<nearest){
        nearest=d;
        result=sameVertex(points[start],points[i])?[points[start]]:[points[start],points[i]];
      }
      start=i;
    }
  }
  return result;
}

/** Preserve geometric paths and appearance, allocating another layer for each disjoint fragment. */
export function knifeFragments(shape:Shape,trim:KnifeTrim):Shape[] {
  if(shape.source_id)return []; // Explicit detachment is required before cutting an offset.
  const result:Shape[]=[];
  for(const path of trim.remaining){
    // Longer sampled arcs may need several consecutive valid polylines.
    for(let start=0;start<path.length-1;start+=MAX_VERTICES-1){
      const points=path.slice(start,start+MAX_VERTICES);
      if(!validPolyline(points))return [];
      const next:Shape={...shape,type:points.length===2?'line':'polyline',coords:points.length===2?[...points[0],...points[1]]:polygonBounds(points),
        direction:'center',angle:0};
      if(points.length>2)next.vertices_cm=points;else delete next.vertices_cm;
      delete next.radii_cm;delete next.template;delete next.source_id;delete next.offset_mm;delete next.offset_outward;
      if(result.length){delete next.layer_id;delete next.shape_id;}
      result.push(next);
    }
  }
  return result;
}

