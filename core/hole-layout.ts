import type {Shape,HolePlacement,HoleKind} from './document';
import {Segment,outline,at} from './outline';
import {MAX_HOLE_COUNT,createContourHoleRow} from './holes';

type Measured={segment:Segment;length:number;parameter:(distance:number)=>number};
export type HolePath={closed:boolean;length_cm:number;segments:Measured[]};
const EPS=1e-10;
const speed=(s:Extract<Segment,{kind:'arc'}>,t:number):number=>{
  const theta=s.start+s.sweep*t;
  return Math.abs(s.sweep)*Math.hypot(-s.u[0]*Math.sin(theta)+s.v[0]*Math.cos(theta),-s.u[1]*Math.sin(theta)+s.v[1]*Math.cos(theta));
};
/** Five-point Gaussian quadrature, recursively refined for eccentric ellipses. */
function gauss(f:(t:number)=>number,a:number,b:number):number {
  const c=(a+b)/2,h=(b-a)/2;
  return h*(.5688888888888889*f(c)+.47862867049936647*(f(c-h*.5384693101056831)+f(c+h*.5384693101056831))+
    .23692688505618908*(f(c-h*.906179845938664)+f(c+h*.906179845938664)));
}
function integrate(f:(t:number)=>number,a:number,b:number,tolerance:number,depth=12):number {
  const middle=(a+b)/2,whole=gauss(f,a,b),left=gauss(f,a,middle),right=gauss(f,middle,b);
  if(!depth||Math.abs(whole-left-right)<=tolerance)return left+right;
  return integrate(f,a,middle,tolerance/2,depth-1)+integrate(f,middle,b,tolerance/2,depth-1);
}
function measure(s:Segment):Measured {
  if(s.kind==='line'){
    const length=Math.hypot(s.b[0]-s.a[0],s.b[1]-s.a[1]);
    return {segment:s,length,parameter:d=>length?d/length:0};
  }
  const ru=Math.hypot(...s.u),rv=Math.hypot(...s.v);
  if(Math.abs(ru-rv)<=1e-12*Math.max(1,ru,rv)){
    const length=ru*Math.abs(s.sweep);
    return {segment:s,length,parameter:d=>length?d/length:0};
  }
  const f=(t:number)=>speed(s,t),parts=64,tolerance=Math.max(1e-12,Math.max(ru,rv)*1e-12),table=[0];
  for(let i=0;i<parts;i++)table.push(table[i]+integrate(f,i/parts,(i+1)/parts,tolerance/parts));
  const length=table[parts];
  return {segment:s,length,parameter:d=>{
    if(d<=0)return 0;if(d>=length)return 1;
    let i=0,j=parts;
    while(j-i>1){const m=(i+j)>>1;if(table[m]<=d)i=m;else j=m;}
    const start=i/parts,target=d-table[i];let lo=start,hi=(i+1)/parts;
    for(let k=0;k<42;k++){const m=(lo+hi)/2;if(integrate(f,start,m,tolerance/parts)<target)lo=m;else hi=m;}
    return (lo+hi)/2;
  }};
}
export function measureHolePath(shape:Shape):HolePath|null {
  const path=outline(shape),segments=path.segments.map(measure).filter(s=>s.length>EPS&&Number.isFinite(s.length));
  const length_cm=segments.reduce((sum,s)=>sum+s.length,0);
  return length_cm>EPS&&Number.isFinite(length_cm)?{closed:path.closed,length_cm,segments}:null;
}
/** Uniform distance ALONG the outline, including the seam of a closed loop. */
export function holePathSpacing(path:HolePath,count:number):number|null {
  if(!Number.isInteger(count)||count<1||count>MAX_HOLE_COUNT)return null;
  return path.closed?path.length_cm*10/count:count===1?0:path.length_cm*10/(count-1);
}
function tangent(s:Segment,t:number):[number,number]{
  if(s.kind==='line')return [s.b[0]-s.a[0],s.b[1]-s.a[1]];
  const theta=s.start+s.sweep*t,sign=Math.sign(s.sweep);
  return [sign*(-s.u[0]*Math.sin(theta)+s.v[0]*Math.cos(theta)),sign*(-s.u[1]*Math.sin(theta)+s.v[1]*Math.cos(theta))];
}
function sample(path:HolePath,distance:number):HolePlacement {
  let index=0,d=distance;
  while(index<path.segments.length-1&&d>=path.segments[index].length-EPS){d-=path.segments[index].length;index++;}
  const measured=path.segments[index],t=Math.max(0,Math.min(1,measured.parameter(d)));
  // A corner belongs to its outgoing edge. The final point of an open path uses its incoming edge.
  const [dx,dy]=tangent(measured.segment,t);
  return {position_cm:at(measured.segment,t),angle:Math.atan2(dy,dx)*180/Math.PI};
}
export function uniformHolePlacements(path:HolePath,count:number):HolePlacement[] {
  const spacing=holePathSpacing(path,count);
  if(spacing===null)return [];
  return Array.from({length:count},(_,i)=>sample(path,!path.closed&&count===1?path.length_cm/2:i*spacing/10));
}
export function layoutHolesOnContour(shape:Shape,kind:HoleKind,count:number):Shape|null {
  const path=measureHolePath(shape),spacing=path&&holePathSpacing(path,count);
  if(!path||spacing===null)return null;
  return createContourHoleRow(kind,spacing,uniformHolePlacements(path,count));
}
