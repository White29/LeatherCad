const {test}=require('node:test');
const assert=require('node:assert/strict');
const {polygonBounds,polygonLength,validPolygon,snapPolygonVertex,nearestVertexIndex,vertexSelectionAfterClick,insertPolygonVertex,offsetPolygon,polygonContains}=require('../.contract-build/core/polygon.js');
const {newShape,newDocument}=require('../.contract-build/core/document.js');
const {corners,rectangleAsPolygon,removeShapeVertices,dependentContourIds,selectedVertexRadii,vertexFilletRadius,boundaryDistance,lengthCm,offsetShape,updateContours}=require('../.contract-build/core/geometry.js');
const {boundaryLimits}=require('../.contract-build/core/guides.js');
const {marqueeLayerIds}=require('../.contract-build/core/marquee.js');
const {decodeDocument,encodeDocument}=require('../.contract-build/core/document-codec.js');
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,actual+' != '+expected);
const rect=[[0,0],[10,0],[10,6],[0,6]];
const make=(points,extra={})=>({...newShape('polygon',polygonBounds(points)),vertices_cm:points,...extra});
test('insert a projected edge point without moving a rotated rectangle or changing length',()=>{
  const shape={...newShape('rectangle',[0,0,10,6]),angle:30},points=corners(shape);
  const mid=[(points[0][0]+points[1][0])/2,(points[0][1]+points[1][1])/2];
  const next=insertPolygonVertex(points,mid,0.2);
  assert.equal(next.length,5);
  assert.deepEqual(next.filter((v,i)=>i!==1),points);
  close(next[1][0],mid[0]);close(next[1][1],mid[1]);
  close(polygonLength(next),32);
  assert.equal(insertPolygonVertex(rect,[0,0],.2),null);
  assert.equal(insertPolygonVertex(rect,[5,3],.2),null);
});
test('rectangle corner conversion preserves four world vertices, radii, appearance and linked offsets',()=>{
  const base={...newShape('rectangle',[0,0,10,6]),angle:30,radii_cm:[1,.5,1.5,0],layer_id:3,layer_name:'Base',shape_id:'base'};
  const polygon=rectangleAsPolygon(base);
  assert.equal(polygon.type,'polygon');assert.deepEqual(polygon.vertices_cm,corners(base));
  assert.equal(polygon.vertices_cm.length,4);assert.deepEqual(polygon.radii_cm,base.radii_cm);
  assert.equal(polygon.layer_id,base.layer_id);assert.equal(polygon.layer_name,base.layer_name);
  assert.equal(polygon.direction,base.direction);assert.equal(polygon.color,base.color);assert.equal(polygon.angle,base.angle);
  close(lengthCm(polygon),lengthCm(base));
  for (const axis of ['x','y'])boundaryLimits(polygon,axis).forEach((v,i)=>close(v,boundaryLimits(base,axis)[i]));
  const child={...offsetShape(base,2,true,2),source_id:'base',shape_id:'child',layer_id:4,offset_mm:2,offset_outward:true};
  const doc={...newDocument(20,20),objects:[polygon,rectangleAsPolygon(child)]};
  assert.equal(updateContours(doc).size,0);
  close(lengthCm(doc.objects[1]),lengthCm(child));
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
  assert.equal(rectangleAsPolygon(newShape('rectangle',[0,0,0,3])),null);
  assert.equal(rectangleAsPolygon(newShape('circle',[0,0,3,3])),null);
});
test('free vertices form a new outline without changing other vertices',()=>{
  const inserted=insertPolygonVertex(rect,[5,-.05],.2);
  assert.deepEqual(inserted,[[0,0],[5,0],[10,0],[10,6],[0,6]]);
  const moved=inserted.map(v=>v.slice());moved[1]=[5,-2];
  assert.ok(validPolygon(moved));assert.deepEqual(moved.filter((v,i)=>i!==1),rect);
  const s=make(moved,{layer_id:9});
  assert.deepEqual(s.coords,[0,-2,10,6]);
  close(lengthCm(s),2*Math.hypot(5,2)+10+12);
  close(boundaryDistance(s,[5,-2]),0);
  assert.ok(polygonContains(moved,[5,-1]));
  assert.deepEqual(boundaryLimits(s,'y'),[-2,6]);
  assert.deepEqual([...marqueeLayerIds([-1,-3],[11,7],[s],new Set())],[9]);
  assert.deepEqual([...marqueeLayerIds([-1,0],[11,7],[s],new Set())],[]);
  assert.equal(validPolygon([[0,0],[10,6],[10,0],[0,6]]),false);
  assert.equal(validPolygon([[0,0],[4,0],[2,0],[10,6],[0,6]]),false);
});
test('polygon vertex edits align independently to other vertices on both axes with real guides first',()=>{
  const points=[[2,2],[10,0],[12,8],[0,10]];
  const real=(point,snappedX=false,snappedY=false)=>({point,snappedX,snappedY});
  const snap=(point,tol=.5)=>snapPolygonVertex(points,0,real(point),tol);
  const vertical=snap([.2,3]);assert.deepEqual(vertical.point,[0,3]);
  assert.deepEqual(vertical.alignment,[{axis:'x',position_cm:0}]);
  const horizontal=snap([3,.3]);assert.deepEqual(horizontal.point,[3,0]);
  assert.deepEqual(horizontal.alignment,[{axis:'y',position_cm:0}]);
  const both=snap([.2,.3]);assert.deepEqual(both.point,[0,0]);assert.equal(both.alignment.length,2);
  assert.deepEqual(both.vertices.slice(1),points.slice(1));
  assert.deepEqual(snap([.7,.8]).point,[.7,.8]);assert.deepEqual(snap([.7,.8]).alignment,[]);
  assert.deepEqual(snap([2.1,2.1]).alignment,[]); // the dragged vertex is never a reference
  const mixed=snapPolygonVertex(points,0,real([.2,.3],true,false),.5);
  assert.deepEqual(mixed.point,[.2,0]);assert.deepEqual(mixed.alignment,[{axis:'y',position_cm:0}]);
  const realBoth=snapPolygonVertex(points,0,real([.2,.3],true,true),.5);
  assert.deepEqual(realBoth.point,[.2,.3]);assert.deepEqual(realBoth.alignment,[]);
  // A virtual intersection with an existing vertex would collapse the shape;
  // fall back to a safe single axis or free position.
  const nearOther=snap([9.8,.2]);assert.ok(nearOther);assert.ok(validPolygon(nearOther.vertices));
  assert.notDeepEqual(nearOther.point,points[1]);assert.ok(nearOther.alignment.length<2);
});
test('miter offsets follow new vertices; impossible inner contours are rejected',()=>{
  const inserted=insertPolygonVertex(rect,[5,0],.2);
  assert.deepEqual(polygonBounds(offsetPolygon(inserted,1)),[-1,-1,11,7]);
  assert.deepEqual(polygonBounds(offsetPolygon(inserted,-1)),[1,1,9,5]);
  assert.throws(()=>offsetPolygon(inserted,-4));
  const concave=[[0,0],[5,2],[10,0],[10,6],[0,6]];
  const outer=offsetPolygon(concave,.3),inner=offsetPolygon(concave,-.3);
  assert.ok(validPolygon(outer));assert.ok(validPolygon(inner));
  assert.ok(polygonContains(outer,[5,2]));
});
test('linked polygon contours update and invalid offsets become valid again',()=>{
  const base=make(rect,{shape_id:'base',layer_id:1});
  const child={...offsetShape(base,10,true,2),source_id:'base',shape_id:'child',layer_id:2,offset_mm:10,offset_outward:true};
  const doc={...newDocument(20,20),objects:[base,child]};
  assert.deepEqual(child.coords,[-1,-1,11,7]);
  base.vertices_cm=[[0,0],[5,-2],[10,0],[10,6],[0,6]];base.coords=polygonBounds(base.vertices_cm);
  assert.equal(updateContours(doc).size,0);
  assert.ok(child.coords[1]<-2);
  assert.equal(child.vertices_cm.length,5);
  child.offset_outward=false;child.offset_mm=100;
  const old=child.vertices_cm;assert.ok(updateContours(doc).has('child'));assert.strictEqual(child.vertices_cm,old);
  child.offset_mm=1;assert.equal(updateContours(doc).size,0);
  assert.ok(validPolygon(child.vertices_cm));
});
test('polygon documents persist exact vertices, reject malformed or self-crossing geometry',()=>{
  const shape=make([[0,0],[5,-1],[10,0],[10,6],[0,6]],{layer_id:1,layer_name:'Modified',angle:30});
  const doc={...newDocument(20,20),objects:[shape]};
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
  for (const bad of [[],[[0,0],[1,1],[9,9]],[[0,0],[10,6],[0,6],[10,0]],[[1,2],[1,2],[4,6]]])
    assert.throws(()=>decodeDocument(JSON.stringify({...doc,objects:[{...shape,vertices_cm:bad}]})));
  assert.throws(()=>decodeDocument(JSON.stringify({...doc,objects:[{...shape,type:'rectangle'}]})));
});

