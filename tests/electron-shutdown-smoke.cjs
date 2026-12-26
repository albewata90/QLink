'use strict';
// Run the production main-process lifecycle with an incomplete upload.
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {app,BrowserWindow,dialog}=require('electron');
// Answer the close confirmation automatically in CI.
dialog.showMessageBoxSync=()=>1;
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'qlink-close-smoke-')));
let closed=false,failed=false;
const timeout=setTimeout(()=>{failed=true;console.error('Production close timed out');app.exit(1)},30000);
process.on('uncaughtException',error=>{failed=true;console.error(error);app.exit(1)});
app.on('will-quit',()=>{
 clearTimeout(timeout);
 if(!closed||failed){console.error('Production shutdown failed');app.exit(1)}
 else console.log('Production window closed during waveform transfer without main-process exception');
});
require('../desktop/main.cjs');
async function run(){
 for(let n=0;n<150;n++){
  const w=BrowserWindow.getAllWindows()[0];
  if(w&&!w.webContents.isLoading()&&w.webContents.getURL().startsWith('qlink://app')){
   const session=await w.webContents.executeJavaScript("window.qlinkDesktop.beginVideoWaveform(1024,'close-smoke')");
   if(!session.token)throw Error('No waveform session');
   await w.webContents.executeJavaScript("window.qlinkDesktop.appendVideoWaveform("+JSON.stringify(session.token)+",0,new Uint8Array(16))");
   w.once('closed',()=>{closed=true});w.close();return;
  }
  await new Promise(resolve=>setTimeout(resolve,150));
 }
 throw Error('Production window did not initialize');
}
app.whenReady().then(run).catch(e=>{failed=true;console.error(e);app.exit(1)});
