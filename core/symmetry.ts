import {Guide,Shape,Vertex,isContour} from './document';
import {bounds,center,lineEnds,rotate} from './geometry';
import {polygonBounds,validPolygon} from './polygon';
import {sameVertex,validPolyline} from './polyline';
import {createContourHoleRow} from './holes';

export type SymmetryResult={kind:'copy'|'merge';shape:Shape}|{kind:'unchanged'}|{kind:'invalid'};
const angle360=(n:number)=>((n%360)+360)%360;

/** World-space mirror: x is a vertical guide, y is a horizontal guide. */
export function reflectPoint(point:Vertex,guide:Guide):Vertex {
  return guide.axis==='x'?[2*guide.position_cm-point[0],point[1]]:[point[0],2*guide.position_cm-point[1]];
}
const onAxis=(p:Vertex,g:Guide)=>Math.abs(p[g.axis==='x'?0:1]-g.position_cm)<=1e-8;
const withinRange=(s:Shape)=>s.coords.every(v=>Number.isFinite(v)&&Math.abs(v)<=1000000);

/** Detached copy: never keep the source's offset linkage or layer identity. */
export function symmetryShape(source:Shape,guide:Guide):SymmetryResult {
  const shape=structuredClone(source);
  if(isContour(source))shape.is_contour=true;
  delete shape.source_id;delete shape.offset_mm;delete shape.offset_outward;delete shape.contour_origin;
  delete shape.layer_id;delete shape.shape_id;
  shape.layer_locked=false;shape.layer_hidden=false;
  const reflect=(p:Vertex)=>reflectPoint(p,guide);
  const outputAngle=angle360(-source.angle);
  if(source.type==='line'||source.type==='polyline'){
    const original=(source.type==='line'?lineEnds(source):source.vertices_cm??[]).map(p=>[...p] as Vertex);
    if(!validPolyline(original))return {kind:'invalid'};
    const start=onAxis(original[0],guide),end=onAxis(original[original.length-1],guide);
    if(original.every(p=>onAxis(p,guide)))return {kind:'unchanged'};
    if(start||end){
      // Canonicalize a coincident endpoint to the exact guide coordinate.
      for(const i of [0,original.length-1])if(onAxis(original[i],guide))original[i][guide.axis==='x'?0:1]=guide.position_cm;
      const mirrored=original.map(reflect).reverse();
      const joined=end?[...original,...mirrored.slice(1)]:[...mirrored,...original.slice(1)];
      const points=joined.filter((p,i)=>!i||!sameVertex(p,joined[i-1]));
      const closed=start&&end&&sameVertex(points[0],points[points.length-1]);
      const polygon=closed?points.slice(0,-1):[];
      shape.type=closed&&validPolygon(polygon)?'polygon':'polyline';
      shape.vertices_cm=shape.type==='polygon'?polygon:points;
      if(shape.type==='polyline'&&!validPolyline(points))return {kind:'invalid'};
      shape.coords=polygonBounds(shape.vertices_cm);
      shape.angle=0;shape.direction=shape.type==='polygon'&&!isContour(source)?'inside':'center';
      shape.layer_id=source.layer_id;shape.shape_id=source.shape_id;
      if(source.contour_origin)shape.contour_origin=structuredClone(source.contour_origin);
      delete shape.radii_cm;
      return withinRange(shape)?{kind:'merge',shape}:{kind:'invalid'};
    }
    const vertices=original.map(reflect);
    if(source.type==='line')shape.coords=[...vertices[0],...vertices[1]];
    else {shape.vertices_cm=vertices;shape.coords=polygonBounds(vertices);}
    shape.angle=source.type==='line'?0:outputAngle;
  }else if(source.type==='polygon'){
    const vertices=(source.vertices_cm??[]).map(reflect);
    if(!validPolygon(vertices))return {kind:'invalid'};
    shape.vertices_cm=vertices;shape.coords=polygonBounds(vertices);shape.angle=outputAngle;
  }else if(source.type==='hole-row'){
    const spec=source.hole_row;if(!spec)return {kind:'invalid'};
    const origin=center(source.coords);
    // Centrally symmetric marks need only a reflected orientation (modulo 180).
    const base=spec.kind==='french'?-45:spec.kind==='diamond'?-Math.atan2(1.8,2.7)*180/Math.PI:0;
    const placements=Array.from({length:spec.count},(_,i)=>{
      const p=spec.placements?.[i],local=p?.position_cm??[(i-(spec.count-1)/2)*spec.spacing_mm/10,0] as Vertex;
      const world=rotate([origin[0]+local[0],origin[1]+local[1]],origin,source.angle);
      return {position_cm:reflect(world),angle:angle360(-source.angle-(p?.angle??0)-2*base)};
    });
    try{Object.assign(shape,createContourHoleRow(spec.kind,spec.spacing_mm,placements),{color:source.color,thickness:source.thickness});}
    catch{return {kind:'invalid'};}
  }else{
    const [l,t,r,b]=bounds(source.coords),c=reflect(center(source.coords)),w=(r-l)/2,h=(b-t)/2;
    shape.coords=[c[0]-w,c[1]-h,c[0]+w,c[1]+h];shape.angle=outputAngle;
    // Reflected local rectangle axes reverse the relevant corner ordering.
    if(source.radii_cm&&source.type==='rectangle'){
      const order=guide.axis==='x'?[1,0,3,2]:[3,2,1,0];
      shape.radii_cm=order.map(i=>source.radii_cm![i]);
    }
  }
  return withinRange(shape)?{kind:'copy',shape}:{kind:'invalid'};
}
