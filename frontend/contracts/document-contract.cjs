const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {decodeDocument, encodeDocument} = require('../.contract-build/core/document-codec.js');
const {updateContours, lengthCm, strokePlacement, boundaryDistance, outlinePickDistance, hitOutlineIndex} = require('../.contract-build/core/geometry.js');
const {newShape, templateDimensionsMm, templateShape, TEMPLATES, millimetresToCentimetres, displayMillimetres} = require('../.contract-build/core/document.js');
const fixture = fs.readFileSync(path.join(__dirname, 'legacy-v1.json'), 'utf8');

test('places closed shape strokes inside by default, keeps lines centered and respects direction', () => {
  for (const type of ['rectangle', 'circle', 'line']) {
    const shape = newShape(type, [0, 0, 10, 6]);
    assert.equal(shape.direction,type==='line'?'center':'inside');
    assert.deepEqual(strokePlacement(shape, 2), {inset: type==='line'?0:1, width: 2});
  }
  const shape = newShape('rectangle', [10, 6, 0, 0]);
  assert.deepEqual(strokePlacement({...shape, direction: 'inside'}, 2), {inset: 1, width: 2});
  assert.deepEqual(strokePlacement({...shape, direction: 'outside'}, 2), {inset: -1, width: 2});
  assert.deepEqual(strokePlacement({...shape, direction: 'inside'}, 20), {inset: 3, width: 6});
});

test('new ordinary shapes are black by default, templates and saved colors remain unchanged',()=>{
  for(const type of ['rectangle','circle','line','polygon','polyline'])
    assert.equal(newShape(type,[0,0,10,6]).color,'#000000');
  for(const kind of ['card','passport','banknote'])
    assert.equal(templateShape(kind,0,0).color,TEMPLATES[kind].color);
  const old=decodeDocument(fixture);
  assert.deepEqual(decodeDocument(encodeDocument(old)).objects.map(s=>s.color),old.objects.map(s=>s.color));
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

test('template display rounds millimetres without altering model geometry',()=>{
  assert.equal(templateDimensionsMm('card'),'85.6 × 53.98 мм');
  assert.equal(templateDimensionsMm('passport'),'125 × 88 мм');
  assert.equal(templateDimensionsMm('banknote'),'157 × 69 мм');
  for(const kind of ['card','passport','banknote']){
    const shape=templateShape(kind,0,0), t=TEMPLATES[kind];
    assert.equal(shape.coords[2]-shape.coords[0],t.width);
    assert.equal(shape.coords[3]-shape.coords[1],t.height);
  }
});

test('figure size and fillet fields convert mm without changing centimetre storage',()=>{
  assert.ok(Math.abs(millimetresToCentimetres(85.6)-8.56)<1e-12);
  assert.ok(Math.abs(millimetresToCentimetres(53.98)-5.398)<1e-12);
  assert.ok(Math.abs(millimetresToCentimetres(3.18)-0.318)<1e-12);
  assert.equal(displayMillimetres(8.56),85.6);
  assert.equal(displayMillimetres(5.398),53.98);
  assert.equal(displayMillimetres(0.318),3.18);
  assert.equal(displayMillimetres(0.0001),0.001);
  assert.equal(millimetresToCentimetres(1000000),100000);
});

test('cursor picks only outlines, with a fixed screen tolerance and actual stroke width',()=>{
  const r={...newShape('rectangle',[0,0,10,8]),layer_id:1};
  const empty=new Set(),hit=(shapes,p,tol=.2)=>hitOutlineIndex(shapes,p,tol,empty);
  assert.equal(hit([r],[5,4]),-1);
  assert.equal(hit([r],[5,.18]),0);
  assert.equal(hit([r],[5,-.18]),0);
  assert.equal(hit([r],[5,-.3]),-1);
  const wide={...r,thickness:96/2.54,direction:'inside'};
  assert.equal(hit([wide],[5,.9]),0);assert.equal(hit([wide],[5,1.3]),-1);
  assert.equal(hit([{...wide,direction:'outside'}],[5,-.9]),0);
  assert.equal(hit([{...wide,direction:'outside'}],[5,.5]),-1);
  const round={...r,radii_cm:[2,2,2,2]};
  assert.equal(hit([round],[0,0]),-1);
  assert.equal(hit([round],[2-Math.SQRT2,2-Math.SQRT2]),0);
  const rotated={...r,angle:90};
  assert.equal(hit([rotated],[5,4]),-1);assert.equal(hit([rotated],[1,4]),0);
  const ellipse=newShape('circle',[-10,-1,10,1]);
  assert.ok(boundaryDistance(ellipse,[9,0])>.4);assert.equal(hit([ellipse],[9,0]),-1);
  assert.equal(hit([ellipse],[10,0]),0);
  assert.equal(hit([ellipse],[0,0]),-1);
  const polygon={...newShape('polygon',[0,0,10,8]),vertices_cm:[[0,0],[10,0],[10,8],[0,8]]};
  assert.equal(hit([polygon],[5,4]),-1);assert.equal(hit([polygon],[5,.18]),0);
  const line=newShape('line',[0,0,10,0]);
  assert.equal(hit([line],[5,.18]),0);assert.equal(hit([line],[5,1]),-1);
  const template=templateShape('card',5,4);
  assert.equal(hit([template],[5,4]),-1);
  assert.equal(hit([r,{...r,layer_locked:true}],[5,0]),0);
  assert.equal(hit([r,{...r,layer_hidden:true}],[5,0]),0);
  assert.equal(hit([r,{...r,layer_id:2}],[5,0]),1);
  assert.equal(hitOutlineIndex([{...r,shape_id:'invalid'}],[5,0],.2,new Set(['invalid'])),-1);
  assert.equal(hitOutlineIndex([r,line],[5,0],.2,empty,true),0);
});

test('stroke widths use physical millimetres at the UI boundary, retaining version-1 stored widths',()=>{
  const {strokeThicknessFromMm,strokeThicknessCm,displayStrokeThicknessMm,DEFAULT_STROKE_THICKNESS}=require('../.contract-build/core/units.js');
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12, a+' != '+b);
  for(const type of ['rectangle','circle','line','polygon','polyline']){
    const s=newShape(type,[0,0,10,8]);
    assert.equal(s.thickness,DEFAULT_STROKE_THICKNESS);
    close(strokeThicknessCm(s.thickness),.04);
    assert.equal(displayStrokeThicknessMm(s.thickness),.4);
  }
  for(const mm of [.1,.4,.75,1,2.5]){
    close(strokeThicknessCm(strokeThicknessFromMm(mm)),mm/10);
    assert.equal(displayStrokeThicknessMm(strokeThicknessFromMm(mm)),mm);
  }
  const doc=decodeDocument(fixture), old=doc.objects.map(s=>s.thickness);
  assert.deepEqual(decodeDocument(encodeDocument(doc)).objects.map(s=>s.thickness),old);
  close(strokeThicknessCm(2),2/(96/2.54));
  assert.equal(displayStrokeThicknessMm(2),.529);
  const legacy=JSON.parse(fixture);delete legacy.objects[0].thickness;
  assert.equal(decodeDocument(JSON.stringify(legacy)).objects[0].thickness,2);
});
