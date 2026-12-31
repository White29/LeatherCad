import {Bounds, CadDocument, Direction, Guide, GuideAxis, GuideDimension, GUIDE_STYLES, Shape, ShapeType, Vertex, TemplateKind, templateShape} from './document';
import {validLayerName} from './layers';
import {MAX_VERTICES, polygonBounds, validPolygon} from './polygon';
import {validPolyline, closedPolylineVertices} from './polyline';
import {fitPolygonRadii} from './polygon-fillet';
import {HOLE_KINDS, HoleKind, HoleRowSpec} from './document';
import {validHoleRow,holeRowBounds} from './holes';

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
  checkFields(raw,['format','version','width_cm','height_cm','objects','guides','guide_layer','guide_dimensions']);
  const width=number(raw['width_cm'],0.000001,100000), height=number(raw['height_cm'],0.000001,100000);
  if (!Array.isArray(raw['objects'])) throw new Error('Некорректный список фигур');
  const objects=raw['objects'].map((entry: unknown): Shape=>{
    const obj=record(entry);
    checkFields(obj,['type','coords','vertices_cm','color','thickness','direction','angle','radii_cm','template',
      'shape_id','is_contour','contour_origin','hole_row','source_id','offset_mm','offset_outward','layer_id','layer_name','layer_hidden','layer_locked']);
    const type=oneOf<ShapeType>(obj['type'],['rectangle','circle','line','polygon','polyline','hole-row']);
    const c=obj['coords'];
    if (!Array.isArray(c) || c.length!==4) throw new Error('Некорректные координаты');
    const coords=c.map(v=>number(v,-1000000,1000000)) as Bounds;
    const color=obj['color'] ?? '#808080';
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Некорректный цвет');
    const shape: Shape={type,coords,color,thickness:number(obj['thickness'] ?? 2,0.000001,100000),
      direction:oneOf<Direction>(obj['direction'] ?? 'inside',['inside','outside','center']),
      angle:((number(obj['angle'] ?? 0,-1e9,1e9)%360)+360)%360};
    if(type==='hole-row'){
      if(obj['template']!==undefined||obj['source_id']!==undefined||obj['offset_mm']!==undefined||obj['offset_outward']!==undefined||
        obj['radii_cm']!==undefined||obj['vertices_cm']!==undefined||obj['is_contour']===true)throw new Error('Invalid hole row');
      const rawRow=record(obj['hole_row']);
      checkFields(rawRow,['kind','spacing_mm','count','placements']);
      const spec:HoleRowSpec={kind:oneOf<HoleKind>(rawRow['kind'],HOLE_KINDS),
        spacing_mm:number(rawRow['spacing_mm'],rawRow['placements']===undefined?.001:0,rawRow['placements']===undefined?10000:1e8),count:number(rawRow['count'],1,1000)};
      if(rawRow['placements']!==undefined){
        if(!Array.isArray(rawRow['placements'])||rawRow['placements'].length!==spec.count)throw new Error('Invalid hole placements count');
        spec.placements=rawRow['placements'].map((entry:unknown)=>{
          const place=record(entry);checkFields(place,['position_cm','angle']);
          const p=place['position_cm'];
          if(!Array.isArray(p)||p.length!==2)throw new Error('Invalid hole position');
          return {position_cm:[number(p[0],-2e6,2e6),number(p[1],-2e6,2e6)] as Vertex,angle:number(place['angle'],-360,360)};
        });
      }
      if(!validHoleRow(spec))throw new Error('Invalid hole row parameters');
      shape.hole_row=spec;
      const expected=holeRowBounds(spec,[(coords[0]+coords[2])/2,(coords[1]+coords[3])/2]);
      if(coords.some((v,i)=>Math.abs(v-expected[i])>1e-7))throw new Error('Invalid hole row bounds');
      shape.direction='inside';
    }else if(obj['hole_row']!==undefined)throw new Error('Unexpected hole row parameters');
    if (type==='polygon' || type==='polyline') {
      const vertices=obj['vertices_cm'];
      if (!Array.isArray(vertices) || vertices.length<(type==='polygon' ? 3 : 2) || vertices.length>MAX_VERTICES ||
          (type==='polyline'&&obj['radii_cm']!==undefined) || obj['template']!==undefined) throw new Error('Некорректный многоугольник');
      const points=vertices.map((v:unknown):Vertex=>{
        if (!Array.isArray(v)||v.length!==2) throw new Error('Некорректная вершина');
        return [number(v[0],-1000000,1000000),number(v[1],-1000000,1000000)];
      });
      if (!(type==='polygon' ? validPolygon(points) : validPolyline(points))) throw new Error('Некорректные вершины');
      shape.vertices_cm=points;shape.coords=polygonBounds(points);
      if(type==='polygon'&&obj['radii_cm']!==undefined){
        const radii=obj['radii_cm'];
        if(!Array.isArray(radii)||radii.length!==points.length)throw new Error('Некорректные радиусы многоугольника');
        shape.radii_cm=fitPolygonRadii(points,radii.map(v=>number(v,0,2000000)));
      }
      if (type==='polyline') {
        shape.direction='center';
        const closed=closedPolylineVertices(points);
        if(closed){shape.type='polygon';shape.vertices_cm=closed;shape.coords=polygonBounds(closed);}
      }
    } else if (obj['vertices_cm']!==undefined) throw new Error('Вершины допустимы только у многоугольника или ломаной');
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
    if (obj['is_contour'] !== undefined) {
      if(typeof obj['is_contour']!=='boolean'||(shape.template&&obj['is_contour']))throw new Error('Invalid contour flag');
      shape.is_contour=obj['is_contour'];
    }
    if (obj['shape_id'] !== undefined) shape.shape_id=identifier(obj['shape_id']);
    if (obj['source_id'] !== undefined) {
      if (!shape.shape_id || shape.template || type === 'line' || type==='polyline' || type==='hole-row' || typeof obj['offset_outward'] !== 'boolean') {
        throw new Error('Некорректная связь контура');
      }
      shape.source_id=identifier(obj['source_id']);
      shape.is_contour=true;
      shape.offset_mm=number(obj['offset_mm'],0.000001,1000000);
      shape.offset_outward=obj['offset_outward'];
      shape.direction='center';
    }
    if(obj['contour_origin']!==undefined){
      const origin=record(obj['contour_origin']);checkFields(origin,['shape_id','offset_mm','outward']);
      if(!shape.is_contour||shape.template||shape.type==='hole-row'||shape.source_id||typeof origin['outward']!=='boolean')throw new Error('Invalid contour origin');
      const id=identifier(origin['shape_id']);if(id===shape.shape_id)throw new Error('Invalid contour origin');
      shape.contour_origin={shape_id:id,offset_mm:number(origin['offset_mm'],0.000001,1000000),outward:origin['outward']};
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
      checkFields(guide,['axis','position_cm','guide_id','copy_source_id','copy_origin_cm']);
      const result:Guide={axis:oneOf<GuideAxis>(guide['axis'],['x','y']),position_cm:number(guide['position_cm'],-1000000,1000000)};
      if(guide['guide_id']!==undefined)result.guide_id=identifier(guide['guide_id']);
      if(guide['copy_origin_cm']!==undefined){
        if(!result.guide_id)throw new Error('Invalid guide copy identity');
        result.copy_origin_cm=number(guide['copy_origin_cm'],-1000000,1000000);
      }
      if(guide['copy_source_id']!==undefined){
        result.copy_source_id=identifier(guide['copy_source_id']);
        if(result.copy_origin_cm===undefined||result.copy_source_id===result.guide_id)throw new Error('Invalid guide copy source');
      }
      return result;
    });
    const identified=new Map<string,Guide>();
    for(const g of doc.guides){
      if(!g.guide_id)continue;
      if(identified.has(g.guide_id))throw new Error('Duplicate guide identity');
      identified.set(g.guide_id,g);
    }
    for(const g of doc.guides){
      const source=g.copy_source_id&&identified.get(g.copy_source_id);
      if(source&&source.axis!==g.axis)throw new Error('Invalid guide source axis');
      const seen=new Set<string>();
      let current:Guide|undefined=g;
      while(current?.copy_source_id){
        if(seen.has(current.copy_source_id))throw new Error('Cyclic guide copy');
        seen.add(current.copy_source_id);current=identified.get(current.copy_source_id);
      }
    }
  }
  if(raw['guide_dimensions']!==undefined){
    const entries=raw['guide_dimensions'];
    if(!Array.isArray(entries))throw new Error('Invalid guide dimensions');
    const ids=new Set<string>(),guides=new Map((doc.guides??[]).filter(g=>g.guide_id).map(g=>[g.guide_id!,g]));
    doc.guide_dimensions=entries.map((entry:unknown):GuideDimension=>{
      const value=record(entry);
      checkFields(value,['dimension_id','first_guide_id','second_guide_id','position_cm']);
      const id=identifier(value['dimension_id']),first=identifier(value['first_guide_id']),second=identifier(value['second_guide_id']);
      const a=guides.get(first),b=guides.get(second);
      if(ids.has(id)||first===second||!a||!b||a.axis!==b.axis)throw new Error('Invalid guide dimension references');
      ids.add(id);
      return {dimension_id:id,first_guide_id:first,second_guide_id:second,position_cm:number(value['position_cm'],-1000000,1000000)};
    });
  }
  if (raw['guide_layer'] !== undefined) {
    const layer=record(raw['guide_layer']);
    checkFields(layer,['hidden','locked','color','style']);
    if (typeof layer['hidden']!=='boolean' || typeof layer['locked']!=='boolean') throw new Error('Некорректный слой направляющих');
    doc.guide_layer={hidden:layer['hidden'],locked:layer['locked']};
    if (layer['color']!==undefined) {
      if(typeof layer['color']!=='string'||!/^#[0-9a-f]{6}$/i.test(layer['color'])) throw new Error('Invalid guide color');
      doc.guide_layer.color=layer['color'];
    }
    if (layer['style']!==undefined) doc.guide_layer.style=oneOf(layer['style'],GUIDE_STYLES);
  }
  return doc;
}

/** Validate the same contract on output before writing a project file. */
export function encodeDocument(document: CadDocument): string {
  const text=JSON.stringify(document,null,2);
  decodeDocument(text);
  return text;
}
