'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Optional, read-only desktop extension point. The original app HTML does not
// reference this bridge in 0.9.9.1, so no show-control behavior is altered.
contextBridge.exposeInMainWorld('qlinkDesktop', Object.freeze({
  platform: process.platform,
  release: '0.9.9.6',
  getEngineCapabilities: () => ipcRenderer.invoke('qlink:get-engine-capabilities'),
  getVideoWaveform: (mediaBytes, duration) => ipcRenderer.invoke('qlink:video-waveform', mediaBytes, duration)
}));
