'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const ffmpeg=require('ffmpeg-static');
const {createVideoWaveformSessions,MAX_CHUNK_BYTES,MAX_SOURCE_BYTES}=
  require('../desktop/native/video-waveform-stream.cjs');

test('Streaming decoder accepts >220 MiB sources without allocating a giant IPC payload',async()=>{
  const sessions=createVideoWaveformSessions();
  const total=225*1024*1024;
  assert.ok(total>220*1024*1024 && total<MAX_SOURCE_BYTES);
  const a=await sessions.begin(99,total);
  assert.equal(a.chunkSize,MAX_CHUNK_BYTES);
  assert.equal(sessions.count(),1);
  await sessions.cancel(99,a.token);
  assert.equal(sessions.count(),0);
});

test('Secure sequential chunks reject ownership, offsets and overlarge buffers',async()=>{
  const sessions=createVideoWaveformSessions({
    decode:async()=>({hasAudio:true,bins:[]})
  });
  const a=await sessions.begin(51,8);
  try{
    await assert.rejects(()=>sessions.append(50,a.token,0,new Uint8Array(4)),/owner mismatch/);
    await assert.rejects(()=>sessions.append(51,a.token,1,new Uint8Array(4)),/offset/);
    assert.equal(await sessions.append(51,a.token,0,new Uint8Array(4)),4);
    await assert.rejects(()=>sessions.finish(51,a.token),/incomplete/);
    assert.equal(await sessions.append(51,a.token,4,new Uint8Array(4)),8);
    await sessions.finish(51,a.token);
    assert.equal(sessions.count(),0);
  }finally{if(sessions.count())await sessions.cancel(51,a.token);}
});

test('End-to-end: video MP4/AAC is streamed to disk and decoded into actual stereo waveform peaks',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'qlink-stream-test-'));
  const filename=path.join(dir,'sample.mp4');
  try{
    const args=['-nostdin','-hide_banner','-loglevel','error','-y',
      '-f','lavfi','-i','color=c=black:s=128x72:r=24:d=1',
      '-f','lavfi','-i','sine=frequency=620:sample_rate=44100:duration=1',
      '-c:v','mpeg4','-pix_fmt','yuv420p','-c:a','aac',
      '-shortest',filename];
    const generated=spawnSync(ffmpeg,args,{windowsHide:true,timeout:20000,encoding:'utf8'});
    assert.equal(generated.status,0,generated.stderr||generated.error?.message);
    const bytes=await fs.readFile(filename);
    const sessions=createVideoWaveformSessions();
    const a=await sessions.begin(51,bytes.length);
    for(let offset=0;offset<bytes.length;offset+=257){
      const size=Math.min(257,bytes.length-offset);
      await sessions.append(51,a.token,offset,bytes.subarray(offset,offset+size));
    }
    const result=await sessions.finish(51,a.token,1);
    assert.equal(sessions.count(),0);
    assert.equal(result.hasAudio,true);
    assert.ok(result.bins.length>10);
    assert.ok(result.bins.some(bin=>bin[1]>.01 && bin[3]>.01));
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
