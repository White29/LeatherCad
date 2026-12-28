import type {Bounds, Guide, Vertex} from './document';

const EPS=1e-8;
export const MAX_VERTICES=512;
const sub=(a:Vertex,b:Vertex):Vertex=>[a[0]-b[0],a[1]-b[1]];
const cross=(a:Vertex,b:Vertex):number=>a[0]*b[1]-a[1]*b[0];
const dot=(a:Vertex,b:Vertex):number=>a[0]*b[0]+a[1]*b[1];
const dist=(a:Vertex,b:Vertex):number=>Math.hypot(a[0]-b[0],a[1]-b[1]);

export function polygonBounds(points: readonly Vertex[]): Bounds {
  return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),
    Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
}
export function signedArea(points: readonly Vertex[]): number {
  const origin=points[0];
  return points.reduce((sum,p,i)=>sum+cross(sub(p,origin),sub(points[(i+1)%points.length],origin)),0)/2;
}
export function polygonCentroid(points: readonly Vertex[]): Vertex {
  const origin=points[0];
  let x=0,y=0,area=0;
  points.forEach((v,i)=>{
    const a=sub(v,origin),b=sub(points[(i+1)%points.length],origin),s=cross(a,b);
    area+=s;x+=(a[0]+b[0])*s;y+=(a[1]+b[1])*s;
  });
  return Math.abs(area)>EPS ? [origin[0]+x/(3*area),origin[1]+y/(3*area)] :
    [(polygonBounds(points)[0]+polygonBounds(points)[2])/2,(polygonBounds(points)[1]+polygonBounds(points)[3])/2];
}
export function polygonLength(points: readonly Vertex[]): number {
  return points.reduce((sum,p,i)=>sum+dist(p,points[(i+1)%points.length]),0);
}
export function nearestPolygonEdge(points: readonly Vertex[],point: Vertex): {index:number;point:Vertex;distance:number} {
  let nearest={index:-1,point,distance:Infinity};
  points.forEach((a,i)=>{
    const b=points[(i+1)%points.length],d=sub(b,a),den=dot(d,d);
    const t=den ? Math.max(0,Math.min(1,dot(sub(point,a),d)/den)) : 0;
    const projected:Vertex=[a[0]+d[0]*t,a[1]+d[1]*t],distance=dist(point,projected);
    if (distance<nearest.distance) nearest={index:i,point:projected,distance};
  });
  return nearest;
}
export function polygonContains(points: readonly Vertex[],p: Vertex): boolean {
  if (nearestPolygonEdge(points,p).distance<EPS) return true;
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++) {
    const [xi,yi]=points[i],[xj,yj]=points[j];
    if ((yi>p[1])!==(yj>p[1]) && p[0]<(xj-xi)*(p[1]-yi)/(yj-yi)+xi) inside=!inside;
  }
  return inside;
}
function orientation(a:Vertex,b:Vertex,p:Vertex): number {
  const d=sub(b,a),v=sub(p,a),value=cross(d,v),tol=EPS*Math.max(1,Math.hypot(...d));
  return Math.abs(value)<=tol ? 0 : Math.sign(value);
}
function onSegment(a:Vertex,b:Vertex,p:Vertex): boolean {
  return orientation(a,b,p)===0 && p[0]>=Math.min(a[0],b[0])-EPS && p[0]<=Math.max(a[0],b[0])+EPS &&
    p[1]>=Math.min(a[1],b[1])-EPS && p[1]<=Math.max(a[1],b[1])+EPS;
}
function intersects(a:Vertex,b:Vertex,c:Vertex,d:Vertex): boolean {
  const x=orientation(a,b,c),y=orientation(a,b,d),u=orientation(c,d,a),v=orientation(c,d,b);
  return x*y<0 && u*v<0 || (x===0 && onSegment(a,b,c)) || (y===0 && onSegment(a,b,d)) ||
    (u===0 && onSegment(c,d,a)) || (v===0 && onSegment(c,d,b));
}
/** Collinear inserted vertices are valid; reversed edges, touching and self-intersection are not. */
export function validPolygon(points: readonly Vertex[]): boolean {
  const n=points.length;
  if (n<3 || n>MAX_VERTICES || points.some(p=>p.length!==2 || p.some(x=>!Number.isFinite(x)||Math.abs(x)>1000000)))return false;
  if (Math.abs(signedArea(points))<EPS*EPS) return false;
  for (let i=0;i<n;i++) {
    const a=points[i],b=points[(i+1)%n],d=sub(b,a),prev=sub(a,points[(i+n-1)%n]);
    if (dist(a,b)<EPS || (Math.abs(cross(prev,d))<=EPS*Math.max(1,Math.hypot(...d)) && dot(prev,d)<0)) return false;
    for (let j=i+2;j<n;j++) {
      if (i===0 && j===n-1) continue;
      if (intersects(a,b,points[j],points[(j+1)%n])) return false;
    }
  }
  return true;
}
/** A soft world-axis snap to other vertices of the edited polygon.
 * Real guides take priority on their own axes. Never create an invalid polygon
 * merely because a virtual intersection or axis was close to the pointer. */
