'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const {
  app, BrowserWindow, Menu, dialog, ipcMain,
  net, protocol, session, powerSaveBlocker
} = require('electron');
const { APP_URL, isApplicationURL, isApplicationOrigin, isOutputPopup, isFaviconURL } = require('./url-policy.cjs');
const { capabilities } = require('./native/engines.cjs');
const { decodeVideoWaveform, MAX_BYTES } = require('./native/video-waveform.cjs');
const { createVideoWaveformSessions } = require('./native/video-waveform-stream.cjs');
const waveformSessions = createVideoWaveformSessions();
let shutdownComplete=false,shutdownPending=false;

// A standard, secure, stable origin keeps QLink's IndexedDB media cache and
// localStorage available across application restarts. No HTTP server or Edge.
protocol.registerSchemesAsPrivileged([{
  scheme: 'qlink',
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
}]);

app.setName('QLink');
app.setAppUserModelId('io.qlink.showcontrol');
// Show-control cues and video layers must also start during timed / auto GO.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let mainWindow = null;

function sameAppContents(contents) {
  const url = contents?.getURL?.() || '';
  return isApplicationURL(url) || (url === 'about:blank' && contents.opener !== null);
}

function configureNavigation(contents) {
  contents.on('will-navigate', (event, targetURL) => {
    if (!isApplicationURL(targetURL)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url, frameName }) => {
    if (isOutputPopup(url, frameName)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          backgroundColor: '#000000',
          icon: path.join(__dirname, '..', 'build', 'qlink.ico'),
          autoHideMenuBar: true,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            // Electron 45 requires the popup to use the opener's sandbox state:
            // a mismatch makes window.open() return null and breaks both
            // image and video projection. Keep Node disabled in both windows.
            sandbox: true,
            backgroundThrottling: false
          }
        }
      };
    }
    return { action: 'deny' };
  });
}

function installPermissions() {
  // Only local QLink documents get the permissions needed by its existing UI.
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (!sameAppContents(contents)) return callback(false);
    if (['midi', 'speaker-selection', 'window-management', 'fullscreen'].includes(permission)) {
      return callback(true);
    }
    if (permission === 'fileSystem') {
      // QLink's Browse Project Folder uses showDirectoryPicker({mode:'read'}).
      return callback(details?.fileAccessType !== 'writable');
    }
    if (permission === 'media') {
      const opts = {
        type: 'question',
        title: 'QLink media device permission',
        message: 'Allow QLink to access the requested microphone or camera?',
        buttons: ['Deny', 'Allow'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      };
      const prompt = mainWindow ? dialog.showMessageBox(mainWindow, opts) : dialog.showMessageBox(opts);
      prompt.then(({ response }) => callback(response === 1)).catch(() => callback(false));
      return;
    }
    callback(false);
  });

  // Chromium may CHECK a permission before REQUESTING it, notably Web MIDI
  // and the File System Access API. Both handlers are required in Electron.
  session.defaultSession.setPermissionCheckHandler((contents, permission, origin, details) => {
    if (!(isApplicationOrigin(origin) && sameAppContents(contents))) return false;
    if (permission === 'fileSystem') return details?.fileAccessType !== 'writable';
    return ['midi', 'speaker-selection', 'window-management', 'fullscreen', 'media'].includes(permission);
  });

  session.defaultSession.on('will-download', (event, item) => {
    // Preserve the original renderer's download-based Save / Export workflow,
    // but use a Windows Save dialog rather than an implicit Downloads path.
    const chosen = dialog.showSaveDialogSync({
      title: 'Save QLink file',
      defaultPath: item.getFilename(),
      buttonLabel: 'Save'
    });
    if (!chosen) item.cancel();
    else item.setSavePath(chosen);
  });
}

