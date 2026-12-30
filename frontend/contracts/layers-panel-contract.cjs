const {test}=require('node:test');
const assert=require('node:assert/strict');
const {layersPanelMaxWidth,defaultLayersPanelWidth,expandedLayersPanelWidth,resizedLayersPanelWidth}=require('../.contract-build/frontend/src/app/layers-panel.js');
test('layer panel preserves the normal default and bounds its expanded width',()=>{
  assert.equal(defaultLayersPanelWidth(2560),232);
  assert.equal(defaultLayersPanelWidth(760),184);
  assert.equal(defaultLayersPanelWidth(600),145);
  assert.equal(layersPanelMaxWidth(2560),420);
  assert.equal(layersPanelMaxWidth(760),319);
  assert.equal(expandedLayersPanelWidth(600,2560),420);
  assert.equal(expandedLayersPanelWidth(420,760),319);
  assert.equal(expandedLayersPanelWidth(null,2560),232);
});
test('layer panel drag snaps to the compact width and reopens without unusable intermediate widths',()=>{
  assert.equal(resizedLayersPanelWidth(-50,2560),44);
  assert.equal(resizedLayersPanelWidth(44,2560),44);
  assert.equal(resizedLayersPanelWidth(82,2560),44);
  assert.equal(resizedLayersPanelWidth(83,2560),120);
  assert.equal(resizedLayersPanelWidth(150,2560),150);
  assert.equal(resizedLayersPanelWidth(999,2560),420);
  assert.equal(resizedLayersPanelWidth(999,760),319);
});
