const {test}=require('node:test');
const assert=require('node:assert/strict');
const {isUndoShortcut}=require('../.contract-build/frontend/src/app/shortcuts.js');
const event=(change={})=>({ctrlKey:true,altKey:false,shiftKey:false,metaKey:false,isComposing:false,code:'KeyZ',key:'z',...change});
test('Ctrl+Z is identified by the physical Z key and Cyrillic key fallback',()=>{
  assert.equal(isUndoShortcut(event()),true);
  assert.equal(isUndoShortcut(event({key:'я'})),true);
  assert.equal(isUndoShortcut(event({key:'Я',code:''})),true);
  assert.equal(isUndoShortcut(event({key:'z',code:'Unidentified'})),true);
  assert.equal(isUndoShortcut(event({key:'Unidentified'})),true);
});
test('other keys, composing, and different modifier chords do not undo',()=>{
  for (const change of [{ctrlKey:false},{altKey:true},{shiftKey:true},{metaKey:true},{isComposing:true},{key:'ы',code:'KeyS'}])
    assert.equal(isUndoShortcut(event(change)),false);
});
