import {Shape, TEMPLATES, isEllipse} from './document';

/** Preserve legacy layer numbers and allocate numbers for older or new shapes. */
export function normalizeLayers(shapes: Shape[]): Shape[] {
  let next = Math.max(0, ...shapes.map(s=>s.layer_id ?? 0))+1;
  return shapes.map(s=>({...s, layer_id:s.layer_id ?? next++,
    layer_hidden:s.layer_hidden ?? false, layer_locked:s.layer_locked ?? false}));
}

export function geometryEditable(shape: Shape, shapes: Shape[]): boolean {
  if (shape.layer_hidden || shape.layer_locked) return false;
  const pending=shape.shape_id ? [shape.shape_id] : [];
  const seen=new Set(pending);
  while (pending.length) {
    const id=pending.pop();
    for (const child of shapes) {
      if (child.source_id!==id) continue;
      if (child.layer_locked) return false;
      if (child.shape_id && !seen.has(child.shape_id)) {
        seen.add(child.shape_id); pending.push(child.shape_id);
      }
    }
  }
  return true;
}

export function layerLabel(shape: Shape): string {
  if (shape.layer_name) return shape.layer_name;
  if (shape.template) return TEMPLATES[shape.template].label;
  if (shape.source_id) return 'Контур';
  if (isEllipse(shape)) return 'Эллипс';
  return {rectangle:'Прямоугольник',circle:'Круг',line:'Отрезок',polygon:'Многоугольник',polyline:'Ломаная','hole-row':'Отверстия'}[shape.type];
}

export function validLayerName(name: string): boolean {
  return name.length > 0 && name.length <= 80 && name === name.trim() && !/[\x00-\x1f\x7f]/.test(name);
}

/** Reorder by stable layer IDs, preserving geometry, names, IDs and flags. */
export function reorderLayers(shapes: Shape[], sourceId: number, targetId: number, after: boolean): Shape[] {
  const source=shapes.findIndex(s=>s.layer_id===sourceId);
  if (source<0 || sourceId===targetId || !shapes.some(s=>s.layer_id===targetId)) return shapes;
  const next=shapes.slice();
  const [shape]=next.splice(source,1);
  const target=next.findIndex(s=>s.layer_id===targetId);
  next.splice(target+(after ? 1 : 0),0,shape);
  return next.every((s,i)=>s===shapes[i]) ? shapes : next;
}
