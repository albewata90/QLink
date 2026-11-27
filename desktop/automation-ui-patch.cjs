/* QLink 0.9.9.4 — Automation editor, audio gain curve and Show layout.
   Preserves the original, checksum-verified HTML renderer and its file format.
   Automation curves reuse the serialized fadeInCurve field already saved by QLink. */
(function () {
  'use strict';
  const VERSION = '0.9.9.4';
  const curves = [
    ['linear', 'Linear'],
    ['easeIn', 'Ease In'],
    ['easeOut', 'Ease Out'],
    ['smooth', 'S-Curve'],
    ['equalPower', 'Equal Power']
  ];
  const valid = new Set(curves.map(([key]) => key));
  const clamp01 = t => Math.max(0, Math.min(1, t));
  const progress = (value, curve) => {
    const t = clamp01(value);
    switch (curve) {
      case 'easeIn': return t * t;
      case 'easeOut': return 1 - (1 - t) * (1 - t);
      case 'smooth': return t * t * (3 - 2 * t);
      case 'equalPower': return Math.sin(t * Math.PI / 2);
      default: return t;
    }
  };

  // Automation cues are still triggered by normal GO/autofollow/MIDI, but
  // should not have independent Play/Stop buttons inside their cue-list rows.
  const previousRenderList = renderList;
  renderList = function (...args) {
    const result = previousRenderList(...args);
    for (const cue of cues) {
      if (cue.type !== 'fade') continue;
      const acts = cue.el?.querySelector('.acts');
      if (!acts) continue;
      acts.querySelectorAll('button[data-a="pl"],button[data-a="st"]')
        .forEach(button => button.remove());
    }
    return result;
  };

  const currentAutomation = () => {
    const parent = cues[sel];
    if (parent?.type === 'fade') return parent;
    if (parent?.type !== 'subq' ||
        window.LinQFinal983?.groupChildParentId !== parent.id) return null;
    const child = (parent.items || [])[parent.childEdit || 0];
    return child?.type === 'fade' ? child : null;
  };

  function addCurveControl() {
    const automation = currentAutomation();
    if (!automation) return;
    const root = document.getElementById('insp');
    if (!root) return;
    const groupChild = !!root.querySelector('.qlink095-automation');
    const source = root.querySelector(groupChild ? '[data-q95-field="ft"]' : '[data-k="ft"]');
    const row = source?.closest('.linq-ins-row,.f,label');
    const destination = groupChild
      ? root.querySelector('.qlink095-automation')
      : root.querySelector('[data-ins-section="linq83Execution"] .ins-body') ||
        root.querySelector('[data-ins-section="linq83Targets"] .ins-body') ||
        root;
    if (!destination) return;
    const holder = document.createElement(groupChild ? 'label' : 'div');
    holder.className = 'qlink094-gain-curve';
    const title = document.createElement('span');
    title.textContent = 'Audio Gain curve';
    const select = document.createElement('select');
    select.dataset.qlinkGainCurve = '1';
    select.setAttribute('aria-label', 'Audio Gain transition curve');
    for (const [value, name] of curves) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = name;
      option.selected = (automation.fadeInCurve || 'linear') === value;
      select.appendChild(option);
    }
    holder.append(title, select);
    if (row?.isConnected) row.after(holder);
    else destination.append(holder);
    const targetKind = root.querySelector(groupChild
      ? '[data-q95-field="targetKind"]'
      : '[data-k="targetKind"]');
    function syncVisibility() {
      const kind = targetKind?.value || automation.targetKind || 'audio';
      holder.hidden = kind !== 'audio' && kind !== 'all';
    }
    syncVisibility();
    targetKind?.addEventListener('input', syncVisibility);
    targetKind?.addEventListener('change', syncVisibility);
    select.addEventListener('change', () => {
      if (locked) return;
      automation.fadeInCurve = valid.has(select.value) ? select.value : 'linear';
      save();
    });
  }

  const previousRenderInsp = renderInsp;
  renderInsp = function (...args) {
    const result = previousRenderInsp(...args);
    addCurveControl();
    return result;
  };

  // Schedule the very same non-linear shapes available for waveform fade
  // handles. The underlying Audio Automation controller keeps responsibility
  // for targets, completion, pause/stop and simultaneous Group operations.
  const originalDoFade = doFade;
  doFade = function (cue, when) {
    const curve = valid.has(cue?.fadeInCurve) ? cue.fadeInCurve : 'linear';
    const kind = cue?.targetKind || 'audio';
    if (cue?.type !== 'fade' || curve === 'linear' ||
        (kind !== 'audio' && kind !== 'all')) {
      return originalDoFade(cue, when);
    }
    const active = audioItems().filter(a =>
      cue.tgt === 'all' ||
      String(a.id) === String(cue.tgt) ||
      (typeof groupForChild === 'function' &&
        String(groupForChild(a)?.id) === String(cue.tgt))
    );
    // Capture the actual Web Audio parameter before the old controller
    // schedules a linear ramp: this avoids jumping when a transition is
    // interrupted by a new Automation cue.
    const current = active
      .filter(a => a.src && a.gain?.gain)
      .map(a => ({ cue: a, param: a.gain.gain, value: Number(a.gain.gain.value) }));
    const result = originalDoFade(cue, when);
    const duration = Math.max(0, Math.min(3600, Number(cue.ft) || 0));
    const start = Math.max(ctx?.currentTime || 0, Number(cue.t0) || 0);
    if (!duration) return result;
    for (const entry of current) {
      const a = entry.cue, param = entry.param;
      if (!a.src || a.gain?.gain !== param) continue;
      const base = Math.max(0.000001, dbToGain(a.gainDb || 0));
      const startValue = Number.isFinite(entry.value)
        ? Math.max(0, entry.value)
        : base * (a._qlinkAutomationRamp?.from ?? 1);
      const targetValue = base * clamp01(Number(cue.lvl) || 0);
      const samples = new Float32Array(48);
      for (let i = 0; i < samples.length; i++) {
        const x = progress(i / (samples.length - 1), curve);
        samples[i] = startValue + (targetValue - startValue) * x;
      }
      param.cancelScheduledValues(start);
      param.setValueAtTime(startValue, start);
      try {
        param.setValueCurveAtTime(samples, start, duration);
      } catch (_) {
        // Fail safely rather than interrupting the show for an unsupported
        // Web Audio event sequence.
        param.linearRampToValueAtTime(targetValue, start + duration);
      }
      if (a._qlinkAutomationRamp) {
        a._qlinkAutomationRamp.from = startValue / base;
        a._qlinkAutomationRamp.curve = curve;
      }
    }
    return result;
  };

  // Remove red frames and red inset shadows only in Show mode. Other
  // component colors and the Edit-mode layout are untouched.
  const style = document.createElement('style');
  style.id = 'qlink094-show-border-cleanup';
  style.textContent = [
    'body.lock .right-stack .now-panel,',
    'body.lock .now-panel,',
    'body.lock .now-status,',
    'body.lock .wave-dock {',
    '  border: 0 !important;',
    '  box-shadow: none !important;',
    '}',
    'body.lock .now-panel .section-label,',
    'body.lock .show-wave-panel {',
    '  border-color: transparent !important;',
    '  box-shadow: none !important;',
    '}',
    '.qlink094-gain-curve {',
    '  display: flex; align-items: center; justify-content: space-between;',
    '  gap: 10px; padding: 8px 1px; font-size: 12px; color: #dce7f4;',
    '}',
    '.qlink094-gain-curve select {',
    '  min-width: 130px; max-width: 65%; padding: 5px;',
    '  border-radius: 5px; background: #07151f; color: #edf6ff;',
    '  border: 1px solid #405d70;',
    '}',
    '.qlink094-gain-curve[hidden] { display: none !important; }'
  ].join('\n');
  document.head.appendChild(style);
  renderList();
  renderInsp();

  window.QLink094Automation = Object.freeze({
    version: VERSION, curveTypes: curves.map(([key]) => key), curveProgress: progress
  });
})();