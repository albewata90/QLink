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
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'qlink-wave-perf-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
let exitPending=false;
const timeout=setTimeout(()=>finish(new Error('Electron waveform smoke test timed out')),180000);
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
    '-shortest','-movflags','+faststart',file];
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
  const legacy=await win.webContents.executeJavaScript(`(async()=>{
    const raw=new ArrayBuffer(44+16000),v=new DataView(raw),w=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
    w(0,'RIFF');v.setUint32(4,raw.byteLength-8,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);
    v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);
    v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,16000,true);
    const aid='legacy-duration-test';await idbSet(aid,raw);
    const d={type:'audio',aid,name:'legacy.wav',st:.1,en:.8};
    const result=await recoverSavedAudioDurations([d]);const c=hydrateCue(d),saved=serializeCue(c);
    return {changed:result.changed,duration:saved.dur,trim:[c.st,c.en],retained:!!bufs[aid]};
  })()`);
  if(!legacy.changed||Math.abs(legacy.duration-1)>.05||legacy.trim[0]!==.1||legacy.trim[1]!==.8||legacy.retained)throw Error('Legacy duration migration: '+JSON.stringify(legacy));
  console.log('Legacy Audio metadata migration:',JSON.stringify(legacy));
  const bytes=await fixtureVideo();
  const setup=[
    '(async()=>{',
    "const raw=Uint8Array.from(atob('DATA_BASE64'),x=>x.charCodeAt(0)).buffer;",
    "const c=base('visual');c.name='QLink waveform Electron smoke';",
    "c.mediaKind='video';c.mediaMime='video/mp4';",
    "c.mediaAid='test-waveform-electron';c.visualDuration=1;c.visualStart=0;c.visualEnd=1;",
    "await storeVisualPayload(c.mediaAid,new Blob([raw],{type:'video/mp4'}),'video/mp4');cues.push(c);sel=cues.length-1;",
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
      const staticPaint=await win.webContents.executeJavaScript(`(()=>{
        const api=window.QLinkVisualMediaFix,old=api.status().metrics,start=performance.now();
        for(let i=0;i<60;i++)renderVisualTimeline();
        const now=api.status().metrics;
        const gain=document.getElementById('dock-gain');gain.value='0';gain.dispatchEvent(new Event('input',{bubbles:true}));
        gain.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,bubbles:true,cancelable:true,shiftKey:true}));
        return {builds:now.paintBuilds-old.paintBuilds,hits:now.paintHits-old.paintHits,ms:performance.now()-start,gain:Number(gain.value)};
      })()`);
      if(staticPaint.builds>2||staticPaint.hits<30||Math.abs(staticPaint.gain-.1)>1e-6||last.status!==null)throw Error('Paint cache or Gain regression: '+JSON.stringify(staticPaint));
      console.log('Static waveform/Gain benchmark:',JSON.stringify(staticPaint));
      // Drop only the in-memory peak cache, then prove the disk-backed hit performs no IPC.
      const warm=await win.webContents.executeJavaScript(`(async()=>{
        const c=window.__qlinkWaveSmoke,api=window.QLinkVisualMediaFix,old=api.status().metrics,t=performance.now();
        api.invalidateWaveform(c.mediaAid);ensureVisualWave(c);
        for(let i=0;i<80&&!c._wavePaintProxy?.pk;i++)await new Promise(r=>setTimeout(r,25));
        const m=api.status().metrics;
        return {bins:c._wavePaintProxy?.pk?.n||0,ms:performance.now()-t,hits:m.cacheHits-old.cacheHits,uploaded:m.uploadedBytes-old.uploadedBytes};
      })()`);
      if(!warm.bins||warm.hits!==1||warm.uploaded!==0||warm.ms>2500)throw Error('Persistent peak cache failed: '+JSON.stringify(warm));
      console.log('Persistent waveform cache:',JSON.stringify(warm));
      // Actual >220 MiB valid container. Forbid a full-size JS Blob read.
      const largeSetup=`(async()=>{
        const small=Uint8Array.from(atob('DATA_BASE64'),x=>x.charCodeAt(0));
        const boxSize=225*1024*1024,header=new Uint8Array(8);
        new DataView(header.buffer).setUint32(0,boxSize);header.set([102,114,101,101],4);
        const unit=new Blob([new Uint8Array(1024*1024)]),parts=Array(224).fill(unit);
        parts.push(unit.slice(0,1024*1024-8));
        const media=new Blob([small,header,...parts],{type:'video/mp4'});
        const c=base('visual');c.name='Large waveform benchmark';c.mediaKind='video';c.mediaMime='video/mp4';
        c.mediaAid='test-waveform-large';c.visualDuration=1;c.visualStart=0;c.visualEnd=1;
        await storeVisualPayload(c.mediaAid,media,c.mediaMime);cues.push(c);sel=cues.length-1;
        window.__qlinkWaveSmoke=c;
        const original=Blob.prototype.arrayBuffer;Blob.prototype.arrayBuffer=function(){
          if(this.size>4*1024*1024)throw Error('Full media Blob read');return original.call(this);
        };
        let last=performance.now();window.__qlinkPerf={maxGap:0,start:last};
        window.__qlinkPerf.timer=setInterval(()=>{const t=performance.now();window.__qlinkPerf.maxGap=Math.max(window.__qlinkPerf.maxGap,t-last);last=t},25);
        renderList();renderInsp();renderVisualTimeline();return {size:media.size};
      })()`.replace('DATA_BASE64',bytes);
      const memory=()=>app.getAppMetrics().reduce((n,p)=>n+(p.memory?.workingSetSize||0),0)/1024;
      const baseMB=memory();let peakMB=baseMB,largeLast=null;
      const large=await win.webContents.executeJavaScript(largeSetup);
      if(large.size<=220*1024*1024)throw Error('Large fixture must exceed 220 MiB');
      for(let j=0;j<320;j++){
        await new Promise(r=>setTimeout(r,250));peakMB=Math.max(peakMB,memory());
        largeLast=await win.webContents.executeJavaScript(probe);
        if(largeLast.error)throw Error('Large file decoding failed: '+largeLast.error);
        if(largeLast.bins>10&&largeLast.colored>10)break;
      }
      const timing=await win.webContents.executeJavaScript(`(()=>{const p=window.__qlinkPerf;clearInterval(p.timer);return {ms:performance.now()-p.start,maxGap:p.maxGap,metrics:window.QLinkVisualMediaFix.status().metrics}})()`);
      const bench={bytes:large.size,baseMB,peakMB,...timing,bins:largeLast?.bins,colored:largeLast?.colored};
      console.log('Large Visual Electron benchmark:',JSON.stringify(bench));
      if(!(largeLast?.bins>10&&largeLast?.colored>10)||timing.maxGap>1800||peakMB-baseMB>1200)throw Error('Performance gate failed: '+JSON.stringify(bench));
      await sessions.disposeOwner(win.webContents.id);win.destroy();
      return finish();
    }
    if(last.error)throw Error('Real renderer decoding failed: '+last.error);
  }
  throw Error('No visible stereo waveform after extraction: '+JSON.stringify(last));
}
app.whenReady().then(run).catch(finish);
