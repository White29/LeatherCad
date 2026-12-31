const {test}=require('node:test');
const assert=require('node:assert/strict');
const {newShape,newDocument}=require('../.contract-build/core/document.js');
const {offsetShape,center,rotate,bounds,boundaryDistance}=require('../.contract-build/core/geometry.js');
const {polygonBounds}=require('../.contract-build/core/polygon.js');
const {measureHolePath}=require('../.contract-build/core/hole-layout.js');
const {holeStepFit,holeFitEdge,fitHoleContour}=require('../.contract-build/core/hole-fit.js');
const {createEditorStore}=require('../.contract-build/editor/editor-store.js');
const {encodeDocument,decodeDocument}=require('../.contract-build/core/document-codec.js');
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const len=s=>measureHolePath(s).length_cm*10;
function docWith(base,offset=3,outward=false){
 base={...base,shape_id:'base',layer_id:1};
 const contour={...offsetShape(base,offset,outward,base.thickness),shape_id:'contour',source_id:'base',offset_mm:offset,offset_outward:outward,layer_id:2};
 return {...newDocument(30,20),objects:[base,contour]};
}
function headless(doc){
 const s=createEditorStore({signal(initial){let v=initial;const read=()=>v;read.set=n=>{v=n;};read.asReadonly=()=>()=>v;return read;},computed:r=>r});
 s.open(encodeDocument(doc),'test.lcad');s.chooseTool('holes');return s;
}
test('15 mm open contour: exact 5 mm gives four holes; 4 mm proposes +1 or -3',()=>{
 const line={...newShape('line',[1,1,2.5,1]),is_contour:true,layer_id:1,shape_id:'line'};
 const path=measureHolePath(line);
 assert.equal(holeStepFit(path,5).count,4);
 const fit=holeStepFit(path,4);assert.equal(fit.count,null);
 near(fit.add.delta_mm,1);near(fit.remove.delta_mm,-3);assert.equal(fit.add.count,5);assert.equal(fit.remove.count,4);
 const doc={...newDocument(30,20),objects:[line]};
 for(const [mode,option] of [['add',fit.add],['remove',fit.remove],['expand',fit.add],['compress',fit.remove]]){
   const result=fitHoleContour(doc,1,option.length_cm,mode,holeFitEdge(line,[1.75,1],.01));assert.ok(result);
   near(len(result.contour),option.length_cm*10);assert.equal(result.contour.type,'line');assert.equal(result.contour.layer_id,1);
 }
 const s=headless(doc);s.pointerDown([1.75,1],.02);s.setHoleSpacing('5');assert.equal(s.holeCount(),'4');assert.ok(s.applyHoleRow());
 const row=s.document().objects[1].hole_row;assert.equal(row.count,4);assert.equal(row.spacing_mm,5);
 for(let i=1;i<4;i++)near((row.placements[i].position_cm[0]-row.placements[i-1].position_cm[0])*10,5);
});
test('linked rectangle subtracts 2 mm in total, one mm from each horizontal side',()=>{
 const doc=docWith(newShape('rectangle',[2,2,7.3,5]));
 const [base,contour]=doc.objects,fit=holeStepFit(measureHolePath(contour),5);
 near(fit.length_mm,142);near(fit.remove.delta_mm,-2);near(fit.add.delta_mm,3);
 const edge=holeFitEdge(contour,[4.65,4.7],.01);assert.ok(edge);
 const result=fitHoleContour(doc,2,fit.remove.length_cm,'remove',edge);
 assert.ok(result);near(len(result.contour),140);assert.equal(result.preview.length,2);
 for(const p of result.preview)near(Math.hypot(p.b[0]-p.a[0],p.b[1]-p.a[1])*10,1);
 const [b,c]=result.objects;
 near((b.coords[2]-b.coords[0])*10,52);near((b.coords[3]-b.coords[1])*10,30);
 near((c.coords[2]-c.coords[0])*10,46);near((c.coords[3]-c.coords[1])*10,24);assert.equal(c.source_id,'base');assert.equal(c.offset_mm,3);
 assert.deepEqual(center(b.coords),center(base.coords));near(len(doc.objects[1]),142);
 const plus=fitHoleContour(doc,2,fit.add.length_cm,'add',edge);assert.ok(plus);near(len(plus.contour),145);
 for(const p of plus.preview)near(Math.hypot(p.b[0]-p.a[0],p.b[1]-p.a[1])*10,1.5);
 decodeDocument(encodeDocument({...doc,objects:result.objects}));
});
test('vertical and rotated rectangle edge adjustments preserve perpendicular dimension and both radii',()=>{
 const doc=docWith({...newShape('rectangle',[2,2,8,6]),angle:35,radii_cm:[.5,.5,.5,.5]});
 const contour=doc.objects[1],c=center(contour.coords),p=rotate([contour.coords[0],c[1]],c,35);
 const edge=holeFitEdge(contour,p,.01);assert.ok(edge);
 const target=measureHolePath(contour).length_cm+.2;
 const result=fitHoleContour(doc,2,target,'add',edge);assert.ok(result);near(len(result.contour),target*10);
 const base=result.objects[0];near(base.coords[2]-base.coords[0],6);near(base.coords[3]-base.coords[1],4.1);assert.deepEqual(base.radii_cm,[.5,.5,.5,.5]);
 assert.equal(result.preview.length,2);
});
test('uniform expansion/compression keep selected contour aspect ratio, circles/ellipses and offset exact',()=>{
 for(const type of ['rectangle','circle']){
   const doc=docWith({...newShape(type,[2,2,7,5]),angle:25});
   const original=len(doc.objects[1]),fit=holeStepFit(measureHolePath(doc.objects[1]),7);
   assert.equal(fit.count,null);
   for(const [mode,option] of [['expand',fit.add],['compress',fit.remove]]){
     const result=fitHoleContour(doc,2,option.length_cm,mode);assert.ok(result);
     near(len(result.contour),option.length_cm*10);
     const [l,t,r,b]=bounds(result.contour.coords),[ol,ot,or,ob]=bounds(doc.objects[1].coords);near((r-l)/(b-t),(or-ol)/(ob-ot));
     near(result.objects[0].coords[2]-result.objects[0].coords[0],r-l+.6);near(result.objects[0].coords[3]-result.objects[0].coords[1],b-t+.6);
     assert.equal(result.contour.offset_mm,3);assert.equal(result.contour.angle,25);
   }
   assert.equal(len(doc.objects[1]),original);
 }
 const doc=docWith(newShape('circle',[2,2,6,6]));
 const fit=holeStepFit(measureHolePath(doc.objects[1]),4);
 const result=fitHoleContour(doc,2,fit.add.length_cm,'add');assert.ok(result);near(len(result.contour),fit.add.length_cm*10);
 near(result.contour.coords[2]-result.contour.coords[0],fit.add.length_cm/Math.PI);near(result.objects[0].coords[2]-result.objects[0].coords[0],fit.add.length_cm/Math.PI+.6);
});
test('polygon cut stretches both crossing sections and linked contour is recalculated, not detached',()=>{
 const vertices=[[2,2],[8,2],[8,4],[6,4],[6,8],[2,8]];
 const doc=docWith({...newShape('polygon',polygonBounds(vertices)),vertices_cm:vertices});
 const contour=doc.objects[1],edge=holeFitEdge(contour,[4,2.3],.01);assert.ok(edge);
 const target=measureHolePath(contour).length_cm-.2;
 const result=fitHoleContour(doc,2,target,'remove',edge);assert.ok(result);near(len(result.contour),target*10);assert.equal(result.preview.length,2);
 assert.equal(result.contour.source_id,'base');assert.equal(result.contour.vertices_cm.length,6);
 assert.ok(result.objects[0].vertices_cm[0][0]>2);assert.ok(result.objects[0].vertices_cm[1][0]<8);
});
test('protected shapes, invalid shrink, and an interior hover do not change geometry',()=>{
 const doc=docWith(newShape('rectangle',[2,2,7.3,5]));
 const c=doc.objects[1];assert.equal(holeFitEdge(c,[4,3.5],.01),null);
 assert.equal(fitHoleContour(doc,2,0,'compress'),null);
 doc.objects[0].layer_locked=true;assert.equal(fitHoleContour(doc,2,14,'compress'),null);
});
test('editor fixed step and preview are nonmutating; adjustment and row have separate undo',()=>{
 const doc=docWith(newShape('rectangle',[2,2,7.3,5]));
 const s=headless(doc);s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('5');
 assert.equal(s.holeCount(),'');assert.equal(s.applyHoleRow(),false);assert.equal(s.holeFit().remove.count,28);
 s.chooseHoleFit('remove');assert.equal(s.holeFitMode(),'remove');const before=encodeDocument(s.document());
 const p=s.holeFitPreview([4.65,4.7],.02);assert.ok(p);assert.equal(p.preview.length,2);
 assert.equal(encodeDocument(s.document()),before);assert.equal(s.canUndo(),false);
 s.pointerDown([4.65,4.7],.02);assert.equal(s.holeFitMode(),null);assert.equal(s.holeCount(),'28');near(len(s.document().objects[1]),140);
 assert.equal(s.document().objects.length,2);s.applyHoleRow();assert.equal(s.document().objects[2].hole_row.count,28);assert.equal(s.document().objects[2].hole_row.spacing_mm,5);
 s.finishHoles();s.undo();assert.equal(s.document().objects.length,2);near(len(s.document().objects[1]),140);
 s.undo();near(len(s.document().objects[1]),142);
});
test('correction replaces an already applied draft and cancel restores all original geometry',()=>{
 const doc=docWith(newShape('rectangle',[2,2,7.3,5]));
 const s=headless(doc);s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('2');assert.ok(s.applyHoleRow());const id=s.document().objects[2].shape_id;
 s.setHoleSpacing('5');s.chooseHoleFit('compress');assert.equal(s.document().objects.length,3);assert.equal(s.document().objects[2].shape_id,id);
 assert.equal(s.document().objects[2].hole_row.spacing_mm,5);assert.equal(s.document().objects[2].hole_row.count,28);near(len(s.document().objects[1]),140);
 s.cancelHoles();assert.equal(s.document().objects.length,2);near(len(s.document().objects[1]),142);assert.equal(s.canUndo(),false);assert.equal(s.dirty(),false);
});

