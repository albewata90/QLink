/* QLink 0.9.9.8 — curve shape previews in waveform and Inspector.
   All icons use linqFadeProgress: the actual fade algorithm, not illustration. */
(function () {
  'use strict';
  const curveNames=[
    ['linear','Linear'],['easeIn','Ease In'],['easeOut','Ease Out'],
    ['smooth','S-Curve'],['equalPower','Equal Power']
  ];
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const progress=(t,curve)=>linqFadeProgress(t,curve);
  const titleOf=curve=>curveNames.find(([id])=>id===curve)?.[1]||'Linear';
  const ns='http://www.w3.org/2000/svg';
  function curveIcon(curve='linear',direction='in',width=46,height=27) {
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 46 27');
    svg.setAttribute('width',String(width));
    svg.setAttribute('height',String(height));
    svg.setAttribute('aria-hidden','true');
    svg.classList.add('qlink096-curve-icon');
    const base=document.createElementNS(ns,'path');
    base.setAttribute('d','M4 23 H42 M4 23 V4');
    base.setAttribute('stroke','#56788f');
    base.setAttribute('stroke-width','.9');
    base.setAttribute('fill','none');
    svg.append(base);
    const curveLine=document.createElementNS(ns,'path');
    const coords=[];
    for(let i=0;i<=36;i++){
      const t=i/36, v=direction==='out'?1-progress(t,curve):progress(t,curve);
      coords.push((i?'L':'M')+(4+38*t).toFixed(2)+','+(23-19*v).toFixed(2));
    }
    curveLine.setAttribute('d',coords.join(' '));
    curveLine.setAttribute('fill','none');
    curveLine.setAttribute('stroke','#79d5f7');
    curveLine.setAttribute('stroke-width','2');
    curveLine.setAttribute('stroke-linecap','round');
    svg.append(curveLine);
    return svg;
  }
  // Existing waveform curve menu is shared by Audio and Visual. Decorate each
  // option with the exact shape and direction represented by that option.
  const nativeFadeMenu=linqFadeMenu;
  linqFadeMenu=function(c,which) {
    const result=nativeFadeMenu(c,which);
    const direction=which==='fo'?'out':'in';
    document.querySelectorAll('input[name="linq-curve"]').forEach(radio=>{
      const label=radio.closest('label');
      if(!label||label.querySelector('.qlink096-curve-icon'))return;
      label.insertBefore(curveIcon(radio.value,direction),radio.nextSibling);
      label.classList.add('qlink096-choice');
    });
    document.querySelector('#linq-curve-save')?.addEventListener('click',()=>{
      queueMicrotask(()=>{if(!locked)renderInsp();});
    },{once:true});
    return result;
  };

  // Draw a readable curve in each existing Fade In / Fade Out waveform handle,
  // preserving its position, drag behavior, and hit-testing.
  const previousFadePainter=paintFadeHandles;
  paintFadeHandles=function(g,o) {
    const result=previousFadePainter(g,o);
    g.save();
    try {
      for(const hd of fadeHandleCoords(o)) {
        const x=clamp(hd.x,10,o.W-10);
        if(hd.x < -18 || hd.x > o.W+18)continue;
        const direction=hd.key==='fi'?'in':'out';
        const curve=o[direction==='in'?'curveIn':'curveOut']||'linear';
        g.fillStyle='#15394b';
        g.fillRect(x-6,37,12,12);
        g.beginPath();
        for(let i=0;i<=12;i++){
          const t=i/12,v=direction==='out'?1-progress(t,curve):progress(t,curve);
          if(!i)g.moveTo(x-5,47-9*v);
          else g.lineTo(x-5+10*t,47-9*v);
        }
        g.strokeStyle='#c0f1ff';g.lineWidth=1.15;g.stroke();
      }
    } finally {g.restore();}
    return result;
  };

  const style=document.createElement('style');
  style.id='qlink096-curve-preview-css';
  style.textContent=[
    '.qlink096-choice{display:flex;align-items:center;gap:8px;cursor:pointer;}',
    '.qlink096-curve-icon{flex:0 0 auto;vertical-align:middle;}',
    '.qlink096-curve-settings{display:flex;gap:10px;align-items:center;flex-wrap:wrap;',
    'padding:7px 0;font-size:12px;color:#c7d7e5;}',
    '.qlink096-curve-button{display:inline-flex;align-items:center;gap:7px;',
    'border:1px solid #405c70;background:#102633;color:#e3f2fa;',
    'border-radius:6px;padding:4px 7px;cursor:pointer;font:inherit;}',
    '.qlink096-curve-button:hover,.qlink096-curve-button:focus-visible{border-color:#7bc8ea;}',
    '.qlink096-selector{display:inline-flex;gap:5px;align-items:center;position:relative;}',
    '.qlink096-menu{position:absolute;z-index:3000;left:0;top:calc(100% + 5px);',
    'padding:6px;border:1px solid #4d7186;background:#0b1c28;border-radius:7px;',
    'box-shadow:0 6px 20px #000b;min-width:192px;max-height:260px;overflow:auto;}',
    '.qlink096-menu button{display:flex;align-items:center;gap:9px;width:100%;',
    'text-align:left;color:#e6f4ff;background:transparent;border:0;',
    'padding:5px;border-radius:4px;cursor:pointer;}',
    '.qlink096-menu button:hover,.qlink096-menu button:focus-visible{background:#23435b;}',
    '.qlink096-menu[hidden]{display:none;}'
  ].join('\n');
  document.head.append(style);

  function addInspectorCurveButtons() {
    const selected=cues[sel];
    const c=selected?.type==='subq' ?
      selected.items?.[selected.childEdit||0] : selected;
    if(!c||!['audio','visual'].includes(c.type))return;
    const root=document.getElementById('insp');
    const section=root?.querySelector(c.type==='audio'
      ? '[data-ins-section="audioPlayback"] .ins-body'
      : '[data-ins-section="visualAppearance"] .ins-body');
    if(!section||section.querySelector('.qlink096-curve-settings'))return;
    const holder=document.createElement('div');
    holder.className='qlink096-curve-settings';
    for(const [which,label] of [['fi','Fade In'],['fo','Fade Out']]){
      const field=which==='fi'?'fadeInCurve':'fadeOutCurve';
      const button=document.createElement('button');
      button.type='button';
      button.className='qlink096-curve-button';
      const curve=c[field]||'linear';
      button.title=label+' · '+titleOf(curve)+' — select fade curve';
      button.setAttribute('aria-label',button.title);
      button.append(curveIcon(curve,which==='fi'?'in':'out',38,23),
        document.createTextNode(label+' · '+titleOf(curve)));
      button.addEventListener('click',()=>{
        if(!locked)linqFadeMenu(c,which);
      });
      holder.append(button);
    }
    section.prepend(holder);
  }

  // Automation Audio Gain already stores the same curve name on each cue.
  // Native SELECT options cannot contain SVG, so supplement it with a tiny
  // shape preview button opening accessible, shape-labeled options.
  function addAutomationCurveOptions() {
    const root=document.getElementById('insp');
    const select=root?.querySelector('select[data-qlink-gain-curve]');
    if(!select||select.parentElement.querySelector('.qlink096-selector'))return;
    const wrapper=document.createElement('span');
    wrapper.className='qlink096-selector';
    const button=document.createElement('button');
    button.type='button';button.className='qlink096-curve-button';
    button.title='Preview and choose Audio Gain fade curve';
    button.setAttribute('aria-label',button.title);
    const menu=document.createElement('div');
    menu.className='qlink096-menu';menu.hidden=true;
    const update=()=>{
      button.replaceChildren(curveIcon(select.value||'linear','in',36,22));
      button.setAttribute('aria-expanded',String(!menu.hidden));
    };
    for(const [value,name] of curveNames) {
      const option=document.createElement('button');
      option.type='button';
      option.setAttribute('role','option');
      option.setAttribute('aria-label',name+' curve');
      option.append(curveIcon(value,'in'),document.createTextNode(name));
      option.addEventListener('click',()=>{
        select.value=value;
        select.dispatchEvent(new Event('change',{bubbles:true}));
        menu.hidden=true;update();button.focus();
      });
      menu.append(option);
    }
    button.addEventListener('click',()=>{
      menu.hidden=!menu.hidden;update();
    });
    select.addEventListener('change',update);
    wrapper.append(button,menu);
    select.after(wrapper);
    update();
  }

  const originalRenderInsp=renderInsp;
  renderInsp=function(...args){
    const result=originalRenderInsp(...args);
    addInspectorCurveButtons();
    addAutomationCurveOptions();
    return result;
  };
  if(!locked){addInspectorCurveButtons();addAutomationCurveOptions();}
  window.QLink096CurvePreview=Object.freeze({
    version:'0.9.9.8',types:curveNames.map(x=>x[0]),
    point:(t,curve,dir)=>dir==='out'?1-progress(t,curve):progress(t,curve)
  });
})();