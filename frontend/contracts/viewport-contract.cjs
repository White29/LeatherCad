const {test} = require('node:test');
const assert = require('node:assert/strict');
const {CadViewport, PIXELS_PER_CM, rulerTicks} = require('../.contract-build/frontend/src/app/cad-viewport.js');

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `expected ${expected}, got ${actual}`);
}

test('fits the physical sheet and converts screen/input coordinates in both directions', () => {
  const view = new CadViewport();
  view.resize(1048, 748, 100, 70);
  assert.deepEqual(view.origin, [24, 24]);
  assert.equal(view.scale, 10);
  assert.deepEqual(view.toScreen([12, 8]), [144, 104]);
  assert.deepEqual(view.toModel([144, 104]), [12, 8]);
  view.resize(1200, 900, 2, 1);
  close(view.scale, PIXELS_PER_CM);
});

test('rapid wheel events preserve the model point under the pointer after a pan', () => {
  const view = new CadViewport();
  view.resize(960, 650, 100, 70);
  view.panBy(-48, 73);
  const anchor = [185, 302], point = view.toModel(anchor);
  for (const factor of [1.2, 1.2, 1.2, 1 / 1.2, 1e5, 1e-6]) {
    view.zoomAt(anchor, factor);
    const screen = view.toScreen(point);
    close(screen[0], anchor[0]);
    close(screen[1], anchor[1]);
  }
});

test('layout preserves pan and zoom until a different sheet or a fit command resets them', () => {
  const view = new CadViewport();
  view.resize(1048, 748, 100, 70);
  view.zoomAt([524, 374], 2);
  view.panBy(25, -20);
  view.resize(1048, 748, 100, 70);
  assert.deepEqual(view.toScreen([50, 35]), [549, 354]);
  assert.equal(view.scale, 20);
  view.reset();
  assert.deepEqual(view.origin, [24, 24]);
  view.panBy(60, -14);
  view.resize(1048, 748, 50, 35);
  assert.equal(view.scale, 20);
  assert.deepEqual(view.origin, [24, 24]);
});

test('rulers show ordered, visible millimetres on both sides of the real sheet origin', () => {
  const ticks = rulerTicks(151, 10, 371);
  const majors = ticks.filter(tick => tick.level === 'major');
  assert.deepEqual(majors.map(tick => tick.millimetres), [-100, 0, 100, 200]);
  assert.equal(majors[1].position, 151);
  assert.equal(ticks.find(tick => tick.millimetres === -50).level, 'half');
  for (const tick of ticks) {
    close((tick.position - 151) / 10 * 10, tick.millimetres);
    assert.ok(tick.position >= 0 && tick.position <= 371);
  }
});

test('ticks stay aligned and bounded at fractional zoom and at supported scale extremes', () => {
  const width = 1037, origin = 247.25;
  for (const scale of [1e-7, 0.008, 1.7, 32, 113.67, PIXELS_PER_CM * 100]) {
    const ticks = rulerTicks(origin, scale, width);
    assert.ok(ticks.length > 0 && ticks.length <= Math.ceil(width / 6) + 1);
    for (const tick of ticks) close(tick.position, origin + tick.millimetres * scale / 10);
    for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i].position - ticks[i - 1].position >= 5.99999);
  }
});
