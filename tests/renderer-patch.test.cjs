'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const patch = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'renderer-patch.cjs'), 'utf8');

function fixture() {
  const handlers = { window: {}, document: {} };
  const marker = { t: 2, s: false };
  const cueA = { id: 10, type: 'audio', tg: [marker] };
  const cueB = { id: 11, type: 'audio', tg: [] };
  let goes = 0, inspections = 0, waves = 0;
  const document = {
    title: '',
    querySelector(sel) { return sel === '#dlg' ? { hidden: true } : null; },
    querySelectorAll() { return []; },
    getElementById() { return null; },
    addEventListener(type, fn) { handlers.document[type] = fn; }
  };
  const window = {
    QLink: { version: 'old' }, QLink097: {}, QLink095: {},
    addEventListener(type, fn) { handlers.window[type] = fn; }
  };
  const state = {
    window, document, Event: class { constructor(type, opts) { this.type = type; this.bubbles = opts?.bubbles; } },
    cues: [cueA, cueB], sel: 1, locked: false, InspectorPrefs: {},
    go() { goes++; },
    select(i) { state.sel = i; },
    hitWF() { return { k: 'g', ev: marker, g: { c: cueA, st: 0, en: 10 } }; },
    visualEditorCue() { return null; },
    requestAnimationFrame(fn) { fn(); },
    renderInsp() { inspections++; },
    drawWF() { waves++; },
    save() {},
    activeEditorMix() { return cueA; },
    adjustDockPan() {}
  };
  vm.runInNewContext(patch, state, { filename: 'renderer-patch.cjs' });
  return {
    state, handlers, marker, cueA,
    get goes() { return goes; },
    get inspections() { return inspections; },
    get waves() { return waves; }
  };
}

function event(override) {
  return {
    defaultPrevented: false, repeat: false,
    ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
    preventDefault() { this.defaultPrevented = true; },
    stopImmediatePropagation() { this.stopped = true; },
    ...override
  };
}

test('0.9.9.9 renderer patch is valid JavaScript and is injected in the Electron main world', () => {
  assert.doesNotThrow(() => new vm.Script(patch));
  const main = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'main.cjs'), 'utf8');
  assert.match(main, /webContents\.on\('did-finish-load'/);
  assert.match(main, /executeJavaScript\(script, true\)/);
  assert.match(main, /isApplicationURL\(win\.webContents\.getURL\(\)\)/);
  assert.match(patch, /0\.9\.9\.9/);
});

test('Space triggers exactly one GO with a focused range control, not with text entry or repeats', () => {
  const f = fixture();
  const range = { tagName: 'INPUT', type: 'range', isContentEditable: false, closest() { return null; } };
  f.handlers.window.keydown(event({ code: 'Space', target: range }));
  assert.equal(f.goes, 1);
  f.handlers.window.keydown(event({ code: 'Space', target: range, repeat: true }));
  assert.equal(f.goes, 1);
  f.handlers.window.keydown(event({ code: 'Space', target: { ...range, type: 'text' } }));
  assert.equal(f.goes, 1);
});

test('Wheel increments native range without requiring focus or scrolling the panel', () => {
  const f = fixture();
  const input = {
    type: 'range', value: '0.4', min: '0', max: '1', step: '0.1',
    disabled: false, readOnly: false, dispatchEvent() {}
  };
  const ev = event({
    deltaY: -120,
    target: { closest(selector) { return selector.startsWith('input[') ? input : null; } }
  });
  f.handlers.document.wheel(ev);
  assert.equal(input.value, '0.5');
  assert.equal(ev.defaultPrevented, true);
});

test('Clicking the displayed audio marker selects its owner cue and Inspector', () => {
  const f = fixture();
  const canvas = { id: 'wf' };
  const target = { closest(selector) { return selector === '#wf,#visual-timeline-canvas' ? canvas : null; } };
  const args = { pointerId: 3, button: 0, clientX: 100, clientY: 120, target };
  f.handlers.document.pointerdown(event(args));
  f.handlers.document.pointerup(event(args));
  assert.equal(f.state.sel, 0);
  assert.equal(f.state.InspectorPrefs.audioMarkers, true);
  assert.equal(f.state.window.QLink097.marker.trigger, f.marker);
  assert.ok(f.inspections >= 1);
});

test('Wheel directly over a trigger marker nudges its timestamp', () => {
  const f = fixture();
  const canvas = { id: 'wf' };
  const target = { closest(selector) { return selector === '#wf,#visual-timeline-canvas' ? canvas : null; } };
  const ev = event({ target, deltaY: -120 });
  f.handlers.document.wheel(ev);
  assert.equal(f.marker.t, 2.01);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(f.waves, 1);
});
test('Gain wheel is fine even with Shift, and coarse legacy controls are capped',()=>{
 const f=fixture();
 for(const [step,shift,expected] of [['0.5',false,'0.5'],['0.5',true,'0.5'],['5',false,'1'],['5',true,'1']]){
  const input={type:'range',value:'0',min:'-60',max:'30',step,disabled:false,readOnly:false,dispatchEvent(){}};
  const ev=event({deltaY:-120,shiftKey:shift,target:{closest(selector){return selector.startsWith('input[')?input:null}}});
  f.handlers.document.wheel(ev);assert.equal(input.value,expected);
 }
});
