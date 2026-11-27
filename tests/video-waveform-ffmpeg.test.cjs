'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ffmpeg = require('ffmpeg-static');
const { decodeVideoWaveform } = require('../desktop/native/video-waveform.cjs');

function generateVideo(output, withAudio) {
  const args = ['-nostdin','-hide_banner','-loglevel','error','-y',
    '-f','lavfi','-i','color=c=black:s=128x72:r=24:d=1.2'];
  if (withAudio) args.push('-f','lavfi','-i','sine=frequency=440:sample_rate=44100:duration=1.2');
  args.push('-c:v','mpeg4','-pix_fmt','yuv420p');
  if (withAudio) args.push('-c:a','aac','-shortest');
  else args.push('-an');
  args.push('-movflags','+faststart', output);
  const process = spawnSync(ffmpeg, args, { encoding: 'utf8', windowsHide: true, timeout: 20000 });
  assert.equal(process.status, 0,
    'Bundled FFmpeg must generate fixture: ' + (process.stderr || process.error?.message));
}

test('Bundled Windows FFmpeg extracts stereo peaks from a genuine MP4/AAC video', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'qlink-video-test-'));
  try {
    const file = path.join(dir,'with-audio.mp4');
    generateVideo(file,true);
    const bytes = await fs.readFile(file);
    const result = await decodeVideoWaveform(bytes,1.2);
    assert.equal(result.hasAudio,true);
    assert.ok(result.duration > 1 && result.duration < 1.4, 'audio duration');
    assert.ok(result.bins.length > 4);
    const max = Math.max(...result.bins.map(a => Math.abs(a[0]) + Math.abs(a[1])));
    assert.ok(max > .02, 'waveform contains audible sample peaks');
  } finally {
    await fs.rm(dir,{recursive:true,force:true});
  }
});

test('A genuine MP4 with no audio track produces an explicit empty waveform', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'qlink-silent-test-'));
  try {
    const file = path.join(dir,'silent.mp4');
    generateVideo(file,false);
    const bytes = await fs.readFile(file);
    const result = await decodeVideoWaveform(bytes,1.2);
    assert.equal(result.hasAudio,false);
    assert.deepEqual(result.bins,[]);
  } finally {
    await fs.rm(dir,{recursive:true,force:true});
  }
});
