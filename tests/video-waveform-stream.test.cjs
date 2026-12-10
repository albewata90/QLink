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

test('Actual >220 MiB MP4: direct path and bounded streaming both decode the same soundtrack', {timeout:90000}, async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'qlink-large-test-'));
 const filename=path.join(dir,'large.mp4');const sessions=createVideoWaveformSessions({tmpdir:dir});
 try{
  const args=['-nostdin','-hide_banner','-loglevel','error','-y','-f','lavfi','-i','color=c=black:s=128x72:r=24:d=2',
   '-f','lavfi','-i','sine=frequency=620:sample_rate=44100:duration=2','-c:v','mpeg4','-pix_fmt','yuv420p','-c:a','aac','-shortest','-movflags','+faststart',filename];
  const generated=spawnSync(ffmpeg,args,{windowsHide:true,timeout:20000,encoding:'utf8'});
  assert.equal(generated.status,0,generated.stderr||generated.error?.message);
  // A valid trailing MP4 free box creates a large container without expensive video encoding.
  const h=await fs.open(filename,'r+');
  try{const before=(await h.stat()).size,box=225*1024*1024,head=Buffer.alloc(8);head.writeUInt32BE(box,0);head.write('free',4);await h.write(head,0,8,before);await h.truncate(before+box);}finally{await h.close()}
  const st=await fs.stat(filename);assert.ok(st.size>220*1024*1024);
  assert.equal(await sessions.register(42,'large',filename,st.size,st.mtimeMs),true);
  const started=Date.now(),direct=await sessions.direct(42,'large',2);
  assert.ok(direct.hasAudio&&direct.bins.length>10);
  const directMs=Date.now()-started;
  const input=await fs.open(filename,'r'),s=await sessions.begin(42,st.size,'fallback'),buffer=Buffer.alloc(MAX_CHUNK_BYTES);
  const baseline=process.memoryUsage().rss;let peak=baseline,offset=0;
  try{
   while(offset<st.size){const {bytesRead}=await input.read(buffer,0,Math.min(buffer.length,st.size-offset),offset);assert.ok(bytesRead>0);
    offset=await sessions.append(42,s.token,offset,buffer.subarray(0,bytesRead));peak=Math.max(peak,process.memoryUsage().rss);}
  }finally{await input.close()}
  const streamed=await sessions.finish(42,s.token,2);
  assert.deepEqual(streamed,direct);
  assert.ok(peak-baseline<128*1024*1024,'streaming must not allocate a full 225 MiB video in the JS process');
  assert.equal(sessions.count(),0);
  await fs.utimes(filename,new Date(),new Date(st.mtimeMs+10000));
  assert.equal(await sessions.direct(42,'large',2),null,'changed original must use stored-media fallback');
  console.log('Large Visual native benchmark',JSON.stringify({bytes:st.size,directMs,streamMs:Date.now()-started-directMs,rssGrowthMB:(peak-baseline)/1048576}));
 }finally{await sessions.disposeAll();await fs.rm(dir,{recursive:true,force:true});}
});
test('Dispose cancels active decoding and closes temporary files idempotently',async()=>{
 const sessions=createVideoWaveformSessions({decode:(_f,_h,{signal})=>new Promise((resolve,reject)=>{
  if(signal.aborted)return reject(Error('cancelled'));signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});
 })});
 const s=await sessions.begin(77,4,'active');await sessions.append(77,s.token,0,new Uint8Array(4));
 const finishing=sessions.finish(77,s.token);
 const rejected=assert.rejects(finishing,/cancelled/);
 await Promise.all([sessions.disposeOwner(77),sessions.disposeAll(),rejected]);
 assert.equal(sessions.count(),0);
});
