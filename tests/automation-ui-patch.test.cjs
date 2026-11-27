'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'automation-ui-patch.cjs'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');

function setup(curve = 'easeIn') {
  const removed = [];
  function row() {
    const pl = { remove() { removed.push('pl'); } };
    const st = { remove() { removed.push('st'); } };
    return { querySelector(q) { return q === '.acts' ? {
      querySelectorAll() { return [pl, st]; }
    } : null; } };
  }
  const fade = { type: 'fade', id: 5, fadeInCurve: curve, targetKind: 'audio', tgt: 'all',
                 lvl: 0.5, ft: 2, stp: false, el: row() };
  const audioParam = {
    value: 1, calls: [],
    cancelScheduledValues(t) { this.calls.push(['cancel', t]); },
    setValueAtTime(v, t) { this.calls.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.calls.push(['linear', v, t]); },
    setValueCurveAtTime(array, t, dur) { this.calls.push(['curve', [...array], t, dur]); }
  };
  const audio = { type: 'audio', id: 12, src: {}, gain: { gain: audioParam }, gainDb: 0,
                  el: { querySelector() { return null; } } };
  const dom = { addedStyles: [] };
  const document = {
    head: { appendChild(n) { dom.addedStyles.push(n); } },
    createElement(tag) { return { tagName: tag, id: '', textContent: '', style: {}, appendChild() {} }; },
    getElementById() { return null; }
  };
  let originalCalls = 0;
  const state = {
    window: { LinQFinal983: null },
    document, cues: [fade, audio], sel: 0, locked: false, ctx: { currentTime: 10 },
    renderList() { originalCalls++; },
    renderInsp() {},
    doFade(c) {
      c.t0 = 10; c.until = 10 + c.ft;
      audio._qlinkAutomationRamp = { from: 1, to: c.lvl, start: 10, duration: c.ft };
      audioParam.linearRampToValueAtTime(c.lvl, 10 + c.ft);
      return 'ok';
    },
    audioItems() { return [audio]; },
    dbToGain(db) { return 10 ** ((db || 0) / 20); },
    save() {}
  };
  vm.runInNewContext(script, state, { filename: 'automation-ui-patch.cjs' });
  return { fade, audio, audioParam, dom, state, removed, get renderCount() { return originalCalls; } };
}

test('patch parses, and five choices match existing waveform fade shapes', () => {
  assert.doesNotThrow(() => new vm.Script(script));
  assert.match(html, /const linqFadeCurveOptions=\[\['linear','Linear'\],\['easeIn','Ease In'\],\['easeOut','Ease Out'\],\['smooth','S-Curve'\],\['equalPower','Equal Power'\]\]/);
  const f = setup();
  assert.deepEqual(Array.from(f.state.window.QLink094Automation.curveTypes),
                   ['linear', 'easeIn', 'easeOut', 'smooth', 'equalPower']);
});

test('Automation cue rows do not show independent Play/Stop buttons', () => {
  const f = setup();
  assert.deepEqual(f.removed, ['pl', 'st']);
  assert.ok(f.renderCount > 0);
});

test('Ease-In Gain Automation schedules curved Web Audio samples preserving endpoints', () => {
  const f = setup('easeIn');
  assert.equal(f.state.doFade(f.fade), 'ok');
  const scheduled = f.audioParam.calls.find(x => x[0] === 'curve');
  assert.ok(scheduled);
  assert.ok(Math.abs(scheduled[1][0] - 1) < 1e-5);
  assert.ok(Math.abs(scheduled[1].at(-1) - .5) < 1e-5);
  assert.ok(Math.abs(scheduled[1][24] - (1 - .5 * (24 / 47) ** 2)) < .005);
  assert.equal(scheduled[3], 2);
});

test('Existing automation defaults remain linear and do not change original scheduling', () => {
  const f = setup('linear');
  f.state.doFade(f.fade);
  assert.equal(f.audioParam.calls.filter(x => x[0] === 'curve').length, 0);
  assert.equal(f.audioParam.calls.filter(x => x[0] === 'linear').length, 1);
});

test('Show mode styling removes red borders without changing Edit mode', () => {
  const f = setup();
  const css = f.dom.addedStyles[0]?.textContent || '';
  assert.ok(css.includes('body.lock .now-panel'));
  assert.ok(css.includes('body.lock .wave-dock'));
  assert.ok(css.includes('body.lock .now-status'));
  assert.ok(css.includes('border: 0 !important'));
  assert.ok(css.includes('border-color: transparent !important'));
  assert.doesNotMatch(css, /body:not\(\.lock\)/);
});

test('Curve persists through the existing fadeInCurve serialization field', () => {
  const data = html.match(/var K=\[([^\n]+)\]/);
  assert.ok(data?.[1].includes("'fadeInCurve'"));
  assert.match(script, /automation\.fadeInCurve = valid\.has/);
});
