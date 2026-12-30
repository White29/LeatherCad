const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validPolyline,polylineLength,polylineBoundaryDistance}=require('../.contract-build/core/polyline.js');
const {polygonBounds}=require('../.contract-build/core/polygon.js');
const {newShape,newDocument}=require('../.contract-build/core/document.js');
const {lengthCm,boundaryDistance,offsetShape,strokePlacement}=require('../.contract-build/core/geometry.js');
const {boundaryLimits}=require('../.contract-build/core/guides.js');
const {marqueeLayerIds}=require('../.contract-build/core/marquee.js');
const {decodeDocument,encodeDocument}=require('../.contract-build/core/document-codec.js');
const points=[[0,0],[4,0],[4,3],[7,3]];
test('open lomanaya length and hit testing do not connect final vertex to first',()=>{
  assert.ok(validPolyline(points));assert.equal(polylineLength(points),10);
  assert.equal(polylineBoundaryDistance(points,[2,0]),0);
  assert.ok(polylineBoundaryDistance(points,[3,1])>0);
  const shape={...newShape('polyline',polygonBounds(points)),vertices_cm:points,layer_id:3};
  assert.equal(lengthCm(shape),10);
  assert.equal(boundaryDistance(shape,[4,2]),0);
  assert.deepEqual(boundaryLimits(shape,'x'),[0,7]);
  assert.deepEqual([...marqueeLayerIds([-1,-1],[8,4],[shape],new Set())],[3]);
  assert.deepEqual(strokePlacement(shape,2),{inset:0,width:2});
  assert.throws(()=>offsetShape(shape,2,true,2));
});
test('polyline documents round-trip, old simple lines are retained and duplicate consecutive vertices rejected',()=>{
  const line=newShape('line',[1,1,3,3]);
  const chain={...newShape('polyline',polygonBounds(points)),vertices_cm:points,layer_id:3};
  const doc={...newDocument(20,20),objects:[line,chain]};
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
  assert.ok(validPolyline([[1,1],[2,2],[1,1]]));
  assert.equal(validPolyline([[1,1],[1,1]]),false);
  for(const vertices of [[],[[1,1]],[[1,1],[1,1]],[[1,1],[1e8,1]]])
    assert.throws(()=>decodeDocument(JSON.stringify({...doc,objects:[{...chain,vertices_cm:vertices}]})));
});

test('coincident polyline vertices share one editable node, including a closed chain',()=>{
  const {snapPolylineVertex,movePolylineVertex,uniquePolylineVertices}=require('../.contract-build/core/polyline.js');
  const closed=[[0,0],[4,0],[4,3],[0,0]];
  assert.deepEqual(snapPolylineVertex([0.1,0.1],closed,0.2),[0,0]);
  assert.equal(uniquePolylineVertices(closed).length,3);
  assert.deepEqual(movePolylineVertex(closed,0,[1,1],0),[[1,1],[4,0],[4,3],[1,1]]);
  assert.deepEqual(movePolylineVertex(closed,1,[4,3],0),[[0,0],[4,3],[0,0]]);
  assert.equal(polylineLength(closed),12);
});

test('a simple closed line becomes one polygon with exact perimeter and outline modes',()=>{
  const {closedPolylineVertices}=require('../.contract-build/core/polyline.js');
  const closed=[[0,0],[4,0],[4,3],[0,3],[0,0]],vertices=closedPolylineVertices(closed);
  assert.deepEqual(vertices,closed.slice(0,-1));
  assert.equal(closedPolylineVertices(closed.slice(0,-1)),null);
  assert.equal(closedPolylineVertices([[0,0],[4,3],[4,0],[0,3],[0,0]]),null);
  assert.equal(closedPolylineVertices([[0,0],[4,0],[0,0]]),null);
  const old={...newShape('polyline',polygonBounds(closed)),vertices_cm:closed,layer_id:3};
  const doc={...newDocument(20,20),objects:[old]},shape=decodeDocument(encodeDocument(doc)).objects[0];
  assert.equal(shape.type,'polygon');assert.equal(shape.layer_id,3);assert.equal(lengthCm(shape),14);
  assert.deepEqual(shape.vertices_cm,vertices);
  for(const direction of ['inside','outside','center']){
    const next={...doc,objects:[{...shape,direction}]};
    assert.deepEqual(decodeDocument(encodeDocument(next)),next);
  }
  assert.ok(offsetShape(shape,2,true,2).vertices_cm.length===4);
});

