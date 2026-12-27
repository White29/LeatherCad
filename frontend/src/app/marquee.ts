import {Shape} from './document';
import {Point} from './geometry';
import {boundaryLimits} from './guides';

/** Full containment, in model coordinates, independent of drag direction or zoom. */
export function marqueeLayerIds(from: Point,to: Point,shapes: readonly Shape[],invalid: ReadonlySet<string>): Set<number> {
  const left=Math.min(from[0],to[0]),right=Math.max(from[0],to[0]);
  const top=Math.min(from[1],to[1]),bottom=Math.max(from[1],to[1]);
  const ids=new Set<number>(),epsilon=1e-8;
  for (const shape of shapes) {
    if (shape.layer_id===undefined || shape.layer_hidden || shape.layer_locked ||
        invalid.has(shape.shape_id ?? '')) continue;
    const [l,r]=boundaryLimits(shape,'x'),[t,b]=boundaryLimits(shape,'y');
    if (l>=left-epsilon && r<=right+epsilon && t>=top-epsilon && b<=bottom+epsilon) ids.add(shape.layer_id);
  }
  return ids;
}