export function snapPolygonVertex(
  points:readonly Vertex[],index:number,
  real:{point:Vertex;snappedX:boolean;snappedY:boolean},tolerance:number
):{vertices:Vertex[];point:Vertex;alignment:Guide[]}|null {
  if(!points[index])return null;
  const axes:({guide:Guide;distance:number}|null)[]=[null,null];
  for(let i=0;i<points.length;i++){
    if(i===index)continue;
    for(const axis of [0,1] as const){
      if(axis===0?real.snappedX:real.snappedY)continue;
      const distance=Math.abs(points[i][axis]-real.point[axis]);
      if(distance<=tolerance&&(!axes[axis]||distance<axes[axis]!.distance)){
        axes[axis]={guide:{axis:axis===0?'x':'y',position_cm:points[i][axis]},distance};
      }
    }
  }
  const available=axes.filter((a):a is {guide:Guide;distance:number}=>a!==null);
  const combinations:Guide[][]=[];
  if(available.length)combinations.push(available.map(a=>a.guide));
  if(available.length===2){
    available.sort((a,b)=>a.distance-b.distance);
    for(const a of available)combinations.push([a.guide]);
  }
  combinations.push([]);
  for(const alignment of combinations){
    const point:Vertex=[...real.point];
    for(const guide of alignment)point[guide.axis==='x'?0:1]=guide.position_cm;
    const vertices=points.map((v,i)=>i===index?point:[...v] as Vertex);
    if(validPolygon(vertices))return {vertices,point,alignment};
  }
  return null;
}

/** Hit the closest visible vertex; exact coincident points retain their first index. */
export function nearestVertexIndex(points:readonly Vertex[],p:Vertex,tolerance:number):number {
  let index=-1,nearest=tolerance;
  points.forEach((v,i)=>{
    const d=dist(v,p);
    if(d<=tolerance&&(index<0||d<nearest)){index=i;nearest=d;}
  });
  return index;
}

/** Plain clicks replace the selection, Shift clicks toggle membership. */
export function vertexSelectionAfterClick(current:ReadonlySet<number>,index:number,additive:boolean):Set<number> {
  const next=additive?new Set(current):new Set<number>();
  if(additive&&next.has(index))next.delete(index);else next.add(index);
  return next;
}

/** Add a point projected exactly onto the chosen existing edge. */
export function insertPolygonVertex(points: readonly Vertex[],p: Vertex,tolerance: number): Vertex[] | null {
  if (points.length>=MAX_VERTICES) return null;
  const edge=nearestPolygonEdge(points,p);
  if (edge.index<0 || edge.distance>tolerance) return null;
  const minDistance=Math.max(1e-6,tolerance*0.6);
  if (dist(edge.point,points[edge.index])<minDistance || dist(edge.point,points[(edge.index+1)%points.length])<minDistance) return null;
  const result=points.map(v=>[...v] as Vertex);
  result.splice(edge.index+1,0,edge.point);
  return validPolygon(result) ? result : null;
}
/** Closed simple miter offset. Impossible, inverted or intersecting outlines are rejected. */
export function offsetPolygon(points: readonly Vertex[],distance: number): Vertex[] {
  if (!validPolygon(points)||!Number.isFinite(distance)) throw new Error('Некорректный многоугольник');
  if (Math.abs(distance)<EPS) return points.map(p=>[...p] as Vertex);
  const n=points.length,winding=Math.sign(signedArea(points));
  const edges=points.map((a,i)=>{
    const d=sub(points[(i+1)%n],a),len=Math.hypot(...d),u:Vertex=[d[0]/len,d[1]/len];
    const normal:Vertex=[winding*u[1],-winding*u[0]];
    return {u,normal};
  });
  const result=points.map((p,i):Vertex=>{
    const prev=edges[(i+n-1)%n],next=edges[i],
      a:Vertex=[p[0]+prev.normal[0]*distance,p[1]+prev.normal[1]*distance],
      b:Vertex=[p[0]+next.normal[0]*distance,p[1]+next.normal[1]*distance];
    const den=cross(prev.u,next.u);
    if (Math.abs(den)<EPS) return a;
    const t=cross(sub(b,a),next.u)/den;
    return [a[0]+prev.u[0]*t,a[1]+prev.u[1]*t];
  });
  if (!validPolygon(result)||Math.sign(signedArea(result))!==winding) throw new Error('Отступ пересекает границу');
  const tolerance=1e-6*Math.max(1,Math.abs(distance));
  if (distance<0) {
    for(let i=0;i<result.length;i++) {
      const a=result[i],b=result[(i+1)%n],mid:Vertex=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      if ([a,mid].some(p=>!polygonContains(points,p)||nearestPolygonEdge(points,p).distance < -distance-tolerance))
        throw new Error('Внутренний отступ слишком велик');
    }
  } else if (points.some(p=>!polygonContains(result,p))) throw new Error('Наружный отступ некорректен');
  return result;
}
