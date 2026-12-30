import {Bounds, CadDocument, Shape} from './document';
import {polygonBounds, offsetPolygon, validPolygon} from './polygon';
import {roundedPolygonLength, roundedPolygonDistance, roundedPolygonContains, offsetPolygonRadii, fitPolygonRadii} from './polygon-fillet';
import {polylineLength, polylineBoundaryDistance, sameVertex, uniquePolylineVertices, validPolyline, closedPolylineVertices} from './polyline';
import {strokeThicknessCm} from './units';
import {holeRowParts} from './holes';

export type Point = [number, number];
export function bounds(coords: Bounds): Bounds {
  const [x1, y1, x2, y2] = coords;
  return [Math.min(x1,x2), Math.min(y1,y2), Math.max(x1,x2), Math.max(y1,y2)];
}
export function center(coords: Bounds): Point {
  return [(coords[0]+coords[2])/2, (coords[1]+coords[3])/2];
}
export function rotate(point: Point, origin: Point, degrees: number): Point {
  const a = degrees * Math.PI / 180;
  const x = point[0]-origin[0], y = point[1]-origin[1];
  return [origin[0]+x*Math.cos(a)-y*Math.sin(a), origin[1]+x*Math.sin(a)+y*Math.cos(a)];
}
export function fitRadii(radii: number[], width: number, height: number): number[] {
  const r = Array.from({length: 4}, (_, i) => Math.max(0, radii[i] ?? 0));
  const limits = [[width,r[0]+r[1]], [height,r[1]+r[2]], [width,r[2]+r[3]], [height,r[3]+r[0]]];
  const scale = Math.min(1, ...limits.filter(([,sum]) => sum > 0).map(([side,sum]) => side/sum));
  return r.map(v => v*Math.max(0,scale));
}
export function corners(shape: Shape): Point[] {
  const [l,t,r,b] = bounds(shape.coords);
  return ([[l,t],[r,t],[r,b],[l,b]] as Point[]).map(p => rotate(p,center(shape.coords),shape.angle));
}
/** Actual fitted rounding at a vertex, in centimetres; a sharp or unsupported corner returns null. */
export function vertexFilletRadius(shape:Shape,index:number):number|null {
  if(!Number.isInteger(index)||index<0||!shape.radii_cm?.[index])return null;
  let radii:number[];
  if(shape.type==='rectangle'){
    const [l,t,r,b]=bounds(shape.coords);
    radii=fitRadii(shape.radii_cm,r-l,b-t);
  }else if(shape.type==='polygon'){
    radii=fitPolygonRadii(shape.vertices_cm??[],shape.radii_cm);
  }else return null;
  const radius=radii[index];
  return radius>1e-8?radius:null;
}
/** Convert the existing four corners to world-space vertices without changing appearance. */
export function rectangleAsPolygon(shape:Shape):Shape|null {
  if(shape.type!=='rectangle')return null;
  const vertices_cm=corners(shape);
  if(!validPolygon(vertices_cm))return null;
  const [l,t,r,b]=bounds(shape.coords);
  const polygon:Shape={...shape,type:'polygon',vertices_cm,coords:polygonBounds(vertices_cm)};
  if(shape.radii_cm)polygon.radii_cm=fitPolygonRadii(vertices_cm,fitRadii(shape.radii_cm,r-l,b-t));
  return polygon;
}
export type VertexRemoval={kind:'invalid'}|{kind:'delete'}|{kind:'replace';shape:Shape};

/** Remove all selected geometric vertices atomically. Two distinct points become a
 * world-space segment; fewer than two are equivalent to deleting the object. */
