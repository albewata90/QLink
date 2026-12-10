'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const html=read('app/index.html'),patch=read('desktop/visual-media-patch.cjs'),main=read('desktop/main.cjs');
test('Show startup restores cue metadata without eagerly decoding every media file',()=>{
 const start=html.indexOf('(async function restorePreviousShow()'),end=html.indexOf('// The global button-blur handler',start);
 assert.ok(start>=0&&end>start);
 const source=html.slice(start,end);
 assert.doesNotMatch(source,/recoveredBuffers|recoveredVisuals|decodeStageAudio\(/);
 assert.match(source,/MediaCache\.preload\(sel\)/);
 assert.match(html,/function idbHas\(k\)/);
 assert.match(html,/storeVisualPayload\(c\.mediaAid,f,mime,f\)/);
 assert.match(html,/await idbHas\(id\)/);
});
test('Renderer reads bounded Blob slices and keeps cache persistent',()=>{
 assert.match(patch,/bytes\.slice\(offset,offset\+length\)\.arrayBuffer\(\)/);
 assert.doesNotMatch(patch,/await bytes\.arrayBuffer\(\)/);
 assert.match(patch,/idbSet\(waveKey\(aid\)/);
 assert.match(patch,/paintCache/);
 assert.doesNotMatch(patch,/paintVerifiedVisualPeaks/);
 assert.match(html,/window\.QLinkVisualMediaFix\?\.position\?\.\(c\)/);
});
test('Native window close does not read a destroyed webContents',()=>{
 const close=main.slice(main.indexOf("win.on('closed'"),main.indexOf("win.loadURL"));
 assert.match(main,/const waveformOwner=win\.webContents\.id/);
 assert.match(close,/disposeOwner\(waveformOwner\)/);
 assert.doesNotMatch(close,/win\.webContents/);
 assert.match(main,/waveformSessions\.disposeAll\(\)/);
});
