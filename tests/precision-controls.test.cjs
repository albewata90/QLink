'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const script=fs.readFileSync(path.join(__dirname,'..','desktop','precision-ui-patch.cjs'),'utf8');
test('Inspector and dock Speed percentages use 1% resolution after all legacy render conversions',()=>{
 const make=(selector,initial)=>({
   tagName:'INPUT',type:'range',step:initial,
   matches(q){return q.split(',').some(t=>t.trim()===selector);}
 });
 const speed=make('[data-qlink-speed]','5');
 const dial=make('[data-dock-speed]','5');
 const fade=make('[data-k="other"]','5');
 const unchanged=make('[data-k="fine"]','.01');
 const inspector={querySelectorAll(){return [speed,fade,unchanged];}};
 const dock={querySelectorAll(){return [dial];}};
 const state={
   window:{},document:{
     getElementById(id){return id==='insp'?inspector:id==='dock-mix'?dock:null;},
     addEventListener(){}
   },
   renderInsp(){speed.step='5';fade.step='5';},
   linqDockSpeed(){dial.step='5';}
 };
 vm.runInNewContext(script,state);
 assert.equal(speed.step,'1');
 assert.equal(dial.step,'1');
 assert.equal(fade.step,'1');
 assert.equal(unchanged.step,'.01');
 state.renderInsp();state.linqDockSpeed();
 assert.equal(speed.step,'1');
 assert.equal(dial.step,'1');
});
test('Original UI supports percent precision while keeping saved playback ratio',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','app','index.html'),'utf8');
 assert.match(html,/clamp\(x\.value,50,200\)\/100/);
 assert.match(script,/n\.step='1'/);
});
