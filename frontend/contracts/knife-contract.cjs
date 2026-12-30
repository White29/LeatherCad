const {test}=require('node:test');
const assert=require('node:assert/strict');
const {newShape,newDocument}=require('../.contract-build/core/document.js');
const {knifeTrim,knifeFragments,knifePreviewVertices}=require('../.contract-build/core/knife.js');
const {encodeDocument,decodeDocument}=require('../.contract-build/core/document-codec.js');
const rect=newShape('rectangle',[2,2,12,10]),x=position_cm=>({axis:'x',position_cm}),y=position_cm=>({axis:'y',position_cm});
test('knife deletes a whole figure without dividing guides and ignores guides outside',()=>{
  for(const guides of [[],[x(1),x(20),y(15)]]){
    const t=knifeTrim(rect,guides,[4,2]);
    assert.equal(t.whole,true);assert.equal(t.remaining.length,0);
    assert.deepEqual(t.removed[0],[[2,2],[12,2],[12,10],[2,10],[2,2]]);
  }
});
test('knife removes either side or the middle between parallel guides, with exact open endpoints',()=>{
  const t=knifeTrim(rect,[x(7)],[4,2]);
  assert.deepEqual(t.remaining,[[[7,2],[12,2],[12,10],[7,10]]]);
  assert.deepEqual(knifeTrim(rect,[y(6)],[4,2]).remaining,[[[12,6],[12,10],[2,10],[2,6]]]);
  const m=knifeTrim(rect,[x(5),x(9)],[7,2]);
  assert.deepEqual(m.removed,[[[5,2],[9,2]]]);
  assert.deepEqual(m.remaining,[[[9,2],[12,2],[12,10],[2,10],[2,2],[5,2]]]);
  const bottom=knifeTrim(rect,[x(5),x(9)],[7,10]);
  assert.deepEqual(bottom.removed,[[[9,10],[5,10]]]);
  assert.deepEqual(bottom.remaining,[[[5,10],[2,10],[2,2],[12,2],[12,10],[9,10]]]);
  const f=knifeFragments(rect,m);assert.equal(f.length,1);assert.ok(f.every(s=>s.type==='polyline'));
  assert.deepEqual(decodeDocument(encodeDocument({...newDocument(30,20),objects:f})).objects,f);
});
test('mixed axes select the entire connected path inside the clicked cell, without unrelated guide vertices',()=>{
  const t=knifeTrim(rect,[x(7),y(6)],[4,3]);
  assert.deepEqual(t.removed,[[[2,6],[2,2],[7,2]]]);
  assert.deepEqual(t.remaining,[[[7,2],[12,2],[12,10],[2,10],[2,6]]]);
  assert.equal(knifeTrim(rect,[x(5),x(9),y(4),y(8)],[7,6]),null);
});
test('knife clips line, rounded polygon and ellipse analytically at guides',()=>{
  const line=newShape('line',[2,2,12,10]),t=knifeTrim(line,[x(5),x(9)],[7,6]);
  assert.deepEqual(t.remaining,[[[2,2],[5,4.4]],[[9,7.6],[12,10]]]);
  assert.ok(knifeFragments(line,t).every(s=>s.type==='line'));
  const rounded={...rect,radii_cm:[1,1,1,1]},r=knifeTrim(rounded,[x(7)],[4,2]);
  assert.equal(r.remaining[0][0][0],7);assert.equal(r.remaining[0].at(-1)[0],7);
  const circle=newShape('circle',[2,2,12,12]),c=knifeTrim(circle,[x(7)],[3,7]);
  assert.deepEqual(c.remaining[0][0],[7,2]);assert.deepEqual(c.remaining[0].at(-1),[7,12]);
  assert.ok(c.remaining[0].every(p=>Math.abs(Math.hypot(p[0]-7,p[1]-7)-5)<1e-7));
  const ellipse={...newShape('circle',[2,2,12,8]),angle:35},e=knifeTrim(ellipse,[x(7)],[3,5]);
  assert.equal(e.remaining[0][0][0],7);assert.equal(e.remaining[0].at(-1)[0],7);
});

