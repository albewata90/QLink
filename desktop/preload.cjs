'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Optional, read-only desktop extension point. The original app HTML does not
// reference this bridge in 0.9.9.1, so no show-control behavior is altered.
contextBridge.exposeInMainWorld('qlinkDesktop', Object.freeze({
  platform: process.platform,
  release: '0.9.9.8',
  getEngineCapabilities: () => ipcRenderer.invoke('qlink:get-engine-capabilities'),
  getVideoWaveform: (mediaBytes, duration) => ipcRenderer.invoke('qlink:video-waveform', mediaBytes, duration),
  registerVisualSource: (aid,file) => {
    let filename=null;
    try{if(file)filename=webUtils.getPathForFile(file)||null;}catch(_){}
    return ipcRenderer.invoke('qlink:waveform-register',aid,filename,file?.size||0,file?.lastModified||0);
  },
  directVideoWaveform: (aid,hint) => ipcRenderer.invoke('qlink:waveform-direct',aid,hint),
  cancelWaveformAid: aid => ipcRenderer.invoke('qlink:waveform-cancel-aid',aid),
  beginVideoWaveform: (size,aid) => ipcRenderer.invoke('qlink:waveform-begin',size,aid),
  appendVideoWaveform: (token,offset,chunk) => ipcRenderer.invoke('qlink:waveform-append',token,offset,chunk),
  finishVideoWaveform: (token,hint) => ipcRenderer.invoke('qlink:waveform-finish',token,hint),
  cancelVideoWaveform: token => ipcRenderer.invoke('qlink:waveform-cancel',token)
}));
