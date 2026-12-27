const {test} = require('node:test');
const assert = require('node:assert/strict');
const {normalizeLayers, geometryEditable} = require('../.contract-build/layers.js');
const {decodeDocument, encodeDocument} = require('../.contract-build/document-codec.js');
const {newShape, newDocument} = require('../.contract-build/document.js');

test('layers retain identifiers and flags and allocate unique identifiers', () => {
  const a = {...newShape('rectangle', [0,0,10,10]), layer_id: 7, layer_hidden: true};
  const b = newShape('circle', [0,0,2,2]);
  const shapes = normalizeLayers([a,b]);
  assert.equal(shapes[0].layer_id, 7);
  assert.equal(shapes[0].layer_hidden, true);
  assert.equal(shapes[1].layer_id, 8);
  assert.equal(shapes[1].layer_locked, false);
  const doc = {...newDocument(20,20), objects: shapes};
  assert.deepEqual(decodeDocument(encodeDocument(doc)).objects.map(s=>s.layer_id), [7,8]);
});

test('locked descendants protect source geometry', () => {
  const source = {...newShape('rectangle',[0,0,10,10]), shape_id:'a'};
  const child = {...newShape('rectangle',[1,1,9,9]), shape_id:'b', source_id:'a', layer_locked:true};
  assert.equal(geometryEditable(source,[source,child]), false);
  assert.equal(geometryEditable(child,[source,child]), false);
  assert.equal(geometryEditable(source,[source,{...child,layer_locked:false}]), true);
});
