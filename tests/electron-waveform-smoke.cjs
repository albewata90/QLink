'use strict';
// A real Electron/Chromium smoke test: MP4/AAC -> preload -> bounded IPC ->
// temporary file -> FFmpeg -> decoded stereo bins -> Visual timeline canvas.
const fs=require('node:fs');
const fsPromises=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {app,BrowserWindow,protocol,net,ipcMain}=require('electron');
const {createVideoWaveformSessions}=require('../desktop/native/video-waveform-stream.cjs');
const ffmpeg=require('ffmpeg-static');
const prefix='qlink://app';
const sessions=createVideoWaveformSessions();
protocol.registerSchemesAsPrivileged([{scheme:'qlink',privileges:{
  standard:true,secure:true,supportFetchAPI:true,stream:true
}}]);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
let exitPending=false;
const timeout=setTimeout(()=>finish(new Error('Electron waveform smoke test timed out')),65000);
function finish(error){
  if(exitPending)return;
  exitPending=true;
  clearTimeout(timeout);
  if(error)console.error('Visual waveform renderer smoke FAILED:',error.stack||error);
  else console.log('Visual waveform renderer smoke PASSED');
  app.exit(error?1:0);
}
function owner(event){
  if(!event.sender?.getURL?.().startsWith(prefix+'/'))
    throw Error('Unauthorized smoke test sender');
  return event.sender.id;
}
for(const [channel,cb] of [
  ['qlink:waveform-begin',(e,size,aid)=>sessions.begin(owner(e),size,aid)],
  ['qlink:waveform-direct',(e,aid,hint)=>sessions.direct(owner(e),aid,hint)],
  ['qlink:waveform-register',(e,aid,file,size,mtime)=>sessions.register(owner(e),aid,file,size,mtime)],
  ['qlink:waveform-cancel-aid',(e,aid)=>sessions.cancelAid(owner(e),aid)],
  ['qlink:waveform-append',(e,token,offset,chunk)=>sessions.append(owner(e),token,offset,chunk)],
  ['qlink:waveform-finish',(e,token,hint)=>sessions.finish(owner(e),token,hint)],
  ['qlink:waveform-cancel',(e,token)=>sessions.cancel(owner(e),token)]
])ipcMain.handle(channel,cb);

async function fixtureVideo(){
  const dir=await fsPromises.mkdtemp(path.join(os.tmpdir(),'qlink-electron-smoke-'));
  const file=path.join(dir,'sample.mp4');
  const args=['-nostdin','-hide_banner','-loglevel','error','-y',
    '-f','lavfi','-i','color=c=black:s=128x72:r=24:d=1',
    '-f','lavfi','-i','sine=frequency=440:sample_rate=44100:duration=1',
    '-c:v','mpeg4','-pix_fmt','yuv420p','-c:a','aac',
    '-shortest',file];
  const result=spawnSync(ffmpeg,args,{timeout:20000,encoding:'utf8',windowsHide:true});
  if(result.status!==0)throw Error(result.stderr||result.error?.message||'Cannot create MP4 fixture');
  const bytes=fs.readFileSync(file);
  await fsPromises.rm(dir,{recursive:true,force:true});
  return bytes.toString('base64');
}
async function run(){
  protocol.handle('qlink',request=>{
    if(!request.url.startsWith(prefix+'/'))return new Response('Not found',{status:404});
    return net.fetch(pathToFileURL(path.join(__dirname,'..','app','index.html')).toString());
  });
  const win=new BrowserWindow({width:1480,height:940,show:false,
    webPreferences:{preload:path.join(__dirname,'..','desktop','preload.cjs'),
      nodeIntegration:false,contextIsolation:true,sandbox:true,
      backgroundThrottling:false}});
  await win.loadURL(prefix+'/index.html');
  for(const name of ['renderer-patch.cjs','automation-ui-patch.cjs',
    'visual-media-patch.cjs','curve-preview-patch.cjs','precision-ui-patch.cjs']){
    const script=fs.readFileSync(path.join(__dirname,'..','desktop',name),'utf8');
    await win.webContents.executeJavaScript(script,true);
  }
  const bytes=await fixtureVideo();
  const setup=[
    '(()=>{',
    "const raw=Uint8Array.from(atob('DATA_BASE64'),x=>x.charCodeAt(0)).buffer;",
    "const c=base('visual');c.name='QLink waveform Electron smoke';",
    "c.mediaKind='video';c.mediaMime='video/mp4';",
    "c.mediaAid='test-waveform-electron';c.visualDuration=1;c.visualStart=0;c.visualEnd=1;",
    "visualBlobs[c.mediaAid]=raw;cues.push(c);sel=cues.length-1;",
    "window.__qlinkWaveSmoke=c;renderList();renderInsp();renderVisualTimeline();",
    "return {selected:visualEditorCue()?.id===c.id,bridge:!!window.qlinkDesktop?.beginVideoWaveform};",
    '})()'
  ].join('\n');
  const result=await win.webContents.executeJavaScript(setup.replace('DATA_BASE64',bytes));
  if(!result.selected||!result.bridge)throw Error('Electron renderer or isolated preload not ready: '+JSON.stringify(result));
  const probe=[
    '(()=>{',
    'const c=window.__qlinkWaveSmoke,cv=document.getElementById("visual-timeline-canvas");',
    'const status=document.getElementById("qlink-wave-diagnostic");',
    'const pk=c?._wavePaintProxy?.pk;',
    'if(pk?.n)renderVisualTimeline();',
    'let colored=0;',
    'if(cv?.width>1&&cv?.height>1&&pk?.n){',
    'const pixels=cv.getContext("2d").getImageData(0,0,cv.width,cv.height).data;',
    'for(let i=0;i<pixels.length;i+=4)',
    'if(pixels[i+2]>155&&pixels[i+1]>105&&pixels[i]>40)colored++;',
    '}',
    'return {bins:pk?.n||0,canvas:cv?{w:cv.width,h:cv.height}:null,',
    'colored,error:c?._waveErrorMessage||null,status:status?.textContent||null};',
    '})()'
  ].join('\n');
  let last=null;
  for(let i=0;i<100;i++){
    await new Promise(resolve=>setTimeout(resolve,200));
    last=await win.webContents.executeJavaScript(probe);
    if(last.bins>10&&last.canvas?.w>20&&last.canvas?.h>20&&last.colored>10){
      console.log('Visual waveform IPC/render result:',JSON.stringify(last));
      win.destroy();
      return finish();
    }
    if(last.error)throw Error('Real renderer decoding failed: '+last.error);
  }
  throw Error('No visible stereo waveform after extraction: '+JSON.stringify(last));
}
app.whenReady().then(run).catch(finish);
