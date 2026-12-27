export type ShapeType = 'rectangle' | 'circle' | 'line';
export type Direction = 'inside' | 'outside' | 'center';
export type TemplateKind = 'card' | 'passport' | 'banknote';
export type Bounds = [number, number, number, number];
export interface Shape {
  layer_id?: number;
  layer_name?: string;
  layer_hidden?: boolean;
  layer_locked?: boolean;
  type: ShapeType;
  coords: Bounds;
  color: string;
  thickness: number;
  direction: Direction;
  angle: number;
  radii_cm?: number[];
  template?: TemplateKind;
  shape_id?: string;
  source_id?: string;
  offset_mm?: number;
  offset_outward?: boolean;
}
export type GuideAxis = 'x' | 'y';
export interface Guide {axis: GuideAxis; position_cm: number;}
/** Fixed topmost, non-geometric layer for ruler guides. */
export interface GuideLayer {hidden: boolean; locked: boolean;}
export interface CadDocument {
  format: 'LeatherCad';
  version: 1;
  width_cm: number;
  height_cm: number;
  objects: Shape[];
  guides?: Guide[];
  guide_layer?: GuideLayer;
}
export const TEMPLATES: Record<TemplateKind, {
  label: string; width: number; height: number; radius: number; color: string;
}> = {
  card: {label: 'Банковская карта', width: 8.56, height: 5.398, radius: 0.3, color: '#c5c9ce'},
  passport: {label: 'Паспорт', width: 12.5, height: 8.8, radius: 0, color: '#684539'},
  banknote: {label: 'Купюра', width: 15.7, height: 6.9, radius: 0, color: '#c68a54'}
};
export function newDocument(width: number, height: number): CadDocument {
  return {format: 'LeatherCad', version: 1, width_cm: width, height_cm: height, objects: []};
}
export function newShape(type: ShapeType, coords: Bounds): Shape {
  return {type, coords, color: '#808080', thickness: 2, direction: 'center', angle: 0};
}
export function templateShape(kind: TemplateKind, x: number, y: number): Shape {
  const t = TEMPLATES[kind];
  return {...newShape('rectangle', [x-t.width/2, y-t.height/2, x+t.width/2, y+t.height/2]),
    template: kind, radii_cm: Array(4).fill(t.radius), color: t.color, direction: 'center'};
}
export function positive(value: number, max = 100000): boolean {
  return Number.isFinite(value) && value > 0 && value <= max;
}
