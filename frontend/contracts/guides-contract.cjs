const {test}=require('node:test');
const assert=require('node:assert/strict');
const {boundaryLimits,snapGuide,hitGuide}=require('../.contract-build/guides.js');
const {newShape,newDocument}=require('../.contract-build/document.js');
const {decodeDocument,encodeDocument}=require('../.contract-build/document-codec.js');
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,actual+' != '+expected);

test('snap to actual straight, curved and rotated nominal boundaries',()=>{
  const rect=newShape('rectangle',[2,3,10,9]);
  assert.deepEqual(boundaryLimits(rect,'x'),[2,10]);
  assert.deepEqual(boundaryLimits(rect,'y'),[3,9]);
  const rotated={...newShape('rectangle',[0,0,10,10]),angle:45,radii_cm:[2,2,2,2]};
  const extent=Math.sqrt(2)*3+2;
  for (const axis of ['x','y']) {
    const [min,max]=boundaryLimits(rotated,axis);
    close(min,5-extent); close(max,5+extent);
  }
  const ellipse={...newShape('circle',[0,0,10,4]),angle:90};
  assert.deepEqual(boundaryLimits(ellipse,'x'),[3,7]);
  const line={...newShape('line',[0,0,10,0]),angle:90};
  close(boundaryLimits(line,'y')[0],-5);
  close(boundaryLimits(line,'y')[1],5);
});
test('nearest boundary snap ignores hidden and invalid contours and includes locked ones',()=>{
  const rect={...newShape('rectangle',[2,3,10,9]),layer_locked:true};
  const hidden={...newShape('rectangle',[2.2,0,3,1]),layer_hidden:true};
  const invalid={...newShape('rectangle',[2.1,0,3,1]),shape_id:'bad'};
  assert.equal(snapGuide('x',2.15,[rect,hidden,invalid],new Set(['bad']),0.2),2);
  assert.equal(snapGuide('x',2.5,[rect],new Set(),0.2),2.5);
  assert.equal(snapGuide('y',8.9,[rect],new Set(),0.2),9);
});
test('guides round-trip, validate fields, and are optional for old documents',()=>{
  const doc=newDocument(20,20);
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
  const guides=[{axis:'x',position_cm:2.5},{axis:'y',position_cm:-1}];
  const saved={...doc,guides};
  assert.deepEqual(decodeDocument(encodeDocument(saved)),saved);
  assert.equal(hitGuide(guides,[2.52,10],0.1),0);
  assert.equal(hitGuide(guides,[10,-0.98],0.1),1);
  assert.equal(hitGuide(guides,[10,10],0.1),null);
  for (const bad of [[{axis:'z',position_cm:2}], [{axis:'x',position_cm:'2'}], [{axis:'x',position_cm:2,extra:true}],{},null])
    assert.throws(()=>decodeDocument(JSON.stringify({...doc,guides:bad})));
});

test('fixed guide layer metadata persists without mixing guides into objects',()=>{
  const doc={...newDocument(20,20),objects:[newShape('rectangle',[1,1,6,6])],
    guides:[{axis:'x',position_cm:1}],guide_layer:{hidden:true,locked:true}};
  const restored=decodeDocument(encodeDocument(doc));
  assert.deepEqual(restored,doc);
  assert.equal(restored.objects.length,1);
  assert.deepEqual(decodeDocument(encodeDocument({...doc,guides:[]})).guide_layer,doc.guide_layer);
  for (const bad of [null,{}, {hidden:0,locked:false},{hidden:true,locked:'yes'},{hidden:true,locked:false,id:3}])
    assert.throws(()=>decodeDocument(JSON.stringify({...doc,guide_layer:bad})));
});
