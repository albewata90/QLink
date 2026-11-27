/* QLink 0.9.9.5 — independent Visual audio and video waveform peaks.
   Audio is owned by the main renderer, NOT by the Video Output window. */
(function () {
  'use strict';
  const VERSION = '0.9.9.5';
  const audioRecords = new Map();
  const haveWave = cue => cue && cue._qlinkWaveDecodedAid === cue.mediaAid;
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
    if (existing?.aid === cue.mediaAid) return existing;
    if (existing) removeAudio(cue.id);
    const source = visualSource(cue);
    if (!source) {
      const aid = cue.mediaAid;
      if (aid && !loads.has(aid) && !failedLoads.has(aid)) {
        const task = Promise.resolve(idbGet(aid))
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
      playPending:false, retryPlay:false, warned:false, pausedClock:null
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
  function reconcile() {
    for (const [id,entry] of audioRecords) {
      const cue=entry.cue,active=VisualEngine.has(cue),outgoing=stillOutgoing(cue);
      if (!active && !outgoing) { removeAudio(id); continue; }
      const m=entry.media;
      m.muted=!!cue.visualMute;
      const visual=currentVideo(cue);
      // Keep the cue clock frozen while a Visual is locally paused without
      // the separate output (the legacy engine has no local video clock).
      if(entry.userPaused && !visual && entry.pausedClock!==null){
        const now=safeClock();cue.t0+=Math.max(0,now-entry.pausedClock);entry.pausedClock=now;
      }
      const st=visualStart(cue),end=visualEnd(cue),span=Math.max(.05,end-st);
      let expected=visual?.readyState>=1?visual.currentTime:
        st+Math.max(0,safeClock()-(Number.isFinite(cue.t0)?cue.t0:safeClock()));
      if(cue.visualLoop && end>st)expected=st+(expected-st)%span;
      expected=clamp(expected,st,Math.max(st,end-.01));
      if(cue.visualLoop && m.readyState>=1 && m.currentTime>=end-.02){
        try {m.currentTime=st;}catch(_){}
      } else if(m.readyState>=1 && Math.abs(m.currentTime-expected)>.45 &&
                !entry.userPaused && !scGloballyPaused) {
        try {m.currentTime=expected;}catch(_){}
      }
      let volume=clamp(Number(cue.visualVolume??1),0,1);
      if(cue.visualVolumeAuto)volume*=visualKeyAt(cue.visualVolumeKeys,expected,1);
      if(outgoing&&!active) {
        const out=(VisualEngine.outgoing||[]).find(x=>x.cue?.id===cue.id);
        const fade=out?.el?.isConnected ?
          Number.parseFloat(getComputedStyle(out.el).opacity) : NaN;
        if(Number.isFinite(fade))volume*=clamp(fade,0,1);
      }
      m.volume=clamp(volume,0,1);
      if(entry.userPaused||scGloballyPaused||!entry.wantPlay){
        if(!m.paused)m.pause();
      } else requestPlay(entry);
      // An output opened after playback inherits the silent Video-only route.
      if(visual) {
        visual.muted=true;
        const route=visualAudioRoutes.get(m);
        if(route)visualAudioRoutes.set(visual,route);
      }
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
    const result=previousStop(cue,...args);
    if(!cue) {
      for(const id of [...audioRecords.keys()])removeAudio(id);
    } else reconcile();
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
    reconcile();
    return result;
  };

  // Local pause without a projector must pause both the audio and cue clock;
  // otherwise media is silent but the visual playhead continues advancing.
  pauseTrack=function(...args){
    let cue = cues[sel]?._qlinkReadyToPlay ? cues[sel] : (findTransportCue()||cues[sel]);
    if(cue?.type==='subq')cue=(cue.items||[]).find(x=>x.id===cue.currentChildId)||
      cue.items?.[cue.childEdit||0]||null;
    const entry=cue&&audioRecords.get(cue.id);
    if(!entry)return previousPauseTrack(...args);
    const display=currentVideo(cue);
    const unpausing=entry.userPaused;
    if(!display) {
      if(unpausing && entry.pausedClock!==null)cue.t0+=Math.max(0,safeClock()-entry.pausedClock);
      entry.userPaused=!unpausing;
      entry.pausedClock=entry.userPaused?safeClock():null;
      if(entry.userPaused)entry.media.pause();else requestPlay(entry);
      updateMonitor();
      return;
    }
    const result=previousPauseTrack(...args);
    entry.userPaused=!unpausing;
    if(entry.userPaused)entry.media.pause();
    else requestPlay(entry);
    return result;
  };

  // Extract stereo envelope through the Electron main process with FFmpeg.
  // Original decodeStageAudio(videoBytes) is invalid for MP4/MOV/WebM.
  ensureVisualWave=function(cue) {
    if(cue?.mediaKind!=='video'||!cue.mediaAid||haveWave(cue))return;
    const aid=cue.mediaAid;
    cue._qlinkWaveDecodedAid=aid;cue._waveAid=aid;
    cue._waveBuffer=null;cue._wavePaintProxy=null;
    cue._waveError=false;cue._waveNoAudio=false;
    (async()=>{
      let bytes=visualBlobs[aid]||await idbGet(aid);
      if(!bytes)throw Error('Missing video data');
      if(bytes instanceof Blob)bytes=await bytes.arrayBuffer();
      if(!window.qlinkDesktop?.getVideoWaveform)
        throw Error('Video audio decoder bridge unavailable');
      const result=await window.qlinkDesktop.getVideoWaveform(bytes,cue.visualDuration);
      if(cue.mediaAid!==aid)return;
      if(!result?.hasAudio||!result.bins?.length){
        cue._waveNoAudio=true;
      } else {
        const data=result.bins;
        const size=data.length;
        const pk={n:size,leftMin:new Float32Array(size),leftMax:new Float32Array(size),
          rightMin:new Float32Array(size),rightMax:new Float32Array(size),channels:2};
        for(let i=0;i<size;i++){
          pk.leftMin[i]=data[i][0];pk.leftMax[i]=data[i][1];
          pk.rightMin[i]=data[i][2];pk.rightMax[i]=data[i][3];
        }
        cue._waveBuffer={duration:Math.max(.01,result.duration)};
        cue._wavePaintProxy={buf:cue._waveBuffer,dur:cue._waveBuffer.duration,
          st:visualStart(cue),en:visualEnd(cue),gainDb:cue.gainDb||0,pk};
      }
      if(visualEditorCue()?.id===cue.id)renderVisualTimeline();
      if(locked)drawShowWave();
    })().catch(error=>{
      if(cue.mediaAid!==aid)return;
      cue._waveError=true;
      console.warn('QLink video waveform:',cue.name,error);
      if(visualEditorCue()?.id===cue.id)renderVisualTimeline();
    });
  };
  const previousRenderTimeline=renderVisualTimeline;
  renderVisualTimeline=function(...args){
    const result=previousRenderTimeline(...args),cue=visualEditorCue();
    if(cue?._waveNoAudio&&cue.mediaKind==='video'&&!locked){
      const cv=document.getElementById('visual-timeline-canvas');
      if(cv&&!cv.hidden) {
        const g=cv.getContext('2d'),ratio=window.devicePixelRatio||1;
        g.save();g.setTransform(ratio,0,0,ratio,0,0);
        g.fillStyle='#07131d';g.fillRect(9,13,275,20);
        g.fillStyle='#99a8b8';g.font='11px Segoe UI';
        g.fillText('NO AUDIO TRACK · video only',12,25);
        g.restore();
      }
    }
    return result;
  };
  window.QLinkVisualMediaFix={
    version:VERSION,
    status:()=>({audioPlayers:audioRecords.size,loading:loads.size,
      cues:[...audioRecords.values()].map(x=>({id:x.cue.id,playing:!x.media.paused,
        muted:x.media.muted,time:x.media.currentTime}))})
  };
})();