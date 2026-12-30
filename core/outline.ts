import type {Shape} from './document';
import {Point,bounds,center,fitRadii,lineEnds,rotate} from './geometry';
import {roundedPolygonCorners} from './polygon-fillet';
import {sameVertex} from './polyline';

const EPS=1e-8,TAU=2*Math.PI;
export type Segment={kind:'line';a:Point;b:Point}|{kind:'arc';center:Point;u:Point;v:Point;start:number;sweep:number};
/** Nominal outline (centreline for generated contours); shared by Knife and hole layout. */
function line(a:Point,b:Point):Segment{return {kind:'line',a,b};}
function circleArc(c:Point,r:number,start:number,sweep:number):Segment {
  return {kind:'arc',center:c,u:[r,0],v:[0,r],start,sweep};
}
export function at(segment:Segment,t:number):Point {
  if(segment.kind==='line')return [segment.a[0]+(segment.b[0]-segment.a[0])*t,segment.a[1]+(segment.b[1]-segment.a[1])*t];
  const theta=segment.start+segment.sweep*t;
  return [segment.center[0]+segment.u[0]*Math.cos(theta)+segment.v[0]*Math.sin(theta),
    segment.center[1]+segment.u[1]*Math.cos(theta)+segment.v[1]*Math.sin(theta)];
}
export function outline(shape:Shape):{segments:Segment[];closed:boolean} {
  if(shape.type==='hole-row')return {segments:[],closed:false};
  if(shape.type==='line'){const [a,b]=lineEnds(shape);return {segments:[line(a,b)],closed:false};}
  if(shape.type==='polyline'){
    const points=shape.vertices_cm??[];
    return {segments:points.slice(1).map((b,i)=>line(points[i],b)),closed:points.length>2&&sameVertex(points[0],points[points.length-1])};
  }
  if(shape.type==='circle'){
    const [l,t,r,b]=bounds(shape.coords),c=center(shape.coords),a=shape.angle*Math.PI/180,rx=(r-l)/2,ry=(b-t)/2;
    return {segments:[{kind:'arc',center:c,u:[rx*Math.cos(a),rx*Math.sin(a)],v:[-ry*Math.sin(a),ry*Math.cos(a)],start:0,sweep:TAU}],closed:true};
  }
  const segments:Segment[]=[];
  if(shape.type==='polygon'){
    const cs=roundedPolygonCorners(shape.vertices_cm??[],shape.radii_cm??[]);
    for(let i=0;i<cs.length;i++){
      const c=cs[i],next=cs[(i+1)%cs.length];
      if(c.radius>EPS)segments.push(circleArc(c.center,c.radius,c.start,c.sweep));
      if(!sameVertex(c.exit,next.enter))segments.push(line(c.exit,next.enter));
    }
  }else{
    const [l,t,r,b]=bounds(shape.coords),origin=center(shape.coords),rad=fitRadii(shape.radii_cm??[],r-l,b-t);
    const centers:Point[]=[[l+rad[0],t+rad[0]],[r-rad[1],t+rad[1]],[r-rad[2],b-rad[2]],[l+rad[3],b-rad[3]]];
    const starts=[Math.PI,1.5*Math.PI,0,.5*Math.PI],rotation=shape.angle*Math.PI/180;
    const cs=centers.map((c,i)=>circleArc(rotate(c,origin,shape.angle),rad[i],starts[i]+rotation,Math.PI/2));
    for(let i=0;i<4;i++){
      const c=cs[i],next=cs[(i+1)%4];
      if(rad[i]>EPS)segments.push(c);
      const a=at(c,1),b=at(next,0);if(!sameVertex(a,b))segments.push(line(a,b));
    }
  }
  return {segments,closed:true};
}

