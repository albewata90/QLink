'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const code = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'visual-media-patch.cjs'), 'utf8');

function fixture() {
  const media = [];
  const routes = new WeakMap();
  const records = new Map();
  const clock = { currentTime: 3 };
  const cue = {
    id: 15, name: 'Visual soundtrack', type: 'visual', mediaKind: 'video',
    mediaAid: 'v001', visualDuration: 10, visualStart: 0, visualEnd: 10,
    visualVolume: 1, visualMute: false, visualLoop: false, visualVolumeAuto: false, t0: 3
  };
  class FakeMedia {
    constructor(kind) {
      this.tagName = kind.toUpperCase(); this.paused = true; this.muted = false;
      this.volume = 1; this.currentTime = 0; this.duration = 10; this.readyState = 1;
      this.ownerDocument = { defaultView: { closed: false } };
      this.error = null;
    }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
    remove() {}
    removeAttribute() {}
    load() {}
    addEventListener() {}
    setAttribute() {}
  }
  const doc = {
    body: { append() {} },
    createElement(tag) {
      if (tag === 'audio') {
        const m = new FakeMedia('audio'); media.push(m); return m;
      }
      if (tag === 'div') return { style: {}, append() {}, id: '' };
      throw new Error('Unexpected element ' + tag);
    },
    getElementById() { return null; }
  };
  const engine = {
    layers: records, outgoing: [],
    has(c) { return records.has(c.id); },
    recordFor(c) { return records.get(c.id); },
    start(c) { c.t0 = clock.currentTime; records.set(c.id, { cue: c, el: null }); },
    stop(c) { if (c) records.delete(c.id); else records.clear(); },
    tick() {}, refresh() {}, project() {}
  };
  let waveformDraws = 0;
  const waveformData = {
    duration: 10, hasAudio: true,
    bins: [[-.4, .4, -.7, .7], [-.2, .2, -.3, .3]]
  };
  const upload = { started:0, appended:0 };
  const timers = [];
  const window = {
    qlinkDesktop: {
      beginVideoWaveform: async size => {upload.started=size;upload.appended=0;return {token:'test-token',chunkSize:16};},
      appendVideoWaveform: async (token,offset,chunk) => {
        assert.equal(token,'test-token');
        assert.equal(offset,upload.appended);
        upload.appended+=chunk.byteLength;
        return upload.appended;
      },
      finishVideoWaveform: async () => waveformData,
      cancelVideoWaveform: async () => {}
    }
  };
  const env = {
    document: doc, window, VisualEngine: engine, visualAudioRoutes: routes,
    cues: [cue], sel: 0, scGloballyPaused: false, locked: false,
    visualBlobs: { v001: new ArrayBuffer(32) },
    visualSource() { return 'blob:video-source'; },
    visualStart() { return 0; },
    visualEnd() { return 10; },
    ac() { return clock; },
    visualEditorCue() { return cue; },
    visualKeyAt() { return 1; },
    async idbGet() { return new ArrayBuffer(32); },
    ensureVisualWave() {},
    renderVisualTimeline() { waveformDraws++; },
    drawShowWave() {}, updateMonitor() {}, findTransportCue() { return cue; },
    pauseTrack() {},
    routeVisualAudio(c, m) {
      const gain = { gain: { value: 1, events: [],
        cancelScheduledValues(time) { this.events.push(['cancel',time]); },
        setValueAtTime(value,time) { this.value=value;this.events.push(['set',value,time]); },
        linearRampToValueAtTime(value,time) { this.events.push(['ramp',value,time]); }
      } };
      routes.set(m, {
        source: { disconnect() {} }, gain, pan: { disconnect() {} }
      });
      c.gain = gain;
    },
    getComputedStyle(node) { return { opacity: node.style?.opacity ?? '1' }; },
    console: { warn() {} },
    setTimeout(fn) {const t={fn};timers.push(t);return t;},
    clearTimeout(id) {const index=timers.indexOf(id);if(index>=0)timers.splice(index,1);},
    performance: { now() {return clock.currentTime*1000;} },
    Blob
  };
  vm.runInNewContext(code, env, { filename: 'visual-media-patch.cjs' });
  return { cue, env, engine, media, records, routes, window, clock, upload, timers,
           get waveformDraws() { return waveformDraws; }, FakeMedia };
}

test('Waveform loads source in multiple small IPC chunks',async()=>{
  const f=fixture();
  f.engine.start(f.cue);
  await new Promise(setImmediate);
  assert.equal(f.upload.started,32);
  assert.equal(f.upload.appended,32);
  assert.equal(f.cue._wavePaintProxy.pk.n,2);
});

