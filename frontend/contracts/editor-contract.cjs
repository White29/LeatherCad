const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createEditorStore}=require('../.contract-build/editor/editor-store.js');
const {encodeDocument}=require('../.contract-build/core/document-codec.js');
const {lengthCm}=require('../.contract-build/core/geometry.js');

// A headless host implements the same small state interface as Angular.
function headless(){
  return createEditorStore({
    signal(initial){
      let value=initial;
      const read=()=>value;
      read.set=next=>{value=next;};
      read.asReadonly=()=>()=>value;
      return read;
    },
    computed:read=>read
  });
}
function rect(store,a,b){
  store.chooseTool('rectangle');
  store.pointerDown(a,.05);
  store.pointerMove(b,.05);
  store.endGesture();
}
test('editor performs geometric commands and undo without Angular or a DOM',()=>{
  const store=headless();
  store.create(30,20);
  rect(store,[1,1],[9,6]);
  assert.deepEqual(store.document().objects[0].coords,[1,1,9,6]);
  assert.equal(lengthCm(store.document().objects[0]),26);
  store.chooseTool('fillet');
  store.pointerDown([1,1],.05);
  assert.equal(store.document().objects[0].radii_cm[0],1);
  assert.ok(lengthCm(store.document().objects[0])<26);
  store.chooseTool('contour');
  store.pointerDown([5,1],.05);
  assert.equal(store.document().objects.length,2);
  assert.equal(store.document().objects[1].source_id,store.document().objects[0].shape_id);
  store.undo();
  assert.equal(store.document().objects.length,1);
  store.undo();
  assert.equal(lengthCm(store.document().objects[0]),26);
  const reopened=headless();
  reopened.open(encodeDocument(store.document()),'test.lcad');
  assert.equal(lengthCm(reopened.document().objects[0]),26);
  assert.equal(reopened.canUndo(),false);
});
test('editor group selection and deletion work in the headless host',()=>{
  const store=headless();
  store.create(30,20);
  rect(store,[1,1],[5,4]);rect(store,[8,1],[12,4]);
  store.chooseTool('cursor');
  store.pointerDown([3,1],.05);store.endGesture();
  store.pointerDown([10,1],.05,.05,true);store.endGesture();
  assert.equal(store.marqueeSelection().size,2);
  assert.equal(store.selected(),null);
  store.deleteSelected();
  assert.equal(store.document().objects.length,0);
  store.undo();
  assert.equal(store.document().objects.length,2);
});
test('core and editor may not import Angular, Electron, or frontend files',()=>{
  const root=path.resolve(__dirname,'../..');
  for(const name of ['core','editor']){
    const dir=path.join(root,name);
    for(const entry of fs.readdirSync(dir).filter(n=>n.endsWith('.ts'))){
      const source=fs.readFileSync(path.join(dir,entry),'utf8');
      for(const match of source.matchAll(/(?:from\s*|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g)){
        assert.ok(match[1].startsWith('.'),entry+' imports external module '+match[1]);
        const target=path.resolve(dir,match[1]);
        const allowed=[path.join(root,'core'),...(name==='editor'?[dir]:[])];
        assert.ok(allowed.some(p=>target.startsWith(p+path.sep)),entry+' violates the dependency boundary: '+match[1]);
      }
    }
  }
});

test('new rectangles default to 0.4 mm and linked contours to 0.2 mm; changes are undoable and persist',()=>{
  const {strokeThicknessFromMm,strokeThicknessCm,DEFAULT_STROKE_THICKNESS,DEFAULT_CONTOUR_THICKNESS}=require('../.contract-build/core/units.js');
  const store=headless();store.create(30,20);rect(store,[1,1],[9,6]);
  assert.equal(store.document().objects[0].thickness,DEFAULT_STROKE_THICKNESS);
  store.chooseTool('contour');store.pointerDown([5,1],.05);
  const original=store.document().objects[1].thickness;
  assert.equal(original,DEFAULT_CONTOUR_THICKNESS);
  assert.equal(strokeThicknessCm(original),.02);
  store.chooseTool('cursor');store.pointerDown([5,1.3],.02);store.endGesture();
  assert.ok(store.shape()?.source_id);
  store.edit({thickness:strokeThicknessFromMm(.8)});
  assert.equal(strokeThicknessCm(store.shape().thickness),.08);
  const reopened=headless();reopened.open(encodeDocument(store.document()),'width.lcad');
  assert.equal(strokeThicknessCm(reopened.document().objects[1].thickness),.08);
  store.undo();assert.equal(store.document().objects[1].thickness,original);
  assert.equal(store.document().objects[0].thickness,DEFAULT_STROKE_THICKNESS);
});

test('detach linked contour via context menu without changing geometry, style, identities or child relationships',()=>{
  const {newShape,newDocument}=require('../.contract-build/core/document.js');
  const {offsetShape}=require('../.contract-build/core/geometry.js');
  const doc=newDocument(30,20),base={...newShape('rectangle',[1,1,9,6]),shape_id:'base',layer_id:1,radii_cm:[.5,.5,.5,.5]};
  const child={...offsetShape(base,3,false,base.thickness),source_id:'base',shape_id:'child',layer_id:2,layer_name:'Custom contour',offset_mm:3,offset_outward:false,color:'#123456'};
  const nested={...offsetShape(child,2,false,child.thickness),source_id:'child',shape_id:'nested',layer_id:3,offset_mm:2,offset_outward:false};
  doc.objects=[base,child,nested];const store=headless();store.open(encodeDocument(doc),'test.lcad');
  const before=JSON.parse(encodeDocument(store.document()));
  const target=store.shapeContextTarget([5,1.3],.02);
  assert.equal(target?.action,'detachContour');assert.equal(target.layerId,2);assert.equal(target.sourceId,'base');assert.deepEqual(target.radiiMm,[]);
  store.applyShapeContext(target);
  const after=JSON.parse(encodeDocument(store.document())),expected=structuredClone(before);
  for(const key of ['source_id','offset_mm','offset_outward'])delete expected.objects[1][key];
  expected.objects[1].contour_origin={shape_id:'base',offset_mm:3,outward:false};
  assert.deepEqual(after,expected);
  // A stale detach action cannot transform an already detached figure.
  store.applyShapeContext(target);assert.deepEqual(JSON.parse(encodeDocument(store.document())),expected);
  store.undo();assert.deepEqual(JSON.parse(encodeDocument(store.document())),before);
  // After detaching again, changing or deleting the old base cannot move/remove the detached shape.
  store.applyShapeContext(store.shapeContextTarget([5,1.3],.02));
  store.selectLayer(0);store.setSize(10,6);
  assert.deepEqual(JSON.parse(encodeDocument(store.document())).objects.slice(1),expected.objects.slice(1));
  store.deleteSelected();assert.deepEqual(JSON.parse(encodeDocument(store.document())).objects,expected.objects.slice(1));
  // The detached contour is editable; its own linked descendant still follows.
  store.selectLayer(0);store.setSize(8,5);
  assert.notDeepEqual(store.document().objects[0].coords,child.coords);
  assert.notDeepEqual(store.document().objects[1].coords,nested.coords);
  assert.equal(store.document().objects[1].source_id,'child');
  const reopened=headless();reopened.open(encodeDocument(store.document()),'detached.lcad');
  assert.equal(reopened.document().objects[0].source_id,undefined);
  assert.equal(reopened.document().objects[1].source_id,'child');
});

test('context detachment is available for circles and polygons, respects locks and keeps existing vertex actions',()=>{
  const {newShape,newDocument}=require('../.contract-build/core/document.js');
  const {offsetShape}=require('../.contract-build/core/geometry.js');
  for(const [type,point] of [['circle',[5,1.3]],['polygon',[5,1.3]]]){
    const doc=newDocument(30,20);
    const base={...newShape(type,[1,1,9,9]),shape_id:'base',layer_id:1};
    if(type==='polygon')base.vertices_cm=[[1,1],[9,1],[9,9],[1,9]];
    const child={...offsetShape(base,3,false,base.thickness),source_id:'base',shape_id:'child',layer_id:2,offset_mm:3,offset_outward:false};
    doc.objects=[base,child];const store=headless();store.open(encodeDocument(doc),'test.lcad');
    const target=store.shapeContextTarget(point,.02);assert.equal(target?.action,'detachContour');
    store.toggleLayer(1,'layer_locked');store.applyShapeContext(target);
    assert.equal(store.document().objects[1].source_id,'base');
    assert.equal(store.shapeContextTarget(point,.02),null);
    store.toggleLayer(1,'layer_locked');
    store.applyShapeContext(store.shapeContextTarget(point,.02));assert.equal(store.document().objects[1].source_id,undefined);
  }
  const store=headless();store.create(30,20);rect(store,[1,1],[9,6]);store.chooseTool('cursor');
  assert.equal(store.shapeContextTarget([5,1],.02)?.action,'convert');
  store.pointerDown([1,1],.02);store.endGesture();
  const vertex=store.shapeContextTarget([1,1],.02);assert.equal(vertex?.action,'deleteVertices');assert.deepEqual(vertex.vertices,[0]);
});

test('live thickness updates immediately, skips invalid values and coalesces into one undo step',()=>{
  const {newShape,newDocument}=require('../.contract-build/core/document.js');
  const {offsetShape}=require('../.contract-build/core/geometry.js');
  const {strokeThicknessFromMm,strokeThicknessCm,DEFAULT_STROKE_THICKNESS}=require('../.contract-build/core/units.js');
  const doc=newDocument(30,20),base={...newShape('rectangle',[1,1,9,6]),shape_id:'base',layer_id:1};
  const child={...offsetShape(base,3,false,DEFAULT_STROKE_THICKNESS),shape_id:'child',layer_id:2,source_id:'base',offset_mm:3,offset_outward:false};
  doc.objects=[base,child];const store=headless();store.open(encodeDocument(doc),'test.lcad');
  store.selectLayer(1);assert.equal(store.canUndo(),false);
  store.setLiveThickness(strokeThicknessFromMm(1));assert.equal(strokeThicknessCm(store.shape().thickness),.1);
  assert.equal(store.canUndo(),true);assert.equal(store.dirty(),true);
  store.setLiveThickness(0);store.setLiveThickness(NaN);store.setLiveThickness(Infinity);
  assert.equal(strokeThicknessCm(store.shape().thickness),.1);
  store.setLiveThickness(strokeThicknessFromMm(1.2));assert.ok(Math.abs(strokeThicknessCm(store.shape().thickness)-.12)<1e-12);
  assert.equal(store.shape().source_id,'base');assert.deepEqual(store.shape().coords,child.coords);
  // Undo even before blur restores the initial value, not the previous keystroke.
  store.undo();assert.equal(store.document().objects[1].thickness,DEFAULT_STROKE_THICKNESS);assert.equal(store.canUndo(),false);
  store.selectLayer(1);store.setLiveThickness(strokeThicknessFromMm(.8));store.finishThicknessEdit();
  store.setLiveThickness(strokeThicknessFromMm(1.5));store.finishThicknessEdit();
  store.undo();assert.equal(strokeThicknessCm(store.document().objects[1].thickness),.08);
  store.undo();assert.equal(store.document().objects[1].thickness,DEFAULT_STROKE_THICKNESS);
  store.selectLayer(1);store.setLiveThickness(strokeThicknessFromMm(.7));store.setLiveThickness(DEFAULT_STROKE_THICKNESS);store.finishThicknessEdit();
  assert.equal(store.canUndo(),false);
  store.chooseTool('contour');store.setLiveThickness(strokeThicknessFromMm(.6));assert.equal(store.contourThickness,strokeThicknessFromMm(.6));assert.equal(store.style.thickness,DEFAULT_STROKE_THICKNESS);assert.equal(store.canUndo(),false);
});

test('new contour thickness is independent of ordinary drawing-tool thickness',()=>{
  const {strokeThicknessFromMm,displayStrokeThicknessMm}=require('../.contract-build/core/units.js');
  const store=headless();store.create(30,20);
  assert.equal(displayStrokeThicknessMm(store.style.thickness),.4);
  assert.equal(displayStrokeThicknessMm(store.contourThickness),.2);
  store.chooseTool('rectangle');store.setLiveThickness(strokeThicknessFromMm(.9));rect(store,[1,1],[9,6]);
  store.chooseTool('contour');assert.equal(displayStrokeThicknessMm(store.contourThickness),.2);
  store.pointerDown([5,1],.05);assert.equal(displayStrokeThicknessMm(store.document().objects[1].thickness),.2);
  store.setLiveThickness(strokeThicknessFromMm(.3));store.pointerDown([5,1],.05);
  assert.equal(displayStrokeThicknessMm(store.document().objects[2].thickness),.3);
  assert.equal(displayStrokeThicknessMm(store.document().objects[1].thickness),.2);
  rect(store,[12,1],[18,6]);assert.equal(displayStrokeThicknessMm(store.document().objects[3].thickness),.9);
  store.chooseTool('contour');assert.equal(displayStrokeThicknessMm(store.contourThickness),.3);
});

test('contour hover and click use the same stroke hit zone; ignore open, hidden and locked shapes',()=>{
  const {newShape,newDocument}=require('../.contract-build/core/document.js');
  const {strokeThicknessFromMm}=require('../.contract-build/core/units.js');
  const doc=newDocument(30,20),base={...newShape('rectangle',[1,1,9,6]),shape_id:'base',layer_id:1,thickness:strokeThicknessFromMm(5)};
  doc.objects=[base,{...newShape('line',[1,1.55,9,1.55]),layer_id:2},{...base,shape_id:'locked',layer_id:3,layer_locked:true},{...base,shape_id:'hidden',layer_id:4,layer_hidden:true}];
  const store=headless();store.open(encodeDocument(doc),'hover.lcad');store.chooseTool('contour');
  const before=encodeDocument(store.document());
  // 0.55 cm from the nominal edge, only 0.05 cm from the actual stroke.
  assert.equal(store.contourTarget([5,1.55],.08),0);
  assert.equal(store.contourTarget([5,2],.08),-1);
  assert.equal(store.selected(),null);assert.equal(encodeDocument(store.document()),before);assert.equal(store.canUndo(),false);
  store.pointerDown([5,1.55],.08);
  assert.equal(store.document().objects.length,5);assert.equal(store.document().objects[4].source_id,'base');
  store.chooseTool('cursor');assert.equal(store.contourTarget([5,1],.08),-1);
});
test('contour target tolerance stays 8 screen pixels regardless of zoom',()=>{
  const {newShape,newDocument}=require('../.contract-build/core/document.js');
  const doc=newDocument(30,20);doc.objects=[{...newShape('rectangle',[1,1,9,6]),layer_id:1}];
  const store=headless();store.open(encodeDocument(doc),'hover.lcad');store.chooseTool('contour');
  for(const scale of [20,40,120]){
    assert.equal(store.contourTarget([5,1-7/scale],8/scale),0);
    assert.equal(store.contourTarget([5,1-9/scale],8/scale),-1);
  }
});

test('each page has its own objects, layers, guides, dimensions and undo history',()=>{
  const {encodeProject,decodeProject}=require('../.contract-build/core/project-codec.js');
  const store=headless();store.create(30,20);
  assert.deepEqual(store.pageIndices(),[0]);assert.equal(store.activePage(),0);
  rect(store,[1,1],[9,6]);rect(store,[12,1],[18,6]);
  store.setGuide(null,{axis:'x',position_cm:4});
  assert.equal(store.document().objects.length,2);assert.equal(store.canUndo(),true);
  assert.ok(store.addPage());assert.deepEqual(store.pageIndices(),[0,1]);assert.equal(store.activePage(),1);
  assert.equal(store.document().width_cm,30);assert.equal(store.document().height_cm,20);
  assert.equal(store.document().objects.length,0);assert.equal(store.document().guides,undefined);assert.equal(store.canUndo(),false);
  store.undo();assert.equal(store.document().objects.length,0);
  rect(store,[3,3],[8,8]);store.setGuide(null,{axis:'y',position_cm:2});store.resize(40,25);
  assert.equal(store.document().objects[0].layer_id,1);
  assert.ok(store.switchPage(0));assert.equal(store.document().objects.length,2);assert.equal(store.document().guides[0].axis,'x');
  assert.equal(store.document().width_cm,30);assert.equal(store.canUndo(),true);
  store.undo();assert.equal(store.document().guides?.length??0,0);assert.equal(store.document().objects.length,2);
  assert.ok(store.switchPage(1));assert.equal(store.document().width_cm,40);assert.equal(store.document().guides[0].axis,'y');
  store.undo();assert.equal(store.document().width_cm,30);store.undo();assert.equal(store.document().guides?.length??0,0);
  assert.equal(store.document().objects.length,1);
  store.switchPage(0);store.undo();assert.equal(store.document().objects.length,1);
  store.switchPage(1);assert.equal(store.document().objects.length,1);
  const text=encodeProject(store.project());assert.equal(decodeProject(text).pages.length,2);
  const reopened=headless();reopened.open(text,'multi.lcad');
  assert.equal(reopened.pageCount(),2);assert.equal(reopened.activePage(),1);assert.equal(reopened.document().objects.length,1);assert.equal(reopened.canUndo(),false);assert.equal(reopened.dirty(),false);
  reopened.switchPage(0);assert.equal(reopened.document().objects.length,1);assert.equal(reopened.canUndo(),false);
  // A new project resets every page and its history.
  reopened.create(20,10);assert.equal(reopened.pageCount(),1);assert.equal(reopened.activePage(),0);assert.equal(reopened.canUndo(),false);
});

test('adding a blank sheet marks project dirty; switching finishes pending inputs and cancels uncommitted geometry',()=>{
  const {strokeThicknessFromMm,DEFAULT_STROKE_THICKNESS}=require('../.contract-build/core/units.js');
  const store=headless();store.create(30,20);assert.equal(store.dirty(),false);
  assert.ok(store.addPage());assert.equal(store.dirty(),true);assert.equal(store.canUndo(),false);
  rect(store,[1,1],[8,6]);store.selectLayer(0);store.setLiveThickness(strokeThicknessFromMm(.9));
  store.switchPage(0);assert.equal(store.document().objects.length,0);assert.equal(store.canUndo(),false);
  store.switchPage(1);assert.equal(store.document().objects[0].thickness,strokeThicknessFromMm(.9));store.undo();
  assert.equal(store.document().objects[0].thickness,DEFAULT_STROKE_THICKNESS);
  store.chooseTool('rectangle');store.pointerDown([12,1],.05);store.pointerMove([15,4],.05);
  store.switchPage(0);store.switchPage(1);assert.equal(store.document().objects.length,1);
  assert.equal(store.tool(),'cursor');
});

test('each page retains at most 300 independent undo snapshots',()=>{
  const store=headless();store.create(30,20);rect(store,[1,1],[8,6]);
  for(let i=1;i<=305;i++)store.edit({angle:i});
  store.addPage();rect(store,[2,2],[9,7]);store.edit({angle:15});
  store.switchPage(0);
  for(let i=0;i<300;i++)store.undo();
  assert.equal(store.canUndo(),false);assert.equal(store.document().objects[0].angle,5);
  store.switchPage(1);assert.equal(store.document().objects[0].angle,15);
  store.undo();assert.equal(store.document().objects[0].angle,0);store.undo();assert.equal(store.document().objects.length,0);
  store.switchPage(0);assert.equal(store.document().objects[0].angle,5);
});

test('ruler corner creates two independent guides in one undo step, on active page only',()=>{
  const store=headless();store.create(30,20);
  store.setGuide(null,{axis:'x',position_cm:1});
  store.addGuidePair([4,7]);
  assert.deepEqual(store.document().guides,[{axis:'x',position_cm:1},{axis:'x',position_cm:4},{axis:'y',position_cm:7}]);
  assert.equal(store.selectedGuide(),null);
  store.undo();assert.deepEqual(store.document().guides,[{axis:'x',position_cm:1}]);
  store.addGuidePair([NaN,7]);assert.equal(store.document().guides.length,1);
  store.toggleGuideLayer('locked');store.addGuidePair([4,7]);assert.equal(store.document().guides.length,1);
  store.toggleGuideLayer('locked');store.toggleGuideLayer('hidden');store.addGuidePair([4,7]);assert.equal(store.document().guides.length,1);
  store.toggleGuideLayer('hidden');store.addPage();store.addGuidePair([4,7]);assert.equal(store.document().guides.length,2);
  store.switchPage(0);assert.equal(store.document().guides.length,1);store.switchPage(1);store.undo();assert.equal(store.document().guides?.length??0,0);
});

test('delete sheet protects content and final sheet; surviving page histories remain independent',()=>{
  const store=headless();store.create(30,20);rect(store,[1,1],[9,6]);
  store.addPage();assert.equal(store.pageHasContent(1),false);
  store.addPage();store.setGuide(null,{axis:'x',position_cm:3});assert.equal(store.pageHasContent(2),true);
  assert.equal(store.deletePage(2),false);assert.equal(store.deletePage(0),false);
  assert.equal(store.deletePage(1),true);assert.equal(store.activePage(),1);assert.equal(store.pageCount(),2);
  assert.equal(store.document().guides.length,1);store.undo();assert.equal(store.document().guides?.length??0,0);
  store.setGuide(null,{axis:'y',position_cm:9});assert.equal(store.deletePage(1,true),true);assert.equal(store.activePage(),0);
  assert.equal(store.document().objects.length,1);assert.equal(store.canUndo(),true);store.undo();assert.equal(store.document().objects.length,0);
  assert.equal(store.deletePage(0,true),false);assert.equal(store.pageCount(),1);assert.equal(store.project().pages.length,1);
});
test('deleting active empty sheet activates the following sheet and preserves its history',()=>{
  const store=headless();store.create(30,20);store.addPage();store.addPage();rect(store,[1,1],[5,6]);
  store.switchPage(1);assert.equal(store.deletePage(1),true);assert.equal(store.activePage(),1);assert.equal(store.document().objects.length,1);store.undo();assert.equal(store.document().objects.length,0);
});

test('dimension tool measures parallel guide pairs, updates on movement, saves and deletes independently',()=>{
  const {dimensionGeometry}=require('../.contract-build/core/dimensions.js');
  const store=headless();store.create(30,20);
  store.setGuide(null,{axis:'x',position_cm:3});
  store.setGuide(null,{axis:'x',position_cm:8.25});
  store.setGuide(null,{axis:'y',position_cm:5});
  store.setGuide(null,{axis:'y',position_cm:12});
  store.chooseTool('dimension');
  store.pointerDown([3.02,9],.1);
  assert.equal(store.dimensionFirst(),0);
  assert.equal(store.document().guide_dimensions,undefined);
  store.pointerDown([6,5.02],.1);
  assert.equal(store.dimensionFirst(),0);
  assert.equal(store.document().guide_dimensions,undefined);
  store.pointerDown([3.01,10],.1);
  assert.equal(store.dimensionFirst(),0);
  store.pointerDown([8.24,10],.1);
  assert.equal(store.dimensionFirst(),null);
  const doc=store.document(),dim=doc.guide_dimensions[0];
  assert.deepEqual(dimensionGeometry(dim,doc.guides),{axis:'x',from:[3,10],to:[8.25,10],distanceMm:52.5});
  assert.equal(doc.objects.length,0);
  assert.deepEqual(JSON.parse(encodeDocument(doc)).guide_dimensions,[dim]);
  store.setGuide(1,{axis:'x',position_cm:10});
  assert.equal(dimensionGeometry(dim,store.document().guides).distanceMm,70);
  store.chooseTool('dimension');store.pointerDown([15,12],.1);store.pointerDown([16,5],.1);
  let vertical=store.document().guide_dimensions[1];
  assert.deepEqual(dimensionGeometry(vertical,store.document().guides),{axis:'y',from:[16,12],to:[16,5],distanceMm:70});
  store.chooseTool('cursor');store.pointerDown([6,10.02],.1);
  assert.equal(store.selectedDimension(),dim.dimension_id);
  assert.equal(store.canDeleteSelection(),true);
  store.deleteSelected();
  assert.equal(store.document().guides.length,4);assert.deepEqual(store.document().guide_dimensions,[vertical]);
  store.undo();assert.equal(store.document().guide_dimensions.length,2);
  store.setGuide(0,null);assert.deepEqual(store.document().guide_dimensions,[vertical]);
  store.undo();assert.equal(store.document().guide_dimensions.length,2);
  const saved=encodeDocument(store.document()),reopened=headless();
  reopened.open(saved,'dimension.lcad');
  assert.deepEqual(reopened.document().guide_dimensions,store.document().guide_dimensions);
  reopened.addPage();assert.equal(reopened.document().guide_dimensions,undefined);
  reopened.switchPage(0);assert.equal(reopened.document().guide_dimensions.length,2);
});
test('dimension cancel, undo and locked/hidden guide rules',()=>{
  const store=headless();store.create(30,20);
  store.setGuide(null,{axis:'x',position_cm:2});store.setGuide(null,{axis:'x',position_cm:5});
  store.toggleGuideLayer('locked');store.chooseTool('dimension');
  store.pointerDown([2,4],.1);store.cancelCurrentAction();assert.equal(store.dimensionFirst(),null);assert.equal(store.tool(),'dimension');
  store.pointerDown([2,4],.1);store.pointerDown([5,4],.1);
  assert.equal(store.document().guide_dimensions.length,1);
  store.undo();assert.equal(store.document().guide_dimensions,undefined);assert.equal(store.document().guides.length,2);
  store.toggleGuideLayer('hidden');store.chooseTool('dimension');store.pointerDown([2,4],.1);
  assert.equal(store.dimensionFirst(),null);
});

test('dimension hover and click use the same nearest eligible guide without selection or history during hover',()=>{
  const store=headless();store.create(30,20);
  store.setGuide(null,{axis:'x',position_cm:2});
  store.setGuide(null,{axis:'x',position_cm:6});
  store.setGuide(null,{axis:'x',position_cm:6.14});
  store.setGuide(null,{axis:'y',position_cm:5});
  store.chooseTool('dimension');store.dirty.set(false);
  assert.equal(store.dimensionTarget([2.07,9],.1),0);
  assert.equal(store.dimensionTarget([2.11,9],.1),null);
  assert.equal(store.dimensionFirst(),null);
  assert.equal(store.dirty(),false);
  store.pointerDown([2.07,9],.1);
  assert.equal(store.dimensionFirst(),0);
  assert.equal(store.dimensionTarget([2,9],.1),null);
  assert.equal(store.dimensionTarget([10,5],.1),null);
  assert.equal(store.dimensionTarget([6.12,5],.1),2);
  assert.equal(store.document().guide_dimensions,undefined);
  assert.equal(store.dirty(),false);
  store.pointerDown([6.12,5],.1);
  assert.equal(store.dimensionFirst(),null);
  assert.equal(store.document().guide_dimensions.length,1);
  assert.equal(store.document().guides.find(g=>g.guide_id===store.document().guide_dimensions[0].second_guide_id).position_cm,6.14);
  store.toggleGuideLayer('hidden');assert.equal(store.dimensionTarget([2,9],.1),null);
  store.toggleGuideLayer('hidden');store.chooseTool('cursor');assert.equal(store.dimensionTarget([2,9],.1),null);
});

test('knife hover and click remove only the chosen guide cell, preserve paths and undo atomically',()=>{
  const store=headless();store.create(30,20);rect(store,[2,2],[12,10]);
  store.setGuide(null,{axis:'x',position_cm:5});store.setGuide(null,{axis:'x',position_cm:9});
  store.chooseTool('knife');store.dirty.set(false);
  const target=store.knifeTarget([7,2],.1);
  assert.ok(target);assert.deepEqual(target.trim.removed,[[[5,2],[9,2]]]);
  assert.deepEqual(store.knifeTarget([7,10],.1).trim.removed,[[[9,10],[5,10]]]);
  assert.equal(store.document().objects.length,1);assert.equal(store.dirty(),false);
  store.pointerDown([7,2],.1);
  const shapes=store.document().objects;
  assert.equal(shapes.length,1);assert.equal(shapes[0].type,'polyline');
  assert.deepEqual(shapes[0].vertices_cm,[[9,2],[12,2],[12,10],[2,10],[2,2],[5,2]]);
  assert.equal(store.document().guides.length,2);assert.equal(store.tool(),'knife');
  assert.equal(encodeDocument(store.document()).includes('"polyline"'),true);
  store.undo();assert.equal(store.document().objects.length,1);assert.equal(store.document().objects[0].type,'rectangle');
  store.chooseTool('knife');store.toggleGuideLayer('hidden');
  store.pointerDown([7,2],.1);assert.equal(store.document().objects.length,0);
  store.undo();assert.equal(store.document().objects.length,1);
});
test('knife respects hidden/locked shapes and preserves independent offsets during partial trim',()=>{
  const store=headless();store.create(30,20);rect(store,[2,2],[12,10]);
  store.toggleLayer(0,'layer_locked');store.chooseTool('knife');
  assert.equal(store.knifeTarget([7,2],.1),null);
  store.pointerDown([7,2],.1);assert.equal(store.document().objects.length,1);
  store.toggleLayer(0,'layer_locked');store.toggleLayer(0,'layer_hidden');
  assert.equal(store.knifeTarget([7,2],.1),null);
  store.toggleLayer(0,'layer_hidden');store.chooseTool('contour');store.pointerDown([7,2],.1);
  const child=store.document().objects[1];assert.ok(child.source_id);
  store.setGuide(null,{axis:'x',position_cm:7});store.chooseTool('knife');store.pointerDown([3,2],.05);
  assert.equal(store.document().objects[0].type,'polyline');assert.equal(store.document().objects[1].shape_id,child.shape_id);
  assert.equal(store.document().objects[1].source_id,undefined);
  assert.ok(encodeDocument(store.document()));
  store.undo();assert.ok(store.document().objects[1].source_id);
});

test('user Escape switches every editor tool to cursor without deleting confirmed geometry',()=>{
  const store=headless();store.create(30,20);
  rect(store,[1,1],[4,4]);
  store.chooseTool('rectangle');store.pointerDown([8,8],.05);store.pointerMove([9,9],.05);
  store.escapeToCursor();assert.equal(store.tool(),'cursor');assert.equal(store.document().objects.length,1);
  for(const tool of ['knife','dimension','contour','fillet','line','pan','template','circle']){
    store.chooseTool(tool);store.escapeToCursor();assert.equal(store.tool(),'cursor');assert.equal(store.document().objects.length,1);
  }
});

test('knife cannot target or trim a linked contour, including a nearby base, until manual detachment',()=>{
  const store=headless();store.create(30,20);rect(store,[2,2],[12,10]);
  store.chooseTool('contour');store.offset=.2;store.pointerDown([7,2],.1);
  let child=store.document().objects[1];assert.ok(child.source_id);
  const point=[4,child.coords[1]];
  store.chooseTool('knife');store.dirty.set(false);
  let before=encodeDocument(store.document());
  assert.equal(store.knifeTarget(point,.15),null);
  assert.deepEqual(store.resolveKnifeTarget(point,.15),{index:1,blocked:'linked'});
  store.pointerDown(point,.15);assert.equal(encodeDocument(store.document()),before);assert.equal(store.dirty(),false);
  store.setGuide(null,{axis:'x',position_cm:7});store.chooseTool('knife');store.dirty.set(false);
  before=encodeDocument(store.document());
  assert.equal(store.knifeTarget(point,.15),null);
  assert.deepEqual(store.resolveKnifeTarget(point,.15),{index:1,blocked:'linked'});
  store.pointerDown(point,.15);assert.equal(encodeDocument(store.document()),before);assert.equal(store.dirty(),false);
  store.chooseTool('cursor');
  const menu=store.shapeContextTarget(point,.005);
  assert.equal(menu?.action,'detachContour');store.applyShapeContext(menu);
  child=store.document().objects[1];assert.equal(child.source_id,undefined);
  store.chooseTool('knife');
  assert.equal(store.knifeTarget(point,.15)?.index,1);
  store.pointerDown(point,.15);
  assert.equal(store.document().objects[0].type,'rectangle');assert.equal(store.document().objects[1].type,'polyline');
  store.undo();assert.equal(store.document().objects[1].type,'rectangle');assert.equal(store.document().objects[1].source_id,undefined);
  store.undo();assert.ok(store.document().objects[1].source_id);
});

test('knife hover and click use only the painted contour plus 8 screen pixels, never the interior',()=>{
  const store=headless();store.create(30,20);rect(store,[2,2],[12,10]);
  store.setGuide(null,{axis:'x',position_cm:5});store.setGuide(null,{axis:'x',position_cm:9});store.chooseTool('knife');
  store.dirty.set(false);
  const before=encodeDocument(store.document());
  for(const scale of [20,60,150]){
    const tol=8/scale;
    assert.equal(store.resolveKnifeTarget([7,6],tol),null);
    assert.ok(store.knifeTarget([7,2-7/scale],tol));
    assert.equal(store.knifeTarget([7,2-9/scale],tol),null);
    // The inside stroke is 0.4 mm, then the same screen-space margin.
    assert.ok(store.knifeTarget([7,2+.04+7/scale],tol));
    assert.equal(store.knifeTarget([7,2+.04+9/scale],tol),null);
    store.pointerDown([7,6],tol);
    assert.equal(encodeDocument(store.document()),before);assert.equal(store.dirty(),false);
  }
  store.toggleGuideLayer('hidden');store.chooseTool('knife');
  assert.equal(store.knifeTarget([7,6],.1),null);
  assert.equal(store.knifeTarget([7,2],.1).trim.whole,true);
  store.chooseTool('contour');store.offset=10;store.pointerDown([7,2],.1);
  store.chooseTool('knife');
  const child=store.document().objects[1];
  assert.ok(child.source_id);
  assert.equal(store.resolveKnifeTarget([7,6],.1),null);
  assert.deepEqual(store.resolveKnifeTarget([7,child.coords[1]],.1),{index:1,blocked:'linked'});
});

test('line construction snaps to earlier vertices, and all visible figure vertices including locked references',()=>{
  const s=headless();s.create(30,20);rect(s,[20,10],[24,14]);
  s.chooseTool('line');s.hoverLine([20.05,10.05],.2);
  assert.deepEqual(s.lineSnapMarker(),[20,10]);
  s.toggleLayer(0,'layer_hidden');s.hoverLine([20.05,10.05],.2);
  assert.equal(s.lineSnapMarker(),null);
  s.toggleLayer(0,'layer_hidden');s.toggleLayer(0,'layer_locked');
  s.chooseTool('line');s.hoverLine([20.05,10.05],.2);
  assert.deepEqual(s.lineSnapMarker(),[20,10]);
  const reference=structuredClone(s.document().objects[0]);
  s.pointerDown([2,3],.2);s.finishLineSegment([8,3],.2);
  s.pointerDown([8,8],.2);s.finishLineSegment([8,8],.2);
  s.hoverLine([2.1,11],.2);
  assert.deepEqual(s.linePreview().to,[2,11]);assert.deepEqual(s.lineAlignment(),[{axis:'x',position_cm:2}]);
  s.hoverLine([12,3.1],.2);assert.deepEqual(s.linePreview().to,[12,3]);
  s.hoverLine([2.21,11],.2);assert.deepEqual(s.linePreview().to,[2.21,11]);
  s.pointerDown([2.1,11],.2);s.finishLineSegment([2.1,11],.2);
  s.hoverLine([2.05,3.05],.2);assert.deepEqual(s.lineSnapMarker(),[2,3]);
  s.pointerDown([2.05,3.05],.2);s.finishLineSegment([2.05,3.05],.2);
  assert.equal(s.document().objects[1].type,'polygon');
  assert.deepEqual(s.document().objects[1].vertices_cm,[[2,3],[8,3],[8,8],[2,11]]);
  assert.deepEqual(s.document().objects[0],reference);
  s.chooseTool('line');s.pointerDown([20.05,10.05],.2);s.finishLineSegment([27,17],.2);
  assert.deepEqual(s.document().objects[2].vertices_cm,[[20,10],[27,17]]);
});

test('line preview and final segment share both independent virtual axes, and Escape clears them',()=>{
  const s=headless();s.create(30,20);s.chooseTool('line');
  s.pointerDown([2,3],.2);s.finishLineSegment([8,3],.2);
  s.pointerDown([8,8],.2);s.finishLineSegment([8,8],.2);
  s.hoverLine([2.1,8.15],.2);
  assert.deepEqual(s.linePreview().to,[2,8]);assert.deepEqual(s.lineSnapMarker(),[2,8]);
  assert.deepEqual(s.lineAlignment(),[{axis:'x',position_cm:2},{axis:'y',position_cm:8}]);
  s.hoverLine([2.21,8.15],.2);assert.deepEqual(s.lineAlignment(),[{axis:'y',position_cm:8}]);
  s.hoverLine([2.1,8.15],.2);
  s.pointerDown([2.1,8.15],.2);s.finishLineSegment([2.1,8.15],.2);
  assert.deepEqual(s.document().objects[0].vertices_cm,[[2,3],[8,3],[8,8],[2,8]]);
  assert.deepEqual(s.lineAlignment(),[]);
  s.hoverLine([2.1,3.15],.2);s.escapeToCursor();
  assert.deepEqual(s.lineAlignment(),[]);assert.equal(s.lineSnapMarker(),null);assert.equal(s.linePreview(),null);
});

test('holes tool targets only marked contours and opens a temporary selection without changing the document',()=>{
  const {isContour}=require('../.contract-build/core/document.js');
  const s=headless();s.create(30,20);rect(s,[2,2],[12,10]);
  s.chooseTool('contour');s.pointerDown([7,2],.03);
  const [base,contour]=s.document().objects;
  assert.equal(isContour(base),false);assert.equal(contour.is_contour,true);
  s.chooseTool('holes');s.dirty.set(false);
  const before=encodeDocument(s.document());
  assert.equal(s.holesTarget([7,2],.05),-1);
  assert.equal(s.holesTarget([7,6],.05),-1);
  assert.equal(s.holesTarget([7,2.3],.05),1);
  assert.equal(s.holesTarget([7,2.36],.035),-1);
  s.pointerDown([7,2],.05);assert.equal(s.holesContour(),null);
  s.pointerDown([7,2.3],.05);assert.equal(s.holesContour().layer_id,contour.layer_id);
  assert.equal(s.holesTarget([7,2.3],.05),-1);
  s.finishHoles();assert.equal(s.holesContour(),null);assert.equal(s.tool(),'cursor');
  assert.equal(s.dirty(),false);assert.equal(encodeDocument(s.document()),before);
  s.chooseTool('holes');s.pointerDown([7,2.3],.05);s.escapeToCursor();
  assert.equal(s.holesContour(),null);assert.equal(s.tool(),'cursor');
  assert.equal(encodeDocument(s.document()),before);
  s.chooseTool('holes');s.pointerDown([7,2.3],.05);s.addPage();
  assert.equal(s.holesContour(),null);s.switchPage(0);
  assert.equal(s.holesContour(),null);
  s.undo();assert.equal(s.document().objects.length,1);
});

test('contour provenance persists after legacy import, detach, knife trimming, save and reload',()=>{
  const {newShape,newDocument,isContour}=require('../.contract-build/core/document.js');
  const {offsetShape}=require('../.contract-build/core/geometry.js');
  const {decodeDocument}=require('../.contract-build/core/document-codec.js');
  const base={...newShape('rectangle',[2,2,12,10]),shape_id:'a',layer_id:1};
  const child={...offsetShape(base,3,false,base.thickness),source_id:'a',shape_id:'b',layer_id:2,offset_mm:3,offset_outward:false};
  delete child.is_contour;
  const doc=newDocument(30,20);doc.objects=[base,child];doc.guides=[{axis:'x',position_cm:7}];
  const s=headless();s.open(JSON.stringify(doc),'legacy.lcad');
  assert.equal(s.document().objects[1].is_contour,true);
  s.chooseTool('holes');s.pointerDown([7,2.3],.02);assert.ok(s.holesContour());
  s.chooseTool('cursor');s.applyShapeContext(s.shapeContextTarget([7,2.3],.02));
  assert.equal(s.document().objects[1].source_id,undefined);
  assert.equal(s.document().objects[1].is_contour,true);
  s.chooseTool('knife');s.pointerDown([4,2.3],.02);
  const contour=s.document().objects.find(isContour);
  assert.ok(contour);assert.equal(contour.type,'polyline');
  const reopened=headless();reopened.open(encodeDocument(s.document()),'cut.lcad');
  assert.equal(reopened.document().objects.find(isContour).is_contour,true);
  reopened.chooseTool('holes');assert.equal(reopened.holesTarget([10,2.3],.03),1);
  reopened.pointerDown([10,2.3],.03);assert.ok(reopened.holesContour());
  reopened.toggleLayer(1,'layer_locked');assert.equal(reopened.holesContour(),null);assert.equal(reopened.holesTarget([10,2.3],.03),-1);
  reopened.toggleLayer(1,'layer_locked');reopened.toggleLayer(1,'layer_hidden');
  assert.equal(reopened.holesTarget([10,2.3],.03),-1);
  assert.throws(()=>decodeDocument(JSON.stringify({...doc,objects:[{...base,is_contour:'yes'}]})));
});

test('apply updates one hole row per panel, stays open, supports layer visibility and undo',()=>{
  const {holeRowParts}=require('../.contract-build/core/holes.js');
  const s=headless();s.create(30,20);rect(s,[2,2],[12,10]);
  s.chooseTool('contour');s.pointerDown([7,2],.03);
  s.chooseTool('holes');assert.equal(s.applyHoleRow(),false);
  s.pointerDown([7,2.3],.03);assert.ok(s.holesContour());
  s.setHoleSpacing('0');assert.equal(s.holeParameters(),null);assert.equal(s.applyHoleRow(),false);assert.equal(s.document().objects.length,2);
  s.setHoleSpacing(String(336/4));s.holeKind.set('french');assert.equal(s.holeSpacing(),'84');
  assert.equal(s.applyHoleRow(),true);assert.ok(s.holesContour());assert.equal(s.tool(),'holes');
  assert.equal(s.document().objects.length,3);
  const row=s.document().objects[2];assert.equal(row.type,'hole-row');assert.equal(row.source_id,undefined);
  assert.equal(row.hole_row.kind,'french');assert.equal(row.hole_row.count,4);
  assert.ok(Math.abs(row.hole_row.spacing_mm-84)<1e-8);assert.equal(row.hole_row.placements.length,4);
  const {boundaryDistance}=require('../.contract-build/core/geometry.js');
  for(const mark of holeRowParts(row)){
    const c=[(mark.coords[0]+mark.coords[2])/2,(mark.coords[1]+mark.coords[3])/2];
    assert.ok(boundaryDistance(s.document().objects[1],c)<1e-8);
  }
  assert.equal(holeRowParts(row).length,4);assert.equal(row.layer_id,3);
  s.holeKind.set('diamond');s.setHoleSpacing(String(336/8));assert.equal(s.applyHoleRow(),true);assert.equal(s.document().objects.length,3);
  const updated=s.document().objects[2];assert.equal(updated.layer_id,row.layer_id);assert.equal(updated.shape_id,row.shape_id);
  assert.equal(updated.hole_row.kind,'diamond');assert.equal(updated.hole_row.count,8);
  s.finishHoles();assert.equal(s.tool(),'cursor');assert.equal(s.holesContour(),null);
  const saved=encodeDocument(s.document());const reopened=headless();reopened.open(saved,'row.lcad');
  assert.deepEqual(reopened.document().objects[2].hole_row,updated.hole_row);
  s.undo();assert.equal(s.document().objects.length,2);assert.equal(s.tool(),'cursor');
  s.open(saved,'row.lcad');
  reopened.selectLayer(2);reopened.toggleLayer(2,'layer_hidden');
  assert.equal(reopened.document().objects[2].layer_hidden,true);
  reopened.toggleLayer(2,'layer_hidden');reopened.toggleLayer(2,'layer_locked');
  reopened.selectLayer(2);reopened.deleteSelected();assert.equal(reopened.document().objects.length,3);
  reopened.toggleLayer(2,'layer_locked');reopened.selectLayer(2);reopened.deleteSelected();
  assert.equal(reopened.document().objects.length,2);reopened.undo();assert.equal(reopened.document().objects.length,3);
  s.chooseTool('holes');s.pointerDown([7,2.3],.03);s.setHoleSpacing(String(336/1001));
  assert.equal(s.applyHoleRow(),false);assert.equal(s.document().objects.length,3);
});

test('cancel rolls back only the current hole layer, and finalized operations remain independent',()=>{
  const s=headless();s.create(30,20);rect(s,[2,2],[12,10]);
  s.chooseTool('contour');s.pointerDown([7,2],.03);
  const source=encodeDocument(s.document());
  s.open(source,'test.lcad');
  const begin=()=>{s.chooseTool('holes');s.pointerDown([7,2.3],.03);assert.ok(s.holesContour());};
  begin();s.applyHoleRow();const id=s.document().objects.at(-1).shape_id;
  s.setHoleSpacing(String(336/12));s.holeKind.set('french');s.applyHoleRow();
  assert.equal(s.document().objects.at(-1).shape_id,id);assert.equal(s.document().objects.length,3);
  s.cancelHoles();assert.equal(s.document().objects.length,2);assert.equal(s.tool(),'cursor');
  assert.equal(s.dirty(),false);assert.equal(s.canUndo(),false);
  begin();s.applyHoleRow();s.finishHoles();assert.equal(s.document().objects.length,3);assert.equal(s.tool(),'cursor');
  const stable=s.document().objects.at(-1).shape_id;
  begin();s.setHoleSpacing(String(336/6));s.applyHoleRow();assert.equal(s.document().objects.length,4);assert.notEqual(s.document().objects.at(-1).shape_id,stable);
  s.cancelHoles();assert.equal(s.document().objects.length,3);assert.equal(s.document().objects.at(-1).shape_id,stable);
  s.undo();assert.equal(s.document().objects.length,2);assert.equal(s.canUndo(),false);
});
test('cancel preserves independent layer edits and removes draft-only undo history',()=>{
  const s=headless();s.create(30,20);rect(s,[2,2],[12,10]);
  s.chooseTool('contour');s.pointerDown([7,2],.03);
  s.open(encodeDocument(s.document()),'test.lcad');
  s.chooseTool('holes');s.pointerDown([7,2.3],.03);s.applyHoleRow();
  const id=s.document().objects[2].layer_id;
  s.renameLayer(id,'Draft mark');s.renameLayer(1,'Changed base');s.toggleLayer(1,'layer_hidden');
  // Hiding the source ends that session, keeping the applied row.
  assert.equal(s.holesContour(),null);assert.equal(s.document().objects.length,3);
  s.undo();assert.equal(s.document().objects.length,2);assert.equal(s.document().objects[0].layer_name,'Changed base');
  assert.equal(s.document().objects[1].layer_hidden,true);
  s.undo();assert.equal(s.document().objects[1].layer_hidden,false);
  s.undo();assert.equal(s.document().objects[0].layer_name,undefined);assert.equal(s.canUndo(),false);
  s.chooseTool('holes');s.pointerDown([7,2.3],.03);s.applyHoleRow();
  s.renameLayer(s.document().objects[2].layer_id,'Draft');s.renameLayer(1,'Keep this');s.setHoleSpacing(String(336/9));s.applyHoleRow();
  s.cancelHoles();assert.equal(s.document().objects.length,2);assert.equal(s.document().objects[0].layer_name,'Keep this');
  s.undo();assert.equal(s.document().objects.length,2);assert.equal(s.document().objects[0].layer_name,undefined);assert.equal(s.canUndo(),false);
});
test('saved provisional geometry keeps correct dirty status; Escape cancels and other page finalizes',()=>{
  const s=headless();s.create(30,20);rect(s,[2,2],[12,10]);
  s.chooseTool('contour');s.pointerDown([7,2],.03);s.open(encodeDocument(s.document()),'test.lcad');
  const begin=()=>{s.chooseTool('holes');s.pointerDown([7,2.3],.03);s.applyHoleRow();};
  begin();s.markSaved(JSON.stringify(s.project()));assert.equal(s.dirty(),false);
  s.setHoleSpacing(String(336/13));s.applyHoleRow();s.cancelHoles();
  assert.equal(s.document().objects.length,2);assert.equal(s.dirty(),true);
  s.markSaved(JSON.stringify(s.project()));
  begin();s.markSaved(JSON.stringify(s.project()));s.finishHoles();assert.equal(s.dirty(),false);assert.equal(s.document().objects.length,3);
  begin();s.escapeToCursor();assert.equal(s.document().objects.length,3);assert.equal(s.dirty(),false);
  begin();s.addPage();assert.equal(s.document().objects.length,0);s.switchPage(0);
  assert.equal(s.document().objects.length,4);s.undo();assert.equal(s.document().objects.length,3);
});