function createMainWindow() {
  const win = new BrowserWindow({
    title: 'QLink 0.9.9.9',
    width: 1480,
    height: 920,
    minWidth: 980,
    minHeight: 620,
    show: false,
    backgroundColor: '#080c10',
    // Windows controls the native titlebar position; its icon artwork alone
    // is inset by a couple of pixels, without affecting window buttons.
    icon: path.join(__dirname, '..', 'build', 'qlink-titlebar.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
      backgroundThrottling: false,
      spellcheck: false
    }
  });
  const waveformOwner=win.webContents.id;
  configureNavigation(win.webContents);
  // Apply the small 0.9.9.9 patch after all original HTML scripts have loaded.
  // The renderer source and its manifest are checksum-verified before packaging.
  win.webContents.on('did-finish-load', () => {
    if (win.isDestroyed() || win.webContents.isDestroyed() || !isApplicationURL(win.webContents.getURL())) return;
    // Install after HTML initialization, preserving native show-control logic.
    // Apply the existing controls patch before Automation/Show refinements.
    (async () => {
      for (const filename of ['renderer-patch.cjs', 'automation-ui-patch.cjs', 'visual-media-patch.cjs', 'curve-preview-patch.cjs', 'precision-ui-patch.cjs']) {
        const script = fs.readFileSync(path.join(__dirname, filename), 'utf8');
        if(win.isDestroyed()||win.webContents.isDestroyed())return;
         await win.webContents.executeJavaScript(script, true);
      }
    })().catch(err => {
      console.error('QLink desktop renderer patch failed:', err);
      if (win.isDestroyed()) return;
      dialog.showMessageBox(win, {
        type: 'error',
        title: 'QLink',
        message: 'QLink non si è caricato completamente.',
        detail: 'Non usarlo in spettacolo: riavvia il programma.\n\n' + String(err?.message || err)
      });
    });
  });
  win.webContents.on('did-create-window', (child) => {
    // QLink's current output uses about:blank + document.write(), unchanged.
    configureNavigation(child.webContents);
  });
  win.once('ready-to-show', () => {if(!win.isDestroyed())win.show();});
  // A stray click on X must not stop a running show.
  win.on('close', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: 'QLink',
      message: 'Chiudere QLink?',
      detail: 'La riproduzione di audio e video verrà interrotta.',
      buttons: ['Annulla', 'Chiudi'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    });
    if (choice !== 1) event.preventDefault();
  });
  win.on('closed', () => {
    waveformSessions.disposeOwner(waveformOwner).catch(console.error);
    if (mainWindow === win) mainWindow = null;
  });
  win.loadURL(APP_URL);
  return win;
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  // One immutable app resource; do not expose arbitrary local file paths.
  protocol.handle('qlink', (request) => {
    if (isFaviconURL(request.url)) {
      // Single, complete Navi icon for the in-app favicon; versioned URL
      // prevents Chromium from retaining an outdated cached logo fragment.
      return new Response(fs.readFileSync(path.join(__dirname, '..', 'build', 'navi.png')), {
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }
      });
    }
    if (!isApplicationURL(request.url)) {
      return new Response('Not found', { status: 404 });
    }
    return net.fetch(pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).toString());
  });
  Menu.setApplicationMenu(null); // QLink has its own HTML menu.
  ipcMain.handle('qlink:get-engine-capabilities', () => capabilities());
  // Untrusted media comes only from this app's own isolated main renderer.
  ipcMain.handle('qlink:video-waveform', async (event, bytes, hint) => {
    if (!isApplicationURL(event.sender?.getURL?.())) {
      throw new Error('QLink waveform decoder: invalid sender');
    }
    if (!(bytes instanceof Uint8Array || bytes instanceof ArrayBuffer) ||
        !Number.isInteger(bytes.byteLength) || bytes.byteLength < 1 ||
        bytes.byteLength > MAX_BYTES) {
      throw new Error('QLink waveform decoder: invalid video source');
    }
    const video = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const duration = Number.isFinite(hint) ? Math.max(0, Math.min(36000, hint)) : 0;
    return decodeVideoWaveform(video, duration);
  });
  // Stream bounded chunks from IndexedDB to a private temporary file, then
  // decode directly with FFmpeg. This avoids the previous 220 MiB IPC limit.
  const owner=event=>{
    if(!isApplicationURL(event.sender?.getURL?.()))
      throw Error('QLink waveform: request outside application origin');
    return event.sender.id;
  };
  ipcMain.handle('qlink:waveform-register',(event,aid,filename,size,mtime)=>waveformSessions.register(owner(event),aid,filename,size,mtime));
  ipcMain.handle('qlink:waveform-direct',(event,aid,hint)=>waveformSessions.direct(owner(event),aid,Number.isFinite(hint)?Math.max(0,Math.min(36000,hint)):0));
  ipcMain.handle('qlink:waveform-cancel-aid',(event,aid)=>waveformSessions.cancelAid(owner(event),aid));
  ipcMain.handle('qlink:waveform-begin',(event,size,aid)=>
    waveformSessions.begin(owner(event),size,aid));
  ipcMain.handle('qlink:waveform-append',(event,token,offset,chunk)=>
    waveformSessions.append(owner(event),token,offset,chunk));
  ipcMain.handle('qlink:waveform-finish',(event,token,hint)=>
    waveformSessions.finish(owner(event),token,
      Number.isFinite(hint)?Math.max(0,Math.min(36000,hint)):0));
  ipcMain.handle('qlink:waveform-cancel',(event,token)=>
    waveformSessions.cancel(owner(event),token));
  installPermissions();
  // Keep the PC and the projector output awake while QLink is open.
  powerSaveBlocker.start('prevent-display-sleep');
  if (gotLock) mainWindow = createMainWindow();
}).catch((err) => {
  dialog.showErrorBox('QLink startup failed', String(err?.stack || err));
  app.quit();
});

app.on('before-quit',event=>{
  if(shutdownComplete)return;
  event.preventDefault();if(shutdownPending)return;shutdownPending=true;
  waveformSessions.disposeAll().catch(console.error).finally(()=>{shutdownComplete=true;app.quit();});
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) mainWindow = createMainWindow(); });
