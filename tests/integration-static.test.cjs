'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { isApplicationURL, isApplicationOrigin, isOutputPopup } = require('../desktop/url-policy.cjs');
const { capabilities } = require('../desktop/native/engines.cjs');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');

test('QLink v0.9.9.1 renderer and main cue IDs preserved', () => {
  assert.match(html, /<title>QLink — v0\.9\.9\.1<\/title>/);
  for (const id of ['go', 'stopall', 'togglevideo', 'lockb', 'addvisual', 'wave-add-midi']) {
    assert.ok(html.includes(`id="${id}"`), `Missing original control: ${id}`);
  }
  assert.match(html, /window\.open\('',\s*'stagecueOutput'/);
  assert.match(html, /indexedDB\.open\('cueaudio'/);
});

test('All inline JavaScript blocks parse without syntax errors', () => {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
  assert.ok(scripts.length >= 14, 'Unexpectedly few original script blocks');
  scripts.forEach((src, i) => assert.doesNotThrow(() => new vm.Script(src, { filename: `qlink-inline-${i}.js` }), `Block ${i}`));
});

test('Application scheme never exposes arbitrary filesystem paths', () => {
  assert.ok(isApplicationURL('qlink://app/index.html'));
  assert.ok(isApplicationURL('qlink://app/'));
  for (const bad of ['https://example.com/', 'file:///C:/Windows/win.ini', 'qlink://other/index.html', 'qlink://app/private.txt', 'qlink://app/../secret.txt']) {
    assert.equal(isApplicationURL(bad), false, bad);
  }
});

test('Only existing named blank visual window is allowed', () => {
  assert.equal(isOutputPopup('about:blank', 'stagecueOutput'), true);
  assert.equal(isOutputPopup('https://example.com', 'stagecueOutput'), false);
  assert.equal(isOutputPopup('about:blank', 'anythingElse'), false);
});

test('Native engines remain disabled: no renderer behavior change', () => {
  const caps = capabilities();
  assert.equal(caps.nativeAudio, false);
  assert.equal(caps.nativeVideo, false);
  assert.equal(caps.showSerialization, 'existing-html');
});

test('Application origin stays separate from other hosts', () => {
  assert.equal(isApplicationOrigin('qlink://app/index.html'), true);
  assert.equal(isApplicationOrigin('qlink://evil/index.html'), false);
  assert.equal(isApplicationOrigin('https://example.com'), false);
});
