import type {CadDocument,Shape,Vertex} from './document';
import {MAX_HOLE_COUNT} from './holes';
import {strokeThicknessCm} from './units';
import {bounds,center,fitRadii,lineEnds,offsetShape,outlinePickDistance,boundaryDistance,rotate} from './geometry';
import {geometryEditable} from './layers';
import {polygonBounds,validPolygon} from './polygon';
import {fitPolygonRadii} from './polygon-fillet';
import {validPolyline} from './polyline';
import {measureHolePath,HolePath} from './hole-layout';
import {outline,at} from './outline';

export type HoleFitMode='add'|'remove'|'expand'|'compress';
type FitOption={length_cm:number;delta_mm:number;count:number};
export type HoleStepFit={length_mm:number;spacing_mm:number;count:number|null;add:FitOption|null;remove:FitOption|null};
const EPS_MM=1e-6, EPS_CM=EPS_MM/10;
export function holeStepFit(path:HolePath,spacing:number):HoleStepFit|null {
  if(!Number.isFinite(spacing)||spacing<=0||spacing>100000||path.length_cm<=0)return null;
  const length=path.length_cm*10,q=length/spacing,rounded=Math.round(q),extra=path.closed?0:1;
  const count=rounded>0&&rounded+extra<=MAX_HOLE_COUNT&&Math.abs(length-rounded*spacing)<=EPS_MM?rounded+extra:null;
  const option=(n:number):FitOption|null=>n>=1&&n+extra<=MAX_HOLE_COUNT?{length_cm:n*spacing/10,delta_mm:n*spacing-length,count:n+extra}:null;
  return {length_mm:length,spacing_mm:spacing,count,add:count===null?option(Math.ceil(q)):null,remove:count===null?option(Math.floor(q)):null};
}
export type EdgePick={a:Vertex;b:Vertex;axis:Vertex;cut:number;t:number;index:number};
type PreviewSegment={a:Vertex;b:Vertex};
const dot=(a:Vertex,b:Vertex)=>a[0]*b[0]+a[1]*b[1];
const sub=(a:Vertex,b:Vertex):Vertex=>[a[0]-b[0],a[1]-b[1]];
const interpolate=(a:Vertex,b:Vertex,t:number):Vertex=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
/** Pick the nearest real straight section, never the filled interior or a curved corner. */
export function holeFitEdge(shape:Shape,p:Vertex,tolerance:number):EdgePick|null {
  if(outlinePickDistance(shape,p)>tolerance)return null;
  let best:EdgePick|null=null,min=Infinity;
  outline(shape).segments.forEach((s,index)=>{
    if(s.kind!=='line')return;
    const d=sub(s.b,s.a),length=Math.hypot(...d);if(length<=1e-8)return;
    const axis:Vertex=[d[0]/length,d[1]/length];
    const t=Math.max(0,Math.min(1,dot(sub(p,s.a),axis)/length));
    const distance=Math.hypot(...sub(p,interpolate(s.a,s.b,t)));
    // A very small stroke allowance uses the same nominal outline hit zone.
    if(distance>tolerance+strokeThicknessCm(shape.thickness)/2||distance>=min)return;
    const ct=Math.min(.99,Math.max(.01,t));
    best={a:s.a,b:s.b,axis,cut:dot(interpolate(s.a,s.b,ct),axis),t:ct,index};min=distance;
  });
  return best;
}
type Origin=NonNullable<Shape['contour_origin']>;
type DetachedFit={parent:Shape;nominal:Shape;origin:Origin};
type Family={root:Shape;target:Shape;children:Shape[];detached?:DetachedFit};
function nominalOffset(parent:Shape,origin:Origin,thickness:number):Shape|null {
  try{return offsetShape(parent,origin.offset_mm,origin.outward,thickness);}catch{return null;}
}
/** A knife path is sampled with a 0.02 mm sagitta; compare sharp paths
 * much more strictly so legacy provenance is never inferred by proximity. */
