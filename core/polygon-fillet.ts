import type {Vertex} from './document';
import {signedArea, polygonContains, polygonLength, nearestPolygonEdge, insertPolygonVertex} from './polygon';

const EPS=1e-8,TAU=2*Math.PI;
const distance=(a:Vertex,b:Vertex)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const delta=(a:Vertex,b:Vertex):Vertex=>[a[0]-b[0],a[1]-b[1]];
const unit=(a:Vertex):Vertex=>{const len=Math.hypot(...a);return len?[a[0]/len,a[1]/len]:[0,0];};
function segmentDistance(p:Vertex,a:Vertex,b:Vertex):number {
  const d=delta(b,a),den=d[0]**2+d[1]**2;
  const t=den?Math.max(0,Math.min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/den)):0;
  return Math.hypot(p[0]-a[0]-t*d[0],p[1]-a[1]-t*d[1]);
}
function turnAt(points:readonly Vertex[],i:number) {
  const n=points.length,v=points[i],incoming=unit(delta(v,points[(i+n-1)%n])),outgoing=unit(delta(points[(i+1)%n],v));
  const sweep=Math.atan2(incoming[0]*outgoing[1]-incoming[1]*outgoing[0],incoming[0]*outgoing[0]+incoming[1]*outgoing[1]);
  return {incoming,outgoing,sweep,factor:Math.tan(Math.abs(sweep)/2)};
}
/** Clamp radii without allowing tangencies to overlap or arcs to hit remote edges. */
export function fitPolygonRadii(points:readonly Vertex[],radii:readonly number[]):number[] {
  const n=points.length,turns=points.map((_,i)=>turnAt(points,i));
  const values=points.map((_,i)=>turns[i].factor>EPS&&Number.isFinite(radii[i])?Math.max(0,radii[i]):0);
  const trims=values.map((r,i)=>r*turns[i].factor);
  let scale=1;
  for(let i=0;i<n;i++){
    const next=(i+1)%n,sum=trims[i]+trims[next];
    if(sum>0)scale=Math.min(scale,distance(points[i],points[next])/sum);
    if(trims[i]<=0)continue;
    for(let j=0;j<n;j++){
      if(j===i||(j+1)%n===i)continue;
      // The arc lies entirely inside the triangle between corner and tangencies.
      scale=Math.min(scale,segmentDistance(points[i],points[j],points[(j+1)%n])/trims[i]);
      if(j!==next&&j!==(i+n-1)%n&&trims[j]>0)
        scale=Math.min(scale,distance(points[i],points[j])/(trims[i]+trims[j]));
    }
  }
  return values.map(r=>Math.max(0,r*scale));
}
export interface RoundedCorner {
  enter:Vertex; exit:Vertex; center:Vertex; radius:number; start:number; sweep:number;
}
/** Analytic tangent circles, both convex and concave; all geometry stays in world cm. */
export function roundedPolygonCorners(points:readonly Vertex[],radii:readonly number[]=[]):RoundedCorner[] {
  const fitted=fitPolygonRadii(points,radii);
  return points.map((v,i)=>{
    const {incoming,outgoing,sweep,factor}=turnAt(points,i),radius=fitted[i],trim=radius*factor;
    if(radius<=EPS||Math.abs(sweep)<=EPS)return {enter:v,exit:v,center:v,radius:0,start:0,sweep:0};
    const enter:Vertex=[v[0]-incoming[0]*trim,v[1]-incoming[1]*trim];
    const exit:Vertex=[v[0]+outgoing[0]*trim,v[1]+outgoing[1]*trim],sign=Math.sign(sweep);
    const center:Vertex=[enter[0]-incoming[1]*radius*sign,enter[1]+incoming[0]*radius*sign];
    const start=Math.atan2(enter[1]-center[1],enter[0]-center[0]);
    return {enter,exit,center,radius,start,sweep};
  });
}
function arcFraction(c:RoundedCorner,angle:number):number {
  return (((Math.sign(c.sweep)*(angle-c.start))%TAU)+TAU)%TAU/Math.abs(c.sweep);
}
function arcPoint(c:RoundedCorner,t:number):Vertex {
  const angle=c.start+c.sweep*t;
  return [c.center[0]+c.radius*Math.cos(angle),c.center[1]+c.radius*Math.sin(angle)];
}
export function roundedPolygonLength(points:readonly Vertex[],radii:readonly number[]=[]):number {
  if(!radii.some(r=>r>EPS))return polygonLength(points);
  const corners=roundedPolygonCorners(points,radii);
  return corners.reduce((sum,c,i)=>sum+c.radius*Math.abs(c.sweep)+distance(c.exit,corners[(i+1)%corners.length].enter),0);
}
export function roundedPolygonDistance(points:readonly Vertex[],radii:readonly number[],p:Vertex):number {
  if(!radii.some(r=>r>EPS))return nearestPolygonEdge(points,p).distance;
  const corners=roundedPolygonCorners(points,radii);
  let nearest=Infinity;
  for(let i=0;i<corners.length;i++){
    const c=corners[i];
    nearest=Math.min(nearest,segmentDistance(p,c.exit,corners[(i+1)%corners.length].enter));
    if(c.radius>EPS){
      const theta=Math.atan2(p[1]-c.center[1],p[0]-c.center[0]);
      const d=arcFraction(c,theta)<=1+EPS?Math.abs(distance(p,c.center)-c.radius):Math.min(distance(p,c.enter),distance(p,c.exit));
      nearest=Math.min(nearest,d);
    }
  }
  return nearest;
}
export function roundedPolygonLimits(points:readonly Vertex[],radii:readonly number[],axis:0|1):[number,number] {
  const corners=roundedPolygonCorners(points,radii),values:number[]=[];
  for(const c of corners){
    values.push(c.enter[axis],c.exit[axis]);
    if(c.radius>EPS)for(const theta of (axis===0?[0,Math.PI]:[Math.PI/2,3*Math.PI/2])){
      if(arcFraction(c,theta)<=1+EPS)values.push(c.center[axis]+c.radius*(axis===0?Math.cos(theta):Math.sin(theta)));
    }
  }
  return [Math.min(...values),Math.max(...values)];
}
/** Exact even/odd ray test, splitting arcs into y-monotone branches. */
export function roundedPolygonContains(points:readonly Vertex[],radii:readonly number[],p:Vertex):boolean {
  if(!radii.some(r=>r>EPS))return polygonContains(points,p);
  if(roundedPolygonDistance(points,radii,p)<=EPS)return true;
  const corners=roundedPolygonCorners(points,radii);
  let inside=false;
  for(let i=0;i<corners.length;i++){
    const c=corners[i],a=c.exit,b=corners[(i+1)%corners.length].enter;
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<a[0]+(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1]))inside=!inside;
    if(c.radius<=EPS)continue;
    const splits=[0,1];
    for(const theta of [Math.PI/2,3*Math.PI/2]){
      const t=arcFraction(c,theta);if(t>EPS&&t<1-EPS)splits.push(t);
    }
    splits.sort((u,v)=>u-v);
    for(let j=1;j<splits.length;j++){
      const lo=splits[j-1],hi=splits[j],first=arcPoint(c,lo),last=arcPoint(c,hi);
      if((first[1]>p[1])===(last[1]>p[1]))continue;
      const sign=Math.sign(Math.cos(c.start+c.sweep*(lo+hi)/2));
      const x=c.center[0]+sign*Math.sqrt(Math.max(0,c.radius**2-(p[1]-c.center[1])**2));
      if(p[0]<x)inside=!inside;
    }
  }
  return inside;
}
/** Parallel offset increases convex radii outward and decreases concave radii. */
export function offsetPolygonRadii(points:readonly Vertex[],radii:readonly number[],distance:number):number[] {
  const winding=Math.sign(signedArea(points));
  return fitPolygonRadii(points,radii).map((r,i)=>r>EPS?Math.max(0,r+distance*Math.sign(turnAt(points,i).sweep)*winding):0);
}
export function insertRoundedPolygonVertex(points:readonly Vertex[],radii:readonly number[],p:Vertex,tolerance:number):
    {vertices:Vertex[];radii:number[]}|null {
  const result=insertPolygonVertex(points,p,tolerance);
  if(!result)return null;
  const edge=nearestPolygonEdge(points,p),corners=roundedPolygonCorners(points,radii),a=corners[edge.index].exit,b=corners[(edge.index+1)%points.length].enter;
  if(segmentDistance(edge.point,a,b)>EPS)return null;
  const next=points.map((_,i)=>radii[i]??0);next.splice(edge.index+1,0,0);
  return {vertices:result,radii:fitPolygonRadii(result,next)};
}
