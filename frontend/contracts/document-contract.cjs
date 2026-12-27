const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {decodeDocument, encodeDocument} = require('../.contract-build/document-codec.js');
const {updateContours, lengthCm} = require('../.contract-build/geometry.js');
const fixture = fs.readFileSync(path.join(__dirname, 'legacy-v1.json'), 'utf8');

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
