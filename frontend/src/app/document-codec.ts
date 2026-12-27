import {Bounds, CadDocument, Direction, Guide, GuideAxis, Shape, ShapeType, TemplateKind, templateShape} from './document';
import {validLayerName} from './layers';

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ожидался объект');
  return value as Record<string, unknown>;
}
function number(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error('Некорректное числовое значение');
  }
  return value;
}
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) throw new Error('Неизвестное значение');
  return value as T;
}
function identifier(value: unknown): string {
  if (typeof value !== 'string' || !value.length) throw new Error('Некорректный идентификатор');
  return value;
}
function checkFields(value: Record<string, unknown>, fields: readonly string[]): void {
  const unknown=Object.keys(value).filter(key=>!fields.includes(key));
  if (unknown.length) throw new Error('Неизвестные поля проекта: '+unknown.join(', '));
}
/** Validate external JSON before it enters the editor. Version changes require an explicit migration. */
export function decodeDocument(text: string): CadDocument {
  const raw=record(JSON.parse(text));
  if (raw['format'] !== 'LeatherCad' || raw['version'] !== 1) throw new Error('Неподдерживаемый формат проекта');
  checkFields(raw,['format','version','width_cm','height_cm','objects','guides','guide_layer']);
  const width=number(raw['width_cm'],0.000001,100000), height=number(raw['height_cm'],0.000001,100000);
  if (!Array.isArray(raw['objects'])) throw new Error('Некорректный список фигур');
  const objects=raw['objects'].map((entry: unknown): Shape=>{
    const obj=record(entry);
    checkFields(obj,['type','coords','color','thickness','direction','angle','radii_cm','template',
      'shape_id','source_id','offset_mm','offset_outward','layer_id','layer_name','layer_hidden','layer_locked']);
    const type=oneOf<ShapeType>(obj['type'],['rectangle','circle','line']);
    const c=obj['coords'];
    if (!Array.isArray(c) || c.length!==4) throw new Error('Некорректные координаты');
    const coords=c.map(v=>number(v,-1000000,1000000)) as Bounds;
    const color=obj['color'] ?? '#808080';
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Некорректный цвет');
    const shape: Shape={type,coords,color,thickness:number(obj['thickness'] ?? 2,0.000001,100000),
      direction:oneOf<Direction>(obj['direction'] ?? 'inside',['inside','outside','center']),
      angle:((number(obj['angle'] ?? 0,-1e9,1e9)%360)+360)%360};
    if (obj['layer_id'] !== undefined) {
      const id=number(obj['layer_id'],1,Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(id)) throw new Error('Некорректный номер слоя');
      shape.layer_id=id;
    }
    if (obj['layer_name'] !== undefined) {
      if (typeof obj['layer_name'] !== 'string' || !validLayerName(obj['layer_name'])) {
        throw new Error('Некорректное имя слоя');
      }
      shape.layer_name=obj['layer_name'];
    }
    for (const key of ['layer_hidden','layer_locked'] as const) {
      if (obj[key] === undefined) continue;
      if (typeof obj[key] !== 'boolean') throw new Error('Некорректное состояние слоя');
      shape[key]=obj[key];
    }
    if (obj['radii_cm'] !== undefined && type === 'rectangle') {
      const radii=obj['radii_cm'];
      if (!Array.isArray(radii) || radii.length!==4) throw new Error('Некорректные радиусы');
      shape.radii_cm=radii.map(v=>number(v,0,2000000));
    }
    if (obj['template'] !== undefined) {
      const kind=oneOf<TemplateKind>(obj['template'],['card','passport','banknote']);
      if (type !== 'rectangle') throw new Error('Шаблон должен быть прямоугольником');
      const fixed=templateShape(kind,(coords[0]+coords[2])/2,(coords[1]+coords[3])/2);
      Object.assign(shape,fixed,{color,angle:shape.angle,thickness:shape.thickness});
    }
    if (obj['shape_id'] !== undefined) shape.shape_id=identifier(obj['shape_id']);
    if (obj['source_id'] !== undefined) {
      if (!shape.shape_id || shape.template || type === 'line' || typeof obj['offset_outward'] !== 'boolean') {
        throw new Error('Некорректная связь контура');
      }
      shape.source_id=identifier(obj['source_id']);
      shape.offset_mm=number(obj['offset_mm'],0.000001,1000000);
      shape.offset_outward=obj['offset_outward'];
      shape.direction='center';
    }
    return shape;
  });
  const byId=new Map<string,Shape>();
  const layerIds=new Set<number>();
  for (const shape of objects) {
    if (shape.layer_id !== undefined) {
      if (layerIds.has(shape.layer_id)) throw new Error('Повторяющийся номер слоя');
      layerIds.add(shape.layer_id);
    }
    if (!shape.shape_id) continue;
    if (byId.has(shape.shape_id)) throw new Error('Повторяющийся идентификатор');
    byId.set(shape.shape_id,shape);
  }
  for (const shape of objects) {
    const seen=new Set<string>();
    let current=shape;
    while (current.source_id) {
      if (seen.has(current.source_id)) throw new Error('Циклическая связь контуров');
      seen.add(current.source_id);
      const parent=byId.get(current.source_id);
      if (!parent || parent.type!==current.type) throw new Error('Не найдена базовая фигура контура');
      current=parent;
    }
  }
  const doc: CadDocument={format:'LeatherCad',version:1,width_cm:width,height_cm:height,objects};
  if (raw['guides'] !== undefined) {
    if (!Array.isArray(raw['guides'])) throw new Error('Некорректные направляющие');
    doc.guides=raw['guides'].map((entry: unknown): Guide=>{
      const guide=record(entry);
      checkFields(guide,['axis','position_cm']);
      return {axis:oneOf<GuideAxis>(guide['axis'],['x','y']),position_cm:number(guide['position_cm'],-1000000,1000000)};
    });
  }
  if (raw['guide_layer'] !== undefined) {
    const layer=record(raw['guide_layer']);
    checkFields(layer,['hidden','locked']);
    if (typeof layer['hidden']!=='boolean' || typeof layer['locked']!=='boolean') throw new Error('Некорректный слой направляющих');
    doc.guide_layer={hidden:layer['hidden'],locked:layer['locked']};
  }
  return doc;
}

/** Validate the same contract on output before writing a project file. */
export function encodeDocument(document: CadDocument): string {
  const text=JSON.stringify(document,null,2);
  decodeDocument(text);
  return text;
}