function matchesOffset(target:Shape,nominal:Shape):boolean {
  const segments=outline(target).segments;
  if(!segments.length)return false;
  const curved=outline(nominal).segments.some(s=>s.kind==='arc');
  const tolerance=curved&&target.type==='polyline'?.0021:1e-6;
  return segments.every(s=>[0,.25,.5,.75,1].every(t=>boundaryDistance(nominal,at(s,t))<=tolerance));
}
function resolveDetached(doc:CadDocument,target:Shape):DetachedFit|null|'invalid' {
  if(target.source_id||!target.is_contour)return null;
  if(target.contour_origin){
    const origin=target.contour_origin,parent=doc.objects.find(s=>s.shape_id===origin.shape_id);
    if(!parent)return null; // The source was deleted: keep an independent contour.
    const nominal=nominalOffset(parent,origin,target.thickness);
    return nominal&&matchesOffset(target,nominal)?{parent,nominal,origin}:'invalid';
  }
  // Old detached drawings recorded no origin. Recover it only from an exact,
  // unique offset match. A single straight segment cannot establish ownership.
  const segments=outline(target).segments;
  if(!segments.length||target.type==='line')return null;
  const first=at(segments[0],0);
  const candidates:DetachedFit[]=[];
  for(const parent of doc.objects){
    if(parent===target||!parent.shape_id||parent.template)continue;
    let distances:number[]=[];
    const [l,t,r,b]=bounds(parent.coords),c=center(parent.coords);
    if(parent.type==='rectangle'){
      const [x,y]=rotate(first,c,-parent.angle);
      distances=[l-x,x-r,t-y,y-b];
    }else if(parent.type==='circle'&&target.type==='circle'){
      const [a,d,e,f]=bounds(target.coords);
      const tc=center(target.coords);
      if(Math.hypot(tc[0]-c[0],tc[1]-c[1])>1e-6)continue;
      distances=[((e-a)-(r-l))/2];
    }else continue;
    const unique:number[]=[];
    for(const d of distances){
      if(!Number.isFinite(d)||Math.abs(d)<1e-7||unique.some(v=>Math.abs(v-d)<1e-7))continue;
      unique.push(d);
      const origin={shape_id:parent.shape_id,offset_mm:Number((Math.abs(d)*10).toFixed(8)),outward:d>0};
      const nominal=nominalOffset(parent,origin,target.thickness);
      if(!nominal||!matchesOffset(target,nominal))continue;
      // Require two non-parallel edges for a legacy open shape. A coincident
      // straight line alone could belong to countless unrelated patterns.
      if(target.type==='polyline'){
        const edges=segments.filter(s=>s.kind==='line');
        if(!edges.some(a=>edges.some(b=>Math.abs((a.b[0]-a.a[0])*(b.b[1]-b.a[1])-(a.b[1]-a.a[1])*(b.b[0]-b.a[0]))>1e-7)))continue;
      }
      candidates.push({parent,nominal,origin});
    }
  }
  return candidates.length===1?candidates[0]:candidates.length>1?'invalid':null;
}
function family(doc:CadDocument,layerId:number):Family|null {
  const target=doc.objects.find(s=>s.layer_id===layerId);
  if(!target||!geometryEditable(target,doc.objects))return null;
  const byId=new Map(doc.objects.filter(s=>s.shape_id).map(s=>[s.shape_id!,s]));
  const detached=resolveDetached(doc,target);if(detached==='invalid')return null;
  let root=detached?.parent??target;const visited=new Set<Shape>();
  while(root.source_id){
    if(visited.has(root))return null;visited.add(root);
    const p=byId.get(root.source_id);if(!p)return null;root=p;
  }
  if((detached&&root===target)||root.template||root.type==='hole-row'||!geometryEditable(root,doc.objects))return null;
  const children:Shape[]=[],ids=new Set([root.shape_id,detached?target.shape_id:undefined].filter((id):id is string=>!!id));
  let changed=true;
  while(changed){
    changed=false;
    for(const s of doc.objects){
      if(s.source_id&&ids.has(s.source_id)&&!children.includes(s)){
        children.push(s);if(s.shape_id)ids.add(s.shape_id);changed=true;
      }
    }
  }
  if(detached&&children.includes(target))return null;
  return {root,target,children,detached:detached??undefined};
}
export function canFitHoleContour(doc:CadDocument,layerId:number):boolean {return family(doc,layerId)!==null;}
function transform(shape:Shape,amount:number,uniform:boolean,edge:EdgePick|null,scaleCenter?:Vertex):Shape|null {
  const next={...shape},c=scaleCenter??center(shape.coords);
  const old=measureHolePath(shape);if(!old)return null;
  const factor=1+amount/old.length_cm;
  if(uniform&&factor<=1e-9)return null;
  const move=(p:Vertex):Vertex=>{
    if(uniform)return [c[0]+(p[0]-c[0])*factor,c[1]+(p[1]-c[1])*factor];
    const e=edge!,sign=dot(p,e.axis)>=e.cut?1:-1;
    return [p[0]+e.axis[0]*amount*sign/2,p[1]+e.axis[1]*amount*sign/2];
  };
  if(shape.type==='polygon'||shape.type==='polyline'){
    const vertices=(shape.vertices_cm??[]).map(move);
    if(!(shape.type==='polygon'?validPolygon(vertices):validPolyline(vertices)))return null;
    next.vertices_cm=vertices;next.coords=polygonBounds(vertices);
    if(shape.radii_cm){
      const desired=shape.radii_cm.map(r=>uniform?r*factor:r),fitted=fitPolygonRadii(vertices,desired);
      if(fitted.some((r,i)=>Math.abs(r-desired[i])>1e-7))return null;
      next.radii_cm=fitted;
    }
  }else if(shape.type==='line'){
    const [a,b]=lineEnds(shape),points=[move(a),move(b)];
    if(!validPolyline(points)||old.length_cm+amount<=1e-8)return null;
    next.coords=[...points[0],...points[1]];next.angle=0;
  }else {
    const [l,t,r,b]=bounds(shape.coords);let w=r-l,h=b-t;
    if(uniform){w*=factor;h*=factor;}
    else {
      if(shape.type==='circle'||!edge)return null;
      const rad=shape.angle*Math.PI/180,local:Vertex=[Math.cos(rad),Math.sin(rad)];
      if(Math.abs(dot(local,edge.axis))>=Math.SQRT1_2)w+=amount;else h+=amount;
    }
    if(w<=1e-8||h<=1e-8)return null;
    const origin=uniform?move(center(shape.coords)):c;
    next.coords=[origin[0]-w/2,origin[1]-h/2,origin[0]+w/2,origin[1]+h/2];
    if(shape.radii_cm){
      const desired=shape.radii_cm.map(r=>uniform?r*factor:r),fitted=fitRadii(desired,w,h);
      if(fitted.some((r,i)=>Math.abs(r-desired[i])>1e-7))return null;
      next.radii_cm=fitted;
    }
  }
  if(next.coords.some(v=>!Number.isFinite(v)||Math.abs(v)>1000000))return null;
  return next;
}
type Candidate={objects:Shape[];target:Shape;length:number};
function rebuildFamily(doc:CadDocument,f:Family,root:Shape,detachedTarget?:Shape):Candidate|null {
  const replacements=new Map<Shape,Shape>([[f.root,root]]),byId=new Map<string,Shape>();
  if(root.shape_id)byId.set(root.shape_id,root);
  if(f.detached&&detachedTarget?.shape_id)byId.set(detachedTarget.shape_id,detachedTarget);
  try{
    for(const child of f.children){
      const parent=byId.get(child.source_id!);if(!parent)return null;
      const geometry=offsetShape(parent,child.offset_mm!,child.offset_outward!,child.thickness);
      const next:Shape={...child,...geometry,color:child.color,vertices_cm:geometry.vertices_cm,radii_cm:geometry.radii_cm};
      replacements.set(child,next);if(next.shape_id)byId.set(next.shape_id,next);
    }
  }catch{return null;}
  if(f.detached){
    const parent=byId.get(f.detached.origin.shape_id);
    const nominal=parent&&nominalOffset(parent,f.detached.origin,f.target.thickness);
    if(!detachedTarget||!nominal||!matchesOffset(detachedTarget,nominal))return null;
    replacements.set(f.target,{...detachedTarget,contour_origin:f.detached.origin});
  }
  const target=replacements.get(f.target);if(!target)return null;
  const path=measureHolePath(target);if(!path)return null;
  return {objects:doc.objects.map(s=>replacements.get(s)??s),target,length:path.length_cm};
}
function evaluateFamily(doc:CadDocument,f:Family,amount:number,uniform:boolean,edge:EdgePick|null):Candidate|null {
  const root=transform(f.root,amount,uniform,edge);
  const detachedTarget=f.detached?transform(f.target,amount,uniform,edge):undefined;
  return root?rebuildFamily(doc,f,root,detachedTarget??undefined):null;
}
/** Uniform scaling belongs to the chosen contour, not just its base. Invert
 * every offset on the route to the root, then regenerate the whole family. */