test('guides through sharp vertices separate neighboring edges, including guides on the outer bounds',()=>{
  const top=knifeTrim(rect,[x(2),x(12),y(2),y(10)],[7,2]);
  assert.deepEqual(top.removed,[[[2,2],[12,2]]]);
  assert.deepEqual(top.remaining,[[[12,2],[12,10],[2,10],[2,2]]]);
  const left=knifeTrim(rect,[x(2),x(12),y(2),y(10)],[2,6]);
  assert.deepEqual(left.removed,[[[2,10],[2,2]]]);
  const middle=knifeTrim(rect,[x(2),x(5),x(9),x(12),y(2),y(10)],[7,2]);
  // Opposite edges in the same strip are independent targets.
  assert.deepEqual(middle.removed,[[[5,2],[9,2]]]);
  const poly={...newShape('polygon',[2,2,12,10]),vertices_cm:[[2,4],[6,4],[6,2],[12,2],[12,10],[2,10]]};
  const crop=knifeTrim(poly,[x(6),y(4)],[4,4]);
  assert.deepEqual(crop.removed,[[[2,4],[6,4]]]);
  const right=knifeTrim(poly,[x(6),y(4)],[6,3]);
  assert.deepEqual(right.removed,[[[6,4],[6,2]]]);
  const circle=newShape('circle',[2,2,12,12]);
  assert.equal(knifeTrim(circle,[x(2)],[2,7]).whole,true);
});

test('knife picks the nearest disconnected portion of an open zigzag, without adding vertices to untouched spans',()=>{
  const shape={...newShape('polyline',[2,2,12,10]),vertices_cm:[[2,2],[12,2],[12,6],[2,6],[2,10],[12,10]]};
  for(const [py,expected] of [[2,[[5,2],[9,2]]],[6,[[9,6],[5,6]]],[10,[[5,10],[9,10]]]]){
    const t=knifeTrim(shape,[x(5),x(9)],[7,py]);
    assert.deepEqual(t.removed,[expected]);
    assert.equal(t.remaining.length,2);
    for(const other of [2,6,10].filter(v=>v!==py)){
      const retained=t.remaining.flat().filter(p=>p[1]===other);
      assert.deepEqual(retained.map(p=>p[0]).sort((a,b)=>a-b),[2,12]);
    }
  }
});
test('knife picks either arc of a circle in a strip and keeps a connected wrap-around half intact',()=>{
  const shape=newShape('circle',[2,2,12,12]);
  const top=knifeTrim(shape,[x(5),x(9)],[7,2]);
  const bottom=knifeTrim(shape,[x(5),x(9)],[7,12]);
  assert.equal(top.removed.length,1);assert.equal(bottom.removed.length,1);
  assert.ok(top.removed[0].every(p=>p[1]<7));
  assert.ok(bottom.removed[0].every(p=>p[1]>7));
  assert.equal(top.remaining.length,1);assert.equal(bottom.remaining.length,1);
  const half=knifeTrim(shape,[x(7)],[12,7]);
  assert.equal(half.removed.length,1);assert.equal(half.remaining.length,1);
  assert.ok(half.removed[0].every(p=>p[0]>=7-1e-8));
});

