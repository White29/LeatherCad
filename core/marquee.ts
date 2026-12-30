import type {Bounds, Shape} from './document';
import {Point, bounds, center, fitRadii, lineEnds, rotate} from './geometry';
import {boundaryLimits} from './guides';
import {roundedPolygonCorners} from './polygon-fillet';
import {holeRowParts} from './holes';

const EPS=1e-8,TAU=Math.PI*2;
const inBox=(p:Point,box:Bounds)=>p[0]>=box[0]-EPS&&p[0]<=box[2]+EPS&&p[1]>=box[1]-EPS&&p[1]<=box[3]+EPS;
export function isCrossingMarquee(from:Point,to:Point):boolean {return to[1]<from[1];}

/** Slab clipping, including a tangent touch and a zero-width/height frame. */
export function segmentIntersectsMarquee(a:Point,b:Point,box:Bounds):boolean {
  let lo=0,hi=1;
  for(let i=0;i<2;i++){
    const d=b[i]-a[i],min=box[i]-EPS,max=box[i+2]+EPS;
    if(Math.abs(d)<EPS){if(a[i]<min||a[i]>max)return false;continue;}
    const t1=(min-a[i])/d,t2=(max-a[i])/d;
    lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));
    if(lo>hi)return false;
  }
  return true;
}

/** Analytic intersections of a rotated ellipse/circular arc with all four frame edges. */
export function arcIntersectsMarquee(c:Point,rx:number,ry:number,rotation:number,start:number,sweep:number,box:Bounds):boolean {
  if(rx<=EPS||ry<=EPS)return inBox(c,box);
  const a=rx*Math.cos(rotation),b=-ry*Math.sin(rotation),d=rx*Math.sin(rotation),e=ry*Math.cos(rotation);
  const point=(t:number):Point=>[c[0]+a*Math.cos(t)+b*Math.sin(t),c[1]+d*Math.cos(t)+e*Math.sin(t)];
  const onArc=(theta:number)=>Math.abs(sweep)>=TAU-EPS||
    ((((Math.sign(sweep)*(theta-start))%TAU)+TAU)%TAU<=Math.abs(sweep)+EPS)||
    Math.abs(Math.sin((theta-start)/2))<=EPS;
  if(inBox(point(start),box)||inBox(point(start+sweep),box))return true;
  const edge=(axis:0|1,value:number):boolean=>{
    const A=axis===0?a:d,B=axis===0?b:e,R=Math.hypot(A,B),v=(value-c[axis])/R;
    if(!R||v<-1-EPS||v>1+EPS)return false;
    const phase=Math.atan2(B,A),off=Math.acos(Math.max(-1,Math.min(1,v)));
    for(const theta of [phase+off,phase-off])if(onArc(theta)&&inBox(point(theta),box))return true;
    return false;
  };
  return edge(0,box[0])||edge(0,box[2])||edge(1,box[1])||edge(1,box[3]);
}

/** Compare the real nominal contour instead of accepting empty bounding-box corners. */
export function shapeIntersectsMarquee(shape:Shape,box:Bounds):boolean {
  if(shape.type==='hole-row')return holeRowParts(shape).some(s=>shapeIntersectsMarquee(s,box));
  const seg=(a:Point,b:Point)=>segmentIntersectsMarquee(a,b,box);
  if(shape.type==='line'){const [a,b]=lineEnds(shape);return seg(a,b);}
  if(shape.type==='polyline'){
    const points=shape.vertices_cm??[];
    return points.slice(1).some((v,i)=>seg(points[i],v));
  }
  if(shape.type==='polygon'){
    const corners=roundedPolygonCorners(shape.vertices_cm??[],shape.radii_cm??[]);
    return corners.some((c,i)=>seg(c.exit,corners[(i+1)%corners.length].enter)||
      (c.radius>EPS&&arcIntersectsMarquee(c.center,c.radius,c.radius,0,c.start,c.sweep,box)));
  }
  const [l,t,r,b]=bounds(shape.coords),origin=center(shape.coords),angle=shape.angle*Math.PI/180;
  if(shape.type==='circle')return arcIntersectsMarquee(origin,(r-l)/2,(b-t)/2,angle,0,TAU,box);
  const radii=fitRadii(shape.radii_cm??[],r-l,b-t),centers:Point[]=[
    [l+radii[0],t+radii[0]],[r-radii[1],t+radii[1]],[r-radii[2],b-radii[2]],[l+radii[3],b-radii[3]]];
  const starts=[Math.PI,1.5*Math.PI,0,.5*Math.PI];
  const world=(p:Point)=>rotate(p,origin,shape.angle);
  const arcPoint=(i:number,theta:number):Point=>world([centers[i][0]+radii[i]*Math.cos(theta),centers[i][1]+radii[i]*Math.sin(theta)]);
  for(let i=0;i<4;i++){
    const next=(i+1)%4;
    if(seg(arcPoint(i,starts[i]+Math.PI/2),arcPoint(next,starts[next])))return true;
    if(radii[i]>EPS&&arcIntersectsMarquee(world(centers[i]),radii[i],radii[i],angle,starts[i],Math.PI/2,box))return true;
  }
  // The reference templates are filled. A frame lying inside their actual fill
  // is a crossing selection even when it does not reach the perimeter.
  if(shape.template){
    const p=rotate(center(box),origin,-shape.angle);
    if(!inBox(p,[l,t,r,b]))return false;
    const corners:Point[]=[[l,t],[r,t],[r,b],[l,b]],signs:Point[]=[[1,1],[-1,1],[-1,-1],[1,-1]];
    for(let i=0;i<4;i++){
      const radius=radii[i],v=corners[i],s=signs[i];
      if(radius>EPS&&(p[0]-v[0])*s[0]<radius&&(p[1]-v[1])*s[1]<radius)
        return Math.hypot(p[0]-centers[i][0],p[1]-centers[i][1])<=radius+EPS;
    }
    return true;
  }
  return false;
}

/** Top-down: complete containment. Bottom-up: any actual contour intersection. */
export function marqueeLayerIds(from:Point,to:Point,shapes:readonly Shape[],invalid:ReadonlySet<string>):Set<number> {
  const box:Bounds=[Math.min(from[0],to[0]),Math.min(from[1],to[1]),Math.max(from[0],to[0]),Math.max(from[1],to[1])];
  const [left,top,right,bottom]=box,crossing=isCrossingMarquee(from,to),ids=new Set<number>();
  for(const shape of shapes){
    if(shape.layer_id===undefined||shape.layer_hidden||shape.layer_locked||invalid.has(shape.shape_id??''))continue;
    const [l,r]=boundaryLimits(shape,'x'),[t,b]=boundaryLimits(shape,'y');
    if(l>=left-EPS&&r<=right+EPS&&t>=top-EPS&&b<=bottom+EPS){ids.add(shape.layer_id);continue;}
    if(crossing&&r>=left-EPS&&l<=right+EPS&&b>=top-EPS&&t<=bottom+EPS&&shapeIntersectsMarquee(shape,box))
      ids.add(shape.layer_id);
  }
  return ids;
}

/** Shift picks share the stable layer-ID group used by marquee selection. */
export function toggleLayerSelection(group:ReadonlySet<number>,singleId:number|undefined,hitId:number):Set<number>{
  const next=new Set(group);
  if(singleId!==undefined)next.add(singleId);
  if(next.has(hitId))next.delete(hitId);else next.add(hitId);
  return next;
}
