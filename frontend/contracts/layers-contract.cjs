const {test} = require('node:test');
const assert = require('node:assert/strict');
const {normalizeLayers, geometryEditable, layerLabel, validLayerName, reorderLayers} = require('../.contract-build/core/layers.js');
const {decodeDocument, encodeDocument} = require('../.contract-build/core/document-codec.js');
const {newShape, newDocument} = require('../.contract-build/core/document.js');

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

test('layer names survive document round trips and reject invalid names', () => {
  const shape = {...newShape('rectangle',[0,0,10,10]), layer_id:1, layer_name:'Клапан'};
  const doc = {...newDocument(20,20), objects:[shape]};
  assert.equal(layerLabel(decodeDocument(encodeDocument(doc)).objects[0]), 'Клапан');
  assert.equal(layerLabel({...shape, layer_name:undefined}), 'Прямоугольник');
  assert.equal(validLayerName('  Клапан'), false);
  assert.equal(validLayerName('x'.repeat(81)), false);
  assert.throws(() => decodeDocument(JSON.stringify({...doc, objects:[{...shape, layer_name:42}]})));
});

test('moving layers preserves identity, name, color, flags and contour relationships', () => {
  const parent={...newShape('rectangle',[0,0,10,10]),layer_id:9,shape_id:'a',layer_name:'Base',color:'#123456'};
  const child={...newShape('rectangle',[1,1,9,9]),layer_id:4,shape_id:'b',source_id:'a',
    offset_mm:10,offset_outward:false,layer_locked:true,layer_name:'Contour'};
  const hidden={...newShape('line',[1,1,3,3]),layer_id:7,layer_hidden:true};
  const objects=[parent,child,hidden];
  assert.strictEqual(reorderLayers(objects,9,4,false),objects);
  assert.strictEqual(reorderLayers(objects,100,4,true),objects);
  const moved=reorderLayers(objects,9,7,true);
  assert.deepEqual(moved,[child,hidden,parent]);
  assert.deepEqual(objects,[parent,child,hidden]);
  assert.equal(geometryEditable(parent,moved),false);
  assert.deepEqual(reorderLayers(moved,9,4,false),objects);
  const decoded=decodeDocument(encodeDocument({...newDocument(20,20),objects:moved}));
  assert.deepEqual(decoded.objects.map(s=>s.layer_id),[4,7,9]);
  assert.equal(decoded.objects[2].layer_name,'Base');
  assert.equal(decoded.objects[2].color,'#123456');
  assert.equal(decoded.objects[0].layer_name,'Contour');
});