test('legacy detached U-shaped offset recovers its unique rectangle and scales base without restoring the missing edge',()=>{
 const doc=docWith(newShape('rectangle',[2,2,14,9]));
 const child=doc.objects[1],vertices=[[8,8.7],[2.3,8.7],[2.3,2.3],[8,2.3]];
 const part={...child,type:'polyline',coords:polygonBounds(vertices),vertices_cm:vertices,angle:0};
 for(const k of ['source_id','offset_mm','offset_outward','radii_cm'])delete part[k];
 doc.objects[1]=part;
 const fit=holeStepFit(measureHolePath(part),5);near(fit.length_mm,178);near(fit.add.delta_mm,2);
 const result=fitHoleContour(doc,2,fit.add.length_cm,'expand');
 assert.ok(result);near(len(result.contour),180);assert.equal(result.contour.type,'polyline');assert.equal(result.contour.vertices_cm.length,4);
 assert.equal(result.contour.source_id,undefined);assert.deepEqual(result.contour.contour_origin,{shape_id:'base',offset_mm:3,outward:false});
 const [base,next]=result.objects;assert.ok(base.coords[2]-base.coords[0]>12);assert.ok(base.coords[3]-base.coords[1]>7);
 const nominal=offsetShape(base,3,false,next.thickness);for(const v of next.vertices_cm)near(boundaryDistance(nominal,v),0);
 const reopened=decodeDocument(encodeDocument({...doc,objects:result.objects}));
 const shorter=fitHoleContour(reopened,2,17.5,'compress');assert.ok(shorter);near(len(shorter.contour),175);assert.ok(shorter.objects[0].coords[2]<base.coords[2]);
});
test('detached cut with recorded origin: local trim changes both actual sides and original rectangle; undo and reopen preserve origin',()=>{
 const doc=docWith(newShape('rectangle',[2,2,14,9]));
 const child=doc.objects[1],vertices=[[8,8.7],[2.3,8.7],[2.3,2.3],[8,2.3]];
 const part={...child,type:'polyline',coords:polygonBounds(vertices),vertices_cm:vertices,angle:0,contour_origin:{shape_id:'base',offset_mm:3,outward:false}};
 for(const k of ['source_id','offset_mm','offset_outward','radii_cm'])delete part[k];
 doc.objects[1]=part;
 const s=headless(doc);s.pointerDown([5,8.7],.02);s.setHoleSpacing('5');s.chooseHoleFit('remove');
 const preview=s.holeFitPreview([5,8.7],.02);assert.ok(preview);assert.equal(preview.preview.length,2);
 for(const p of preview.preview)near(Math.hypot(p.b[0]-p.a[0],p.b[1]-p.a[1])*10,1.5);
 s.pointerDown([5,8.7],.02);near(len(s.document().objects[1]),175);near((s.document().objects[0].coords[2]-s.document().objects[0].coords[0])*10,118.5);
 assert.equal(s.document().objects[1].source_id,undefined);s.finishHoles();s.undo();near(len(s.document().objects[1]),178);near((s.document().objects[0].coords[2]-s.document().objects[0].coords[0])*10,120);
});
test('legacy ambiguous detached offset never changes either potential base; explicit origin respects locked base',()=>{
 const doc=docWith(newShape('rectangle',[2,2,14,9]));
 const child=doc.objects[1],vertices=[[8,8.7],[2.3,8.7],[2.3,2.3],[8,2.3]];
 const part={...child,type:'polyline',coords:polygonBounds(vertices),vertices_cm:vertices,angle:0};
 for(const k of ['source_id','offset_mm','offset_outward','radii_cm'])delete part[k];
 doc.objects[1]=part;doc.objects.push({...doc.objects[0],shape_id:'other',layer_id:3});
 assert.equal(fitHoleContour(doc,2,18,'expand'),null);
 part.contour_origin={shape_id:'base',offset_mm:3,outward:false};doc.objects[0].layer_locked=true;
 assert.equal(fitHoleContour(doc,2,18,'expand'),null);
});
test('detach and knife preserve historical origin, without restoring a live offset or affecting normal source edits',()=>{
 const doc=docWith(newShape('rectangle',[2,2,14,9]));
 const s=headless(doc);s.chooseTool('cursor');s.applyShapeContext(s.shapeContextTarget([5,2.3],.02));
 assert.deepEqual(s.document().objects[1].contour_origin,{shape_id:'base',offset_mm:3,outward:false});
 s.setGuide(null,{axis:'x',position_cm:8});s.chooseTool('knife');s.pointerDown([13.7,5],.02);
 const cut=s.document().objects[1];assert.equal(cut.type,'polyline');assert.equal(cut.source_id,undefined);assert.equal(cut.contour_origin.shape_id,'base');
 const restored=decodeDocument(encodeDocument(s.document()));assert.equal(restored.objects[1].contour_origin.offset_mm,3);
 const fit=holeStepFit(measureHolePath(cut),5);assert.ok(fit.add);
 const result=fitHoleContour(restored,2,fit.add.length_cm,'expand');assert.ok(result);assert.notDeepEqual(result.objects[0].coords,doc.objects[0].coords);
});

