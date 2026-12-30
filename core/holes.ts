import {Bounds, Vertex, Shape, HoleKind, HoleRowSpec, HolePlacement, HOLE_KINDS, DEFAULT_SHAPE_COLOR} from './document';
import {DEFAULT_CONTOUR_THICKNESS} from './units';

export const MAX_HOLE_COUNT=1000;
export const MAX_HOLE_SPACING_MM=10000;
export const DEFAULT_HOLE_ROW:HoleRowSpec={kind:'round',spacing_mm:4,count:5};
export const HOLE_LABELS:Record<HoleKind,string>={round:'Высечной',french:'Французский',diamond:'Ромбовидный'};
export function validHoleRow(spec:HoleRowSpec):boolean {
  if(!HOLE_KINDS.includes(spec.kind)||!Number.isInteger(spec.count)||spec.count<1||spec.count>MAX_HOLE_COUNT||
    !Number.isFinite(spec.spacing_mm))return false;
  if(spec.placements===undefined)return spec.spacing_mm>=.001&&spec.spacing_mm<=MAX_HOLE_SPACING_MM;
  return Array.isArray(spec.placements)&&spec.placements.length===spec.count&&spec.spacing_mm>=0&&spec.spacing_mm<=1e8&&
    (spec.count===1||spec.spacing_mm>0)&&spec.placements.every(p=>Array.isArray(p.position_cm)&&p.position_cm.length===2&&
      p.position_cm.every(v=>Number.isFinite(v)&&Math.abs(v)<=2e6)&&Number.isFinite(p.angle)&&Math.abs(p.angle)<=360);
}
const circleRadius=.05; // 1 mm diameter
const frenchHalf=.1/Math.sqrt(2); // 2 mm at -45 degrees
const longHalf=.135,shortHalf=.09;
const tilt=Math.atan2(shortHalf,longHalf);
// The long diagonal rises toward the right. Two opposite edges are horizontal.
const diamond:Vertex[]=[
  [longHalf*Math.cos(tilt),-longHalf*Math.sin(tilt)],
  [shortHalf*Math.sin(tilt),shortHalf*Math.cos(tilt)],
  [-longHalf*Math.cos(tilt),longHalf*Math.sin(tilt)],
  [-shortHalf*Math.sin(tilt),-shortHalf*Math.cos(tilt)]
];
const extent=(kind:HoleKind):Vertex=>kind==='round'?[circleRadius,circleRadius]:
  kind==='french'?[frenchHalf,frenchHalf]:[Math.max(...diamond.map(p=>Math.abs(p[0]))),Math.max(...diamond.map(p=>Math.abs(p[1])))];
export function holeRowBounds(spec:HoleRowSpec,origin:Vertex):Bounds {
  if(spec.placements){
    const boxes=spec.placements.map(p=>{
      const [x,y]=p.position_cm;
      if(spec.kind==='round')return [x-circleRadius,y-circleRadius,x+circleRadius,y+circleRadius] as Bounds;
      const shape=spec.kind==='french'?[[-frenchHalf,frenchHalf],[frenchHalf,-frenchHalf]] as Vertex[]:diamond;
      return boundsOf(shape.map(v=>{const [a,b]=rotateLocal(v,p.angle);return [x+a,y+b];}));
    });
    return [origin[0]+Math.min(...boxes.map(v=>v[0])),origin[1]+Math.min(...boxes.map(v=>v[1])),
      origin[0]+Math.max(...boxes.map(v=>v[2])),origin[1]+Math.max(...boxes.map(v=>v[3]))];
  }
  const [rx,ry]=extent(spec.kind),halfRun=(spec.count-1)*spec.spacing_mm/20;
  return [origin[0]-halfRun-rx,origin[1]-ry,origin[0]+halfRun+rx,origin[1]+ry];
}
export function createHoleRow(spec:HoleRowSpec,origin:Vertex):Shape {
  if(!validHoleRow(spec))throw new Error('Некорректные параметры отверстий');
  return {type:'hole-row',hole_row:structuredClone(spec),coords:holeRowBounds(spec,origin),angle:0,
    color:DEFAULT_SHAPE_COLOR,thickness:DEFAULT_CONTOUR_THICKNESS,direction:'inside'};
}
function rotateLocal(p:Vertex,angle:number):Vertex {
  const rad=angle*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
  return [p[0]*c-p[1]*s,p[0]*s+p[1]*c];
}
function boundsOf(points:Vertex[]):Bounds {
  return [Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
}
/** Convert world placements to a stable, centred layer-local representation. */
export function createContourHoleRow(kind:HoleKind,spacing_mm:number,placements:HolePlacement[]):Shape {
  const spec:HoleRowSpec={kind,spacing_mm,count:placements.length,placements};
  if(!validHoleRow(spec))throw new Error('Invalid contour hole row');
  const box=holeRowBounds(spec,[0,0]),origin:Vertex=[(box[0]+box[2])/2,(box[1]+box[3])/2];
  return createHoleRow({...spec,placements:placements.map(p=>({position_cm:[p.position_cm[0]-origin[0],p.position_cm[1]-origin[1]],angle:p.angle}))},origin);
}
/** Derive individual marks in world coordinates. They are never distinct persisted layers. */
export function holeRowParts(row:Shape):Shape[] {
  const spec=row.hole_row;
  if(row.type!=='hole-row'||!spec||!validHoleRow(spec))return [];
  const cx=(row.coords[0]+row.coords[2])/2,cy=(row.coords[1]+row.coords[3])/2;
  const style={color:row.color,thickness:row.thickness,angle:0};
  return Array.from({length:spec.count},(_,i):Shape=>{
    const placement=spec.placements?.[i],offset:Vertex=placement?.position_cm??[(i-(spec.count-1)/2)*spec.spacing_mm/10,0];
    const world=(p:Vertex):Vertex=>{
      const [a,b]=rotateLocal(p,placement?.angle??0),[x,y]=rotateLocal([offset[0]+a,offset[1]+b],row.angle);
      return [cx+x,cy+y];
    };
    if(spec.kind==='round'){
      const [x,y]=world([0,0]);
      return {...style,type:'circle',direction:'inside',coords:[x-circleRadius,y-circleRadius,x+circleRadius,y+circleRadius]};
    }
    if(spec.kind==='french'){
      const a=world([-frenchHalf,frenchHalf]),b=world([frenchHalf,-frenchHalf]);
      return {...style,type:'line',direction:'center',coords:[...a,...b]};
    }
    const vertices_cm=diamond.map(world);
    return {...style,type:'polygon',direction:'inside',coords:boundsOf(vertices_cm),vertices_cm};
  });
}