export function removeShapeVertices(shape:Shape,indices:readonly number[]):VertexRemoval {
  const polygon=shape.type==='rectangle'?rectangleAsPolygon(shape):shape.type==='polygon'?shape:null;
  const points=polygon?.vertices_cm??(shape.type==='polyline'?shape.vertices_cm:shape.type==='line'?lineEnds(shape):null);
  if(!points||shape.template||shape.source_id||!indices.length||
    indices.some(i=>!Number.isInteger(i)||i<0||i>=points.length))return {kind:'invalid'};
  const removed=new Set(indices);
  // A repeated node of an open path is one selectable geometric vertex.
  if(shape.type==='polyline')points.forEach((v,i)=>{if(indices.some(j=>sameVertex(v,points[j])))removed.add(i);});
  let vertices=points.filter((_,i)=>!removed.has(i)).map(v=>[...v] as Point);
  if(shape.type==='polyline')vertices=vertices.filter((v,i,all)=>i===0||!sameVertex(v,all[i-1]));
  const unique=uniquePolylineVertices(vertices);
  if(unique.length<2)return {kind:'delete'};
  if(unique.length===2){
    const next:Shape={...shape,type:'line',coords:[...unique[0],...unique[1]],direction:'center',angle:0};
    delete next.vertices_cm;delete next.radii_cm;
    return {kind:'replace',shape:next};
  }
  if(polygon){
    if(!validPolygon(vertices))return {kind:'invalid'};
    const next:Shape={...polygon,vertices_cm:vertices,coords:polygonBounds(vertices)};
    if(polygon.radii_cm)next.radii_cm=fitPolygonRadii(vertices,polygon.radii_cm.filter((_,i)=>!removed.has(i)));
    return {kind:'replace',shape:next};
  }
  if(shape.type!=='polyline'||!validPolyline(vertices))return {kind:'invalid'};
  const closed=closedPolylineVertices(vertices);
  const next:Shape={...shape,type:closed?'polygon':'polyline',vertices_cm:closed??vertices,
    coords:polygonBounds(closed??vertices),direction:closed?'inside':'center'};
  delete next.radii_cm;
  return {kind:'replace',shape:next};
}

/** All dependent contour IDs, including nested contours but excluding the source. */
export function dependentContourIds(shapes:readonly Shape[],sourceId:string|undefined):Set<string>{
  const ids=new Set<string>();
  if(!sourceId)return ids;
  let changed=true;
  while(changed){
    changed=false;
    for(const shape of shapes){
      if(shape.shape_id&&shape.shape_id!==sourceId&&shape.source_id&&
        (shape.source_id===sourceId||ids.has(shape.source_id))&&!ids.has(shape.shape_id)){
        ids.add(shape.shape_id);changed=true;
      }
    }
  }
  return ids;
}