test('Visual audio is audible with no output popup and waveform peaks are extracted', async () => {
  const f = fixture();
  f.engine.start(f.cue);
  await new Promise(setImmediate);
  const status = f.window.QLinkVisualMediaFix.status();
  assert.equal(status.audioPlayers, 1);
  assert.equal(status.cues[0].playing, true);
  assert.equal(status.cues[0].muted, false);
  assert.equal(f.cue._wavePaintProxy.pk.n, 2);
  assert.equal(f.cue._wavePaintProxy.pk.leftMin[0], Math.fround(-.4));
  assert.equal(f.cue._wavePaintProxy.pk.rightMax[0], Math.fround(.7));
});

test('Opening the projector never creates a duplicate audio route', async () => {
  const f = fixture();
  f.engine.start(f.cue);
  await Promise.resolve();
  const projector = new f.FakeMedia('video');
  projector.muted = false;
  f.records.get(f.cue.id).el = {
    isConnected: true,
    querySelector(selector) { return selector === 'video' ? projector : null; }
  };
  f.env.routeVisualAudio(f.cue, projector);
  assert.equal(projector.muted, true);
  assert.equal(f.media.length, 1);
  assert.equal(f.routes.get(projector), f.routes.get(f.media[0]));
});

test('Stop All schedules a 0.5-second fade before tearing down the Visual audio source', async () => {
  const f = fixture();
  f.engine.start(f.cue);
  await new Promise(setImmediate);
  const audio=f.media[0],gain=f.routes.get(audio).gain.gain;
  f.engine.stop(null,true);
  assert.equal(f.window.QLinkVisualMediaFix.status().audioPlayers,1,'audio must survive during fade');
  assert.equal(audio.paused,false,'no immediate cut');
  const end=gain.events.find(x=>x[0]==='ramp');
  assert.ok(end,'Web Audio fade must be scheduled');
  assert.equal(end[1],0);
  assert.ok(Math.abs(end[2]-f.clock.currentTime-.5)<.001);
  for(const timer of [...f.timers])timer.fn();
  assert.equal(f.window.QLinkVisualMediaFix.status().audioPlayers,0);
  assert.equal(audio.paused,true);
});

test('Pause/Resume without Video Output controls the independent audio', async () => {
  const f = fixture();
  f.engine.start(f.cue);
  await Promise.resolve();
  f.env.pauseTrack();
  assert.equal(f.media[0].paused, true);
  f.env.pauseTrack();
  // play() resolves asynchronously; let the prior pending play promise settle
  // before asserting the resumed state.
  await new Promise(setImmediate);
  assert.equal(f.media[0].paused, false);
});

test('Muting a Visual does not turn the projector sound back on', async () => {
  const f = fixture();
  f.engine.start(f.cue);
  await Promise.resolve();
  f.cue.visualMute = true;
  f.engine.tick();
  assert.equal(f.media[0].muted, true);
  f.cue.visualMute = false;
  f.engine.tick();
  assert.equal(f.media[0].muted, false);
});


test('Background or minimized output cannot seek the independent audio backward', async () => {
  const f = fixture();
  f.engine.start(f.cue);
  await new Promise(setImmediate);
  const output = new f.FakeMedia('video');
  output.currentTime = 1.1; output.readyState = 1;
  output.ownerDocument = {
    visibilityState: 'hidden',
    defaultView: { closed:false, document:{ hasFocus:()=>false } }
  };
  f.records.get(f.cue.id).el = {
    isConnected:true,
    querySelector(selector){return selector==='video'?output:null;}
  };
  const audio = f.media[0];
  audio.currentTime=5.5;
  f.clock.currentTime=9;
  for(let i=0;i<6;i++)f.engine.tick();
  assert.equal(audio.currentTime,5.5,'audio position remains monotonic');
  assert.equal(output.currentTime,1.1,'stalled background video does not drive audio');
  assert.equal(f.cue.previewTime,5.5,'playhead tracks audio');
  output.ownerDocument.visibilityState='visible';
  output.ownerDocument.defaultView.document.hasFocus=()=>true;
  f.engine.tick();
  assert.equal(audio.currentTime,5.5);
  assert.equal(output.currentTime,5.5,'projector catches up on focus');
});

