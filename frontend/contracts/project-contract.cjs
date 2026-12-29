const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {decodeDocument,encodeDocument}=require('../.contract-build/core/document-codec.js');
const {decodeProject,encodeProject}=require('../.contract-build/core/project-codec.js');
const {newDocument,newShape}=require('../.contract-build/core/document.js');
const fixture=fs.readFileSync(path.join(__dirname,'legacy-v1.json'),'utf8');

test('existing version-1 project opens as one sheet and stays version 1 when saved',()=>{
  const project=decodeProject(fixture);
  assert.equal(project.pages.length,1);assert.equal(project.activePage,0);
  assert.deepEqual(project.pages[0],decodeDocument(fixture));
  assert.equal(encodeProject(project),encodeDocument(project.pages[0]));
});

test('multi-page project preserves every independent model and active sheet',()=>{
  const first=newDocument(30,20),second=newDocument(44,55);
  const shape={...newShape('rectangle',[1,1,6,6]),shape_id:'same',layer_id:1};
  first.objects=[shape];second.objects=[{...shape,coords:[3,3,7,7]}];
  first.guides=[{axis:'x',position_cm:2}];second.guides=[{axis:'y',position_cm:4}];
  const project={pages:[first,second],activePage:1};
  const text=encodeProject(project);
  assert.equal(JSON.parse(text).version,2);assert.equal(JSON.parse(text).active_page,1);
  assert.deepEqual(decodeProject(text),project);
});

test('rejects invalid multi-page envelope and links between sheets',()=>{
  const page=newDocument(30,20);
  const raw={format:'LeatherCad',version:2,pages:[page,page],active_page:0};
  for(const bad of [{...raw,pages:[]},{...raw,active_page:2},{...raw,active_page:.5},{...raw,active_page:-1},{...raw,extra:1},{...raw,pages:[page,{...page,width_cm:-1}]}])
    assert.throws(()=>decodeProject(JSON.stringify(bad)));
  const base={...newShape('rectangle',[1,1,9,6]),shape_id:'base'};
  const child={...newShape('rectangle',[1.3,1.3,8.7,5.7]),shape_id:'child',source_id:'base',offset_mm:3,offset_outward:false};
  assert.throws(()=>encodeProject({pages:[{...page,objects:[base]},{...page,objects:[child]}],activePage:0}));
});
