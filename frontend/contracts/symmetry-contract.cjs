const {test}=require('node:test');
const assert=require('node:assert/strict');
const {symmetryShape,reflectPoint}=require('../.contract-build/core/symmetry.js');
const {newShape,newDocument}=require('../.contract-build/core/document.js');
const {corners,lineEnds,boundaryDistance,offsetShape}=require('../.contract-build/core/geometry.js');
const {decodeDocument,encodeDocument}=require('../.contract-build/core/document-codec.js');
const {polygonBounds}=require('../.contract-build/core/polygon.js');
const {holeRowParts,createContourHoleRow}=require('../.contract-build/core/holes.js');
const {createEditorStore}=require('../.contract-build/editor/editor-store.js');
const X={axis:'x',position_cm:8},Y={axis:'y',position_cm:10};
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<1e-8;
const path=(vertices)=>({...newShape('polyline',polygonBounds(vertices)),vertices_cm:vertices,layer_id:3,shape_id:'original',layer_name:'Half'});
function headless(){return createEditorStore({signal(initial){let value=initial;const read=()=>value;read.set=v=>{value=v;};read.asReadonly=()=>()=>value;return read;},computed:read=>read});}
function open(objects,guides=[X,Y],guide_layer){const s=headless();s.open(encodeDocument({...newDocument(30,20),objects,guides,guide_layer}),'fixture.lcad');s.chooseTool('symmetry');return s;}
test('reflection of rotated asymmetric rounded rectangles on both axes preserves actual corners and radii',()=>{
 const source={...newShape('rectangle',[2,3,6,9]),angle:35,radii_cm:[.1,.2,.3,.4],layer_id:1,shape_id:'a',color:'#123456'};
 for(const g of [X,Y]){
  const res=symmetryShape(source,g);assert.equal(res.kind,'copy');
  const actual=corners(res.shape),expected=corners(source).map(p=>reflectPoint(p,g));
  expected.forEach((p,i)=>{const j=actual.findIndex(q=>near(p,q));assert.ok(j>=0);assert.equal(res.shape.radii_cm[j],source.radii_cm[i]);});
  assert.equal(res.shape.color,source.color);assert.equal(res.shape.thickness,source.thickness);assert.equal(res.shape.shape_id,undefined);
 }
});
test('reflection keeps polygon vertices and their radii, ellipse size, and line endpoints',()=>{
 const vertices=[[2,2],[5,2],[6,4],[3,6]];
 const poly={...newShape('polygon',polygonBounds(vertices)),vertices_cm:vertices,radii_cm:[.1,.2,.3,.4]};
 for(const g of [X,Y]){
  assert.deepEqual(symmetryShape(poly,g).shape.vertices_cm,vertices.map(p=>reflectPoint(p,g)));
  assert.deepEqual(symmetryShape(poly,g).shape.radii_cm,poly.radii_cm);
  const el={...newShape('circle',[1,2,7,5]),angle:30};
  const reflected=symmetryShape(el,g).shape;
  assert.equal(reflected.coords[2]-reflected.coords[0],6);assert.equal(reflected.coords[3]-reflected.coords[1],3);assert.equal(reflected.angle,330);
  const line={...newShape('line',[1,3,5,6]),angle:23};
  const ends=lineEnds(symmetryShape(line,g).shape);lineEnds(line).forEach((p,i)=>assert.ok(near(reflectPoint(p,g),ends[i])));
 }
});
test('two endpoints on the axis form a single polygon on the original layer, no duplicate seam',()=>{
 const source=path([[8,2],[4,2],[3,5],[4,8],[8,8]]);
 const r=symmetryShape(source,X);
 assert.equal(r.kind,'merge');assert.equal(r.shape.type,'polygon');
 assert.equal(r.shape.layer_id,3);assert.equal(r.shape.shape_id,'original');assert.equal(r.shape.layer_name,'Half');
 assert.deepEqual(r.shape.vertices_cm,[[8,2],[4,2],[3,5],[4,8],[8,8],[12,8],[13,5],[12,2]]);
 const doc={...newDocument(30,20),objects:[r.shape]};assert.deepEqual(decodeDocument(encodeDocument(doc)).objects[0].vertices_cm,r.shape.vertices_cm);
});
test('one endpoint on the axis joins reflected open paths, horizontal and vertical, in either order',()=>{
 for(const g of [X,Y]){
  const points=g.axis==='x'?[[8,2],[5,3],[4,5]]:[[2,10],[3,7],[5,6]];
  for(const vertices of [points,[...points].reverse()]){
   const r=symmetryShape(path(vertices),g);
   assert.equal(r.kind,'merge');assert.equal(r.shape.type,'polyline');assert.equal(r.shape.vertices_cm.length,5);
   assert.equal(r.shape.vertices_cm.filter(p=>near(p,points[0])).length,1);assert.equal(r.shape.layer_id,3);
  }
 }
 assert.equal(symmetryShape(path([[8,1],[8,2],[8,3]]),X).kind,'unchanged');
});
test('a linked contour is mirrored as an independent contour with provenance and no source id',()=>{
 const base={...newShape('rectangle',[1,1,6,6]),shape_id:'a'};
 const child={...offsetShape(base,3,false,base.thickness),source_id:'a',shape_id:'b',offset_mm:3,offset_outward:false};
 const result=symmetryShape(child,X);
 assert.equal(result.kind,'copy');assert.ok(result.shape.is_contour);assert.equal(result.shape.source_id,undefined);
 assert.equal(result.shape.offset_mm,undefined);assert.equal(result.shape.offset_outward,undefined);
});
test('all hole types reflect their actual individual boundaries',()=>{
 for(const kind of ['round','french','diamond']){
  const original=createContourHoleRow(kind,5,[{position_cm:[2,2],angle:20},{position_cm:[3,4],angle:75}]);
  for(const guide of [X,Y]){
   const reflected=symmetryShape(original,guide).shape;
   const a=holeRowParts(original),b=holeRowParts(reflected);assert.equal(b.length,a.length);
   for(let i=0;i<a.length;i++){
    const pts=kind==='round'?[[a[i].coords[0],(a[i].coords[1]+a[i].coords[3])/2]]:kind==='french'?lineEnds(a[i]):a[i].vertices_cm;
    for(const p of pts)assert.ok(boundaryDistance(b[i],reflectPoint(p,guide))<1e-8);
   }
   decodeDocument(encodeDocument({...newDocument(30,20),objects:[reflected]}));
  }
 }
});
test('editor performs source then guide selection, copy and undo; locked guide can be used without changes',()=>{
 const store=open([{...newShape('rectangle',[2,2,5,5]),layer_id:1,shape_id:'a'}],[X,Y],{hidden:false,locked:true});
 assert.equal(store.symmetryTarget([3,3],.05),-1);
 assert.equal(store.symmetryTarget([3,2],.05),0);
 assert.equal(store.symmetryGuideTarget([8,3],.05),null);
 store.pointerDown([3,2],.05);assert.equal(store.symmetrySource().layer_id,1);assert.equal(store.document().objects.length,1);assert.equal(store.canUndo(),false);
 assert.equal(store.symmetryGuideTarget([8,3],.05),0);
 store.pointerDown([8,3],.05);assert.equal(store.document().objects.length,2);assert.deepEqual(store.document().objects[1].coords,[11,2,14,5]);
 assert.notEqual(store.document().objects[1].layer_id,1);assert.notEqual(store.document().objects[1].shape_id,'a');assert.deepEqual(store.document().guides,[X,Y]);assert.equal(store.symmetrySource(),null);assert.equal(store.tool(),'cursor');
 store.undo();assert.equal(store.document().objects.length,1);assert.deepEqual(store.document().guides,[X,Y]);assert.equal(store.tool(),'cursor');
});
test('editor joins an open path into one closed layer with one undo step; Escape and hidden guides do not change the document',()=>{
 const source=path([[8,2],[4,2],[4,8],[8,8]]);
 const s=open([source]);s.pointerDown([4,5],.05);s.pointerDown([8,5],.05);
 assert.equal(s.document().objects.length,1);assert.equal(s.document().objects[0].layer_id,3);assert.equal(s.document().objects[0].type,'polygon');assert.equal(s.tool(),'cursor');
 s.undo();assert.deepEqual(s.document().objects[0].vertices_cm,source.vertices_cm);
 s.chooseTool('symmetry');s.pointerDown([4,5],.05);s.escapeToCursor();assert.equal(s.symmetrySource(),null);assert.equal(s.tool(),'cursor');
 const hidden=open([source],[X],{hidden:true,locked:false});hidden.pointerDown([4,5],.05);hidden.pointerDown([8,5],.05);assert.equal(hidden.document().objects[0].type,'polyline');assert.equal(hidden.canUndo(),false);
 const locked=open([{...source,layer_locked:true}]);assert.equal(locked.symmetryTarget([4,5],.05),-1);
});
