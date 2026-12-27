const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {decodeDocument, encodeDocument} = require('../.contract-build/document-codec.js');
const {updateContours, lengthCm, strokePlacement} = require('../.contract-build/geometry.js');
const {newShape} = require('../.contract-build/document.js');
const fixture = fs.readFileSync(path.join(__dirname, 'legacy-v1.json'), 'utf8');

test('places basic strokes on the boundary by default and respects direction', () => {
  for (const type of ['rectangle', 'circle', 'line']) {
    const shape = newShape(type, [0, 0, 10, 6]);
    assert.equal(shape.direction, 'center');
    assert.deepEqual(strokePlacement(shape, 2), {inset: 0, width: 2});
  }
  const shape = newShape('rectangle', [10, 6, 0, 0]);
  assert.deepEqual(strokePlacement({...shape, direction: 'inside'}, 2), {inset: 1, width: 2});
  assert.deepEqual(strokePlacement({...shape, direction: 'outside'}, 2), {inset: -1, width: 2});
  assert.deepEqual(strokePlacement({...shape, direction: 'inside'}, 20), {inset: 3, width: 6});
});

test('reads and writes the LeatherCad version 1 contract', () => {
  const doc = decodeDocument(fixture);
  assert.equal(doc.objects[2].template, 'card');
  assert.equal(doc.objects[1].source_id, doc.objects[0].shape_id);
  assert.deepEqual(decodeDocument(JSON.stringify(doc)), doc);
  assert.deepEqual(decodeDocument(encodeDocument(doc)), doc);
  assert.equal(updateContours(doc).size, 0);
  assert.ok(lengthCm(doc.objects[0]) > 0);
});
test('rejects incompatible versions and unknown published fields', () => {
  const doc = JSON.parse(fixture);
  assert.throws(() => decodeDocument(JSON.stringify({...doc, version: 2})));
  doc.objects[0].newGeometry = {};
  assert.throws(() => decodeDocument(JSON.stringify(doc)));
});
test('rejects missing and cyclic references', () => {
  const doc = JSON.parse(fixture);
  doc.objects[1].source_id = 'missing';
  assert.throws(() => decodeDocument(JSON.stringify(doc)));
  doc.objects[1].source_id = 'base';
  Object.assign(doc.objects[0], {source_id:'contour', offset_mm:3, offset_outward:true});
  assert.throws(() => decodeDocument(JSON.stringify(doc)));
});