test('Stereo peaks are cached for editor and legacy waveform paint paths', async () => {
  const f=fixture();
  f.engine.start(f.cue);
  await new Promise(setImmediate);
  assert.equal(f.cue._wavePeaks.pk.n,2);
  assert.equal(f.cue._wavePaintProxy.pk, f.cue._wavePeaks.pk);
  assert.equal(f.window.QLinkVisualMediaFix.status().waveformCache,1);
});

test('Wave decoder errors are shown with a useful diagnostic and can be retried', async () => {
  const f=fixture();
  f.window.qlinkDesktop.finishVideoWaveform=async()=>{throw Error('Decoder unavailable')};
  f.engine.start(f.cue);
  await new Promise(setImmediate);
  assert.equal(f.cue._waveError,true);
  assert.match(f.cue._waveErrorMessage,/Decoder unavailable/);
  f.window.qlinkDesktop.finishVideoWaveform=async()=>({
    duration:10,hasAudio:true,bins:[[-.2,.2,-.1,.1]]
  });
  f.window.QLinkVisualMediaFix.retryWaveform(f.cue);
  await new Promise(setImmediate);
  assert.equal(f.cue._waveError,false);
  assert.equal(f.cue._wavePeaks.pk.n,1);
});

test('Waveform cache hit does not upload source again, and is shared by duplicate cues',async()=>{
 const f=fixture(),storage=new Map();f.env.idbSet=async(k,v)=>storage.set(k,v);
 f.env.idbGet=async k=>storage.get(k);
 f.engine.start(f.cue);await new Promise(setImmediate);
 assert.equal(storage.get('qlink-wave-v2:v001').format,2);
 const prev=f.window.QLinkVisualMediaFix.status().metrics.uploadedBytes;
 f.window.QLinkVisualMediaFix.invalidateWaveform('v001');
 f.env.ensureVisualWave(f.cue);await new Promise(setImmediate);
 assert.equal(f.window.QLinkVisualMediaFix.status().metrics.cacheHits,1);
 assert.equal(f.window.QLinkVisualMediaFix.status().metrics.uploadedBytes,prev);
 assert.equal(f.cue._wavePeaks.pk.n,2);
});
test('Blob waveform never reads the entire file: only bounded slices are converted',async()=>{
 const f=fixture(),raw=new Blob([new Uint8Array(32)]);
 raw.arrayBuffer=async()=>{throw Error('Full Blob read is forbidden')};
 f.env.visualBlobs.v001=raw;
 f.engine.start(f.cue);await new Promise(setImmediate);
 assert.equal(f.upload.appended,32);
 assert.equal(f.cue._wavePeaks.pk.n,2);
});
test('Disabling analysis prevents an upload without breaking independent Visual playback',async()=>{
 const f=fixture();f.window.QLinkVisualMediaFix.setWaveformEnabled(false);
 f.engine.start(f.cue);await new Promise(setImmediate);
 assert.equal(f.upload.started,0);
 assert.equal(f.window.QLinkVisualMediaFix.status().audioPlayers,1);
 assert.equal(f.media[0].paused,false);
});

test('Explicit Stop All fades the active projection and its soundtrack together over 2 seconds', async()=>{
 const f=fixture();f.engine.start(f.cue);await new Promise(setImmediate);
 const rec=f.records.get(f.cue.id),audio=f.media[0],gain=f.routes.get(audio).gain.gain;
 rec.el={isConnected:true,style:{opacity:'0.8',setProperty(name,value){this[name]=value;}},querySelector(){return null;}};
 f.window.QLinkVisualMediaFix.stopAll(2);
 assert.equal(f.engine.has(f.cue),true,'picture survives during fade');
 assert.equal(audio.paused,false,'sound survives during fade');
 assert.ok(gain.events.some(x=>x[0]==='ramp'&&x[1]===0&&Math.abs(x[2]-5)<.001),'sound ramps to silence at the same endpoint');
 f.clock.currentTime=4;f.engine.tick();
 assert.ok(Math.abs(Number(rec.el.style.opacity)-.4)<.001,'picture halfway faded');
 f.clock.currentTime=5;f.engine.tick();
 assert.equal(f.engine.has(f.cue),false,'picture is stopped after the common fade');
 for(const timer of [...f.timers])timer.fn();
 assert.equal(audio.paused,true);
});
test('Stop All does not stop a newly launched cue after the fade started', async()=>{
 const f=fixture();f.engine.start(f.cue);await new Promise(setImmediate);
 f.window.QLinkVisualMediaFix.stopAll(2);
 f.engine.start(f.cue);
 f.clock.currentTime=6;f.engine.tick();
 assert.equal(f.engine.has(f.cue),true);
});
