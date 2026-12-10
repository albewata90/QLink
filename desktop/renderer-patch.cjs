/* QLink 0.9.9.8: small, Electron-only renderer compatibility fixes.
   The original HTML renderer stays intact and independently checksum-verified. */
(function () {
  'use strict';
  const VERSION = '0.9.9.8';

  function updateVersion() {
    document.title = 'QLink · v' + VERSION;
    for (const obj of [window.QLink, window.QLink095, window.QLink096,
                       window.QLink097, window.QLink991, window.QLink098Playback,
                       window.LinQInfo]) {
      if (obj) obj.version = VERSION;
    }
    document.querySelectorAll('[data-qlink-version],.qlink-version-label,.q991-version')
      .forEach(el => { el.textContent = VERSION; });
  }
  updateVersion();
  // Replace the inherited HTML favicon explicitly (no cached logo fragment).
  const favicon = document.querySelector('link[rel="icon"]');
  if (favicon) {
    favicon.setAttribute('href', 'qlink://app/favicon.png?v=' + VERSION);
    favicon.setAttribute('type', 'image/png');
    favicon.setAttribute('sizes', '256x256');
  }
  document.getElementById('aboutori')?.addEventListener('click', () => {
    requestAnimationFrame(() => {
      document.querySelectorAll('#dlgc *').forEach(el => {
        if (!el.children.length && el.textContent?.includes('0.9.9.1')) {
          el.textContent = el.textContent.replace(/0\.9\.9\.1/g, VERSION);
        }
      });
    });
  });

  // The original global handler ignores focused INPUTs, including range controls.
  // Capture Space for non-text INPUTs; its ordinary BUTTON case is already handled
  // by the existing global shortcut handler. No repeat or duplicate GO allowed.
  window.addEventListener('keydown', e => {
    if (e.code !== 'Space' || e.repeat || e.defaultPrevented ||
        e.ctrlKey || e.metaKey || e.altKey || document.querySelector('#dlg')?.hidden === false) return;
    const t = e.target;
    if (!t || t.tagName !== 'INPUT' || t.isContentEditable ||
        t.closest?.('[contenteditable="true"]') ||
        !['range', 'number', 'checkbox', 'radio', 'button'].includes(t.type)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    go();
  }, true);

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const currentCue = () => cues[sel]?.type === 'subq'
    ? (cues[sel].items || [])[cues[sel].childEdit || 0] : cues[sel];

  function canvasMarker(e) {
    const canvas = e.target.closest?.('#wf,#visual-timeline-canvas');
    if (!canvas) return null;
    if (canvas.id === 'wf') {
      const hit = hitWF(e);
      return hit?.k === 'g' && hit.ev && hit.g?.c
        ? { cue: hit.g.c, marker: hit.ev, kind: 'audio', bounds: hit.g } : null;
    }
    const cue = visualEditorCue();
    if (cue?.type !== 'visual' || !Array.isArray(cue.tg)) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || e.clientY - rect.top < rect.height - 32) return null;
    const g = visualTimelineGeometry(cue, rect.width, rect.height);
    const x = e.clientX - rect.left;
    const marker = cue.tg.findLast(t => Math.abs(g.x(t.s ? visualStart(cue) : t.t) - x) < 12);
    return marker ? { cue, marker, kind: 'visual' } : null;
  }

  function cueOwner(cue) {
    const index = cues.findIndex(x =>
      x.id === cue.id || (x.type === 'subq' && (x.items || []).some(y => y.id === cue.id)));
    if (index < 0) return -1;
    const owner = cues[index];
    if (owner.type === 'subq') owner.childEdit = owner.items.findIndex(y => y.id === cue.id);
    return index;
  }

  let markerTap = null;
  document.addEventListener('pointerdown', e => {
    if (locked || e.button !== 0) return;
    const hit = canvasMarker(e);
    markerTap = hit ? { ...hit, pointer: e.pointerId, x: e.clientX, y: e.clientY } : null;
  }, true);
  document.addEventListener('pointermove', e => {
    if (markerTap && e.pointerId === markerTap.pointer &&
        Math.hypot(e.clientX - markerTap.x, e.clientY - markerTap.y) > 6) markerTap = null;
  }, true);
  document.addEventListener('pointercancel', () => { markerTap = null; }, true);
  document.addEventListener('pointerup', e => {
    const tap = markerTap;
    markerTap = null;
    if (!tap || tap.pointer !== e.pointerId ||
        Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 6) return;
    requestAnimationFrame(() => {
      if (locked || !(tap.cue.tg || []).includes(tap.marker)) return;
      const oldCue = currentCue();
      const index = cueOwner(tap.cue);
      if (index < 0) return;
      if (sel !== index || oldCue?.id !== tap.cue.id) select(index);
      if (tap.kind === 'audio') InspectorPrefs.audioMarkers = true;
      else InspectorPrefs.visualMarkers = true;
      if (window.QLink097) {
        window.QLink097.marker = { cueId: tap.cue.id, trigger: tap.marker };
      }
      renderInsp();
      const markerIndex = tap.cue.tg.indexOf(tap.marker);
      const root = document.getElementById('insp');
      const card = Array.from(root?.querySelectorAll('.oev') || []).find(el =>
        Number(el.querySelector('[data-g]')?.dataset.g) === markerIndex);
      if (card) {
        const details = card.closest('details');
        if (details) details.open = true;
        card.scrollIntoView({ block: 'nearest' });
      }
      if (window.QLink095) {
        window.QLink095.lastClickedMarker = { cueId: tap.cue.id, index: markerIndex };
      }
    });
  }, true);

  function stepInput(el, dir, accelerate) {
    const before = Number(el.value);
    if (!Number.isFinite(before)) return;
    window.QLink097Precision?.refine?.(el);
    const raw = Number(el.step);
    const step = el.step === 'any' || !(raw > 0)
      ? (el.type === 'range' ? 0.01 : 1) : Math.min(raw,1);
    const min = el.min === '' ? -Infinity : Number(el.min);
    const max = el.max === '' ? Infinity : Number(el.max);
    const next = clamp(before + dir * step, min, max);
    if (next === before) return;
    el.value = String(Number(next.toFixed(8)));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // Dedicated control hit testing takes priority over scrolling the inspector.
  // Plain wheel on empty waveform still zooms; Shift+wheel retains editor zoom.
  document.addEventListener('wheel', e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return;
    const dir = e.deltaY < 0 ? 1 : -1;
    if (!e.deltaY) return;
    const el = e.target.closest?.('input[type="range"],input[type="number"]');
    if (el && !el.disabled && !el.readOnly) {
      e.preventDefault();
      e.stopImmediatePropagation();
      stepInput(el, dir, e.shiftKey);
      return;
    }
    const pan = e.target.closest?.('#dock-pan-knob');
    if (pan && !locked) {
      const cue = activeEditorMix();
      if (!cue) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      adjustDockPan((cue.pan || 0) + dir * (e.shiftKey ? 0.001 : 0.01));
      return;
    }
    if (locked || e.shiftKey) return;
    const hit = canvasMarker(e);
    if (!hit || hit.marker.s) return;
    const start = hit.kind === 'audio' ? hit.bounds.st : visualStart(hit.cue);
    const end = hit.kind === 'audio' ? hit.bounds.en : visualEnd(hit.cue);
    const before = Number(hit.marker.t);
    if (!Number.isFinite(before)) return;
    const next = clamp(before + dir * 0.01, start, end);
    if (next === before) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    hit.marker.t = Number(next.toFixed(3));
    hit.cue.tg.sort((a, b) => a.t - b.t);
    if (hit.kind === 'audio') drawWF();
    else renderVisualTimeline();
    if (currentCue()?.id === hit.cue.id) renderInsp();
    save();
  }, { capture: true, passive: false });
})();