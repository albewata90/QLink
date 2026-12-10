/* QLink 0.9.9.8 — independent Visual audio and video waveform peaks.
   Audio is owned by the main renderer, NOT by the Video Output window. */
(function () {
  'use strict';
  const VERSION = '0.9.9.8';
  const audioRecords = new Map();
  const waveformCache = new Map();
  const pendingWaveforms = new Map();
  const waveformFailures = new Map();
  const waveformProgress = new Map();
  const waveformGeneration=new Map(),paintCache=new Map();
  const metrics={cacheHits:0,analyses:0,uploadedBytes:0,paintBuilds:0,paintHits:0,lastAnalysisMs:0};
  let waveformEnabled=true;
  const queuedWaveforms=new Map();
  // Waveform analysis is automatic; obsolete UI pause setting is ignored.
  const waveKey=aid=>'qlink-wave-v2:'+aid;
  const generation=aid=>waveformGeneration.get(aid)||0;
  const allVisual=()=>cues.flatMap(c=>[c,...(c.items||[])]).filter(c=>c.type==='visual');
  function cancelJob(job){
    if(!job||job.cancelled)return;
    job.cancelled=true;
    const bridge=window.qlinkDesktop;
    if(bridge?.cancelWaveformAid)bridge.cancelWaveformAid(job.aid).catch(()=>{});
    else if(job.token)bridge?.cancelVideoWaveform?.(job.token)?.catch(()=>{});
  }
  function invalidateWaveform(aid){
    waveformGeneration.set(aid,generation(aid)+1);
    cancelJob(pendingWaveforms.get(aid));
    waveformCache.delete(aid);waveformFailures.delete(aid);queuedWaveforms.delete(aid);
    for(const c of allVisual())if(c.mediaAid===aid){
      c._qlinkWaveReadyAid=null;c._qlinkWaveCheckedShowAid=null;c._waveAid=null;c._waveBuffer=null;c._wavePeaks=null;c._wavePaintProxy=null;c._waveError=false;c._waveErrorMessage='';
    }
    paintCache.clear();
  }
  function setWaveformEnabled(value){
    waveformEnabled=!!value;
    
    if(!waveformEnabled)for(const job of pendingWaveforms.values())cancelJob(job);
    if(visualEditorCue())renderVisualTimeline();
  }
  let clearingAllVisuals = false;
  const loads = new Map();
  const failedLoads = new Set();
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const safeClock = () => ac().currentTime;
  const root = document.createElement('div');
  root.id = 'qlink-visual-audio-host';
  root.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden;pointer-events:none';
  document.body.append(root);

  const previousRoute = routeVisualAudio;
  // Source nodes belong to the stable main-window audio player. A projector
  // VIDEO is display-only and must never route its own sound into the mix.
  routeVisualAudio = function (cue, media) {
    if (media?.tagName === 'VIDEO') {
      media.muted = true;
      const masterMedia = audioRecords.get(cue?.id)?.media;
      const route = masterMedia && visualAudioRoutes.get(masterMedia);
      if (route) visualAudioRoutes.set(media, route); // for existing EQ UI
      return;
    }
    return previousRoute(cue, media);
  };

  const previousStart = VisualEngine.start.bind(VisualEngine);
  const previousStop = VisualEngine.stop.bind(VisualEngine);
  const previousTick = VisualEngine.tick.bind(VisualEngine);
  const previousProject = VisualEngine.project.bind(VisualEngine);
  const previousRefresh = VisualEngine.refresh.bind(VisualEngine);
  const previousPauseTrack = pauseTrack;

  function currentVideo(cue) {
    const video = VisualEngine.recordFor(cue)?.el?.querySelector('video');
    if (!video || video.ownerDocument?.defaultView?.closed) return null;
    return video;
  }
  function stillOutgoing(cue) {
    return (VisualEngine.outgoing || []).some(item => item.cue?.id === cue.id &&
      item.el?.isConnected && !item.el.ownerDocument?.defaultView?.closed);
  }
  function removeAudio(id) {
    const entry = audioRecords.get(id);
    if (entry?.fadeTimer) clearTimeout(entry.fadeTimer);
    if (entry?.fallbackTimer) clearTimeout(entry.fallbackTimer);
    if (!entry) return;
    audioRecords.delete(id);
    entry.wantPlay = false;
    try { entry.media.pause(); } catch (_) {}
    const route = visualAudioRoutes.get(entry.media);
    if (route) {
      try { route.source.disconnect(); route.gain.disconnect(); route.pan.disconnect(); }
      catch (_) {}
    }
    if (entry.cue.gain === route?.gain) {
      entry.cue.gain = null;
      entry.cue.panNode = null;
    }
    try{entry.stopAllGain?.disconnect()}catch(_){}
    entry.media.removeAttribute('src');
    try { entry.media.load(); } catch (_) {}
    entry.media.remove();
  }
  function requestPlay(entry) {
    if (!entry || !entry.wantPlay || entry.userPaused ||
        scGloballyPaused || entry.media.error) return;
    if (entry.playPending) { entry.retryPlay = true; return; }
    if (!entry.media.paused) return;
    entry.playPending = true;
    Promise.resolve(entry.media.play()).catch(error => {
      if (!entry.warned) {
        console.warn('QLink Visual audio playback:', entry.cue.name, error);
        entry.warned = true;
      }
    }).finally(() => {
      entry.playPending = false;
      // Pause+Resume may happen before an earlier play() Promise settles.
      // Retry only when explicitly requested; do not retry a rejected
      // autoplay attempt in a tight loop.
      if (entry.retryPlay) {
        entry.retryPlay = false;
        requestPlay(entry);
      }
    });
  }
  function ensureAudio(cue) {
    if (!cue || cue.mediaKind !== 'video' || cue.type !== 'visual') return null;
    const existing = audioRecords.get(cue.id);
    if (existing?.aid === cue.mediaAid && !existing.retiring) return existing;
    if (existing) removeAudio(cue.id);
    const source = visualSource(cue);
    if (!source) {
      const aid = cue.mediaAid;
      if (aid && !loads.has(aid) && !failedLoads.has(aid)) {
        const task = Promise.resolve(typeof readVisualPayload==='function'?readVisualPayload(aid,cue.mediaMime):idbGet(aid))
          .then(bytes => {
            if (bytes) {visualBlobs[aid] = bytes;failedLoads.delete(aid);}
            else failedLoads.add(aid);
            if (bytes && VisualEngine.has(cue)) ensureAudio(cue);
          })
          .catch(error => {failedLoads.add(aid);console.warn('QLink Visual source:', error);})
          .finally(() => loads.delete(aid));
        loads.set(aid, task);
      }
      return null;
    }
    const media = document.createElement('audio');
    media.preload = 'auto';
    media.src = source;
    media.loop = false; // Trimmed loops are handled below.
    media.muted = !!cue.visualMute;
    media.volume = clamp(Number(cue.visualVolume ?? 1),0,1);
    media.setAttribute('aria-hidden','true');
    root.append(media);
    const entry = {
      cue, media, aid:cue.mediaAid, wantPlay:true, userPaused:false,
      playPending:false, retryPlay:false, warned:false, pausedClock:null,
      lastCueT0:cue.t0, lastDisplaySyncAt:0
    };
    audioRecords.set(cue.id, entry);
    previousRoute(cue,media); // existing Web Audio gain, EQ, pan and master
    media.addEventListener('loadedmetadata',() => {
      if (audioRecords.get(cue.id) !== entry) return;
      const st = visualStart(cue), end = visualEnd(cue);
      const t = st + Math.max(0,safeClock()-(Number.isFinite(cue.t0)?cue.t0:safeClock()));
      try { media.currentTime = clamp(t,st,Math.min(end,Math.max(0,media.duration-.02))); }
      catch (_) {}
      requestPlay(entry);
    });
    media.addEventListener('error',() => {
      if (!entry.warned) {
        console.warn('QLink Visual audio cannot decode:',cue.name);
        entry.warned = true;
      }
    });
    requestPlay(entry);
    return entry;
  }
  // Audio is the primary clock. A projector video can stall when covered or
  // minimized in Windows: NEVER seek the audio back to its stale currentTime.
  function reconcile() {
    for (const [id,entry] of audioRecords) {
      if (clearingAllVisuals || entry.retiring) continue;
      const cue = entry.cue;
      const active = VisualEngine.has(cue), outgoing = stillOutgoing(cue);
      if (!active && !outgoing) { removeAudio(id); continue; }
      const m = entry.media, now = safeClock();
      // Advance the cue's transport origin during local Pause so automatic
      // follow/stop never runs ahead of a paused video without an output.
      if (entry.userPaused && entry.pausedClock !== null) {
        cue.t0 += Math.max(0,now-entry.pausedClock);
        entry.pausedClock = now;
        entry.lastCueT0 = cue.t0;
      }
      m.muted = !!cue.visualMute;
      const st = visualStart(cue), end = visualEnd(cue);
      const span = Math.max(.05, end - st);
      const validTime = Number.isFinite(cue.t0) ? cue.t0 : now;
      // A transport seek changes cue.t0. This is the only cue-clock change
      // allowed to resynchronize the independent audio player.
      if (!entry.userPaused && entry.lastCueT0 !== undefined &&
          Math.abs(validTime - entry.lastCueT0) > .12 && m.readyState >= 1) {
        const requested = st + Math.max(0, now - validTime);
        const target = cue.visualLoop ? st + ((requested - st) % span + span) % span
          : clamp(requested,st,Math.max(st,end-.02));
        if (Math.abs(m.currentTime - target) > .12) {
          try { m.currentTime = target; } catch (_) {}
        }
      }
      entry.lastCueT0 = validTime;
      const position = m.readyState >= 1 ? m.currentTime :
        st + Math.max(0,now-validTime);
      // The audio source implements trimmed looping even with no projector.
      if (cue.visualLoop && m.readyState >= 1 && position >= end-.018) {
        try { m.currentTime = st; } catch (_) {}
      } else if (active && !cue.visualLoop && m.readyState >= 1 &&
                 position >= end-.018) {
        VisualEngine.stop(cue,true);
        continue;
      }
      const liveTime = cue.visualLoop ? st + ((position-st)%span+span)%span
        : clamp(position,st,Math.max(st,end));
      cue.previewTime = liveTime;
      let volume = clamp(Number(cue.visualVolume ?? 1),0,1);
      if (cue.visualVolumeAuto) volume *= visualKeyAt(cue.visualVolumeKeys,liveTime,1);
      else {
        const fadeIn = Math.max(0,Number(cue.visualAudioFadeIn ?? cue.visualFadeIn)||0);
        const fadeOut = Math.max(0,Number(cue.visualAudioFadeOut ?? cue.visualFadeOut)||0);
        if (fadeIn > 0) volume *= linqFadeValue((liveTime-st)/fadeIn,cue.fadeInCurve||'linear','in');
        if (!cue.visualLoop && fadeOut > 0)
          volume *= linqFadeValue((end-liveTime)/fadeOut,cue.fadeOutCurve||'linear','in');
      }
      if (outgoing && !active) {
        const out = (VisualEngine.outgoing||[]).find(x=>x.cue?.id===cue.id);
        const faded = out?.el?.isConnected ? Number.parseFloat(getComputedStyle(out.el).opacity) : NaN;
        if (Number.isFinite(faded)) volume *= clamp(faded,0,1);
      }
      m.volume = clamp(volume,0,1);
      if (entry.userPaused || scGloballyPaused || !entry.wantPlay) {
        if (!m.paused) m.pause();
      } else requestPlay(entry);
      const display = currentVideo(cue);
      if (!display) continue;
      display.muted = true;
      const route = visualAudioRoutes.get(m);
      if (route) visualAudioRoutes.set(display,route);
      // Only catch the projector up when its window is visible and focused;
      // background video frames and time can be throttled or frozen.
      const doc = display.ownerDocument, w = doc?.defaultView;
      const focused = doc?.visibilityState !== 'hidden' && w?.document?.hasFocus?.();
      if (focused && display.readyState >= 1 && m.readyState >= 1 &&
          !entry.userPaused && !scGloballyPaused &&
          Math.abs(display.currentTime - liveTime) > .7 &&
          now-entry.lastDisplaySyncAt > .65) {
        try { display.currentTime = liveTime; entry.lastDisplaySyncAt = now; } catch (_) {}
      }
    }
  }

  // Match the native Audio Stop All half-second fade, but do not kill the
  // separate Visual audio player until its Web Audio gain reaches silence.
  function fadeStopAllAudio(id,duration=.5) {
    const entry=audioRecords.get(id);
    if(!entry||entry.retiring)return;
    entry.retiring=true;
    const route=visualAudioRoutes.get(entry.media),context=ac();
    let param=route?.gain?.gain;
    // Keep Stop All independent of the envelope/automation gain that is still updated every tick.
    if(route?.destination&&route.pan&&typeof context.createGain==='function'){
      try{
        const fade=context.createGain();
        route.pan.disconnect(route.destination);route.pan.connect(fade);fade.connect(route.destination);
        entry.stopAllGain=fade;param=fade.gain;
      }catch(error){console.warn('QLink independent Stop All gain:',error);}
    }
    const now=safeClock();
    if(param && typeof param.setValueAtTime==='function' &&
       typeof param.linearRampToValueAtTime==='function'){
      try{
        const level=Math.max(0,Number(param.value)||0);
        param.cancelScheduledValues(now);
        param.setValueAtTime(level,now);
        param.linearRampToValueAtTime(0,now+duration);
      }catch(error){console.warn('QLink Visual Stop All fade:',error);}
    }else{
      // Fallback when no Web Audio routing was established.
      const level=entry.media.volume, started=performance.now();
      const fadeTick=()=>{
        if(audioRecords.get(id)!==entry)return;
        entry.media.volume=clamp(level*(1-(performance.now()-started)/(duration*1000)),0,1);
        if(performance.now()-started<duration*1000)
          entry.fallbackTimer=setTimeout(fadeTick,25);
      };
      entry.fallbackTimer=setTimeout(fadeTick,25);
    }
    entry.fadeTimer=setTimeout(()=>{
      if(audioRecords.get(id)===entry)removeAudio(id);
    },Math.ceil(duration*1000)+40);
  }

  // Explicit Stop All: fade the currently active visual records and their sound,
  // then remove only those records. A new GO during the fade is not stopped.
  const stoppingVisuals=new Map();
  let visualStopTimer=null;
  function applyVisualStops(){
    const now=performance.now();
    for(const [rec,fade] of stoppingVisuals){
      const active=VisualEngine.recordFor(rec.cue)===rec;
      const outgoing=(VisualEngine.outgoing||[]).includes(rec);
      if(!active&&!outgoing){stoppingVisuals.delete(rec);continue;}
      const remaining=clamp((fade.end-now)/fade.duration,0,1);
      const el=rec.el;
      if(el?.isConnected){
        el.style.setProperty?.('transition','none','important');
        el.style.setProperty?.('opacity',String(fade.alpha*remaining),'important');
      }
      if(remaining>0)continue;
      stoppingVisuals.delete(rec);
      if(active)previousStop(rec.cue,true);
      if(outgoing){
        if(el){el.__linqKeepTransition=false;el.querySelector('video')?.pause();el.remove();}
        VisualEngine.outgoing=VisualEngine.outgoing.filter(x=>x!==rec);
      }
    }
  }
  function stopAll(duration=2){
    const ms=Math.max(1,duration*1000),now=performance.now();
    for(const cue of allVisual()){cue.nextAt=0;cue._qlink098StartToken=(cue._qlink098StartToken||0)+1;}
    for(const id of audioRecords.keys())fadeStopAllAudio(id,duration);
    for(const rec of [...VisualEngine.layers.values(),...(VisualEngine.outgoing||[])]){
      if(stoppingVisuals.has(rec))continue;
      const el=rec.el,alpha=el?.isConnected?Number(getComputedStyle(el).opacity):Number(rec.cue.alpha??1);
      if(el&&rec.outgoing)el.__linqKeepTransition=true;
      stoppingVisuals.set(rec,{alpha:Number.isFinite(alpha)?alpha:1,duration:ms,end:now+ms});
    }
    applyVisualStops();
    if(visualStopTimer===null&&stoppingVisuals.size){
      const step=()=>{visualStopTimer=null;applyVisualStops();if(stoppingVisuals.size)visualStopTimer=setTimeout(step,25);};
      visualStopTimer=setTimeout(step,25);
    }
  }
  VisualEngine.start=function(cue,...args){
    const result=previousStart(cue,...args);
    if(cue?.type==='visual'&&cue.mediaKind==='video'&&this.has(cue)){
      ensureAudio(cue);
      ensureVisualWave(cue);
    }
    reconcile();
    return result;
  };
  VisualEngine.stop=function(cue,...args){
    const stopAll=!cue;
    if(stopAll)clearingAllVisuals=true;
    let result;
    try{result=previousStop(cue,...args);}
    finally{if(stopAll)clearingAllVisuals=false;}
    if(stopAll){
      for(const id of [...audioRecords.keys()])fadeStopAllAudio(id,.5);
    }else if(!clearingAllVisuals)reconcile();
    return result;
  };
  VisualEngine.project=function(...args){
    const result=previousProject(...args);
    reconcile();
    return result;
  };
  VisualEngine.refresh=function(cue,...args){
    const result=previousRefresh(cue,...args);
    const display=currentVideo(cue);
    if(display)display.muted=true;
    reconcile();
    return result;
  };
  VisualEngine.tick=function(...args){
    const result=previousTick(...args);
    applyVisualStops();reconcile();
    return result;
  };

  // Local pause without a projector must pause both the audio and cue clock;
  // otherwise media is silent but the visual playhead continues advancing.
  pauseTrack=function(...args) {
    let cue = cues[sel]?._qlinkReadyToPlay ? cues[sel] : (findTransportCue()||cues[sel]);
    if (cue?.type === 'subq') cue = (cue.items||[]).find(x=>x.id===cue.currentChildId)||
      cue.items?.[cue.childEdit||0]||null;
    const entry = cue && audioRecords.get(cue.id);
    if (!entry) return previousPauseTrack(...args);
    const now = safeClock(), unpausing = entry.userPaused;
    const display = currentVideo(cue);
    if (unpausing) {
      if (entry.pausedClock !== null) cue.t0 += Math.max(0,now-entry.pausedClock);
      entry.lastCueT0 = cue.t0;
      entry.userPaused = false;
      entry.pausedClock = null;
      requestPlay(entry);
      if (display && display.paused) {
        if (entry.media.readyState >= 1) {
          try { display.currentTime = entry.media.currentTime; } catch (_) {}
        }
        display.play().catch(()=>{});
      }
    } else {
      entry.userPaused = true;
      entry.pausedClock = now;
      entry.media.pause();
      if (display) display.pause();
    }
    updateMonitor();
  };

  // Extract stereo envelope through the Electron main process with FFmpeg.
  // Original decodeStageAudio(videoBytes) is invalid for MP4/MOV/WebM.
  // Cache actual decoded stereo peaks by source ID. The original renderer's
  // WebAudio decoder cannot decode the audio inside an MP4/MOV/WebM container.
  // Never reuse _waveAid as a success flag: the legacy function sets it
  // *before* decoding and can leave an error permanently cached.
  function attachWaveform(cue,aid,result) {
    if (cue.mediaAid !== aid) return;
    cue._waveAid = aid;
    cue._qlinkWaveReadyAid = aid;
    cue._waveError = false; cue._waveErrorMessage = '';
    cue._waveNoAudio = !result.hasAudio;
    if (!result.hasAudio) {
      cue._waveBuffer = null;cue._wavePaintProxy = null;cue._wavePeaks = null;
    } else {
      const pk = result.pk;
      cue._waveBuffer = result.buffer;
      cue._wavePaintProxy = {
        buf:result.buffer, dur:result.buffer.duration,
        st:visualStart(cue),en:visualEnd(cue),gainDb:cue.gainDb||0,pk
      };
      // The earlier renderer also paints from _wavePeaks. Supply the same
      // precomputed peaks to both render paths, avoiding getChannelData().
      cue._wavePeaks = {
        buf:result.buffer,dur:result.buffer.duration,
        st:visualStart(cue),en:visualEnd(cue),gainDb:cue.gainDb||0,pk
      };
    }
    if (visualEditorCue()?.id === cue.id && !locked) renderVisualTimeline();
    if (locked) drawShowWave();
  }
  function assertJob(job){
    if(job.cancelled||generation(job.aid)!==job.gen)throw Error('Waveform analysis cancelled');
  }
  function resultFromData(data){
    if(!data?.hasAudio||!data.bins?.length)return {hasAudio:false,pk:null,buffer:null};
    const size=data.bins.length;
    const pk={n:size,leftMin:new Float32Array(size),leftMax:new Float32Array(size),
      rightMin:new Float32Array(size),rightMax:new Float32Array(size),channels:2,qlinkVisual:true};
    for(let i=0;i<size;i++){const bin=data.bins[i];pk.leftMin[i]=bin[0];pk.leftMax[i]=bin[1];pk.rightMin[i]=bin[2];pk.rightMax[i]=bin[3];}
    const duration=Math.max(.01,Number(data.duration)||0);
    return {hasAudio:true,pk,buffer:{duration,numberOfChannels:2,length:size}};
  }
  async function decodeWaveform(aid,hint,job){
    const t0=performance.now(),bridge=window.qlinkDesktop;
    const cached=await idbGet(waveKey(aid));assertJob(job);
    if(cached?.format===2&&cached.data&&Array.isArray(cached.data.bins)){
      metrics.cacheHits++;return resultFromData(cached.data);
    }
    if(locked||!waveformEnabled)throw Error('Waveform analysis deferred');
    metrics.analyses++;
    let data=null;
    if(bridge?.directVideoWaveform){
      data=await bridge.directVideoWaveform(aid,hint);assertJob(job);
    }
    if(!data){
      // Blob slicing reads at most one chunk, never the entire compressed video.
      let bytes=visualBlobs[aid]||await (typeof readVisualPayload==='function'?readVisualPayload(aid):idbGet(aid));
      assertJob(job);
      const isBlob=bytes instanceof Blob;
      if(!isBlob&&ArrayBuffer.isView(bytes))bytes=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
      const total=isBlob?bytes.size:bytes?.byteLength;
      if(!total)throw Error('Video source bytes are not available');
      if(!bridge?.beginVideoWaveform||!bridge?.appendVideoWaveform||!bridge?.finishVideoWaveform)throw Error('Waveform streaming bridge unavailable');
      const session=await bridge.beginVideoWaveform(total,aid),token=session?.token;
      job.token=token;
      const chunkSize=Math.max(1,Math.min(4*1024*1024,Number(session?.chunkSize)||4*1024*1024));
      if(!token)throw Error('Waveform decoder did not create an upload session');
      try{
        assertJob(job);
        for(let offset=0;offset<total;offset+=chunkSize){
          if(locked||!waveformEnabled){job.cancelled=true;throw Error('Waveform analysis deferred');}
          assertJob(job);
          const length=Math.min(chunkSize,total-offset);
          const chunk=isBlob?new Uint8Array(await bytes.slice(offset,offset+length).arrayBuffer()):new Uint8Array(bytes,offset,length);
          assertJob(job);await bridge.appendVideoWaveform(token,offset,chunk);
          metrics.uploadedBytes+=length;
          waveformProgress.set(aid,Math.min(99,Math.round((offset+length)/total*100)));
        }
        // Release source reference before native decode.
        bytes=null;
        data=await bridge.finishVideoWaveform(token,hint);
      }catch(error){await bridge.cancelVideoWaveform?.(token).catch(()=>{});throw error;}
      finally{job.token=null;waveformProgress.delete(aid);}
    }
    assertJob(job);
    if(!data||!Array.isArray(data.bins))throw Error('Invalid waveform decoder result');
    if(typeof idbSet==='function')await idbSet(waveKey(aid),{format:2,data});
    assertJob(job);metrics.lastAnalysisMs=performance.now()-t0;
    return resultFromData(data);
  }
  function cacheResult(aid,result){
    waveformCache.delete(aid);waveformCache.set(aid,result);
    while(waveformCache.size>24){
      const oldest=waveformCache.keys().next().value;waveformCache.delete(oldest);
      for(const c of allVisual())if(c.mediaAid===oldest&&c!==visualEditorCue()&&!VisualEngine.has(c)){
        c._qlinkWaveReadyAid=null;c._waveBuffer=null;c._wavePaintProxy=null;c._wavePeaks=null;
      }
    }
  }
  ensureVisualWave = function(cue) {
    if(cue?.type!=='visual'||cue.mediaKind!=='video'||!cue.mediaAid)return;
    const aid=cue.mediaAid;
    if(waveformCache.has(aid)){
      const result=waveformCache.get(aid);
      if(cue._qlinkWaveReadyAid!==aid||cue._waveError||(result.hasAudio&&!cue._wavePaintProxy?.pk))attachWaveform(cue,aid,result);
      return;
    }
    if(cue._qlinkWaveReadyAid===aid&&(cue._waveNoAudio||cue._wavePaintProxy?.pk))return;
    if(pendingWaveforms.has(aid))return;
    if(!waveformEnabled)return;
    if(locked&&cue._qlinkWaveCheckedShowAid===aid)return;
    if(locked)cue._qlinkWaveCheckedShowAid=aid;else cue._qlinkWaveCheckedShowAid=null;
    if(waveformFailures.has(aid)){cue._waveError=true;cue._waveErrorMessage=waveformFailures.get(aid).message;return;}
    if(pendingWaveforms.size){if(!locked)queuedWaveforms.set(aid,cue);return;}
    queuedWaveforms.delete(aid);
    cue._waveAid=aid;cue._waveError=false;cue._waveErrorMessage='';cue._waveNoAudio=false;
    cue._waveBuffer=null;cue._wavePaintProxy=null;cue._wavePeaks=null;
    const job={aid,gen:generation(aid),cancelled:false,token:null};
    pendingWaveforms.set(aid,job);
    job.promise=decodeWaveform(aid,cue.visualDuration,job)
      .then(result=>{
        assertJob(job);cacheResult(aid,result);
        for(const candidate of allVisual())if(candidate.mediaAid===aid)attachWaveform(candidate,aid,result);
      })
      .catch(error=>{
        const message=String(error?.message||error);
        if(job.cancelled||generation(aid)!==job.gen||locked||!waveformEnabled||/analysis deferred|analysis cancelled/i.test(message))return;
        waveformFailures.set(aid,{at:Date.now(),message});cue._waveError=true;cue._waveErrorMessage=message;
        console.warn('QLink waveform decoding failed for',cue.name,aid,message);
        if(visualEditorCue()?.id===cue.id)renderVisualTimeline();
      })
      .finally(()=>{
        if(pendingWaveforms.get(aid)===job)pendingWaveforms.delete(aid);
        const current=visualEditorCue();
        if(!locked&&waveformEnabled){
          if(current&&(current.mediaAid!==aid||job.cancelled||generation(aid)!==job.gen))ensureVisualWave(current);
          while(!pendingWaveforms.size&&queuedWaveforms.size){
            const [nextAid,next]=queuedWaveforms.entries().next().value;queuedWaveforms.delete(nextAid);
            if(allVisual().some(c=>c.id===next.id&&c.mediaAid===nextAid))ensureVisualWave(next);
          }
        }
      });
  };
  // One painter only. The existing timeline owns envelopes/markers/playhead;
  // cache the static stereo pixels separately and composite only when needed.
  if(typeof paintStereoPeaks==='function'){
    const originalPainter=paintStereoPeaks;
    paintStereoPeaks=function(g,c,W,H,start,end){
      const pk=c?.pk,canvas=g?.canvas;
      if(pk?.qlinkVisual&&!waveformEnabled)return;
      if(!pk?.qlinkVisual||!canvas||!g.drawImage||W<1||H<1)return originalPainter(g,c,W,H,start,end);
      const ratio=Math.max(1,window.devicePixelRatio||1),width=Math.max(1,Math.round(W*ratio)),height=Math.max(1,Math.round(H*ratio));
      const key=[W,H,ratio,start,end,c.dur,c.st,c.en,c.gainDb].join('|'),slot=canvas.id||'visual';
      let entry=paintCache.get(slot);
      if(!entry||entry.pk!==pk||entry.key!==key){
        const layer=document.createElement('canvas');layer.width=width;layer.height=height;
        const ctx2=layer.getContext('2d');ctx2.setTransform(ratio,0,0,ratio,0,0);
        originalPainter(ctx2,c,W,H,start,end);
        entry={pk,key,layer};paintCache.set(slot,entry);metrics.paintBuilds++;
      }else metrics.paintHits++;
      g.save();g.drawImage(entry.layer,0,0,W,H);g.restore();
    };
  }
  document.getElementById('lockb')?.addEventListener('click',()=>{
    if(locked)for(const job of pendingWaveforms.values())cancelJob(job);
    else if(visualEditorCue())renderVisualTimeline();
  });
  function showWaveformDiagnostic(cue) {
    const pane=document.getElementById('visual-timeline');
    if(!pane||pane.hidden||!cue||cue.mediaKind!=='video')return;
    let status=document.getElementById('qlink-wave-diagnostic');
    if(!cue._waveErrorMessage){status?.remove();return;}
    if(!status){
      status=document.createElement('div');status.id='qlink-wave-diagnostic';
      status.style.cssText='display:flex;align-items:center;gap:8px;padding:2px 6px';
      const retry=document.createElement('button');retry.type='button';
      retry.setAttribute('data-qlink-wave-retry','1');retry.textContent='Riprova waveform';status.append(retry);pane.append(status);
    }
    const retry=status.querySelector('[data-qlink-wave-retry]');
    if(retry){retry.title=cue._waveErrorMessage;retry.onclick=()=>window.QLinkVisualMediaFix?.retryWaveform(cue);}
  }
  if(typeof importVisual==='function'){
    const originalImportVisual=importVisual;
    importVisual=async function(...args){const cue=await originalImportVisual(...args);if(cue?.mediaKind==='video')setTimeout(()=>ensureVisualWave(cue),0);return cue;};
  }
  const previousRenderTimeline=renderVisualTimeline;
  renderVisualTimeline=function(...args){
    // The original timeline used the projector video as its playhead source.
    // Substitute the primary audio clock only while rendering this canvas.
    const selected=visualEditorCue(),player=selected&&audioRecords.get(selected.id)?.media;
    const previousMediaFor=VisualEngine.mediaFor;
    let result;
    if(player && typeof previousMediaFor==='function'){
      VisualEngine.mediaFor=function(c) {
        if(c?.id===selected.id && player.readyState>=1)
          return {readyState:player.readyState,currentTime:player.currentTime};
        return previousMediaFor.call(this,c);
      };
    }
    try {result=previousRenderTimeline(...args);}
    finally {
      if(player && typeof previousMediaFor==='function')VisualEngine.mediaFor=previousMediaFor;
    }
    const cue=visualEditorCue();
    if(cue?.type==='visual'&&cue.mediaKind==='video'&&!locked) {
      showWaveformDiagnostic(cue);
    }
    if((cue?._waveNoAudio || cue?._waveError)&&cue.mediaKind==='video'&&!locked){
      const cv=document.getElementById('visual-timeline-canvas');
      if(cv&&!cv.hidden) {
        const g=cv.getContext('2d'),ratio=window.devicePixelRatio||1;
        g.save();g.setTransform(ratio,0,0,ratio,0,0);
        g.fillStyle='#07131d';g.fillRect(9,13,275,20);
        g.fillStyle='#99a8b8';g.font='11px Segoe UI';
        const status = cue._waveNoAudio ? 'NO AUDIO TRACK · video only' :
          'Waveform decode error: '+(cue._waveErrorMessage||'Unknown problem').slice(0,90);
        g.fillText(status,12,25);
        g.restore();
      }
    }
    return result;
  };
  // Existing projects can select a Visual before the Electron desktop patch
  // loads. Restart the waveform path without requiring the user to reselect.
  Promise.resolve().then(()=>{
    if(!locked && visualEditorCue()?.mediaKind==='video')renderVisualTimeline();
  });
  window.QLinkVisualMediaFix={
    version:VERSION,
    invalidateWaveform,setWaveformEnabled,stopAll,
    applyAudioOutput:cue=>{const entry=audioRecords.get(cue?.id),route=entry&&visualAudioRoutes.get(entry.media);if(route&&!entry.retiring&&typeof updateVisualAudioDestination==='function')updateVisualAudioDestination(cue,route,ac());},
    position:cue=>audioRecords.get(cue?.id)?.media?.currentTime,
    retryWaveform:(cue)=>{if(!cue?.mediaAid)return;const aid=cue.mediaAid;invalidateWaveform(aid);
      Promise.resolve(typeof idbDel==='function'?idbDel(waveKey(aid)):null).then(()=>ensureVisualWave(cue));},
    status:()=>({audioPlayers:audioRecords.size,loading:loads.size,
      waveformProgress:[...waveformProgress.entries()],
      waveformCache:waveformCache.size,waveformPending:pendingWaveforms.size,waveformEnabled,metrics:{...metrics},
      waveformErrors:[...waveformFailures].map(([aid,err])=>({aid,message:err.message})),
      cues:[...audioRecords.values()].map(x=>({id:x.cue.id,playing:!x.media.paused,
        muted:x.media.muted,time:x.media.currentTime}))})
  };
})();