test('cancel after only expansion restores the base, contour and history without creating holes',()=>{
 const doc=docWith(newShape('rectangle',[2,2,7.3,5]));
 const s=headless(doc);const original=encodeDocument(s.document());
 s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('5');s.chooseHoleFit('expand');
 near(len(s.document().objects[1]),145);assert.equal(s.document().objects.length,2);
 assert.equal(s.canUndo(),true);s.cancelHoles();assert.equal(s.tool(),'cursor');
 assert.equal(encodeDocument(s.document()),original);assert.equal(s.canUndo(),false);assert.equal(s.dirty(),false);
});
test('multiple corrections and Apply are all provisional; independent layer name and earlier history survive cancellation',()=>{
 const doc=docWith(newShape('rectangle',[2,2,7.3,5]));
 const s=headless(doc);s.renameLayer(1,'Earlier');
 s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('5');s.chooseHoleFit('expand');s.applyHoleRow();
 s.setHoleSpacing('6');s.chooseHoleFit('compress');s.setHoleSpacing('7');s.chooseHoleFit('expand');
 s.renameLayer(1,'Keep name');s.cancelHoles();
 assert.equal(s.tool(),'cursor');near(len(s.document().objects[1]),142);assert.equal(s.document().objects.length,2);
 assert.equal(s.document().objects[0].layer_name,'Keep name');assert.equal(s.canUndo(),true);
 s.undo();assert.equal(s.document().objects[0].layer_name,'Earlier');near(len(s.document().objects[1]),142);
 s.undo();assert.equal(s.document().objects[0].layer_name,undefined);assert.equal(s.canUndo(),false);
});
test('cancel restores legacy detached path and provenance, and Escape does the same for a circle',()=>{
 const doc=docWith(newShape('rectangle',[2,2,14,9]));
 const child=doc.objects[1],vertices=[[8,8.7],[2.3,8.7],[2.3,2.3],[8,2.3]];
 const part={...child,type:'polyline',coords:polygonBounds(vertices),vertices_cm:vertices,angle:0};
 for(const k of ['source_id','offset_mm','offset_outward','radii_cm'])delete part[k];doc.objects[1]=part;
 const s=headless(doc);const saved=encodeDocument(s.document());
 s.pointerDown([5,8.7],.02);s.setHoleSpacing('5');s.chooseHoleFit('expand');
 assert.ok(s.document().objects[1].contour_origin);s.cancelHoles();
 assert.equal(encodeDocument(s.document()),saved);assert.equal(s.canUndo(),false);
 const circle=docWith(newShape('circle',[2,2,6,6]));const c=headless(circle),before=encodeDocument(c.document());
 c.pointerDown([4,2.3],.02);c.setHoleSpacing('4');c.chooseHoleFit('add');assert.notEqual(encodeDocument(c.document()),before);c.escapeToCursor();
 assert.equal(encodeDocument(c.document()),before);assert.equal(c.tool(),'cursor');assert.equal(c.canUndo(),false);
});
test('saving provisional expansion then cancelling restores geometry and marks drawing unsaved',()=>{
 const s=headless(docWith(newShape('rectangle',[2,2,7.3,5])));
 s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('5');s.chooseHoleFit('expand');
 s.markSaved(JSON.stringify(s.project()));assert.equal(s.dirty(),false);
 s.cancelHoles();near(len(s.document().objects[1]),142);assert.equal(s.dirty(),true);assert.equal(s.canUndo(),false);
});

