const {test}=require('node:test');
const assert=require('node:assert/strict');
const {marqueeLayerIds}=require('../.contract-build/marquee.js');
const {newShape}=require('../.contract-build/document.js');
const shape=(id,type,coords,extra={})=>({...newShape(type,coords),layer_id:id,...extra});
test('marquee selects fully contained geometry in every drag direction',()=>{
  const shapes=[
    shape(8,'rectangle',[2,2,4,4]),
    shape(2,'circle',[5,5,7,7]),
    shape(3,'line',[0,0,9,9]),
    shape(4,'rectangle',[8,2,12,4]),
    shape(5,'rectangle',[3,1,7,5],{angle:45}),
  ];
  for (const [a,b] of [[[1,1],[9,9]],[[9,9],[1,1]],[[1,9],[9,1]],[[9,1],[1,9]]])
    assert.deepEqual([...marqueeLayerIds(a,b,shapes,new Set())],[8,2]);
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
