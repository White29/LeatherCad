import {DEFAULT_STROKE_THICKNESS} from './units';
export type ShapeType = 'rectangle' | 'circle' | 'line' | 'polygon' | 'polyline' | 'hole-row';
export type Direction = 'inside' | 'outside' | 'center';
export type TemplateKind = 'card' | 'passport' | 'banknote';
export type Bounds = [number, number, number, number];
export type Vertex = [number, number];
export const HOLE_KINDS=['round','french','diamond'] as const;
export type HoleKind=typeof HOLE_KINDS[number];
/** A single layer owns a complete row, not one layer per individual mark. */
export interface HolePlacement {position_cm:Vertex; angle:number;}
export interface HoleRowSpec {kind:HoleKind; spacing_mm:number; count:number; placements?:HolePlacement[];}
export interface Shape {
  layer_id?: number;
  layer_name?: string;
  layer_hidden?: boolean;
  layer_locked?: boolean;
  type: ShapeType;
  coords: Bounds;
  vertices_cm?: Vertex[];
  color: string;
  thickness: number; // Version-1 persisted stroke width (historical CSS px).
  direction: Direction;
  angle: number;
  radii_cm?: number[];
  template?: TemplateKind;
  shape_id?: string;
  /** Offset/contour provenance survives detachment and trimming. */
  is_contour?: boolean;
  /** Historical origin of a detached contour. Used only by hole fitting, never by live offsets. */
  contour_origin?: {shape_id:string;offset_mm:number;outward:boolean};
  hole_row?: HoleRowSpec;
  source_id?: string;
  offset_mm?: number;
  offset_outward?: boolean;
}
/** Old linked contours are recognizable even before the explicit flag is saved. */
export function isContour(shape:Shape):boolean {
  return shape.type!=='hole-row'&&!shape.template&&(shape.is_contour===true||!!shape.source_id);
}
export type GuideAxis = 'x' | 'y';
export interface Guide {
  axis: GuideAxis; position_cm: number;
  guide_id?: string;
  copy_source_id?: string;
  copy_origin_cm?: number;
}
/** A perpendicular dimension between two identified parallel guides, on the same sheet. */
export interface GuideDimension {
  dimension_id:string;
  first_guide_id:string;
  second_guide_id:string;
  position_cm:number; // Coordinate along the guides, not the measured distance.
}
/** Fixed topmost, non-geometric layer for ruler guides. */
export type GuideStyle = 'solid' | 'dashed' | 'dash-dot';
export interface GuideLayer {hidden: boolean; locked: boolean; color?: string; style?: GuideStyle;}
export const DEFAULT_GUIDE_COLOR='#646464';
export const GUIDE_STYLES:readonly GuideStyle[]=['solid','dashed','dash-dot'];
export function guideAppearance(layer?:GuideLayer):{color:string;style:GuideStyle} {
  return {color:layer?.color??DEFAULT_GUIDE_COLOR,style:layer?.style??'solid'};
}
/** Render-only selection highlight: brighten neutral guides and tint colours toward white. */
export function selectedGuideColor(color:string):string {
  if(color.toLowerCase()===DEFAULT_GUIDE_COLOR)return '#ffffff';
  const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
  const neutral=rgb.every(value=>value===rgb[0]);
  const bright=rgb.map(value=>neutral?Math.min(255,value+71):Math.round(value+(255-value)*0.5));
  return '#'+bright.map(value=>value.toString(16).padStart(2,'0')).join('');
}
export function guideDash(style:GuideStyle):number[] {
  return style==='dashed'?[8,5]:style==='dash-dot'?[8,4,1,4]:[];
}
export interface CadDocument {
  format: 'LeatherCad';
  version: 1;
  width_cm: number;
  height_cm: number;
  objects: Shape[];
  guides?: Guide[];
  guide_dimensions?: GuideDimension[];
  guide_layer?: GuideLayer;
}
/** Circles and ellipses share the same persisted shape type. */
export function isEllipse(shape:Shape):boolean {
  return shape.type==='circle'&&Math.abs(Math.abs(shape.coords[2]-shape.coords[0])-Math.abs(shape.coords[3]-shape.coords[1]))>1e-8;
}
export const TEMPLATES: Record<TemplateKind, {
  label: string; width: number; height: number; radius: number; color: string;
}> = {
  card: {label: 'Банковская карта', width: 8.56, height: 5.398, radius: 0.3, color: '#c5c9ce'},
  passport: {label: 'Паспорт', width: 12.5, height: 8.8, radius: 0, color: '#684539'},
  banknote: {label: 'Купюра', width: 15.7, height: 6.9, radius: 0, color: '#c68a54'}
};
/** Convert user-entered millimetres to the unchanged centimetre document model. */
export function millimetresToCentimetres(mm: number): number {return mm/10;}
/** Display model lengths in mm, retaining 0.001 mm precision without binary tails. */
export function displayMillimetres(cm: number): number {return Number((cm*10).toFixed(3));}
/** Display-only conversion: avoid exposing binary floating-point rounding tails. */
export function templateDimensionsMm(kind: TemplateKind): string {
  const {width,height}=TEMPLATES[kind];
  const mm=(cm:number)=>Number((cm*10).toFixed(2)).toString();
  return mm(width)+' × '+mm(height)+' мм';
}
export function newDocument(width: number, height: number): CadDocument {
  return {format: 'LeatherCad', version: 1, width_cm: width, height_cm: height, objects: []};
}
export const DEFAULT_SHAPE_COLOR='#000000';
export function newShape(type: ShapeType, coords: Bounds): Shape {
  return {type, coords, color: DEFAULT_SHAPE_COLOR, thickness: DEFAULT_STROKE_THICKNESS, direction: type==='line'||type==='polyline' ? 'center' : 'inside', angle: 0};
}
export function templateShape(kind: TemplateKind, x: number, y: number): Shape {
  const t = TEMPLATES[kind];
  return {...newShape('rectangle', [x-t.width/2, y-t.height/2, x+t.width/2, y+t.height/2]),
    template: kind, radii_cm: Array(4).fill(t.radius), color: t.color, direction: 'center'};
}
export function positive(value: number, max = 100000): boolean {
  return Number.isFinite(value) && value > 0 && value <= max;
}