test('guide following is opt-in and only coincident anchors on the corrected shapes move',()=>{
 const doc=docWith(newShape('rectangle',[2,2,7.3,5]));
 doc.guides=[{axis:'x',position_cm:2,guide_id:'left'},{axis:'x',position_cm:7.3,guide_id:'right'},
  {axis:'x',position_cm:2.3},{axis:'x',position_cm:7},{axis:'y',position_cm:2},{axis:'y',position_cm:4.7},
  {axis:'x',position_cm:2.3001},{axis:'x',position_cm:9,guide_id:'copy',copy_source_id:'left',copy_origin_cm:2}];
 doc.guide_dimensions=[{dimension_id:'dim',first_guide_id:'left',second_guide_id:'right',position_cm:6}];
 const s=headless(doc);assert.equal(s.holeFollowGuides(),false);
 s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('5');s.chooseHoleFit('expand');assert.deepEqual(s.document().guides,doc.guides);s.cancelHoles();
 s.chooseTool('holes');s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('5');s.holeFollowGuides.set(true);s.chooseHoleFit('remove');s.pointerDown([4.65,4.7],.02);
 const g=s.document().guides;
 near(g[0].position_cm,2.05);near(g[1].position_cm,7.25);near(g[2].position_cm,2.35);near(g[3].position_cm,6.95);
 near(g[4].position_cm,2);near(g[5].position_cm,4.7);near(g[6].position_cm,2.3001);near(g[7].position_cm,9);near(g[7].copy_origin_cm,2.05);
 assert.equal(g[0].guide_id,'left');assert.equal(g[7].copy_source_id,'left');assert.deepEqual(s.document().guide_dimensions,doc.guide_dimensions);
 const {dimensionGeometry}=require('../.contract-build/core/dimensions.js');
 const dim=dimensionGeometry(s.document().guide_dimensions[0],g);near(Math.abs(dim.from[0]-dim.to[0]),5.2);
 s.cancelHoles();assert.deepEqual(s.document().guides,doc.guides);assert.equal(s.holeFollowGuides(),false);assert.equal(s.canUndo(),false);
});
test('uniform shrink and expansion, and alternate local addition update paired guides; finish and undo restore them',()=>{
 for(const mode of ['expand','compress','add']){
   const doc=docWith(newShape('rectangle',[2,2,7.3,5]));doc.guides=[{axis:'x',position_cm:2},{axis:'y',position_cm:2.3},{axis:'x',position_cm:7}];
   const s=headless(doc);s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('5');s.holeFollowGuides.set(true);
   s.chooseHoleFit(mode);if(mode==='add')s.pointerDown([4.65,4.7],.02);
   const [base,contour]=s.document().objects,gs=s.document().guides;near(gs[0].position_cm,base.coords[0]);near(gs[1].position_cm,contour.coords[1]);near(gs[2].position_cm,contour.coords[2]);
   assert.notDeepEqual(gs,doc.guides);s.finishHoles();assert.equal(s.holeFollowGuides(),false);s.undo();assert.deepEqual(s.document().guides,doc.guides);near(len(s.document().objects[1]),142);
 }
});
test('locked and hidden guide layer are never moved by fitting even with checkbox set',()=>{
 for(const layer of [{hidden:true,locked:false},{hidden:false,locked:true}]){
   const doc=docWith(newShape('rectangle',[2,2,7.3,5]));doc.guide_layer=layer;doc.guides=[{axis:'x',position_cm:2.3}];
   const s=headless(doc);s.pointerDown([4.65,4.7],.02);s.setHoleSpacing('5');s.holeFollowGuides.set(true);s.chooseHoleFit('expand');near(len(s.document().objects[1]),145);assert.deepEqual(s.document().guides,doc.guides);
 }
});
test('trimmed contour endpoint and source edges move together with attached guides',()=>{
 const doc=docWith(newShape('rectangle',[2,2,14,9]));const child=doc.objects[1],vertices=[[8,8.7],[2.3,8.7],[2.3,2.3],[8,2.3]];
 const part={...child,type:'polyline',coords:polygonBounds(vertices),vertices_cm:vertices,angle:0};for(const k of ['source_id','offset_mm','offset_outward','radii_cm'])delete part[k];doc.objects[1]=part;
 doc.guides=[{axis:'x',position_cm:8},{axis:'x',position_cm:2},{axis:'x',position_cm:2.3},{axis:'y',position_cm:8.7}];
 const s=headless(doc);s.pointerDown([5,8.7],.02);s.setHoleSpacing('5');s.holeFollowGuides.set(true);s.chooseHoleFit('expand');
 const [base,cut]=s.document().objects,g=s.document().guides;
 near(g[0].position_cm,cut.vertices_cm[0][0]);near(g[1].position_cm,base.coords[0]);near(g[2].position_cm,cut.vertices_cm[1][0]);near(g[3].position_cm,cut.vertices_cm[0][1]);
 s.cancelHoles();assert.deepEqual(s.document().guides,doc.guides);
});
test('anchor correspondence follows inner polygon edges and ellipse extrema, never an adjacent free guide',()=>{
 const {followFittedGuides,boundaryLimits}=require('../.contract-build/core/guides.js');
 const va=[[2,2],[8,2],[8,4],[5,4],[5,8],[2,8]],vb=[[2,2],[9,2],[9,4],[6,4],[6,8],[2,8]];
 const a={...newShape('polygon',polygonBounds(va)),vertices_cm:va,layer_id:1},b={...a,coords:polygonBounds(vb),vertices_cm:vb};
 const guides=[{axis:'x',position_cm:5},{axis:'x',position_cm:5.0001},{axis:'y',position_cm:4},{axis:'x',position_cm:8}];
 const moved=followFittedGuides(guides,[a],[b],1);assert.deepEqual(moved.map(x=>x.position_cm),[6,5.0001,4,9]);
 const circle={...newShape('circle',[2,2,7,5]),angle:35,layer_id:2},next={...circle,coords:[1,1,8,6]};
 const bound=boundaryLimits(circle,'x'),boundNext=boundaryLimits(next,'x');const result=followFittedGuides(bound.map(position_cm=>({axis:'x',position_cm})),[circle],[next],2);
 result.forEach((g,i)=>near(g.position_cm,boundNext[i]));
});
