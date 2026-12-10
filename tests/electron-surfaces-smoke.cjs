'use strict';
// Capture the actual Electron Video Output window, not a mock DOM or the editor.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {app,BrowserWindow,protocol,net}=require('electron');
const root=path.join(__dirname,'..');
const prefix='qlink://app';
protocol.registerSchemesAsPrivileged([{scheme:'qlink',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'qlink-surface-smoke-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
let ended=false;
const timeout=setTimeout(()=>finish(Error('Projection surfaces timed out')),90000);
function finish(err){
 if(ended)return;ended=true;clearTimeout(timeout);
 if(err)console.error('Surface pixel gate FAILED:',err.stack||err);
 else console.log('Surface pixel gate PASSED');
 app.exit(err?1:0);
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function sample(img,x,y){
 const {width:w,height:h}=img.getSize(),d=img.toBitmap(),stride=w*4;
 const i=Math.round(y*(h-1))*stride+Math.round(x*(w-1))*4;
 return [d[i+2],d[i+1],d[i]];
}
const red=p=>p[0]>175&&p[1]<70&&p[2]<70;
const green=p=>p[1]>175&&p[0]<70&&p[2]<70;
const black=p=>Math.max(...p)<35;
async function run(){
 protocol.handle('qlink',req=>req.url.startsWith(prefix+'/')?net.fetch(pathToFileURL(path.join(root,'app','index.html')).toString()):new Response('Not found',{status:404}));
 const win=new BrowserWindow({width:1280,height:850,show:true,webPreferences:{preload:path.join(root,'desktop','preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
 let output;
 win.webContents.setWindowOpenHandler(({frameName})=>frameName==='stagecueOutput'?{action:'allow',overrideBrowserWindowOptions:{width:800,height:450,show:true,autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}}}:{action:'deny'});
 win.webContents.on('did-create-window',child=>{output=child;child.setContentSize(800,450);});
 await win.loadURL(prefix+'/index.html');
 for(const name of ['renderer-patch.cjs','automation-ui-patch.cjs','visual-media-patch.cjs','curve-preview-patch.cjs','precision-ui-patch.cjs']){
  await win.webContents.executeJavaScript(fs.readFileSync(path.join(root,'desktop',name),'utf8'),true);
 }
 const js=(s)=>win.webContents.executeJavaScript(s,true);
 const setup=await js(`(async()=>{
  const mk=(id,name,quad)=>({id,name,quad,warpGrid:Array.from({length:25},(_,i)=>[(i%5)/4,Math.floor(i/5)/4]),warpEnabled:false,locked:false,soft:[0,0,0,0],softSeparate:false,alpha:1,zoom:1,masks:[]});
  const left=mk('ci-left','CI left',[[.06,.1],[.46,.1],[.46,.9],[.06,.9]]);
  const right=mk('ci-right','CI right',[[.54,.1],[.94,.1],[.94,.9],[.54,.9]]);
  Object.assign(videoOutputSettings,{mode:'windowed',width:800,height:450,screenIndex:-1,quad:[[0,0],[1,0],[1,1],[0,1]],warpEnabled:false,alpha:1,zoom:1,soft:[0,0,0,0],pattern:'none',calibration:false,surfaces:[left,right]});
  window.__surfaceCI={left,right};
  async function cue(color,s){
   const cv=document.createElement('canvas');cv.width=320;cv.height=180;
   const cx=cv.getContext('2d');cx.fillStyle=color;cx.fillRect(0,0,320,180);
   const blob=await new Promise(r=>cv.toBlob(r,'image/png'));
   const c=base('visual');Object.assign(c,{name:s.name,mediaKind:'image',mediaMime:'image/png',mediaAid:s.id,qlinkSurface:s.id,linqLayer:1,alpha:1,fin:0,mode:'mix'});
   await storeVisualPayload(c.mediaAid,blob,c.mediaMime);cues.push(c);return c;
  }
  const a=await cue('#ff0000',left),b=await cue('#00ff00',right);window.__surfaceCI.a=a;window.__surfaceCI.b=b;
  const opened=VisualEngine.openOutput();
  VisualEngine.start(a);VisualEngine.start(b);
  return {opened,active:VisualEngine.layers.size,surfaces:[a.qlinkSurface,b.qlinkSurface]};
 })()`);
 assert.equal(setup.opened,true,JSON.stringify(setup));assert.equal(setup.active,2,JSON.stringify(setup));
 for(let i=0;i<30&&!output;i++)await sleep(100);
 assert.ok(output,'No real Video Output BrowserWindow');
 async function frame(name,checks){
  let pixels;
  for(let i=0;i<25;i++){
   await sleep(120);
   const img=await output.webContents.capturePage();
   if(img.isEmpty())continue;
   pixels=checks.map(([x,y])=>sample(img,x,y));
   if(checks.every((c,j)=>c[2](pixels[j]))){
    console.log(name,JSON.stringify(pixels));return;
   }
  }
  throw Error(name+' unexpected output RGB: '+JSON.stringify(pixels));
 }
 await frame('Two simultaneous surfaces, same logical layer',[[.16,.5,red],[.74,.5,green],[.5,.5,black],[.02,.5,black]]);
 await js("(()=>{const s=window.__surfaceCI.left;s.masks=[{id:'cut',type:'rectangle',enabled:true,mode:'subtract',points:[[.25,.25],[.75,.25],[.75,.75],[.25,.75]],feather:0}];VisualEngine.project()})()");
 await frame('Hard subtract mask with zero feather',[[.26,.5,black],[.11,.5,red],[.74,.5,green]]);
 await js("(()=>{const s=window.__surfaceCI.left;s.masks[0].mode='include';VisualEngine.project()})()");
 await frame('Include mask',[[.26,.5,red],[.11,.5,black],[.74,.5,green]]);
 await js("(()=>{const s=window.__surfaceCI.left;s.masks[0].mode='subtract';s.masks[0].feather=5;VisualEngine.project()})()");
 await frame('Feathered edge',[[.16,.5,p=>p[0]>45&&p[0]<220],[.26,.5,black],[.74,.5,green]]);
 await js("(()=>{const s=window.__surfaceCI.left;s.masks[0]={id:'ellipse',type:'ellipse',mode:'subtract',center:[.5,.5],rx:.22,ry:.22,rotation:0,enabled:true,feather:0};VisualEngine.project()})()");
 await frame('Ellipse mask',[[.26,.5,black],[.11,.5,red],[.74,.5,green]]);
 const overlay=await js(`(()=>{
  window.QLink88.openSurfaceEditor('ci-left');
  const p=document.querySelector('#q88-mask-overlay [data-mask-move]'),h=document.querySelector('#q88-mask-overlay [data-mask-resize]'),f=document.querySelector('[data-qmask-feather]');
  return {visible:!!p&&p.getBoundingClientRect().width>0,handle:!!h&&h.getBoundingClientRect().width>0,step:f?.step};
 })()`);
 assert.ok(overlay.visible&&overlay.handle&&Number(overlay.step)===.1,JSON.stringify(overlay));
 console.log('Editor mask and resize handle, feather step',JSON.stringify(overlay));
 await js("(()=>{dlgClose();const s=window.__surfaceCI.left;s.masks=[];s.quad=[[.1,.2],[.4,.15],[.43,.8],[.08,.85]];VisualEngine.project()})()");
 await frame('Non-rectangular keystone',[[.25,.5,red],[.44,.5,black],[.74,.5,green]]);
 output.destroy();win.destroy();
}
app.whenReady().then(run).then(()=>finish()).catch(finish);