test('tangent polygon fillets preserve vertices and compute exact arc length, hit and bounds',()=>{
  const {fitPolygonRadii,roundedPolygonCorners,roundedPolygonLength,roundedPolygonDistance,roundedPolygonContains,roundedPolygonLimits}=require('../.contract-build/core/polygon-fillet.js');
  const points=[[0,0],[4,0],[4,3],[0,3]],r=[1,0,0,0],c=roundedPolygonCorners(points,r)[0];
  const approx=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
  approx(c.enter[0],0);approx(c.enter[1],1);approx(c.exit[0],1);approx(c.exit[1],0);
  approx(c.center[0],1);approx(c.center[1],1);approx(c.sweep,Math.PI/2);
  approx(roundedPolygonLength(points,r),14-2+Math.PI/2);
  approx(roundedPolygonDistance(points,r,[1-Math.SQRT1_2,1-Math.SQRT1_2]),0);
  assert.equal(roundedPolygonContains(points,r,[.05,.05]),false);
  assert.equal(roundedPolygonContains(points,r,[.5,.5]),true);
  assert.deepEqual(roundedPolygonLimits(points,r,0),[0,4]);
  const fitted=fitPolygonRadii(points,[9,9,9,9]);for(const x of fitted)approx(x,1.5);
  const concave=[[0,0],[5,0],[5,2],[2,2],[2,5],[0,5]],arc=roundedPolygonCorners(concave,[0,0,0,.5,0,0])[3];
  assert.ok(arc.sweep<0);approx(arc.radius,.5);
  assert.equal(roundedPolygonContains(concave,[0,0,0,.5,0,0],[2.05,2.05]),true);
  const rev=points.slice().reverse(),reverse=roundedPolygonCorners(rev,[0,0,0,1])[3];approx(reverse.sweep,-Math.PI/2);
});
test('polygon fillet persists, offsets and preserves corner identity when inserting a vertex',()=>{
  const {fitPolygonRadii,roundedPolygonLength,insertRoundedPolygonVertex}=require('../.contract-build/core/polygon-fillet.js');
  const {newShape,newDocument}=require('../.contract-build/core/document.js');
  const {decodeDocument,encodeDocument}=require('../.contract-build/core/document-codec.js');
  const {lengthCm,offsetShape,updateContours}=require('../.contract-build/core/geometry.js');
  const vertices=[[0,0],[10,0],[10,8],[0,8]],shape={...newShape('polygon',[0,0,10,8]),vertices_cm:vertices,radii_cm:[1,0,0,0],shape_id:'base'};
  const doc={...newDocument(20,20),objects:[shape]};
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
  assert.ok(Math.abs(lengthCm(shape)-(36-2+Math.PI/2))<1e-8);
  assert.ok(Math.abs(offsetShape(shape,2,true,2).radii_cm[0]-1.2)<1e-7);
  assert.ok(Math.abs(offsetShape(shape,2,false,2).radii_cm[0]-.8)<1e-7);
  const child={...offsetShape(shape,2,true,2),source_id:'base',shape_id:'child',offset_mm:2,offset_outward:true};doc.objects.push(child);
  shape.radii_cm=[2,0,0,0];assert.equal(updateContours(doc).size,0);assert.ok(Math.abs(child.radii_cm[0]-2.2)<1e-7);
  const inserted=insertRoundedPolygonVertex(vertices,[1,0,0,0],[5,0],.2);
  assert.deepEqual(inserted.vertices,[[0,0],[5,0],[10,0],[10,8],[0,8]]);
  assert.deepEqual(inserted.radii,[1,0,0,0,0]);assert.equal(insertRoundedPolygonVertex(vertices,[1,0,0,0],[.3,0],.1),null);
  assert.throws(()=>decodeDocument(JSON.stringify({...doc,objects:[{...shape,radii_cm:[1]}]})));
});

