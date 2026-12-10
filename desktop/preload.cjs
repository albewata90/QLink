'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Optional, read-only desktop extension point. The original app HTML does not
// reference this bridge in 0.9.9.1, so no show-control behavior is altered.
contextBridge.exposeInMainWorld('qlinkDesktop', Object.freeze({
  platform: process.platform,
  release: '0.9.9.7',
  getEngineCapabilities: () => ipcRenderer.invoke('qlink:get-engine-capabilities'),
  getVideoWaveform: (mediaBytes, duration) => ipcRenderer.invoke('qlink:video-waveform', mediaBytes, duration),
  beginVideoWaveform: size => ipcRenderer.invoke('qlink:waveform-begin',size),
  appendVideoWaveform: (token,offset,chunk) => ipcRenderer.invoke('qlink:waveform-append',token,offset,chunk),
  finishVideoWaveform: (token,hint) => ipcRenderer.invoke('qlink:waveform-finish',token,hint),
  cancelVideoWaveform: token => ipcRenderer.invoke('qlink:waveform-cancel',token)
}));
