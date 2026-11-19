'use strict';

/**
 * Future native-engine boundary. This is descriptive only in 0.9.9.1.
 * Do NOT route the existing HTML media or cue engine through this module yet.
 * Future adapters must preserve the existing cue/timing/marker semantics.
 */
const CAPABILITIES = Object.freeze({
  nativeAudio: false,
  nativeVideo: false,
  audioEngine: 'web-audio',
  videoEngine: 'chromium',
  showSerialization: 'existing-html',
  mediaCache: 'chromium-indexeddb',
  nativeEngineApiVersion: 1
});

function capabilities() {
  return { ...CAPABILITIES };
}

module.exports = { capabilities };
