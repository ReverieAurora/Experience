// SPDX-License-Identifier: AGPL-3.0
// DOM adapter for the liquid-glass-webgl catalog. Keep links, focus and labels native.
import {
  buildBottomTabs, buildButtons, getPalette, makeThemeToggleButton,
  springStepCritical, springStepUnderdamped, TOGGLE_VALUE_OMEGA_N,
  TOGGLE_SCALE_X_OMEGA_N, TOGGLE_SCALE_X_DAMPING_RATIO,
  TOGGLE_SCALE_Y_OMEGA_N, TOGGLE_SCALE_Y_DAMPING_RATIO
} from './liquid-catalog.js';

import { lenses } from './liquid-lenses.js';

const noop = () => {};
function rgba([r,g,b,a], alpha = a) {
  return 'rgb(' + [r,g,b].map(c=>Math.round(255*c)).join(' ') + ' / ' + alpha + ')';
}

let indicator;
export function applyGlassTheme(button, light) {
  const palette = getPalette(light);
  const width = document.documentElement.clientWidth;
  const tabs = buildBottomTabs(width,160,noop,{selectedTab:0,selectedTab2:0},noop,null,palette);
  const container = tabs.elements.find(e=>e.id === 'tabs4-container');
  indicator = tabs.elements.find(e=>e.id === 'tabs4-indicator');
  const buttons = buildButtons(width,400,noop,{},palette);
  const surface = buttons.elements.find(e=>e.id === 'btn-surface');
  const clear = buttons.elements.find(e=>e.id === 'btn-transparent');
  const theme = makeThemeToggleButton(noop,palette,light,width).element;
  const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
  icon.setAttribute('viewBox','0 0 24 24');
  icon.setAttribute('aria-hidden','true');
  icon.setAttribute('width',String(theme.icon.size / 2));
  icon.setAttribute('height',String(theme.icon.size / 2));
  const path = document.createElementNS(icon.namespaceURI,'path');
  path.setAttribute('d',theme.icon.path);
  path.setAttribute('fill','currentColor');
  icon.append(path);
  button.replaceChildren(icon);
  button.style.backgroundColor = rgba(theme.surfaceColor);
  const style = document.documentElement.style;
  const shadow = surface.outerShadow;
  style.setProperty('--lg-shadow',shadow.offsetX+'px '+shadow.offsetY+'px '+shadow.radius+'px '+rgba(shadow.color,shadow.alpha));
  style.setProperty('--lg-container',rgba(container.surfaceColor));
  style.setProperty('--lg-filter','blur('+container.blurRadius+'px) saturate('+container.saturation+')');
  style.setProperty('--lg-surface',rgba(surface.surfaceColor,light ? surface.surfaceColor[3] : .12));
  style.setProperty('--lg-clear',rgba(clear.surfaceColor));
  style.setProperty('--lg-dim',rgba(indicator.isBottomTabIndicator.dimColor,.1));
  style.setProperty('--lg-highlight',rgba(indicator.highlight.color,indicator.highlight.alpha * (light ? 1 : .52)));
}

// Sample the catalog's analytic springs once. The compositor interpolates the frames.
const samples = Array.from({length:31},(_,i)=>{
  const offset = i/30, t = offset*.46;
  const position = springStepCritical(1,0,0,t,TOGGLE_VALUE_OMEGA_N);
  const axis = (frequency,damping)=>springStepUnderdamped(0,frequency,0,t,frequency,damping).current;
  return {offset, distance:position.current,
    along:axis(TOGGLE_SCALE_X_OMEGA_N,TOGGLE_SCALE_X_DAMPING_RATIO),
    across:axis(TOGGLE_SCALE_Y_OMEGA_N,TOGGLE_SCALE_Y_DAMPING_RATIO)};
});

// Only distort the backdrop while the indicator travels. The maps were drawn
// with the catalog's WebGL SDF and circleMap, at its native 56 dp height.
function lensFilter(rect) {
  const ratio = rect.width / rect.height;
  const index = ratio < 1.45 ? 0 : ratio < 3.6 ? 1 : 2;
  const id = 'lg-refraction-' + index;
  if (!document.getElementById(id)) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('width','0');
    svg.setAttribute('height','0');
    svg.style.position = 'absolute';
    svg.setAttribute('aria-hidden','true');
    // R and G encode the X and Y offset in [0,1]. Keep sRGB neutral at .5.
    svg.innerHTML = `<defs><filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feImage href="${lenses[index]}" width="100%" height="100%" preserveAspectRatio="none" result="map"/>
      <feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G"/>
    </filter></defs>`;
    document.body.append(svg);
  }
  const map = document.getElementById(id).querySelector('feDisplacementMap');
  map.setAttribute('scale',String(2 * indicator.refractionAmount * rect.height / indicator.rect.h));
  return 'url(#'+id+')';
}

