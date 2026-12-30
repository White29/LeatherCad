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

/** Snap to a shared node or the nearest virtual axes of any visible fixed vertices.
 * Real guides retain priority; the unused axis can still align. */
export function snapLineEndpoint(
  real:{point:Vertex;snappedX:boolean;snappedY:boolean},last:Vertex|null,
  vertices:readonly Vertex[],tolerance:number
):{point:Vertex;alignment:Guide[];vertex:boolean} {
  const eligible=vertices.filter(v=>(!real.snappedX||Math.abs(v[0]-real.point[0])<=1e-8)&&
    (!real.snappedY||Math.abs(v[1]-real.point[1])<=1e-8));
  const point=snapPolylineVertex(real.point,eligible,tolerance);
  const vertex=eligible.some(v=>sameVertex(v,point));
  if(!last||vertex)return {point,alignment:[],vertex};
  let x=last[0],y=last[1],dx=Math.abs(point[0]-x),dy=Math.abs(point[1]-y);
  for(const v of vertices){
    const vx=Math.abs(point[0]-v[0]),vy=Math.abs(point[1]-v[1]);
    if(vx<dx){dx=vx;x=v[0];}
    if(vy<dy){dy=vy;y=v[1];}
  }
  const snapX=!real.snappedX&&dx<=tolerance,snapY=!real.snappedY&&dy<=tolerance;
  const alignment:Guide[]=[];
  if(snapX)alignment.push({axis:'x',position_cm:x});
  if(snapY)alignment.push({axis:'y',position_cm:y});
  // Each axis is independent: an intersection may be formed by different
  // vertices, or by a genuine guide on one axis and a virtual line on the other.
  return {point:[snapX?x:point[0],snapY?y:point[1]],alignment,vertex:false};
}