test('remove rectangle and polygon vertices while retaining identities, radii and a simple closed outline',()=>{
  const base={...newShape('rectangle',[0,0,10,6]),angle:30,radii_cm:[.2,.3,.4,.5],layer_id:3,layer_name:'Base',shape_id:'base'};
  const polygon=removeShapeVertices(base,[1]).shape;
  assert.equal(polygon.type,'polygon');
  assert.deepEqual(polygon.vertices_cm,corners(base).filter((_,i)=>i!==1));
  assert.deepEqual(polygon.radii_cm,[.2,.4,.5]);
  assert.equal(polygon.layer_id,base.layer_id);assert.equal(polygon.layer_name,base.layer_name);assert.equal(polygon.shape_id,base.shape_id);
  assert.equal(polygon.color,base.color);assert.equal(polygon.direction,base.direction);
  assert.deepEqual(polygon.coords,polygonBounds(polygon.vertices_cm));
  assert.equal(removeShapeVertices(polygon,[0]).shape.type,'line');
  const five=make([[0,0],[4,0],[10,0],[10,6],[0,6]],{radii_cm:[.1,0,.2,.3,.4]});
  const four=removeShapeVertices(five,[1]).shape;
  assert.deepEqual(four.vertices_cm,rect);assert.deepEqual(four.radii_cm,[.1,.2,.3,.4]);
  assert.equal(five.vertices_cm.length,5);
  assert.equal(removeShapeVertices(five,[-1]).kind,'invalid');
  assert.equal(removeShapeVertices(five,[1.5]).kind,'invalid');
  const invalid=make([[0,0],[4,0],[4,4],[2,4],[2,1],[1,1],[1,4],[0,4]]);
  assert.equal(removeShapeVertices(invalid,[0]).kind,'invalid');
  const child={...offsetShape(base,2,true,2),source_id:'base',shape_id:'child',layer_id:4,offset_mm:2,offset_outward:true};
  const doc={...newDocument(20,20),objects:[polygon,rectangleAsPolygon(child)]};
  assert.equal(updateContours(doc).size,0);assert.equal(doc.objects[1].vertices_cm.length,3);
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
});