// The moving surface is separate from the label, so only the glass stretches.
const groups = ['.console-nav','.ed-nav','.segmented','.sort-control','#order','#facets','.cat-nav'];
const active = '[aria-current=page],[aria-pressed=true]';
let flight;

function glide(from, target) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !target?.animate) return;
  const to = target.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const x = from.left + from.width/2 - to.left - to.width/2;
  const y = from.top + from.height/2 - to.top - to.height/2;
  const horizontal = Math.abs(x) >= Math.abs(y);
  const stretch = Math.min(.42,Math.hypot(x,y)/480);
  const frame = (distance, sx, sy, opacity, offset) => ({
    transform:'translate('+x*distance+'px,'+y*distance+'px) scale('+sx+','+sy+')', opacity, offset
  });
  flight?.();
  const lens = document.createElement('span');
  lens.className = 'moving-glass';
  lens.setAttribute('aria-hidden','true');
  if (!matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)').matches &&
      CSS.supports('backdrop-filter','url(#lens)')) lens.style.backdropFilter = lensFilter(to);
  document.body.append(lens);
  Object.assign(lens.style,{left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px',
    borderRadius:getComputedStyle(target).borderRadius});
  const settle = target.animate([
    {backgroundColor:'transparent',backgroundImage:'none',boxShadow:'none',color:'var(--ink)',offset:0},
    {backgroundColor:'transparent',backgroundImage:'none',boxShadow:'none',color:'var(--ink)',offset:.46},
    {}
  ],{duration:310});
  const motion = lens.animate(samples.map(({offset,distance,along,across})=>{
    const sx = 1+(from.width/to.width-1)*distance;
    const sy = 1+(from.height/to.height-1)*distance;
    const extension = 1 + stretch*along*1.7;
    const compression = 1 - stretch*across*.65;
    return frame(distance,sx*(horizontal ? extension : compression),sy*(horizontal ? compression : extension),
      Math.min(1,(1-offset)*2),offset);
  }),{duration:460});
  // Slow compositors and background tabs may defer the finish event.
  function cleanup() {
    clearTimeout(deadline);
    motion.onfinish = motion.oncancel = null;
    motion.cancel();
    settle.cancel();
    lens.remove();
    if (flight === cleanup) flight = null;
  }
  const deadline = setTimeout(cleanup,650);
  motion.onfinish = motion.oncancel = flight = cleanup;
}

// Capture the old rectangle before a handler replaces the buttons. Async sort,
// hash navigation and editor renders can all complete after the click task.
export function initGlassMotion() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let stop;
  document.addEventListener('click',event=>{
    if (reduced.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const control = event.target.closest('button,a');
    if (!control || control.matches('.cat-expand')) return;
    stop?.();
    const selector = groups.find(group=>control.closest(group));
    if (!selector) {
      if (control.matches('.chip')) control.animate([{scale:'.94 1.04'},{scale:'1.04 .97'},{scale:'1'}],{duration:300});
      return;
    }
    const parent = control.closest(selector);
    const selected = parent.querySelector(active);
    if (!selected || selected === control) return;
    const from = selected.getBoundingClientRect();
    if (!from.width || !from.height) return;
    const observer = new MutationObserver(()=>{
      const group = parent.isConnected ? parent : document.querySelector(selector);
      const next = group?.querySelector(active);
      if (!next || next === selected) return;
      stop();
      glide(from,next);
    });
    const limit = setTimeout(()=>observer.disconnect(),1800);
    stop = () => { clearTimeout(limit); observer.disconnect(); };
    observer.observe(parent.parentElement || parent,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-current','aria-pressed']});
  },true);
  // A late module can miss pagereveal, or the browser can skip the transition.
  if (reduced.matches || !document.referrer || performance.getEntriesByType('navigation')[0]?.type !== 'navigate') return;
  const previous = new URL(document.referrer);
  if (previous.origin !== location.origin) return;
  const old = [...document.querySelectorAll('.site-nav a')].find(a=>a.pathname === (previous.pathname === '/' ? '/index.html' : previous.pathname));
  const current = document.querySelector('.site-nav a[aria-current]');
  if (!current || !old || old === current) return;
  let checked = false;
  async function checkTransition(event) {
    if (checked) return;
    checked = true;
    if (event?.viewTransition) await event.viewTransition.ready.catch(()=>{});
    if (document.getAnimations?.().some(a=>a.effect?.pseudoElement?.includes('(nav-glass)'))) return;
    glide(old.getBoundingClientRect(),current);
  }
  addEventListener('pagereveal',checkTransition,{once:true});
  requestAnimationFrame(()=>requestAnimationFrame(()=>checkTransition()));
}