test('knife stops at a collinear inserted polygon vertex between guides, including the closed path seam',()=>{
  const shape={...newShape('polygon',[2,2,12,10]),vertices_cm:[[7,2],[12,2],[12,10],[2,10],[2,2]]};
  const guides=[x(5),x(9)];
  const left=knifeTrim(shape,guides,[6,2]),right=knifeTrim(shape,guides,[8,2]);
  assert.deepEqual(left.removed,[[[5,2],[7,2]]]);
  assert.deepEqual(right.removed,[[[7,2],[9,2]]]);
  assert.deepEqual(left.remaining,[[[7,2],[12,2],[12,10],[2,10],[2,2],[5,2]]]);
  assert.deepEqual(right.remaining,[[[9,2],[12,2],[12,10],[2,10],[2,2],[7,2]]]);
  assert.equal(knifeTrim(shape,[],[6,2]).whole,true);
  assert.deepEqual(knifeTrim(shape,guides,[7,10]).removed,[[[9,10],[5,10]]]);
});
test('knife picks the individual straight part between guides and a bent line vertex',()=>{
  const shape={...newShape('polyline',[2,2,12,8]),vertices_cm:[[2,2],[7,2],[8,6],[12,8]]};
  const guides=[x(5),x(9)];
  const left=knifeTrim(shape,guides,[6,2]),middle=knifeTrim(shape,guides,[7.5,4]),right=knifeTrim(shape,guides,[8.5,6.25]);
  assert.deepEqual(left.removed,[[[5,2],[7,2]]]);
  assert.deepEqual(left.remaining,[[[2,2],[5,2]],[[7,2],[8,6],[12,8]]]);
  assert.deepEqual(middle.removed,[[[7,2],[8,6]]]);
  assert.deepEqual(middle.remaining,[[[2,2],[7,2]],[[8,6],[12,8]]]);
  assert.deepEqual(right.removed,[[[8,6],[9,6.5]]]);
  const rotated={...shape,vertices_cm:shape.vertices_cm.map(([a,b])=>[b,a])};
  assert.deepEqual(knifeTrim(rotated,[y(5),y(9)],[2,6]).removed,[[[2,5],[2,7]]]);
});

test('knife hover markers show all real vertices and endpoints of the highlighted partial trim',()=>{
  const shape={...newShape('polygon',[2,2,12,10]),vertices_cm:[[7,2],[12,2],[12,10],[2,10],[2,2]]};
  const markers=(s,g,p)=>knifePreviewVertices(s,knifeTrim(s,g,p),p);
  assert.deepEqual(markers(shape,[x(5),x(9)],[6,2]),[[5,2],[7,2]]);
  assert.deepEqual(markers(shape,[x(5),x(9)],[8,2]),[[7,2],[9,2]]);
  assert.deepEqual(markers(shape,[x(5),x(9)],[7,10]),[[9,10],[5,10]]);
  assert.deepEqual(markers(rect,[],[7,2]),[[2,2],[12,2]]);
  assert.deepEqual(markers(rect,[],[12,6]),[[12,2],[12,10]]);
  assert.deepEqual(markers(rect,[x(7)],[2,6]),[[7,10],[2,10],[2,2],[7,2]]);
  for(const p of [[9,2],[12,6],[9,10]])assert.deepEqual(markers(rect,[x(7)],p),[[7,2],[12,2],[12,10],[7,10]]);
  for(const p of [[2,4],[7,2],[12,4]])assert.deepEqual(markers(rect,[y(6)],p),[[2,6],[2,2],[12,2],[12,6]]);
  const many={...newShape('polygon',[2,2,12,10]),vertices_cm:[[2,2],[9,2],[12,3],[11,7],[12,9],[9,10],[2,10]]};
  assert.deepEqual(markers(many,[x(7)],[12,3]),[[7,2],[9,2],[12,3],[11,7],[12,9],[9,10],[7,10]]);
  const line=newShape('line',[2,2,12,2]);
  assert.deepEqual(markers(line,[],[7,2]),[[2,2],[12,2]]);
  const chain={...newShape('polyline',[2,2,12,10]),vertices_cm:[[2,2],[7,2],[7,10],[12,10]]};
  assert.deepEqual(markers(chain,[],[7,6]),[[7,2],[7,10]]);
});
test('knife hover markers omit sampled arc points and closed smooth loops',()=>{
  const circle=newShape('circle',[2,2,12,12]);
  const p=[12,7],trim=knifeTrim(circle,[x(7)],p),vertices=knifePreviewVertices(circle,trim,p);
  assert.equal(vertices.length,2);
  assert.deepEqual(vertices,[[7,2],[7,12]]);
  assert.deepEqual(knifePreviewVertices(circle,knifeTrim(circle,[],p),p),[]);
  const rounded={...rect,radii_cm:[1,1,1,1]},rp=[2,6],rt=knifeTrim(rounded,[x(7)],rp);
  assert.equal(knifePreviewVertices(rounded,rt,rp).length,2);
});

