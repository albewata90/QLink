'use strict';
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const { decodeVideoWaveformFile }=require('./video-waveform.cjs');
const MAX_SOURCE_BYTES=2 * 1024 * 1024 * 1024;
const MAX_CHUNK_BYTES=4 * 1024 * 1024;

function createVideoWaveformSessions(options={}){
 const sessions=new Map(),registered=new Map();
 const decode=options.decode||decodeVideoWaveformFile,root=options.tmpdir||os.tmpdir();
 const key=(owner,aid)=>owner+':'+aid;
 const validAid=aid=>typeof aid==='string'&&aid.length>0&&aid.length<=512;
 const owns=(owner,token)=>{
  const rec=sessions.get(token);if(!rec||rec.owner!==owner)throw Error('Waveform session expired or owner mismatch');return rec;
 };
 function checkLimit(owner){if([...sessions.values()].some(r=>r.owner===owner))throw Error('Too many concurrent waveform analyses');}
 async function cleanup(rec){
  if(rec.cleanup)return rec.cleanup;
  rec.cleanup=(async()=>{
   try{if(rec.handle)await rec.handle.close();}catch(_){}rec.handle=null;
   if(rec.dir)await fs.rm(rec.dir,{recursive:true,force:true,maxRetries:3,retryDelay:100}).catch(()=>{});
   sessions.delete(rec.token);
  })();return rec.cleanup;
 }
 async function cancel(rec){
  rec.cancelled=true;rec.controller.abort();
  if(rec.operation)await rec.operation.catch(()=>{});
  await cleanup(rec);
 }
 function record(owner,aid,details={}){
  const token=crypto.randomUUID(),rec={owner,aid,token,busy:false,cancelled:false,controller:new AbortController(),...details};
  sessions.set(token,rec);return rec;
 }
 async function sameFile(rec){
  try{const s=await fs.stat(rec.filename);return s.isFile()&&s.size===rec.size&&s.mtimeMs===rec.mtimeMs;}catch(_){return false;}
 }
 return {
  async register(owner,aid,filename,size,mtime){
   if(!validAid(aid))throw Error('Invalid visual media ID');
   const k=key(owner,aid);registered.delete(k);
   if(!filename)return false;
   if(typeof filename!=='string'||!path.isAbsolute(filename)||!Number.isSafeInteger(size)||size<=0||!Number.isFinite(mtime))return false;
   try{const s=await fs.stat(filename);if(!s.isFile()||s.size!==size||Math.abs(s.mtimeMs-mtime)>2)return false;
    registered.set(k,{owner,filename,size:s.size,mtimeMs:s.mtimeMs});return true;
   }catch(_){return false;}
  },
  async direct(owner,aid,hint=0){
   const source=registered.get(key(owner,aid));if(!source||!await sameFile(source))return null;
   checkLimit(owner);
   const rec=record(owner,aid,{busy:true});
   rec.operation=(async()=>{
    try{const result=await decode(source.filename,hint,{signal:rec.controller.signal});
      return await sameFile(source)?result:null;
    }catch(error){if(rec.cancelled)throw error;if(!await sameFile(source))return null;throw error;}
   })();
   try{return await rec.operation;}finally{await cleanup(rec);}
  },
  async begin(owner,totalBytes,aid=null){
   if(!Number.isSafeInteger(totalBytes)||totalBytes<=0||totalBytes>MAX_SOURCE_BYTES)throw Error('Video source exceeds 2 GiB waveform analysis limit or is empty');
   checkLimit(owner);
   const rec=record(owner,validAid(aid)?aid:null,{total:totalBytes,received:0,busy:true});
   rec.operation=(async()=>{
    rec.dir=await fs.mkdtemp(path.join(root,'qlink-wave-stream-'));
    rec.filename=path.join(rec.dir,'source.media');
    rec.handle=await fs.open(rec.filename,'wx');
    if(rec.cancelled)throw Error('Waveform analysis cancelled');
    return {token:rec.token,chunkSize:MAX_CHUNK_BYTES};
   })();
   try{return await rec.operation;}catch(e){await cleanup(rec);throw e;}finally{rec.busy=false;}
  },
  async append(owner,token,offset,chunk){
   const rec=owns(owner,token);
   if(rec.busy||rec.cancelled)throw Error('Waveform upload already busy or cancelled');
   if(!(chunk instanceof Uint8Array)||!Number.isSafeInteger(offset)||chunk.byteLength<1||chunk.byteLength>MAX_CHUNK_BYTES||offset!==rec.received||offset+chunk.byteLength>rec.total)throw Error('Invalid video waveform chunk or offset');
   rec.busy=true;
   rec.operation=(async()=>{
    const data=Buffer.from(chunk.buffer,chunk.byteOffset,chunk.byteLength);let written=0;
    while(written<data.length){
     if(rec.cancelled)throw Error('Waveform analysis cancelled');
     const out=await rec.handle.write(data,written,data.length-written,offset+written);
     if(!out.bytesWritten)throw Error('Could not write video waveform chunk');written+=out.bytesWritten;
    }
    rec.received+=written;return rec.received;
   })();
   try{return await rec.operation;}finally{rec.busy=false;}
  },
  async finish(owner,token,hint=0){
   const rec=owns(owner,token);
   if(rec.busy||rec.cancelled||rec.received!==rec.total)throw Error('Waveform upload incomplete or cancelled');
   rec.busy=true;
   rec.operation=(async()=>{await rec.handle.close();rec.handle=null;if(rec.cancelled)throw Error('Waveform analysis cancelled');return decode(rec.filename,hint,{signal:rec.controller.signal});})();
   try{return await rec.operation;}finally{await cleanup(rec);}
  },
  async cancel(owner,token){await cancel(owns(owner,token));},
  async cancelAid(owner,aid){await Promise.all([...sessions.values()].filter(r=>r.owner===owner&&r.aid===aid).map(cancel));},
  async disposeOwner(owner){
   for(const [k,r] of registered)if(r.owner===owner)registered.delete(k);
   await Promise.all([...sessions.values()].filter(r=>r.owner===owner).map(cancel));
  },
  async disposeAll(){registered.clear();await Promise.all([...sessions.values()].map(cancel));},
  count:()=>sessions.size
 };
}
module.exports={ createVideoWaveformSessions, MAX_CHUNK_BYTES, MAX_SOURCE_BYTES };
