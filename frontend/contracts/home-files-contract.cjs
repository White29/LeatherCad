const assert = require('node:assert/strict');
const {test} = require('node:test');
const {filterFiles, recentlyModified, fileType, displaySize} = require('../.contract-build/frontend/src/app/home-files.js');
const files = [
  {id:'a',name:'Кошелёк.lcad',path:'C:/patterns/Кошелёк.lcad',modifiedAt:1000,size:2048},
  {id:'b',name:'A4.leathercad',path:'D:/patterns/A4.leathercad',modifiedAt:3000,size:1024},
  {id:'c',name:'Эскиз.lcad',path:'D:/patterns/Эскиз.lcad',modifiedAt:2000,size:400}
];
test('search combines file name and path, ignoring case', () => {
  assert.deepEqual(filterFiles(files,'КОШЕЛЁК','all','modified-desc').map(f=>f.id),['a']);
  assert.deepEqual(filterFiles(files,'D:/patterns','all','modified-desc').map(f=>f.id),['b','c']);
});
test('filter and sorting are combined without mutating input', () => {
  assert.deepEqual(filterFiles(files,'','lcad','modified-asc').map(f=>f.id),['a','c']);
  assert.deepEqual(filterFiles(files,'','all','size-desc').map(f=>f.id),['a','b','c']);
  assert.deepEqual(files.map(f=>f.id),['a','b','c']);
});
test('recently modified shows only dated files, latest first and at most three', () => {
  const unknown={id:'d',name:'Missing.lcad',path:'D:/Missing.lcad'};
  assert.deepEqual(recentlyModified([...files,unknown]).map(f=>f.id),['b','c','a']);
});
test('file metadata reports actual sizes and extensions', () => {
  assert.equal(fileType('Model.LEATHERCAD'),'leathercad');
  assert.equal(displaySize(2048),'2 КБ');
  assert.equal(displaySize(undefined),'—');
});