function uniformFamily(doc:CadDocument,f:Family,delta:number):Candidate|null {
  const desired=transform(f.target,delta,true,null,f.detached?center(f.detached.nominal.coords):undefined);if(!desired)return null;
  let geometry=desired,child=f.target;
  if(f.detached){
    const path=measureHolePath(f.target),full=measureHolePath(f.detached.nominal);
    if(!path||!full)return null;
    const fullDesired=transform(f.detached.nominal,delta*full.length_cm/path.length_cm,true,null);
    if(!fullDesired)return null;
    geometry=fullDesired;
    child={...f.target,source_id:f.detached.origin.shape_id,offset_mm:f.detached.origin.offset_mm,offset_outward:f.detached.origin.outward};
  }
  const byId=new Map(doc.objects.filter(s=>s.shape_id).map(s=>[s.shape_id!,s]));
  try{
    while(child.source_id){
      const parent=byId.get(child.source_id);if(!parent)return null;
      const inverse=offsetShape(geometry,child.offset_mm!,!child.offset_outward,parent.thickness);
      // A radius erased by an inward offset is not uniquely invertible. Keep
      // the original parent rounding where it remains compatible.
      if(inverse.radii_cm&&parent.radii_cm&&geometry.radii_cm)
        inverse.radii_cm=inverse.radii_cm.map((r,i)=>geometry.radii_cm![i]<=1e-8?(parent.radii_cm![i]??r):r);
      geometry={...parent,coords:inverse.coords,vertices_cm:inverse.vertices_cm,radii_cm:inverse.radii_cm,angle:inverse.angle};
      child=parent;
    }
  }catch{return null;}
  const result=rebuildFamily(doc,f,geometry,f.detached?desired:undefined);
  if(!result)return null;
  const actual=result.target,close=(a:number,b:number)=>Math.abs(a-b)<=EPS_CM/2;
  if(actual.coords.some((v,i)=>!close(v,desired.coords[i]))||
    (desired.vertices_cm??[]).some((v,i)=>!actual.vertices_cm?.[i]||v.some((x,j)=>!close(x,actual.vertices_cm![i][j])))||
    (desired.radii_cm??[]).some((v,i)=>!close(v,actual.radii_cm?.[i]??0)))return null;
  return result;
}
export type HoleAdjustment={objects:Shape[];contour:Shape;preview:PreviewSegment[];delta_mm:number;length_cm:number};
/** Solve against regenerated offsets, not an assumed perimeter. Never detach or change the offset. */
export function fitHoleContour(doc:CadDocument,layerId:number,targetLength:number,mode:HoleFitMode,edge:EdgePick|null=null):HoleAdjustment|null {
  const f=family(doc,layerId);if(!f||targetLength<=0||!Number.isFinite(targetLength))return null;
  const path=measureHolePath(f.target);if(!path)return null;
  const delta=targetLength-path.length_cm,sign=Math.sign(delta);
  if(Math.abs(delta)<=EPS_CM||((mode==='add'||mode==='expand')?sign<=0:sign>=0))return null;
  const uniform=mode==='expand'||mode==='compress'||f.target.type==='circle';
  if(!uniform&&!edge)return null;
  if(uniform){
    const solved=uniformFamily(doc,f,delta);
    if(!solved||Math.abs(solved.length-targetLength)>EPS_CM/2)return null;
    return {objects:solved.objects,contour:solved.target,preview:[],delta_mm:delta*10,length_cm:solved.length};
  }
  // Bracket in units of physical geometry, then converge on actual contour length.
  let lo=0,hi=Math.max(Math.abs(delta),1e-8),best:Candidate|null=null,bestError=Infinity;
  const evalAt=(x:number)=>evaluateFamily(doc,f,sign*x,uniform,edge);
  const record=(candidate:Candidate)=>{const err=Math.abs(candidate.length-targetLength);if(err<bestError){best=candidate;bestError=err;}};
  for(let i=0;i<32;i++){
    const c=evalAt(hi);
    if(!c)break;
    record(c);
    if(sign*(c.length-targetLength)>=0)break;
    lo=hi;hi*=2;
  }
  for(let i=0;i<48&&bestError>EPS_CM/4;i++){
    const mid=(lo+hi)/2,c=evalAt(mid);
    if(!c){hi=mid;continue;}
    record(c);
    if(sign*(c.length-targetLength)>=0)hi=mid;else lo=mid;
  }
  const solved=best as Candidate|null;
  if(!solved||bestError>EPS_CM/2)return null;
  const preview:PreviewSegment[]=[];
  if(!uniform&&edge){
    const original=outline(f.target).segments,updated=outline(solved.target).segments;
    // The projected cut crosses the chosen and opposite edges. Show the actual
    // length change on each affected straight section, centred at that cut.
    const affected=original.flatMap((s,i)=>{
      if(s.kind!=='line')return [];
      const a=dot(s.a,edge.axis),b=dot(s.b,edge.axis);
      if(Math.abs(b-a)<1e-8)return [];
      const t=(edge.cut-a)/(b-a);
      if(i!==edge.index&&(t<0||t>1))return [];
      const length=Math.hypot(...sub(s.b,s.a)),n=updated[i];
      const change=original.length===updated.length&&n?.kind==='line'?Math.abs(Math.hypot(...sub(n.b,n.a))-length):0;
      return [{s,t:i===edge.index?edge.t:t,length,change}];
    });
    for(const item of affected){
      const width=Math.min(item.length,item.change>EPS_CM?item.change:Math.abs(delta)/Math.max(1,affected.length));
      const half=width/item.length/2,at=Math.max(half,Math.min(1-half,item.t));
      preview.push({a:interpolate(item.s.a,item.s.b,at-half),b:interpolate(item.s.a,item.s.b,at+half)});
    }
  }
  return {objects:solved.objects,contour:solved.target,preview,delta_mm:delta*10,length_cm:solved.length};
}
