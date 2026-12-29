const {test}=require('node:test');
const assert=require('node:assert/strict');
const {boundaryLimits,snapGuide,snapGuidePair,hitGuide,snapPointToGuides,snapTranslationToGuides}=require('../.contract-build/core/guides.js');
const {newShape,newDocument}=require('../.contract-build/core/document.js');
const {decodeDocument,encodeDocument}=require('../.contract-build/core/document-codec.js');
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
test('guides snap to short interior steps of a rounded polygon, not only its overall bounds',()=>{
  const shape={...newShape('polygon',[10,7,25,15]),
    vertices_cm:[[10,9],[14,9],[14,7],[25,7],[25,15],[10,15]],
    radii_cm:[0,1,0,1,0,1]};
  assert.deepEqual(boundaryLimits(shape,'x'),[10,25]);
  assert.deepEqual(boundaryLimits(shape,'y'),[7,15]);
  close(snapGuide('x',14.05,[shape],new Set(),0.12),14);
  close(snapGuide('y',9.05,[shape],new Set(),0.12),9);
  assert.deepEqual(snapGuidePair([14.05,9.05],[shape],new Set(),0.12),[14,9]);
  assert.equal(snapGuide('x',14.4,[shape],new Set(),0.12),14.4);
  assert.deepEqual(snapGuidePair([13.05,8.05],[shape],new Set(),0.12),[13.05,8.05]);
  const hidden={...shape,layer_hidden:true};
  assert.equal(snapGuide('x',14.05,[hidden],new Set(),0.12),14.05);
  const bad={...shape,shape_id:'invalid'};
  assert.equal(snapGuide('x',14.05,[bad],new Set(['invalid']),0.12),14.05);
});
test('nearest internal polyline vertices remain valid but rounded polygon arcs are not snap targets',()=>{
  const polyline={...newShape('polyline',[0,0,10,8]),vertices_cm:[[0,0],[4,3],[4,8],[10,8]]};
  assert.deepEqual(snapGuidePair([4.1,3.1],[polyline],new Set(),0.2),[4,3]);
  const other={...newShape('rectangle',[4.15,0,9,10])};
  assert.equal(snapGuide('x',4.13,[polyline,other],new Set(),0.2),4.15);
  const shape={...newShape('polygon',[0,0,10,10]),
    vertices_cm:[[0,0],[10,0],[10,10],[5,7],[0,10]],radii_cm:[0,0,0,1,0]};
  const {roundedPolygonCorners}=require('../.contract-build/core/polygon-fillet.js');
  const corner=roundedPolygonCorners(shape.vertices_cm,shape.radii_cm)[3];
  const x=corner.enter[0]+0.01;
  assert.equal(snapGuide('x',x,[shape],new Set(),0.03),x);
  const y=corner.center[1]-corner.radius+0.01;
  assert.equal(snapGuide('y',y,[shape],new Set(),0.03),y);
  assert.equal(snapGuide('y',7.01,[shape],new Set(),0.03),7.01);
  const rounded={...newShape('polygon',[0,0,10,10]),vertices_cm:[[0,0],[10,0],[10,10],[0,10]],radii_cm:[1,1,1,1]};
  assert.deepEqual(snapGuidePair([1.05,1.05],[rounded],new Set(),0.12),[1.05,1.05]);
  assert.deepEqual(snapGuidePair([0.05,0.05],[rounded],new Set(),0.12),[0,0]);
});

