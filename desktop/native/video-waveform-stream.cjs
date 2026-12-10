'use strict';
// Accept media in small IPC chunks, instead of cloning an entire video into
// one Electron IPC call (the former 220 MiB hard limit broke show waveforms).
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const { decodeVideoWaveformFile }=require('./video-waveform.cjs');
const MAX_SOURCE_BYTES=2 * 1024 * 1024 * 1024;
const MAX_CHUNK_BYTES=4 * 1024 * 1024;

function createVideoWaveformSessions(options={}) {
  const sessions=new Map();
  const decode=options.decode||decodeVideoWaveformFile;
  const root=options.tmpdir||os.tmpdir();
  const owns=(owner,token)=>{
    const rec=sessions.get(token);
    if(!rec||rec.owner!==owner)throw Error('Waveform session expired or owner mismatch');
    return rec;
  };
  async function cleanup(token) {
    const rec=sessions.get(token);
    if(!rec)return;
    sessions.delete(token);
    if(rec.handle){try{await rec.handle.close();}catch(_){}rec.handle=null;}
    await fs.rm(rec.dir,{recursive:true,force:true}).catch(()=>{});
  }
  return {
    async begin(owner,totalBytes){
      if(!Number.isSafeInteger(totalBytes)||totalBytes<=0||totalBytes>MAX_SOURCE_BYTES)
        throw Error('Video source exceeds 2 GiB waveform analysis limit or is empty');
      if([...sessions.values()].filter(r=>r.owner===owner).length>=2)
        throw Error('Too many concurrent waveform analyses');
      const dir=await fs.mkdtemp(path.join(root,'qlink-wave-stream-'));
      try{
        const filename=path.join(dir,'source.media');
        const handle=await fs.open(filename,'wx');
        const token=crypto.randomUUID();
        sessions.set(token,{owner,dir,filename,handle,total:totalBytes,received:0,busy:false});
        return {token,chunkSize:MAX_CHUNK_BYTES};
      }catch(error){await fs.rm(dir,{recursive:true,force:true}).catch(()=>{});throw error;}
    },
    async append(owner,token,offset,chunk) {
      const rec=owns(owner,token);
      if(rec.busy)throw Error('Waveform upload already busy');
      if(!(chunk instanceof Uint8Array)||!Number.isSafeInteger(offset)||
         chunk.byteLength<1||chunk.byteLength>MAX_CHUNK_BYTES||
         offset!==rec.received||offset+chunk.byteLength>rec.total)
        throw Error('Invalid video waveform chunk or offset');
      rec.busy=true;
      try{
        const data=Buffer.from(chunk.buffer,chunk.byteOffset,chunk.byteLength);
        let written=0;
        while(written<data.length){
          const out=await rec.handle.write(data,written,data.length-written,offset+written);
          if(!out.bytesWritten)throw Error('Could not write video waveform chunk');
          written+=out.bytesWritten;
        }
        rec.received+=written;
        return rec.received;
      }finally{rec.busy=false;}
    },
    async finish(owner,token,hint=0) {
      const rec=owns(owner,token);
      if(rec.busy||rec.received!==rec.total)
        throw Error('Waveform upload incomplete');
      rec.busy=true;
      try{
        await rec.handle.close();rec.handle=null;
        return await decode(rec.filename,hint);
      }finally{await cleanup(token);}
    },
    async cancel(owner,token){owns(owner,token);await cleanup(token);},
    async disposeOwner(owner){
      for(const [id,rec] of sessions)
        if(rec.owner===owner)await cleanup(id);
    },
    count:()=>sessions.size
  };
}

module.exports={ createVideoWaveformSessions, MAX_CHUNK_BYTES, MAX_SOURCE_BYTES };
