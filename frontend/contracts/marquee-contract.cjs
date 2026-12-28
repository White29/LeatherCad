const {test}=require('node:test');
const assert=require('node:assert/strict');
const {marqueeLayerIds,toggleLayerSelection}=require('../.contract-build/core/marquee.js');
const {newShape}=require('../.contract-build/core/document.js');
const shape=(id,type,coords,extra={})=>({...newShape(type,coords),layer_id:id,...extra});
test('top-down containment, bottom-up crossing independently of left-right direction',()=>{
  const shapes=[
    shape(8,'rectangle',[2,2,4,4]),
    shape(2,'circle',[5,5,7,7]),
    shape(3,'line',[0,0,9,9]),
    shape(4,'rectangle',[8,2,12,4]),
    shape(5,'rectangle',[3,1,7,5],{angle:45}),
  ];
  for (const [a,b] of [[[1,1],[9,9]],[[9,1],[1,9]]])
    assert.deepEqual([...marqueeLayerIds(a,b,shapes,new Set())],[8,2]);
  for (const [a,b] of [[[9,9],[1,1]],[[1,9],[9,1]]])
    assert.deepEqual([...marqueeLayerIds(a,b,shapes,new Set())],[8,2,3,4,5]);
  assert.deepEqual([...marqueeLayerIds([0,0],[12,10],shapes,new Set())],[8,2,3,4,5]);
});
test('rounded rotated boundaries, lines, and visibility and lock flags govern selection',()=>{
  const shapes=[
    shape(1,'rectangle',[0,0,10,10],{angle:45,radii_cm:[2,2,2,2]}),
    shape(2,'line',[2,3,6,3],{angle:90}),
    shape(3,'circle',[1,1,3,3],{layer_hidden:true}),
    shape(4,'circle',[1,1,3,3],{layer_locked:true}),
    shape(5,'rectangle',[1,1,2,2],{shape_id:'invalid'}),
    shape(6,'rectangle',[1,1,2,2]),
  ];
  assert.deepEqual([...marqueeLayerIds([-1.3,-1.3],[11.3,11.3],shapes,new Set(['invalid']))],[1,2,6]);
  assert.deepEqual([...marqueeLayerIds([0,0],[10,10],shapes,new Set(['invalid']))],[2,6]);
  assert.deepEqual([...marqueeLayerIds([4,1],[4,5],shapes,new Set(['invalid']))],[2]);
});

test('crossing hits real straight and curved contours, not empty bounding-box corners',()=>{
  const {segmentIntersectsMarquee,shapeIntersectsMarquee}=require('../.contract-build/core/marquee.js');
  const crossing=(s,box)=>[...marqueeLayerIds([box[0],box[3]],[box[2],box[1]],[s],new Set())];
  assert.ok(segmentIntersectsMarquee([-5,5],[15,5],[0,0,10,10]));
  assert.equal(segmentIntersectsMarquee([-5,11],[15,11],[0,0,10,10]),false);
  assert.deepEqual(crossing(shape(1,'line',[0,0,10,10]),[4,4,6,6]),[1]);
  assert.deepEqual(crossing(shape(1,'line',[0,0,10,10]),[0,9,1,10]),[]);
  const circle=shape(2,'circle',[0,0,10,10]);
  assert.deepEqual(crossing(circle,[0,0,.5,.5]),[]);
  assert.deepEqual(crossing(circle,[4.9,-.05,5.1,.05]),[2]);
  assert.deepEqual(crossing(circle,[4,4,6,6]),[]);
  const ellipse=shape(3,'circle',[0,0,10,4],{angle:90});
  assert.deepEqual(crossing(ellipse,[4.9,-3.01,5.1,-2.99]),[3]);
  const rounded=shape(4,'rectangle',[0,0,10,10],{radii_cm:[2,2,2,2]});
  assert.deepEqual(crossing(rounded,[0,0,.1,.1]),[]);
  const tangent=2-Math.SQRT2;
  assert.deepEqual(crossing(rounded,[tangent-.01,tangent-.01,tangent+.01,tangent+.01]),[4]);
  const rotated=shape(5,'rectangle',[0,0,10,10],{angle:45,radii_cm:[2,2,2,2]});
  const extreme=5-(Math.SQRT2*3+2);
  assert.deepEqual(crossing(rotated,[4.99,extreme-.01,5.01,extreme+.01]),[5]);
  const poly=shape(6,'polygon',[0,0,10,10],{vertices_cm:[[0,0],[10,0],[10,2],[2,2],[2,10],[0,10]],radii_cm:[1,0,0,0,0,0]});
  assert.deepEqual(crossing(poly,[7,7,8,8]),[]);
  assert.deepEqual(crossing(poly,[0,0,.1,.1]),[]);
  assert.deepEqual(crossing(poly,[4,1.9,5,2.1]),[6]);
  const line=shape(7,'polyline',[0,0,10,10],{vertices_cm:[[0,0],[10,0],[10,10]]});
  assert.deepEqual(crossing(line,[4,-.01,5,.01]),[7]);assert.deepEqual(crossing(line,[4,4,6,6]),[]);
  const template=shape(8,'rectangle',[0,0,10,10],{template:'card',radii_cm:[1,1,1,1]});
  assert.deepEqual(crossing(template,[4,4,5,5]),[8]);
  assert.deepEqual(crossing(template,[0,0,.1,.1]),[]);
  for(const blocked of [{layer_hidden:true},{layer_locked:true},{shape_id:'invalid'}]){
    assert.deepEqual([...marqueeLayerIds([4,6],[6,4],[shape(9,'line',[0,0,10,10],blocked)],new Set(['invalid']))],[]);
  }
});

test('Shift toggles stable layer IDs from a single or marquee selection without changing the prior group',()=>{
  const empty=new Set();
  const pair=toggleLayerSelection(empty,8,2);
  assert.deepEqual([...pair],[8,2]);
  const triple=toggleLayerSelection(pair,undefined,5);
  assert.deepEqual([...triple],[8,2,5]);assert.deepEqual([...pair],[8,2]);
  assert.deepEqual([...toggleLayerSelection(triple,undefined,2)],[8,5]);
  assert.deepEqual([...toggleLayerSelection(empty,8,8)],[]);
  assert.deepEqual([...toggleLayerSelection(empty,undefined,2)],[2]);
});
