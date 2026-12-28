import type {Guide, Vertex} from './document';
import {MAX_VERTICES, validPolygon} from './polygon';

export function validPolyline(points: readonly Vertex[]): boolean {
  return points.length>=2 && points.length<=MAX_VERTICES &&
    points.every((p,i)=>p.length===2 && p.every(v=>Number.isFinite(v)&&Math.abs(v)<=1000000) &&
      (i===0 || Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1])>1e-8));
}
export function polylineLength(points: readonly Vertex[]): number {
  return points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p[0]-points[i][0],p[1]-points[i][1]),0);
}
export function polylineBoundaryDistance(points: readonly Vertex[],point: Vertex): number {
  let nearest=Infinity;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],den=dx*dx+dy*dy;
    const t=den ? Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/den)) : 0;
    nearest=Math.min(nearest,Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy));
  }
  return nearest;
}
export function polylineCenter(points: readonly Vertex[]): Vertex {
  return [points.reduce((s,p)=>s+p[0],0)/points.length,points.reduce((s,p)=>s+p[1],0)/points.length];
}

/** Coincident occurrences in the path represent one geometric vertex. */
export function sameVertex(a:Vertex,b:Vertex):boolean {
  return Math.hypot(a[0]-b[0],a[1]-b[1])<=1e-8;
}
export function snapPolylineVertex(point:Vertex,points:readonly Vertex[],tolerance:number):Vertex {
  let nearest=point,distance=tolerance;
  for(const candidate of points){
    const d=Math.hypot(point[0]-candidate[0],point[1]-candidate[1]);
    if(d<=distance){nearest=candidate;distance=d;}
  }
  return [...nearest];
}
export function uniquePolylineVertices(points:readonly Vertex[]):Vertex[] {
  return points.filter((p,i)=>!points.slice(0,i).some(q=>sameVertex(p,q)));
}
/** Move every path occurrence of the shared node and remove zero-length edges. */
export function movePolylineVertex(points:readonly Vertex[],index:number,target:Vertex,tolerance:number):Vertex[] {
  const original=points[index];
  if(!original)return [...points];
  const next=snapPolylineVertex(target,points.filter(v=>!sameVertex(v,original)),tolerance);
  return points.map(v=>sameVertex(v,original)?[...next] as Vertex:v)
    .filter((v,i,all)=>i===0||!sameVertex(v,all[i-1]));
}

/** A simple loop has one closed boundary, with no duplicate final vertex. */
export function closedPolylineVertices(points:readonly Vertex[]):Vertex[]|null {
  if(points.length<4||!sameVertex(points[0],points[points.length-1]))return null;
  const vertices=points.slice(0,-1).map(v=>[...v] as Vertex);
  return validPolygon(vertices)?vertices:null;
}

/** A temporary perpendicular-distance snap to the most recent vertex.
 * Existing vertices and real guides retain priority; the unused axis can still align. */
export function snapLineEndpoint(
  real:{point:Vertex;snappedX:boolean;snappedY:boolean},last:Vertex|null,
  vertices:readonly Vertex[],tolerance:number
):{point:Vertex;alignment:Guide|null;vertex:boolean} {
  const point=snapPolylineVertex(real.point,vertices,tolerance);
  const vertex=vertices.some(v=>sameVertex(v,point));
  if(!last||vertex)return {point,alignment:null,vertex};
  const dx=Math.abs(point[0]-last[0]),dy=Math.abs(point[1]-last[1]);
  const x=!real.snappedX&&dx<=tolerance,y=!real.snappedY&&dy<=tolerance;
  if(!x&&!y)return {point,alignment:null,vertex:false};
  // Pick exactly one virtual axis, so a gently diagonal gesture remains free
  // and a second axis cannot collapse the segment to a zero-length vertex.
  if(x&&(!y||dx<dy))return {point:[last[0],point[1]],alignment:{axis:'x',position_cm:last[0]},vertex:false};
  return {point:[point[0],last[1]],alignment:{axis:'y',position_cm:last[1]},vertex:false};
}
