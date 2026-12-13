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
  flight?.cancel();
  const lens = document.createElement('span');
  lens.className = 'moving-glass';
  lens.setAttribute('aria-hidden','true');
  document.body.append(lens);
  Object.assign(lens.style,{left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px',
    borderRadius:getComputedStyle(target).borderRadius});
  const settle = target.animate([
    {backgroundColor:'transparent',backgroundImage:'none',boxShadow:'none',color:'var(--ink)',offset:0},
    {backgroundColor:'transparent',backgroundImage:'none',boxShadow:'none',color:'var(--ink)',offset:.46},
    {}
  ],{duration:310});
  const motion = lens.animate([
    frame(1,from.width/to.width,from.height/to.height,.75,0),
    frame(.52,horizontal ? 1+stretch : .92,horizontal ? .9 : 1+stretch,1,.34),
    frame(-.025,horizontal ? .94 : 1.05,horizontal ? 1.06 : .95,.95,.69),
    frame(0,1,1,0,1)
  ],{duration:425,easing:'cubic-bezier(.28,.12,.18,1)'});
  motion.onfinish = motion.oncancel = () => {
    settle.cancel();
    lens.remove();
    if (flight === motion) flight = null;
  };
  flight = motion;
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