test('one dividing guide through a polygon vertex removes the complete connected side up to the next contact',()=>{
  const shape={...newShape('polygon',[2,2,12,10]),vertices_cm:[[2,2],[7,2],[9,2],[12,3],[11,7],[12,9],[9,10],[7,10],[2,10]]};
  const expected=[[7,2],[9,2],[12,3],[11,7],[12,9],[9,10],[7,10]];
  for(const p of [[8,2],[12,3],[11.5,5],[11.5,8],[10.5,9.5]]){
    const t=knifeTrim(shape,[x(7)],p);
    assert.deepEqual(t.removed,[expected]);
    assert.deepEqual(knifePreviewVertices(shape,t,p),expected);
    assert.deepEqual(t.remaining,[[[7,10],[2,10],[2,2],[7,2]]]);
  }
  const left=knifeTrim(shape,[x(7)],[2,6]);
  assert.deepEqual(left.removed,[[[7,10],[2,10],[2,2],[7,2]]]);
  // One contact at an existing vertex, the other in the middle of an edge.
  const one={...shape,vertices_cm:shape.vertices_cm.filter(p=>!(p[0]===7&&p[1]===10))};
  assert.deepEqual(knifeTrim(one,[x(7)],[11.5,5]).removed,[expected]);
  // The result must not depend on the polygon's stored starting vertex.
  const reordered={...shape,vertices_cm:[...shape.vertices_cm.slice(4),...shape.vertices_cm.slice(0,4)]};
  assert.deepEqual(knifeTrim(reordered,[x(7)],[12,9]).removed,[expected]);
  const rotated={...shape,vertices_cm:shape.vertices_cm.map(([a,b])=>[b,a])};
  assert.deepEqual(knifeTrim(rotated,[y(7)],[5,11.5]).removed,[expected.map(([a,b])=>[b,a])]);
});
test('one guide stops at a tangent vertex on that guide, but not intervening bends',()=>{
  const poly={...newShape('polygon',[2,2,12,10]),vertices_cm:[[2,2],[9,2],[12,4],[7,6],[12,8],[9,10],[2,10]]};
  const upper=knifeTrim(poly,[x(7)],[10.5,3]);
  const lower=knifeTrim(poly,[x(7)],[10.5,9]);
  assert.deepEqual(upper.removed,[[[7,2],[9,2],[12,4],[7,6]]]);
  assert.deepEqual(lower.removed,[[[7,6],[12,8],[9,10],[7,10]]]);
});

test('knife selects both bent polygon edges between perpendicular guides, including a contact at a real vertex',()=>{
  const pts=[[2,2],[6,2],[10,4],[11,6],[12,8],[6,10],[2,10]];
  const shape={...newShape('polygon',[2,2,12,10]),vertices_cm:pts};
  const guides=[x(6),y(6)],expected=[[6,2],[10,4],[11,6]],remaining=[[11,6],[12,8],[6,10],[2,10],[2,2],[6,2]];
  for(const p of [[8,3],[10.5,5]]){
    const t=knifeTrim(shape,guides,p);
    assert.deepEqual(t.removed,[expected]);assert.deepEqual(t.remaining,[remaining]);
    assert.deepEqual(knifePreviewVertices(shape,t,p),expected);
  }
  // Also work when the second intersection lies inside an edge.
  const interior={...shape,vertices_cm:pts.filter(([a,b])=>!(a===11&&b===6))};
  assert.deepEqual(knifeTrim(interior,guides,[10.5,5]).removed,[expected]);
  // The stored polygon seam may be the intermediate corner.
  const reordered={...shape,vertices_cm:[...pts.slice(2),...pts.slice(0,2)]};
  assert.deepEqual(knifeTrim(reordered,guides,[8,3]).removed,[expected]);
  // A guide touching a corner at an outer bound still delimits a mixed-axis run.
  const outer={...newShape('polygon',[2,2,12,10]),vertices_cm:[[2,3],[6,2],[10,4],[12,6],[11,10],[2,10]]};
  assert.deepEqual(knifeTrim(outer,[x(6),y(6)],[8,3]).removed,[[[6,2],[10,4],[12,6]]]);
  // An open polyline follows the same guide-to-guide rule.
  const line={...newShape('polyline',[2,2,12,8]),vertices_cm:[[2,2],[6,2],[10,4],[12,8]]};
  assert.deepEqual(knifeTrim(line,guides,[8,3]).removed,[expected]);
});
