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

