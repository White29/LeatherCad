const {test}=require('node:test');
const assert=require('node:assert/strict');
const {drawSheet}=require('../.contract-build/frontend/src/app/canvas-rulers.js');
test('grid renders neutral clipped grid only, never coloured coordinate axes',()=>{
 const colors={desk:'#111111',sheet:'#222222',grid:'#333333',guide:'#4444ff',border:'#555555'};
 const paints=[];
 const ctx={fillStyle:'',strokeStyle:'',fillRect(...args){paints.push({color:this.fillStyle,args});},strokeRect(){},save(){},restore(){},beginPath(){},clip(){},rect(){}};
 const ticks=[{level:'major',position:30},{level:'major',position:50},{level:'minor',position:60}];
 drawSheet(ctx,300,200,[12,15],[100,80],ticks,ticks,colors,true);
 assert.equal(paints.filter(p=>p.color===colors.grid).length,4);assert.equal(paints.filter(p=>p.color===colors.guide).length,0);
 paints.length=0;drawSheet(ctx,300,200,[12,15],[100,80],ticks,ticks,colors,false);
 assert.equal(paints.length,2);assert.equal(paints.filter(p=>p.color===colors.guide).length,0);
});
