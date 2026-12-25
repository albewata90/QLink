/* QLink: tabbed Inspector for Audio cues. Only shows/hides existing nodes. */
(() => {
  if (window.QLinkInspectorTabs) return;
  window.QLinkInspectorTabs = true;
  const TABS = [['general', 'General'], ['playback', 'Playback'], ['sound', 'Sound'], ['triggers', 'Triggers']];
  const SECTIONS = { playback: 'linq83Execution', sound: 'audioEQ', triggers: 'audioMarkers' };
  let active = 'general';
  const style = document.createElement('style');
  style.textContent = `
    #insp .qtabs{display:flex;gap:2px;margin:8px 0;border-bottom:1px solid #384354}
    #insp .qtabs button{flex:1;min-height:34px;background:none;border:0;border-bottom:3px solid transparent;font-size:13px;color:#c3ccd8;cursor:pointer;padding:0 2px}
    #insp .qtabs button[aria-selected="true"]{border-bottom-color:#3b82f6;color:#fff}
    #insp .qtabs button.qset::after{content:" \\2022";color:#ffb648}
    #insp .qhide{display:none!important}
    #insp details.qpanel>summary{display:none!important}
    #insp .qmore{float:right;background:none;border:0;color:inherit;font-size:18px;cursor:pointer}`;
  document.head.appendChild(style);

  function apply() {
    const insp = document.getElementById('insp');
    if (!insp || !insp.querySelector('details[data-ins-section="audioEQ"]')) return;
    const meta = insp.querySelector('.linq83-meta');
    const title = insp.querySelector('.linq83-title');
    const actions = insp.querySelector('.linq83-actions');
    if (!meta || !title) return;
    let bar = insp.querySelector('.qtabs');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'qtabs';
      bar.setAttribute('role', 'tablist');
      for (const [id, label] of TABS) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label; b.dataset.qtab = id;
        b.setAttribute('role', 'tab');
        b.onclick = () => { active = id; apply(); };
        bar.appendChild(b);
      }
      meta.after(bar);
      if (actions) {
        actions.classList.add('qhide');
        const more = document.createElement('button');
        more.type = 'button'; more.className = 'qmore'; more.textContent = '\u22ef';
        more.setAttribute('aria-label', 'More cue actions');
        more.onclick = () => actions.classList.toggle('qhide');
        title.appendChild(more);
      }
    }
    // Name and Memo stay visible; Source and Output belong to General.
    for (const row of meta.querySelectorAll(':scope > .linq-ins-row:not(.linq-inspector-name-row)')) {
      row.classList.toggle('qhide', active !== 'general');
    }
    for (const [tab, key] of Object.entries(SECTIONS)) {
      const d = insp.querySelector('details[data-ins-section="' + key + '"]');
      if (!d) continue;
      d.classList.add('qpanel');
      d.classList.toggle('qhide', tab !== active);
      if (tab === active && !d.open) d.open = true;
      const summary = d.querySelector('summary')?.textContent || '';
      const set = (tab === 'sound' && !/EQ off/i.test(summary)) ||
        (tab === 'triggers' && /[1-9]\d* trigger/i.test(summary));
      bar.querySelector('[data-qtab="' + tab + '"]').classList.toggle('qset', set);
    }
    for (const b of bar.children) b.setAttribute('aria-selected', String(b.dataset.qtab === active));
  }

  new MutationObserver(apply).observe(document.body, { childList: true, subtree: true, characterData: true });
  apply();
})();