/** Information uses Set insertion/selection order rather than geometric vertex order. */
export function selectedVertexRadii(shape:Shape,indices:readonly number[]):{order:number;radiusCm:number}[]{
  return indices.flatMap((index,i)=>{
    const radius=vertexFilletRadius(shape,index);
    return radius===null?[]:[{order:i+1,radiusCm:radius}];
  });
}
export function lineEnds(shape: Shape): Point[] {
  const [x1,y1,x2,y2] = shape.coords;
  return ([[x1,y1],[x2,y2]] as Point[]).map(p => rotate(p,center(shape.coords),shape.angle));
}
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx=b[0]-a[0], dy=b[1]-a[1], length=dx*dx+dy*dy;
  const t=length ? Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)) : 0;
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
}
/** Stroke centreline offset in model units. Positive values move it inward. */
export function strokePlacement(shape: Shape, requestedWidth: number): {inset: number; width: number} {
  if (shape.type === 'line' || shape.type==='polyline' || shape.template || shape.direction === 'center') {
    return {inset: 0, width: requestedWidth};
  }
  if (shape.direction === 'outside') return {inset: -requestedWidth / 2, width: requestedWidth};
  const [left, top, right, bottom] = bounds(shape.coords);
  const width = Math.min(requestedWidth, right - left, bottom - top);
  return {inset: width / 2, width};
}
export function lengthCm(shape: Shape): number {
  if(shape.type==='hole-row')return holeRowParts(shape).reduce((sum,s)=>sum+lengthCm(s),0);
  if (shape.type==='polygon') return roundedPolygonLength(shape.vertices_cm ?? [],shape.radii_cm??[]);
  if (shape.type==='polyline') return polylineLength(shape.vertices_cm ?? []);
  const [l,t,r,b] = bounds(shape.coords), w=r-l, h=b-t;
  if (shape.type === 'line') return Math.hypot(w,h);
  if (shape.type === 'circle') {
    const a=w/2, c=h/2;
    if (!a || !c) return 4*Math.max(a,c);
    const q=((a-c)/(a+c))**2;
    return Math.PI*(a+c)*(1+3*q/(10+Math.sqrt(4-3*q)));
  }
  return 2*(w+h)-(2-Math.PI/2)*fitRadii(shape.radii_cm ?? [],w,h).reduce((a,c)=>a+c,0);
}
/** Euclidean distance to an ellipse, including eccentric ellipses and points on its axes. */
export function ellipseBoundaryDistance(x:number,y:number,rx:number,ry:number):number {
  x=Math.abs(x);y=Math.abs(y);
  if(rx<ry)return ellipseBoundaryDistance(y,x,ry,rx);
  if(rx<=0)return Math.hypot(x,y);
  if(ry<=0)return Math.hypot(Math.max(0,x-rx),y);
  if(rx===ry)return Math.abs(Math.hypot(x,y)-rx);
  const u=x/rx,v=y/rx,r=ry/rx,r2=r*r;
  if(v<=1e-15){
    const q=Math.min(1,u/(1-r2));
    return rx*Math.hypot(u-q,v-r*Math.sqrt(Math.max(0,1-q*q)));
  }
  // The closest first-quadrant point satisfies a monotone multiplier equation.
  let lo=-r2,hi=0;
  if(Math.hypot(u,v/r)>1){lo=0;hi=Math.hypot(u,r*v);}
  for(let i=0;i<80;i++){
    const t=(lo+hi)/2;
    if(t===lo||t===hi)break;
    if(Math.hypot(u/(1+t),r*v/(r2+t))>1)lo=t;else hi=t;
  }
  const t=hi;
  return rx*Math.hypot(u-u/(1+t),v-r2*v/(r2+t));
}
export function boundaryDistance(shape: Shape, point: Point): number {
  if(shape.type==='hole-row')return holeRowParts(shape).reduce((nearest,s)=>Math.min(nearest,boundaryDistance(s,point)),Infinity);
  if (shape.type==='polygon') return roundedPolygonDistance(shape.vertices_cm ?? [],shape.radii_cm??[],point);
  if (shape.type==='polyline') return polylineBoundaryDistance(shape.vertices_cm ?? [],point);
  if (shape.type === 'line') {
    const [a,b] = lineEnds(shape);
    return distanceToSegment(point,a,b);
  }
  const [x,y] = rotate(point,center(shape.coords),-shape.angle);
  const [l,t,r,b] = bounds(shape.coords);
  if (shape.type === 'circle') {
    const [cx,cy] = center(shape.coords);
    const rx=(r-l)/2, ry=(b-t)/2;
    return ellipseBoundaryDistance(x-cx,y-cy,rx,ry);
  }
  const radii=fitRadii(shape.radii_cm ?? [],r-l,b-t);
  const vertices: [number,number,number,number][] = [[l,t,1,1],[r,t,-1,1],[r,b,-1,-1],[l,b,1,-1]];
  let distance=Infinity;
  for (let i=0;i<4;i++) {
    const [vx,vy,sx,sy]=vertices[i], rad=radii[i];
    if (rad && (x-vx)*sx < rad && (y-vy)*sy < rad) {
      return Math.abs(Math.hypot(x-vx-sx*rad,y-vy-sy*rad)-rad);
    }
  }
  distance=Math.min(distance,distanceToSegment([x,y],[l+radii[0],t],[r-radii[1],t]));
  distance=Math.min(distance,distanceToSegment([x,y],[r,t+radii[1]],[r,b-radii[2]]));
  distance=Math.min(distance,distanceToSegment([x,y],[r-radii[2],b],[l+radii[3],b]));
  return Math.min(distance,distanceToSegment([x,y],[l,b-radii[3]],[l,t+radii[0]]));
}
/** Distance from the nominal contour or actual painted stroke (never from the filled interior).
 * The caller adds a screen-space tolerance, independent of zoom and saved geometry. */
export function outlinePickDistance(shape:Shape,point:Point):number {
  if(shape.type==='hole-row')return holeRowParts(shape).reduce((nearest,s)=>Math.min(nearest,outlinePickDistance(s,point)),Infinity);
  const nominal=boundaryDistance(shape,point);
  if(shape.template)return nominal;
  const width=strokeThicknessCm(shape.thickness);
  if(shape.type==='line'||shape.type==='polyline'||shape.direction==='center')return Math.max(0,nominal-width/2);
  if(shape.type==='polygon'){
    const inside=roundedPolygonContains(shape.vertices_cm??[],shape.radii_cm??[],point);
    return Math.max(0,nominal-(inside===(shape.direction==='inside')?width:0));
  }
  const stroke=strokePlacement(shape,width),inset=stroke.inset;
  const [l,t,r,b]=bounds(shape.coords);
  const centerline:Shape={...shape,coords:[l+inset,t+inset,r-inset,b-inset]};
  if(shape.radii_cm)centerline.radii_cm=shape.radii_cm.map(v=>Math.max(0,v?v-inset:0));
  return Math.min(nominal,Math.max(0,boundaryDistance(centerline,point)-stroke.width/2));
}

