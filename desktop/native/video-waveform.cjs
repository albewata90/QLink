'use strict';

// Decode the audio stream of a video, not the entire MP4/MOV/WebM as AudioBuffer.
// FFmpeg stays in the Electron main process; the renderer never chooses paths.
// Only a reduced stereo peak envelope is sent back to the renderer.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Worker } = require('node:worker_threads');

const SAMPLE_RATE = 2000;
const MAX_BYTES = 220 * 1024 * 1024;
const MAX_BINS = 12000;

function makeReducer(durationHint = 0) {
  const hint = Number.isFinite(durationHint) && durationHint > 0 ? durationHint : 120;
  let framesPerBin = Math.max(24, Math.ceil(hint * SAMPLE_RATE / 5000));
  let bins = [], frames = 0, inBin = 0, remainder = Buffer.alloc(0);
  let current = [1, -1, 1, -1];
  const addFrame = (l, r) => {
    current[0] = Math.min(current[0], l);
    current[1] = Math.max(current[1], l);
    current[2] = Math.min(current[2], r);
    current[3] = Math.max(current[3], r);
    frames++; inBin++;
    if (inBin >= framesPerBin) flush();
  };
  function flush() {
    if (!inBin) return;
    bins.push(current);
    current = [1, -1, 1, -1];
    inBin = 0;
    if (bins.length > MAX_BINS) {
      const compact = [];
      for (let i = 0; i < bins.length; i += 2) {
        const a = bins[i], b = bins[i + 1] || a;
        compact.push([Math.min(a[0], b[0]), Math.max(a[1], b[1]),
                      Math.min(a[2], b[2]), Math.max(a[3], b[3])]);
      }
      bins = compact;
      framesPerBin *= 2;
    }
  }
  return {
    write(chunk) {
      if (remainder.length) chunk = Buffer.concat([remainder, chunk]);
      const bytes = chunk.length - chunk.length % 4;
      for (let i = 0; i < bytes; i += 4) {
        const l = chunk.readInt16LE(i) / 32768;
        const r = chunk.readInt16LE(i + 2) / 32768;
        addFrame(l, r);
      }
      remainder = chunk.subarray(bytes);
    },
    finish() {
      flush();
      return {
        duration: frames / SAMPLE_RATE,
        sampleRate: SAMPLE_RATE,
        bins,
        hasAudio: frames > 0
      };
    }
  };
}

function ffmpegExecutable() {
  const installedPath = require('ffmpeg-static');
  if (typeof installedPath !== 'string') throw new Error('Bundled FFmpeg was not installed.');
  return installedPath.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
}

async function decodeRaw(filename, durationHint, decoder, signal) {
  const args=[
    '-nostdin','-hide_banner','-loglevel','error',
    '-threads','1','-i',filename,'-map','0:a:0?','-vn','-sn','-dn',
    '-ac','2','-ar',String(SAMPLE_RATE),'-f','s16le','pipe:1'
  ];
  const reducer=makeReducer(durationHint);
  await new Promise((resolve,reject)=>{
    const child=spawn(decoder,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],signal});
    let stderr='',done=false,spawnError=null;
    const fail=err=>{spawnError=err;};
    child.stdout.on('data',bytes=>reducer.write(bytes));
    child.stderr.on('data',bytes=>{stderr=(stderr+bytes.toString('utf8')).slice(-3000);});
    child.once('error',fail);
    child.once('close',code=>{
      if(done)return;
      done=true;
      if(spawnError||signal?.aborted){reject(spawnError||new Error('Waveform analysis cancelled'));return;}
      if(code!==0 && !/does not contain any stream|matches no streams|Output file.*does not contain/i.test(stderr)){
        reject(new Error('Video waveform extraction failed: '+stderr.trim().slice(0,280)));
      }else resolve();
    });
  });
  return reducer.finish();
}

// Worker owns FFmpeg and reduction. Passing source, not PCM, keeps main responsive.
function decodeVideoWaveformFile(filename,durationHint=0,{signal}={}){
  if(signal?.aborted)return Promise.reject(new Error('Waveform analysis cancelled'));
  const workerSource=[
    "const {parentPort,workerData}=require('node:worker_threads');",
    "const {spawn}=require('node:child_process');",
    "const SAMPLE_RATE="+SAMPLE_RATE+",MAX_BINS="+MAX_BINS+";",
    makeReducer.toString(),decodeRaw.toString(),
    "const controller=new AbortController();",
    "parentPort.on('message',m=>{if(m==='cancel')controller.abort()});",
    "decodeRaw(workerData.filename,workerData.durationHint,workerData.decoder,controller.signal).then(result=>parentPort.postMessage({result}),error=>parentPort.postMessage({error:String(error?.message||error)})).finally(()=>parentPort.close());"
  ].join('\n');
  return new Promise((resolve,reject)=>{
    const worker=new Worker(workerSource,{eval:true,workerData:{filename,durationHint,decoder:ffmpegExecutable()}});
    let settled=false,result,error;
    const abort=()=>worker.postMessage('cancel');
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();
    worker.on('message',m=>{result=m.result;error=m.error});
    worker.once('error',e=>{error=e.message;});
    worker.once('exit',code=>{
      if(settled)return;settled=true;signal?.removeEventListener('abort',abort);
      if(signal?.aborted||error||code!==0||!result)reject(new Error(error||'Waveform worker cancelled or exited: '+code));
      else resolve(result);
    });
  });
}
async function decodeVideoWaveform(payload,durationHint=0) {
  if(!payload||!Number.isInteger(payload.byteLength)||
     payload.byteLength<1||payload.byteLength>MAX_BYTES)
    throw Error('Video source is empty or exceeds 220 MiB legacy IPC limit.');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'qlink-wave-'));
  const filename=path.join(dir,'source.media');
  try{
    await fs.writeFile(filename,Buffer.from(payload));
    return await decodeVideoWaveformFile(filename,durationHint);
  }finally{await fs.rm(dir,{recursive:true,force:true}).catch(()=>{});}
}

module.exports={makeReducer,decodeVideoWaveform,decodeVideoWaveformFile,MAX_BYTES,SAMPLE_RATE};