test('corner radius information uses the actual fitted radius and ignores sharp vertices',()=>{
  const base={...newShape('rectangle',[0,0,10,6]),radii_cm:[1,0,2,0]};
  assert.equal(vertexFilletRadius(base,0),1);assert.equal(vertexFilletRadius(base,1),null);
  assert.equal(vertexFilletRadius(base,2),2);
  assert.equal(vertexFilletRadius(base,4),null);
  const cramped={...base,coords:[0,0,1,1],radii_cm:[2,2,2,2]};
  assert.equal(vertexFilletRadius(cramped,0),.5);
  const polygon=rectangleAsPolygon(base);
  assert.equal(vertexFilletRadius(polygon,2),2);
  assert.equal(vertexFilletRadius(polygon,1),null);
  assert.equal(vertexFilletRadius(newShape('circle',[0,0,4,4]),0),null);
});

test('vertex clicks pick nearest handle and shift toggles without mutating earlier selection',()=>{
  const points=[[0,0],[.1,0],[0,2],[0,0]];
  assert.equal(nearestVertexIndex(points,[.08,0],.2),1);
  assert.equal(nearestVertexIndex(points,[0,0],.2),0);
  assert.equal(nearestVertexIndex(points,[2,2],.2),-1);
  const a=vertexSelectionAfterClick(new Set(),0,false);
  const b=vertexSelectionAfterClick(a,1,true);
  assert.deepEqual([...a],[0]);assert.deepEqual([...b],[0,1]);
  assert.deepEqual([...vertexSelectionAfterClick(b,0,true)],[1]);
  assert.deepEqual([...vertexSelectionAfterClick(b,2,false)],[2]);
});

test('batch deletion preserves exact remaining vertices, converts to a segment and removes final endpoint',()=>{
  const base={...newShape('rectangle',[0,0,10,6]),angle:30,radii_cm:[.2,.3,.4,.5],layer_id:3,layer_name:'Base',shape_id:'base'};
  const points=corners(base);
  const result=removeShapeVertices(base,[3,1]);
  assert.equal(result.kind,'replace');assert.equal(result.shape.type,'line');
  assert.deepEqual(result.shape.coords,[...points[0],...points[2]]);
  assert.equal(result.shape.angle,0);assert.equal(result.shape.direction,'center');
  assert.equal(result.shape.layer_id,3);assert.equal(result.shape.shape_id,'base');assert.equal(result.shape.layer_name,'Base');
  assert.equal(result.shape.radii_cm,undefined);assert.equal(result.shape.vertices_cm,undefined);
  assert.equal(removeShapeVertices(result.shape,[1]).kind,'delete');
  assert.equal(removeShapeVertices(base,[0,1,2]).kind,'delete');
  assert.equal(removeShapeVertices(base,[0,1,2,3]).kind,'delete');
  assert.deepEqual(selectedVertexRadii(base,[3,0,2]),[{order:1,radiusCm:.5},{order:2,radiusCm:.2},{order:3,radiusCm:.4}]);
  assert.deepEqual(selectedVertexRadii({...base,radii_cm:[.2,0,.4,.5]},[1,3,0]),[{order:2,radiusCm:.5},{order:3,radiusCm:.2}]);
  const path={...newShape('polyline',[0,0,4,3]),vertices_cm:[[0,0],[4,0],[0,0],[4,3]],layer_id:6};
  const segment=removeShapeVertices(path,[0]).shape;
  assert.equal(segment.type,'line');assert.deepEqual(segment.coords,[4,0,4,3]);
  const child={...offsetShape(base,2,true,2),source_id:'base',shape_id:'child',layer_id:4,offset_mm:2,offset_outward:true};
  const nested={...child,source_id:'child',shape_id:'nested',layer_id:5};
  assert.deepEqual([...dependentContourIds([base,nested,child],base.shape_id)],['child','nested']);
  const doc={...newDocument(20,20),objects:[result.shape]};
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
});