/** Pick the nearest eligible outline; a tie prefers the uppermost layer. */
export function hitOutlineIndex(shapes:readonly Shape[],point:Point,tolerance:number,invalid:ReadonlySet<string>,
  closed=false,exclude=-1,nominalOnly=closed):number {
  let nearest=-1,distance=tolerance;
  shapes.forEach((shape,i)=>{
    if(i===exclude||shape.layer_hidden||shape.layer_locked||invalid.has(shape.shape_id??'')||
       (closed&&(shape.type==='line'||shape.type==='polyline'||shape.type==='hole-row')))return;
    const d=nominalOnly?boundaryDistance(shape,point):outlinePickDistance(shape,point);
    if(d<=distance){nearest=i;distance=d;}
  });
  return nearest;
}
export function offsetShape(source: Shape, offsetMm: number, outward: boolean, thickness: number): Shape {
  if (source.type === 'line' || source.type==='polyline' || source.type==='hole-row' || !Number.isFinite(offsetMm) || offsetMm <= 0 || offsetMm > 1000000 ||
      !Number.isFinite(thickness) || thickness <= 0 || thickness > 100000) throw new Error('Некорректные параметры контура');
  const d=offsetMm/10*(outward ? 1 : -1);
  if (source.type==='polygon') {
    const points=source.vertices_cm??[],vertices_cm=offsetPolygon(points,d);
    const result:Shape={type:'polygon',coords:polygonBounds(vertices_cm),vertices_cm,color:source.color,thickness,direction:'center',angle:source.angle,is_contour:true};
    if(source.radii_cm?.some(r=>r>1e-8)){
      const radii=offsetPolygonRadii(points,source.radii_cm,d),fitted=fitPolygonRadii(vertices_cm,radii);
      if(radii.some((r,i)=>Math.abs(r-fitted[i])>1e-7))throw new Error('Скруглённый контур не помещается');
      result.radii_cm=fitted;
    }
    return result;
  }
  const [l,t,r,b]=bounds(source.coords);
  const w=r-l+2*d, h=b-t+2*d;
  const coords: Bounds=[l-d,t-d,r+d,b+d];
  if (w <= 1e-9 || h <= 1e-9 || coords.some(v=>Math.abs(v)>1000000)) throw new Error('Отступ слишком велик');
  const result: Shape={type:source.type,coords,color:source.color,thickness,direction:'center',angle:source.angle,is_contour:true};
  if (source.type === 'rectangle') {
    const radii=fitRadii(source.radii_cm ?? [],r-l,b-t).map(v=>v>0 ? Math.max(0,v+d) : 0);
    const fitted=fitRadii(radii,w,h);
    if (radii.some((v,i)=>Math.abs(v-fitted[i])>1e-7)) throw new Error('Дуги соседних углов пересекаются');
    result.radii_cm=fitted;
  }
  return result;
}
export function updateContours(doc: CadDocument): Set<string> {
  const byId=new Map(doc.objects.filter(s=>s.shape_id).map(s=>[s.shape_id!,s]));
  const resolved=new Set(doc.objects.filter(s=>s.shape_id && !s.source_id).map(s=>s.shape_id!));
  const invalid=new Set<string>();
  const pending=doc.objects.filter(s=>s.shape_id && s.source_id);
  while (pending.length) {
    let progress=false;
    for (let i=pending.length-1;i>=0;i--) {
      const shape=pending[i], parent=byId.get(shape.source_id!);
      if (!parent || invalid.has(shape.source_id!)) invalid.add(shape.shape_id!);
      else if (resolved.has(shape.source_id!)) {
        try {
          const geometry=offsetShape(parent,shape.offset_mm!,shape.offset_outward!,shape.thickness);
          shape.type=geometry.type;
          shape.coords=geometry.coords;
          if (geometry.vertices_cm) shape.vertices_cm=geometry.vertices_cm;
          else delete shape.vertices_cm;
          shape.angle=geometry.angle;
          shape.direction='center';
          if (geometry.radii_cm) shape.radii_cm=geometry.radii_cm;
          else delete shape.radii_cm;
          resolved.add(shape.shape_id!);
        } catch (error) {
          console.warn('Не удалось пересчитать связанный контур',error);
          invalid.add(shape.shape_id!);
        }
      } else continue;
      pending.splice(i,1);
      progress=true;
    }
    if (!progress) {
      pending.forEach(s=>invalid.add(s.shape_id!));
      break;
    }
  }
  return invalid;
}
