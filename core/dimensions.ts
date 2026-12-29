import {Guide, GuideAxis, GuideDimension, displayMillimetres} from './document';
import type {Point} from './geometry';

export interface DimensionGeometry {
  axis:GuideAxis;
  from:Point;
  to:Point;
  distanceMm:number;
}

/** Resolve by stable guide identity; never store a potentially stale measured value. */
export function dimensionGeometry(dimension:GuideDimension,guides:readonly Guide[]):DimensionGeometry|null {
  const first=guides.find(g=>g.guide_id===dimension.first_guide_id);
  const second=guides.find(g=>g.guide_id===dimension.second_guide_id);
  if(!first||!second||first===second||first.axis!==second.axis)return null;
  const p=dimension.position_cm,a=first.position_cm,b=second.position_cm;
  return {axis:first.axis,from:first.axis==='x'?[a,p]:[p,a],to:first.axis==='x'?[b,p]:[p,b],
    distanceMm:displayMillimetres(Math.abs(b-a))};
}

/** Pick the nearest measured segment, including a coincident pair. */
export function hitGuideDimension(dimensions:readonly GuideDimension[],guides:readonly Guide[],p:Point,tolerance:number):string|null {
  let nearest:string|null=null,distance=tolerance;
  for(const d of dimensions){
    const geometry=dimensionGeometry(d,guides);
    if(!geometry)continue;
    const {from,to,axis}=geometry,i=axis==='x'?0:1,j=1-i;
    const low=Math.min(from[i],to[i]),high=Math.max(from[i],to[i]);
    const gap=Math.max(low-p[i],0,p[i]-high),delta=Math.hypot(gap,p[j]-from[j]);
    if(delta<=distance){distance=delta;nearest=d.dimension_id;}
  }
  return nearest;
}