test('virtual horizontal and vertical alignment releases outside its screen-scaled tolerance',()=>{
  const {snapLineEndpoint}=require('../.contract-build/core/polyline.js');
  const first=[2,3],snap=(point,x=false,y=false,vertices=[first],last=first)=>
    snapLineEndpoint({point,snappedX:x,snappedY:y},last,vertices,.2);
  assert.deepEqual(snap([9,3.12]),{point:[9,3],alignment:[{axis:'y',position_cm:3}],vertex:false});
  assert.deepEqual(snap([2.12,10]),{point:[2,10],alignment:[{axis:'x',position_cm:2}],vertex:false});
  assert.deepEqual(snap([-5,2.88]).point,[-5,3]);
  assert.deepEqual(snap([2.11,-5]).point,[2,-5]);
  assert.deepEqual(snap([9,3.21]),{point:[9,3.21],alignment:[],vertex:false});
  assert.deepEqual(snap([2.22,10]),{point:[2.22,10],alignment:[],vertex:false});
  assert.deepEqual(snap([9,3.1],false,true).alignment,[]);
  assert.deepEqual(snap([7,3.12],true,false).point,[7,3]);
  assert.deepEqual(snap([2.12,8],false,true).point,[2,8]);
  assert.deepEqual(snap([9,3.12],true,true).point,[9,3.12]);
  // The actual shared node wins even if it is slightly off the virtual axis.
  assert.deepEqual(snap([9,3.02],false,false,[first,[9,3.1]]),{point:[9,3.1],alignment:[],vertex:true});
  assert.deepEqual(snap([2.1,3.1]),{point:first,alignment:[],vertex:true});
  assert.deepEqual(snap([2.15,3.18]),{point:[2,3],alignment:[{axis:'x',position_cm:2},{axis:'y',position_cm:3}],vertex:false});
  assert.deepEqual(snap([9,3.12],false,false,[],null).alignment,[]);
});

test('new closed polygons default inward, while open paths and saved outlines keep their direction',()=>{
  assert.equal(newShape('polygon',[0,0,4,3]).direction,'inside');
  assert.equal(newShape('polyline',[0,0,4,3]).direction,'center');
  const vertices_cm=[[0,0],[4,0],[4,3],[0,3]];
  const base={...newShape('polygon',polygonBounds(vertices_cm)),vertices_cm,layer_id:3};
  for(const direction of ['inside','outside','center']){
    const doc={...newDocument(20,20),objects:[{...base,direction}]};
    assert.equal(decodeDocument(encodeDocument(doc)).objects[0].direction,direction);
  }
  assert.equal(offsetShape(base,2,true,2).direction,'center');
});

test('line snap considers every previous vertex and keeps real guide axes',()=>{
  const {snapLineEndpoint}=require('../.contract-build/core/polyline.js');
  const vertices=[[2,3],[8,3],[8,8]],last=vertices[2];
  const snap=(point,snappedX=false,snappedY=false)=>snapLineEndpoint({point,snappedX,snappedY},last,vertices,.2);
  assert.deepEqual(snap([2.1,12]),{point:[2,12],alignment:[{axis:'x',position_cm:2}],vertex:false});
  assert.deepEqual(snap([12,3.1]),{point:[12,3],alignment:[{axis:'y',position_cm:3}],vertex:false});
  assert.deepEqual(snap([2.21,12]),{point:[2.21,12],alignment:[],vertex:false});
  assert.deepEqual(snap([2.08,3.06]),{point:[2,3],alignment:[],vertex:true});
  assert.deepEqual(snap([2.08,3.06],true,false).point,[2.08,3]);
  assert.deepEqual(snap([2.08,3.06],true,true).point,[2.08,3.06]);
  const nearby=[[2,4],[2.12,8],[8,8]];
  assert.deepEqual(snapLineEndpoint({point:[2.10,12],snappedX:false,snappedY:false},nearby[2],nearby,.2).point,[2.12,12]);
});

test('virtual line alignment snaps both axes independently and releases each outside tolerance',()=>{
  const {snapLineEndpoint}=require('../.contract-build/core/polyline.js');
  const vertices=[[2,3],[8,3],[8,8]],last=vertices[2],snap=(point,snappedX=false,snappedY=false)=>snapLineEndpoint({point,snappedX,snappedY},last,vertices,.2);
  assert.deepEqual(snap([2.1,8.15]),{point:[2,8],alignment:[{axis:'x',position_cm:2},{axis:'y',position_cm:8}],vertex:false});
  assert.deepEqual(snap([2.21,8.15]),{point:[2.21,8],alignment:[{axis:'y',position_cm:8}],vertex:false});
  assert.deepEqual(snap([2.1,8.21]),{point:[2,8.21],alignment:[{axis:'x',position_cm:2}],vertex:false});
  assert.deepEqual(snap([2.21,8.21]),{point:[2.21,8.21],alignment:[],vertex:false});
  assert.deepEqual(snap([2.1,8.15],true,false),{point:[2.1,8],alignment:[{axis:'y',position_cm:8}],vertex:false});
  assert.deepEqual(snap([2.1,8.15],false,true),{point:[2,8.15],alignment:[{axis:'x',position_cm:2}],vertex:false});
});