test('guide pair independently snaps both axes to the nearest visible shape boundaries',()=>{
  const shape=newShape('rectangle',[2,3,10,9]);
  const hidden={...newShape('rectangle',[2.1,3.1,8,7]),layer_hidden:true};
  assert.deepEqual(snapGuidePair([2.12,3.14],[shape,hidden],new Set(),0.2),[2,3]);
  assert.deepEqual(snapGuidePair([2.12,4.5],[shape],new Set(),0.2),[2,4.5]);
  assert.deepEqual(snapGuidePair([4.5,4.5],[shape],new Set(),0.2),[4.5,4.5]);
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

test('guide appearance is shared, optional, validated and preserved in saved documents',()=>{
  const {guideAppearance,guideDash}=require('../.contract-build/core/document.js');
  const doc=newDocument(20,20);
  assert.deepEqual(guideAppearance(),{color:'#646464',style:'solid'});
  assert.deepEqual(guideAppearance({hidden:false,locked:false}),guideAppearance());
  for(const style of ['solid','dashed','dash-dot']){
    const saved={...doc,guides:[{axis:'x',position_cm:2},{axis:'y',position_cm:3}],
      guide_layer:{hidden:false,locked:false,color:'#123abc',style}};
    assert.deepEqual(decodeDocument(encodeDocument(saved)),saved);
    assert.deepEqual(guideAppearance(saved.guide_layer),{color:'#123abc',style});
  }
  assert.deepEqual(guideDash('solid'),[]);
  assert.deepEqual(guideDash('dashed'),[8,5]);
  assert.deepEqual(guideDash('dash-dot'),[8,4,1,4]);
  for(const extra of [{color:'#123'},{color:22},{style:'dotted'},{style:null}])
    assert.throws(()=>decodeDocument(JSON.stringify({...doc,guide_layer:{hidden:false,locked:false,...extra}})));
});
test('figure vertices snap to nearest guide on either axis and exact intersections',()=>{
  const guides=[{axis:'x',position_cm:2},{axis:'x',position_cm:2.4},{axis:'y',position_cm:5}];
  assert.deepEqual(snapPointToGuides([2.35,5.1],guides,.2),{point:[2.4,5],snappedX:true,snappedY:true});
  assert.deepEqual(snapPointToGuides([2.1,10],guides,.2),{point:[2,10],snappedX:true,snappedY:false});
  assert.deepEqual(snapPointToGuides([10,5.05],guides,.2),{point:[10,5],snappedX:false,snappedY:true});
  assert.deepEqual(snapPointToGuides([10,10],guides,.2).point,[10,10]);
  assert.deepEqual(snapPointToGuides([2.1,5.1],[],.2).point,[2.1,5.1]);
});
test('moving an entire shape snaps by vertices without altering geometry',()=>{
  const guides=[{axis:'x',position_cm:4},{axis:'y',position_cm:6}];
  const vertices=[[0,0],[4,0],[4,2],[0,2]];
  const delta=snapTranslationToGuides(vertices,[.1,3.9],guides,.2);
  assert.ok(Math.abs(delta[0])<1e-10);
  assert.ok(Math.abs(delta[1]-4)<1e-10);
  assert.deepEqual(snapTranslationToGuides(vertices,[2,2],guides,.2),[2,2]);
});

test('guide duplicate displacement uses millimetres and preserves drag direction',()=>{
  const {guideOffsetPosition}=require('../.contract-build/core/guides.js');
  assert.equal(guideOffsetPosition(10,1,'25'),12.5);
  assert.equal(guideOffsetPosition(10,-1,'25'),7.5);
  assert.equal(guideOffsetPosition(10,-1,'-2,5'),10.25);
  for(const input of ['','-','.','1e9','Infinity','abc','123456789'])
    assert.equal(guideOffsetPosition(10,1,input),null);
});

test('guide copies persist their reference, track source position and survive source deletion',()=>{
  const {duplicateGuideAt,guideReference,moveGuideAt}=require('../.contract-build/core/guides.js');
  const guides=duplicateGuideAt([{axis:'x',position_cm:2}],0,5,'base','copy');
  const doc={...newDocument(20,20),guides};
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
  assert.equal(guideReference(guides[1],guides),2);
  const moved=moveGuideAt(guides,0,3);
  assert.equal(guideReference(moved[1],moved),3);assert.equal(moved[1].position_cm,5);
  assert.equal(guideReference(moved[1],moved.slice(1)),3);
  const edited=moveGuideAt(moved,1,7);
  assert.equal(edited[1].guide_id,'copy');assert.equal(guideReference(edited[1],edited),3);
  const second=duplicateGuideAt(edited,1,9,'unused','second');
  assert.equal(guideReference(second[2],second),7);
  assert.throws(()=>decodeDocument(JSON.stringify({...doc,guides:[guides[0],{...guides[1],guide_id:'base'}]})));
  assert.throws(()=>decodeDocument(JSON.stringify({...doc,guides:[guides[0],{...guides[1],axis:'y'}]})));
});


test('rectangle and diagonal circle snap during drawing, Shift frees both axes',()=>{
  const {snapDrawingPoint,snapCircleEnd,ellipseDragBounds}=require('../.contract-build/core/guides.js');
  const guides=[{axis:'x',position_cm:2},{axis:'y',position_cm:3},{axis:'x',position_cm:7},{axis:'y',position_cm:8}];
  const start=snapDrawingPoint([2.1,2.95],guides,.2,20,20).point;
  assert.deepEqual(start,[2,3]);
  assert.deepEqual(snapDrawingPoint([6.9,8.1],guides,.2,20,20,true).point,[7,8]);
  const circle=ellipseDragBounds(start,[6.9,8.1],guides,.2,20,20,false);
  assert.deepEqual(circle.coords,[2,3,7,8]);assert.equal(circle.snappedX,true);assert.equal(circle.snappedY,true);
  assert.deepEqual(snapCircleEnd([7,8],[2.1,3.1],guides,.2,20,20).coords,[7,8,2,3]);
  assert.deepEqual(snapCircleEnd([18,18],[21,21],[{axis:'x',position_cm:20.1}],.2,20,20).coords,[18,18,20,20]);
  assert.deepEqual(ellipseDragBounds([5,4],[12,7],[],.2,20,20,false).coords,[5,4,10,9]);
  assert.deepEqual(ellipseDragBounds([5,4],[12,7],[],.2,20,20,true).coords,[5,4,12,7]);
  assert.deepEqual(ellipseDragBounds(start,[6.9,10],guides,.2,20,20,true).coords,[2,3,7,10]);
  assert.deepEqual(ellipseDragBounds([10,10],[2,4],[],.2,20,20,false).coords,[10,10,3,3]);
  assert.deepEqual(ellipseDragBounds([10,10],[2,4],[],.2,20,20,true).coords,[10,10,2,4]);
  const {isEllipse}=require('../.contract-build/core/document.js');
  assert.equal(isEllipse(newShape('circle',[0,0,2,2])),false);
  assert.equal(isEllipse(newShape('circle',[0,0,2,3])),true);
  const doc={...newDocument(20,20),objects:[newShape('circle',[0,0,2,3])]};
  assert.deepEqual(decodeDocument(encodeDocument(doc)),doc);
});
test('circle preserves both guides selected at its start and holds compatible opposite snapping',()=>{
  const {snapDrawingPoint,snapCircleEnd}=require('../.contract-build/core/guides.js');
  const guides=[{axis:'x',position_cm:2},{axis:'y',position_cm:3},{axis:'x',position_cm:7},{axis:'y',position_cm:8},
    {axis:'x',position_cm:7.25}];
  const anchor=snapDrawingPoint([2.07,2.96],guides,.2,20,20);
  assert.equal(anchor.snappedX,true);assert.equal(anchor.snappedY,true);
  for(const p of [[6,9],[8,7],[7,10],[9,7],[4,9]]){
    const circle=snapCircleEnd(anchor.point,p,guides,.2,20,20);
    assert.deepEqual(circle.coords.slice(0,2),[2,3]);
    assert.ok(Math.abs((circle.coords[2]-2)-(circle.coords[3]-3))<1e-8);
  }
  const exact=snapCircleEnd(anchor.point,[7.1,8.05],guides,.2,20,20);
  assert.deepEqual(exact.coords,[2,3,7,8]);assert.equal(exact.snappedX,true);assert.equal(exact.snappedY,true);
  const held=snapCircleEnd(anchor.point,[7.28,8.24],guides,.2,20,20,exact.snapSide);
  assert.deepEqual(held.coords,[2,3,7,8]);
  const released=snapCircleEnd(anchor.point,[8,9],guides,.2,20,20,held.snapSide);
  assert.deepEqual(released.coords,[2,3,8,9]);
  const reverse=snapCircleEnd([7,8],[2.05,3.02],guides,.2,20,20);
  assert.deepEqual(reverse.coords,[7,8,2,3]);assert.equal(reverse.snappedX,true);assert.equal(reverse.snappedY,true);
  const single=snapCircleEnd([2,3],[6.9,8], [{axis:'x',position_cm:7}],.2,20,20);
  assert.deepEqual(single.coords,[2,3,7,8]);assert.equal(single.snappedX,true);assert.equal(single.snappedY,false);
});

test('selectable figures outrank coincident guides unless an explicit modifier requests the guide',()=>{
  const {guideHasPriority}=require('../.contract-build/core/guides.js');
  assert.equal(guideHasPriority(0,true),false);
  assert.equal(guideHasPriority(0,false),true);
  assert.equal(guideHasPriority(0,true,true),true);
  assert.equal(guideHasPriority(0,true,false,true),true);
  assert.equal(guideHasPriority(0,false,false,false,true),false);
  assert.equal(guideHasPriority(null,false,true,true),false);
});

test('guide selection brightens the display colour without changing saved appearance',()=>{
  const {guideAppearance,selectedGuideColor}=require('../.contract-build/core/document.js');
  assert.equal(selectedGuideColor(guideAppearance().color),'#ffffff');
  assert.equal(selectedGuideColor('#808080'),'#c7c7c7');
  assert.equal(selectedGuideColor('#0066cc'),'#80b3e6');
  assert.equal(selectedGuideColor('#ff0000'),'#ff8080');
  assert.equal(selectedGuideColor('#ffffff'),'#ffffff');
  const layer={hidden:false,locked:false,color:'#123abc',style:'dash-dot'};
  selectedGuideColor(guideAppearance(layer).color);
  assert.deepEqual(guideAppearance(layer),{color:'#123abc',style:'dash-dot'});
});
