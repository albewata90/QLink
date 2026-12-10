'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeReducer, SAMPLE_RATE, MAX_BYTES } = require('../desktop/native/video-waveform.cjs');
const pkg = require('../package.json');
const src = fs.readFileSync(path.join(__dirname,'..','desktop','visual-media-patch.cjs'),'utf8');
const main = fs.readFileSync(path.join(__dirname,'..','desktop','main.cjs'),'utf8');
const preload = fs.readFileSync(path.join(__dirname,'..','desktop','preload.cjs'),'utf8');

test('PCM stereo reducer computes accurate envelopes while bounding memory', () => {
  const reducer = makeReducer(1);
  const data = Buffer.alloc(SAMPLE_RATE * 4);
  for(let i=0;i<SAMPLE_RATE;i++){
    const left=i<1000?16384:-16384;
    const right=i<1000?-8192:8192;
    data.writeInt16LE(left,i*4);
    data.writeInt16LE(right,i*4+2);
  }
  for(let i=0;i<data.length;i+=23)reducer.write(data.subarray(i,i+23));
  const out = reducer.finish();
  assert.equal(out.hasAudio,true);
  assert.ok(Math.abs(out.duration-1)<1e-9);
  assert.ok(out.bins.length>0 && out.bins.length<=12000);
  const minL=Math.min(...out.bins.map(x=>x[0]));
  const maxL=Math.max(...out.bins.map(x=>x[1]));
  const minR=Math.min(...out.bins.map(x=>x[2]));
  const maxR=Math.max(...out.bins.map(x=>x[3]));
  assert.ok(Math.abs(minL+.5)<.0001);
  assert.ok(Math.abs(maxL-.5)<.0001);
  assert.ok(Math.abs(minR+.25)<.0001);
  assert.ok(Math.abs(maxR-.25)<.0001);
});

test('Video without audio stream produces empty envelope, not a phantom waveform', () => {
  const out=makeReducer(10).finish();
  assert.equal(out.hasAudio,false);
  assert.deepEqual(out.bins,[]);
});

test('Waveform IPC is scoped to the safe app origin and bounded video payload', () => {
  assert.match(main,/ipcMain\.handle\('qlink:video-waveform'/);
  assert.match(main,/isApplicationURL\(event\.sender\?\.getURL\?\.\(\)\)/);
  assert.match(main,/bytes\.byteLength > MAX_BYTES/);
  assert.match(preload,/getVideoWaveform: \(mediaBytes, duration\) => ipcRenderer\.invoke/);
  assert.ok(MAX_BYTES>=200*1024*1024);
});

test('Offline renderer must not depend on Video Output for audio decoding', () => {
  assert.match(src,/document\.createElement\('audio'\)/);
  assert.match(src,/routeVisualAudio = function \(cue, media\)/);
  assert.match(src,/if \(media\?\.tagName === 'VIDEO'\)/);
  assert.match(src,/media\.muted = true/);
  assert.match(src,/VisualEngine\.start=function/);
  assert.match(src,/VisualEngine\.stop=function/);
  assert.match(src,/ensureVisualWave\s*=\s*function/);
  assert.match(src,/beginVideoWaveform\(bytes\.byteLength\)/);
  assert.match(src,/finishVideoWaveform\(token,hint\)/);
  assert.match(src,/new Float32Array\(size\)/);
});

test('No unintended runtime internet or native-video engine required', () => {
  assert.match(main,/const \{ decodeVideoWaveform, MAX_BYTES \} = require/);
  assert.equal(pkg.dependencies['ffmpeg-static'],'5.3.0');
  assert.ok(pkg.build.asarUnpack.includes('node_modules/ffmpeg-static/ffmpeg.exe'));
  assert.equal(pkg.build.buildVersion,'0.9.9.7');
  assert.match(main,/visual-media-patch\.cjs/);
});
