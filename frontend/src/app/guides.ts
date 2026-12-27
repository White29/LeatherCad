import {Guide, GuideAxis, Shape} from './document';
import {Point, bounds, center, fitRadii, lineEnds, rotate} from './geometry';

/** True extrema of the nominal shape boundary, including rotated rounded arcs. */
export function boundaryLimits(shape: Shape, axis: GuideAxis): [number, number] {
  const component=axis==='x' ? 0 : 1;
  const [l,t,r,b]=bounds(shape.coords), origin=center(shape.coords);
  const a=shape.angle*Math.PI/180;
  if (shape.type==='circle') {
    const rx=(r-l)/2, ry=(b-t)/2;
    const radius=component===0 ? Math.hypot(rx*Math.cos(a),ry*Math.sin(a)) :
      Math.hypot(rx*Math.sin(a),ry*Math.cos(a));
    return [origin[component]-radius,origin[component]+radius];
  }
  let points: Point[];
  if (shape.type==='line') points=lineEnds(shape);
  else {
    const radii=fitRadii(shape.radii_cm ?? [],r-l,b-t);
    const centers: Point[]=[[l+radii[0],t+radii[0]],[r-radii[1],t+radii[1]],
      [r-radii[2],b-radii[2]],[l+radii[3],b-radii[3]]];
    const starts=[Math.PI,1.5*Math.PI,0,0.5*Math.PI];
    const extrema=component===0 ? -a : Math.PI/2-a;
    points=[];
    for (let i=0;i<4;i++) {
      const start=starts[i], end=start+Math.PI/2, rad=radii[i], c=centers[i];
      const angles=[start,end];
      for (const candidate of [extrema,extrema+Math.PI]) {
        const normalized=((candidate-start)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)+start;
        if (normalized<=end) angles.push(normalized);
      }
      for (const angle of angles) points.push(rotate([c[0]+rad*Math.cos(angle),c[1]+rad*Math.sin(angle)],origin,shape.angle));
    }
  }
  const values=points.map(point=>point[component]);
  return [Math.min(...values),Math.max(...values)];
}

/** Snap only to visible, valid boundaries; locked layers are still reference geometry. */
export function snapGuide(axis: GuideAxis, position: number, shapes: Shape[], invalid: ReadonlySet<string>,
  tolerance: number): number {
  let nearest=position, distance=tolerance;
  for (const shape of shapes) {
    if (shape.layer_hidden || invalid.has(shape.shape_id ?? '')) continue;
    for (const edge of boundaryLimits(shape,axis)) {
      const d=Math.abs(edge-position);
      if (d<=distance) {nearest=edge; distance=d;}
    }
  }
  return nearest;
}

/** Find a guide for Alt-drag without stealing regular figure clicks. */
export function hitGuide(guides: readonly Guide[], p: Point, tolerance: number): number | null {
  let result: number | null=null, distance=tolerance;
  guides.forEach((g,i)=>{
    const d=Math.abs(g.position_cm-p[g.axis==='x' ? 0 : 1]);
    if (d<=distance) {result=i; distance=d;}
  });
  return result;
}
