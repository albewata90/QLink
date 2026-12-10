/* QLink 0.9.9.7 — 1% granular speed and precision of related controls. */
(function(){
  'use strict';
  function refineInput(n){
    if(n?.tagName!=='INPUT'||!['range','number'].includes(n.type))return;
    if(n.matches('[data-qlink-speed],[data-dock-speed]')){
      if(n.step!=='1')n.step='1'; // UI displays 50–200 percent.
      return;
    }
    if(n.step==='5')n.step='1';
    if(n.matches('[data-k="speed"],[data-k="visualSpeed"]')&&n.step==='0.05')
      n.step='0.01';
  }
  function applyPrecision(root){
    root?.querySelectorAll?.('input[type="range"],input[type="number"]')
      .forEach(refineInput);
  }
  const oldRender=renderInsp;
  renderInsp=function(...args){
    const value=oldRender(...args);
    applyPrecision(document.getElementById('insp'));
    applyPrecision(document.getElementById('dock-mix'));
    return value;
  };
  if(typeof linqDockSpeed==='function'){
    const oldDock=linqDockSpeed;
    linqDockSpeed=function(...args){
      const value=oldDock(...args);
      applyPrecision(document.getElementById('dock-mix'));
      return value;
    };
  }
  const host=document.getElementById('insp');
  if(host&&typeof MutationObserver==='function'){
    // Legacy rendering converts percent controls back to step=5 after each
    // inspector update. Restore 1% when attributes or controls are replaced.
    const obs=new MutationObserver(records=>{
      if(records.some(x=>x.type==='childList'||x.attributeName==='step'))
        applyPrecision(host);
    });
    obs.observe(host,{attributes:true,attributeFilter:['step'],
      childList:true,subtree:true});
  }
  document.addEventListener('focusin',e=>refineInput(e.target),true);
  document.addEventListener('pointerover',e=>refineInput(e.target),true);
  applyPrecision(host);
  applyPrecision(document.getElementById('dock-mix'));
  window.QLink097Precision=Object.freeze({version:'0.9.9.7'});
})();