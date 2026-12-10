'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','desktop','curve-preview-patch.cjs'),'utf8');
function fixture() {
  const elements=[];
  const doc={
    head:{append(x){elements.push(x)}},
    createElement(tag){return {tagName:tag,id:'',className:'',style:{},textContent:'',append(){},
      setAttribute(){},addEventListener(){},replaceChildren(){},
      classList:{add(){}}};},
    createElementNS(namespace,tag){
      return {namespace,tag,attributes:{},classList:{add(){}},children:[],
        setAttribute(k,v){this.attributes[k]=v},append(n){this.children.push(n)}};
    },
    getElementById(){return null;},
    querySelector(){return null;},
    querySelectorAll(){return [];}
  };
  const ctx={
    document:doc,window:{},locked:false,cues:[],sel:0,
    linqFadeProgress(t,curve){
      if(curve==='easeIn')return t*t;
      if(curve==='easeOut')return 1-(1-t)*(1-t);
      if(curve==='smooth')return t*t*(3-2*t);
      if(curve==='equalPower')return Math.sin(t*Math.PI/2);
      return t;
    },
    linqFadeMenu(){},
    paintFadeHandles(){},
    fadeHandleCoords(o){
      return [{key:'fi',x:30},{key:'fo',x:90}];
    },
    renderInsp(){},
    queueMicrotask,
  };
  vm.runInNewContext(source,ctx,{filename:'curve-preview-patch.cjs'});
  return {ctx,doc,elements};
}
test('Waveform and Inspector previews use actual five saved fade curves',()=>{
  const f=fixture(), api=f.ctx.window.QLink096CurvePreview;
  assert.equal(api.version,'0.9.9.6');
  assert.deepEqual(Array.from(api.types),['linear','easeIn','easeOut','smooth','equalPower']);
  assert.equal(api.point(.25,'easeIn','in'),.0625);
  assert.equal(api.point(.25,'easeIn','out'),.9375);
  assert.equal(api.point(.5,'linear','out'),.5);
  assert.ok(Math.abs(api.point(.5,'equalPower','in')-Math.SQRT1_2)<1e-12);
});
test('Waveform renders a mini curve for both Fade In and Fade Out handles',()=>{
  const f=fixture();let segments=0,strokes=0;
  const g={
    save(){},restore(){},fillRect(){},beginPath(){},
    moveTo(){segments++},lineTo(){segments++},stroke(){strokes++},
    set fillStyle(v){},set strokeStyle(v){},set lineWidth(v){}
  };
  f.ctx.paintFadeHandles(g,{W:130,curveIn:'smooth',curveOut:'easeOut'});
  assert.equal(strokes,2);
  assert.ok(segments>=26);
});
test('Inspector includes curve chooser for Audio, Visual and Automation controls',()=>{
  assert.match(source,/audioPlayback/);
  assert.match(source,/visualAppearance/);
  assert.match(source,/data-qlink-gain-curve/);
  assert.match(source,/linqFadeMenu\(c,which\)/);
  assert.match(source,/curveIcon\(radio\.value,direction\)/);
  assert.match(source,/select\.dispatchEvent\(new Event\('change'/);
});
