const {test}=require('node:test');
const assert=require('node:assert/strict');
const {dimensionGeometry,hitGuideDimension}=require('../.contract-build/core/dimensions.js');
const {newDocument}=require('../.contract-build/core/document.js');
const {encodeDocument,decodeDocument}=require('../.contract-build/core/document-codec.js');
const guides=[{axis:'x',position_cm:6,guide_id:'a'},{axis:'x',position_cm:2.5,guide_id:'b'},{axis:'y',position_cm:5,guide_id:'c'}];
const dimension={dimension_id:'d',first_guide_id:'a',second_guide_id:'b',position_cm:4};
test('dimension geometry and nearest segment are based on guide positions, not click distances',()=>{
  assert.deepEqual(dimensionGeometry(dimension,guides),{axis:'x',from:[6,4],to:[2.5,4],distanceMm:35});
  assert.equal(hitGuideDimension([dimension],guides,[4,4.05],.1),'d');
  assert.equal(hitGuideDimension([dimension],guides,[4,5],.1),null);
  assert.equal(hitGuideDimension([dimension],guides,[8,4],.1),null);
  assert.equal(dimensionGeometry({...dimension,second_guide_id:'c'},guides),null);
  assert.equal(dimensionGeometry(dimension,guides.slice(0,1)),null);
});
test('dimension codec preserves identity and rejects malformed/cross-axis references',()=>{
  const doc={...newDocument(30,20),guides,guide_dimensions:[dimension]};
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
  for(const dimensions of [null,{},[dimension,dimension],
    [{...dimension,second_guide_id:'missing'}],[{...dimension,second_guide_id:'c'}],
    [{...dimension,second_guide_id:'a'}],[{...dimension,position_cm:'4'}],[{...dimension,extra:true}]])
    assert.throws(()=>decodeDocument(JSON.stringify({...doc,guide_dimensions:dimensions})));
  assert.throws(()=>decodeDocument(JSON.stringify({...doc,guides:[]})));
});
