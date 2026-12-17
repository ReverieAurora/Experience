import { counter } from './reactions.js';

export async function mountReaction(article, id, signal) {
  signal.throwIfAborted();
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
  :host {
    --ink: #141414;
    --ink-2: #6f6f6f;
    --ink-3: #9a9a9a;
    --line: #d9d5cb;
    --brown: #8a5f43;
    --sans: "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
    --serif: Georgia, "Times New Roman", "Songti SC", "Noto Serif SC", "SimSun", serif;
    --hand: "STKaiti", "KaiTi", "Kaiti SC", "楷体", cursive;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  /* ---------- 大便按钮 ---------- */
  .poop-btn {
    position: fixed; right: 32px; bottom: 32px; z-index: 40;
    width: 64px; height: 64px; border-radius: 50%;
    border: 1px solid var(--line); background: rgba(255, 255, 255, .78);
    display: grid; place-items: center;
    user-select: none; -webkit-tap-highlight-color: transparent;
    transition: transform .3s cubic-bezier(.2, .8, .2, 1), border-color .2s, background .2s, box-shadow .25s;
  }
  .poop-btn:hover {
    transform: translateY(-2px); background: #fff; border-color: #c4c0b7;
    box-shadow: 0 8px 24px rgba(20, 20, 20, .08);
  }
  .poop-btn:active { transform: scale(.94); transition-duration: .08s; }
  .poop-btn:focus-visible { outline: 1.5px solid var(--brown); outline-offset: 4px; }

  .poop-btn .icon { width: 46px; height: 46px; transform-origin: 50% 86%; overflow: visible; }
  .poop-btn .body {
    transform-box: fill-box; transform-origin: 50% 90%;
    transition: transform .32s cubic-bezier(.25, 1.3, .45, 1);
  }
  .poop-btn:hover .body { transform: translate(var(--lx, 0px), var(--ly, 0px)) rotate(var(--lean, 0deg)) scale(1.12); }
  .poop-btn .pupil { transform: translate(var(--px, 0px), var(--py, 0px)); transition: transform .12s ease-out; }
  .poop-btn .eye { transform-box: fill-box; transform-origin: 50% 50%; }
  .poop-btn:hover .eye { animation: blink 3.6s ease-in-out infinite; }
  .poop-btn:hover .eye + .eye { animation-delay: .06s; }
  .poop-btn .smile {
    transform-box: fill-box; transform-origin: 50% 0;
    transition: transform .4s cubic-bezier(.3, 1.6, .5, 1);
  }
  .poop-btn:hover .smile { transform: scale(1.05, 1.25); }
  .poop-btn.launch .icon { animation: launch .46s cubic-bezier(.2, .9, .3, 1.3); }
  @keyframes blink { 0%, 88%, 100% { transform: scaleY(1); } 94% { transform: scaleY(.1); } }
  @keyframes launch {
    0% { transform: scale(1); opacity: 1; }
    16% { transform: scale(.92, .8); opacity: 1; }
    34% { transform: scale(.4); opacity: 0; }
    62% { transform: scale(.4); opacity: 0; }
    100% { transform: scale(1); opacity: 1; }
  }

  .tip {
    position: absolute; right: calc(100% + 12px); top: 50%;
    padding: 8px 14px; border-radius: 99px; white-space: nowrap;
    background: #fff; color: var(--ink); border: 1px solid var(--line);
    font: 500 12px/1 var(--sans); letter-spacing: .04em;
    opacity: 0; transform: translate(8px, -50%); pointer-events: none;
    transition: opacity .2s, transform .3s cubic-bezier(.2, .8, .2, 1);
  }
  .poop-btn:hover .tip { opacity: 1; transform: translate(0, -50%); }

  .badge {
    position: absolute; top: -4px; right: -4px;
    min-width: 22px; height: 22px; padding: 0 6px; border-radius: 11px;
    background: #fff; color: var(--ink); border: 1px solid var(--line);
    font: 500 11px/20px var(--sans); text-align: center;
  }
  .badge:empty { display: none; }
  .badge.bump { animation: bump .3s ease-out; }
  @keyframes bump {
    0% { transform: scale(1); }
    40% { transform: scale(1.18); }
    100% { transform: scale(1); }
  }

  /* ---------- 飞行 / 砸开 / +1 ---------- */
  #stage { position: fixed; inset: 0; z-index: 50; overflow: hidden; pointer-events: none; }
  #stage > * { position: absolute; left: 0; top: 0; will-change: transform, opacity; }

  .poop { width: 64px; height: 64px; }

  .splat { animation: splat 3s ease-out forwards; }
  .splat svg {
    position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible;
    animation: pop .26s cubic-bezier(.2, 1.3, .4, 1) both;
  }
  .splat .gloss { fill: #f0d2b0; opacity: .28; }
  @keyframes pop { from { transform: scale(.35); } to { transform: scale(1); } }
  @keyframes splat { 0%, 74% { opacity: 1; } 100% { opacity: 0; } }

  .drip {
    position: absolute; top: 36%; width: 12px; margin-left: -6px;
    border-radius: 6px 6px 8px 8px;
    background: linear-gradient(180deg, #66351c, #96643c);
    transform-origin: 50% 0; transform: scaleY(0);
    animation: drip 1.6s cubic-bezier(.45, 0, .2, 1) forwards;
  }
  @keyframes drip { to { transform: scaleY(1); } }

  .ring {
    border-radius: 50%;
    border: 1.5px solid #8a5732;
    animation: ring .5s cubic-bezier(.1, .7, .3, 1) forwards;
  }
  @keyframes ring { from { transform: scale(.4); opacity: .6; } to { transform: scale(3.6); opacity: 0; } }

  .drop { background: #8a5732; border-radius: 50%; }

  .plus-one {
    font: 500 18px/1 var(--sans); letter-spacing: .04em; color: var(--brown);
    animation: plus 1.1s cubic-bezier(.2, .7, .2, 1) forwards;
  }
  @keyframes plus {
    0% { opacity: 0; transform: translateY(6px); }
    20% { opacity: 1; transform: translateY(0); }
    70% { opacity: 1; }
    100% { opacity: 0; transform: translateY(-22px); }
  }

  .poop-btn {
    background:linear-gradient(145deg,#fffe,#ffffff66);
    border-color:#fffd;
    backdrop-filter:blur(9px);
    box-shadow:inset 0 2px 3px white,inset 0 -2px 4px #5437222b,0 6px 20px #182f4626;
  }
  .poop-btn { cursor:pointer; bottom: max(32px, env(safe-area-inset-bottom)); }
  [role=status] { position:fixed; right:24px; bottom:108px; background:white; color:#333; z-index:51; }
  @media (max-width:800px) {
    .poop-btn { right:16px; bottom:calc(84px + env(safe-area-inset-bottom)); }
    [role=status] { bottom:158px; }
    .tip { display:none; }
  }
  :host-context([data-theme=night]) .poop-btn { background:linear-gradient(145deg,#fff8eddd,#f4dfbd88); border-color:#fff8 }
  @media (prefers-reduced-motion:reduce) { * { animation:none!important; transition:none!important; } }
</style>
<button class="poop-btn" id="poopBtn" aria-label="投喂大便">
  <svg class="icon" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <linearGradient id="pbBase" gradientUnits="userSpaceOnUse" x1="0" y1="4.5" x2="0" y2="58.1">
        <stop offset="0" stop-color="#8f5d38"/>
        <stop offset=".18" stop-color="#9c6a41"/>
        <stop offset=".45" stop-color="#8a5732"/>
        <stop offset=".72" stop-color="#80502d"/>
        <stop offset="1" stop-color="#66351c"/>
      </linearGradient>
      <linearGradient id="pbShade" gradientUnits="userSpaceOnUse" x1="8" y1="10" x2="56" y2="54">
        <stop offset="0" stop-color="#fff" stop-opacity=".16"/>
        <stop offset=".4" stop-color="#fff" stop-opacity="0"/>
        <stop offset=".6" stop-color="#000" stop-opacity="0"/>
        <stop offset="1" stop-color="#000" stop-opacity=".34"/>
      </linearGradient>
      <radialGradient id="pbHi" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#e8b98c" stop-opacity=".36"/>
        <stop offset="1" stop-color="#e8b98c" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="pbEye" cx=".5" cy=".46" r=".56">
        <stop offset="0" stop-color="#fff"/>
        <stop offset=".62" stop-color="#f4f4f4"/>
        <stop offset="1" stop-color="#cfd1d0"/>
      </radialGradient>
      <radialGradient id="pbShadow" cx=".5" cy=".5" r=".5">
        <stop offset="0" stop-color="#3a1408" stop-opacity=".55"/>
        <stop offset="1" stop-color="#3a1408" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="pbCrA" gradientUnits="userSpaceOnUse" x1="19.6" y1="27.3" x2="41" y2="16">
        <stop offset="0" stop-color="#4a2110" stop-opacity="0"/>
        <stop offset=".35" stop-color="#4a2110" stop-opacity=".75"/>
        <stop offset="1" stop-color="#4a2110"/>
      </linearGradient>
      <linearGradient id="pbCrC" gradientUnits="userSpaceOnUse" x1="30.6" y1="44.8" x2="54" y2="39">
        <stop offset="0" stop-color="#4a2110" stop-opacity="0"/>
        <stop offset=".4" stop-color="#4a2110" stop-opacity=".7"/>
        <stop offset="1" stop-color="#4a2110"/>
      </linearGradient>
      <path id="pbL4" d="M12 41.5H52C56 42.6 60 45.6 60 49.6 60 55 55.4 58.1 49.5 58.1H14.5C8.6 58.1 4 55 4 49.6 4 45.6 8 42.6 12 41.5Z"/>
      <path id="pbL3" d="M18 30H46C49.6 30.6 53.6 32.4 53.6 36.2 53.6 38.8 53.4 41 53.2 42.9 50 44.2 42 44.6 32 44.6 22 44.6 14 44.2 10.8 42.9 10.6 41 10.4 38.8 10.4 36.2 10.4 32.4 14.4 30.6 18 30Z"/>
      <path id="pbL2" d="M24 17.4C20.4 17.8 16.4 20.6 16.4 25.4V31.2C19 34.6 25 37.3 32 37.3 39 37.3 45 34.6 47.2 31.2V26.6C47.2 22.8 44 20.4 40 20.2L24 17.4Z"/>
      <path id="pbL1" d="M26 4.5C26.6 4.3 27.4 4.4 28 4.8 31.6 6.2 37.4 10 40 15.4 40.5 17.2 40.6 19 40.4 20.5 38.4 22 35.6 24.2 32 24.5 28.4 24.5 25.2 21.8 23.4 18.4 23.1 16.4 23.2 13.6 24 11.4 24.6 9.4 25.4 7 26 4.5Z"/>
      <clipPath id="pbClip"><use href="#pbL4"/><use href="#pbL3"/><use href="#pbL2"/><use href="#pbL1"/></clipPath>
      <radialGradient id="splatGrad" cx=".42" cy=".38" r=".7">
        <stop offset="0" stop-color="#a57044"/>
        <stop offset=".6" stop-color="#8a5732"/>
        <stop offset="1" stop-color="#66351c"/>
      </radialGradient>
    </defs>
    <g class="body">
      <g clip-path="url(#pbClip)">
        <rect width="64" height="64" fill="url(#pbBase)"/>
        <rect width="64" height="64" fill="url(#pbShade)"/>
        <ellipse cx="30" cy="12.5" rx="4.4" ry="5.4" fill="url(#pbHi)"/>
        <ellipse cx="20" cy="23.6" rx="3.2" ry="3.8" fill="url(#pbHi)"/>
        <ellipse cx="44.2" cy="25.8" rx="3" ry="3.4" fill="url(#pbHi)"/>
        <ellipse cx="47.5" cy="35" rx="3.4" ry="3.2" fill="url(#pbHi)"/>
        <ellipse cx="13" cy="48.4" rx="6.8" ry="3.8" fill="url(#pbHi)"/>
        <ellipse cx="49" cy="55.4" rx="9.5" ry="3.4" fill="url(#pbShadow)"/>
        <g fill="none" stroke-linecap="round">
          <path d="M41 16C38.4 20.4 33.4 24 27.4 25.9 24.6 26.8 22 27.3 19.6 27.3" stroke="url(#pbCrA)" stroke-width="3.6" opacity=".4"/>
          <path d="M41 16C38.4 20.4 33.4 24 27.4 25.9 24.6 26.8 22 27.3 19.6 27.3" stroke="url(#pbCrA)" stroke-width="1.2"/>
          <path d="M48 26.8C44.6 27.4 41.4 28.4 39.6 30.2 38.6 33 38.4 36 37.4 38.8 36.4 41.4 35.2 43.2 34 44.8" stroke="#4a2110" stroke-width="3.4" opacity=".36"/>
          <path d="M48 26.8C44.6 27.4 41.4 28.4 39.6 30.2 38.6 33 38.4 36 37.4 38.8 36.4 41.4 35.2 43.2 34 44.8" stroke="#4a2110" stroke-width="1.1" opacity=".85"/>
          <path d="M54 39C50.4 40.8 45.4 42.8 40.4 43.9 37 44.5 33.6 44.8 30.6 44.8" stroke="url(#pbCrC)" stroke-width="3.6" opacity=".4"/>
          <path d="M54 39C50.4 40.8 45.4 42.8 40.4 43.9 37 44.5 33.6 44.8 30.6 44.8" stroke="url(#pbCrC)" stroke-width="1.2"/>
        </g>
      </g>
      <g class="eye">
        <ellipse cx="23" cy="34.5" rx="5.8" ry="7.2" fill="url(#pbEye)" stroke="#5a2b17" stroke-width=".6"/>
        <ellipse class="pupil" cx="22.8" cy="34.5" rx="3" ry="4.8" fill="#121212"/>
      </g>
      <g class="eye">
        <ellipse cx="41.2" cy="34.5" rx="5.8" ry="7.2" fill="url(#pbEye)" stroke="#5a2b17" stroke-width=".6"/>
        <ellipse class="pupil" cx="41.4" cy="34.5" rx="3" ry="4.8" fill="#121212"/>
      </g>
      <path class="smile" d="M21.6 46.1Q32 47.2 42.4 46.1Q32 56.9 21.6 46.1Z" fill="#f6f6f6" stroke="#5a2517" stroke-width=".7" stroke-linejoin="round"/>
    </g>
  </svg>
  <span class="tip">投喂一口 →</span>
  <span class="badge" id="badge"></span>
</button>

<div id="stage" aria-hidden="true"></div>
<span role="status"></span>`;
  document.body.append(host);
  signal.addEventListener('abort',()=>host.remove());
  const NS = 'http://www.w3.org/2000/svg';
  const stage = root.getElementById('stage');
  const btn = root.getElementById('poopBtn');
  const badge = root.getElementById('badge');

  let lastLaunch = -Infinity, lastShake = -Infinity, watching = 0, flight = 0;
  let pointer;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  const rnd = (a, b) => a + Math.random() * (b - a);
  const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
  const once = (el, fn) => el.addEventListener('animationend', fn, { once: true });
  const art = btn.querySelector('.body');
  const poopSvg = () => {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 64 64');
    s.setAttribute('class', 'poop');
    s.appendChild(art.cloneNode(true));
    return s;
  };
  const place = (el, x, y, rot, s) => {
    el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${rot}deg) scale(${s})`;
  };

  function throwPoop() {
    const r = btn.getBoundingClientRect();
    const sx = r.left + r.width / 2, sy = r.top + r.height / 2;
    const tx = rnd(.14, .86) * innerWidth;
    const ty = Math.max(140, rnd(.2, .62) * innerHeight);
    const cx = (sx + tx) / 2 + rnd(-50, 50);
    const cy = Math.min(sy, ty) - rnd(220, 340);
    const dur = rnd(700, 880);
    const spin = rnd(360, 540) * (Math.random() < .5 ? -1 : 1);

    const seq = ++flight;
    const head = poopSvg();
    place(head, sx, sy, 0, .45);
    stage.appendChild(head);

    const t0 = performance.now();
    requestAnimationFrame(function frame(now) {
      const p = Math.min(1, (now - t0) / dur), e = p * p, u = 1 - e;
      const x = u * u * sx + 2 * u * e * cx + e * e * tx;
      const y = u * u * sy + 2 * u * e * cy + e * e * ty;
      if (seq === flight) { watching = now + 1100; look({clientX:x,clientY:y},true); }
      place(head, x, y, spin * e, .45 + .55 * e);
      if (p < 1) requestAnimationFrame(frame);
      else {
        head.remove();
        if (reduced.matches) return;
        splat(tx,ty);
        restart(badge,'bump');
        setTimeout(() => { if (seq === flight) { watching = 0; pointer ? look(pointer) : rest(); } },1100);
      }
    });
  }

  /* 不规则溅渍轮廓 */
  function splatPath(R) {
    const n = 9 + Math.floor(rnd(0, 4));
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(-.12, .12);
      const a2 = a + (Math.PI * 2 / n) * rnd(.35, .65);
      const r1 = R * rnd(.6, .82), r2 = R * rnd(1.3, 2);
      pts.push([Math.cos(a) * r1, Math.sin(a) * r1], [Math.cos(a2) * r2, Math.sin(a2) * r2]);
    }
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let d = '';
    const m = pts.length;
    for (let i = 0; i < m; i++) {
      const p = pts[i], q = pts[(i + 1) % m], c = mid(p, q);
      d += (i ? '' : `M${c[0].toFixed(1)} ${c[1].toFixed(1)}`) +
        `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`;
    }
    return d + 'Z';
  }

  /* 砸开：溅渍 + 往下淌 + 冲击环 + 飞溅的小点 + 轻微震屏 */
  function splat(x, y) {
    const R = rnd(62, 84), S = R * 4.6;
    const wrap = document.createElement('div');
    wrap.className = 'splat';
    wrap.style.cssText = `left:${x}px;top:${y}px;width:${S}px;height:${S}px;margin:${-S / 2}px 0 0 ${-S / 2}px`;
    let html = '';
    for (let i = 0; i < 3; i++) {
      html += `<i class="drip" style="left:calc(50% + ${rnd(-R * .4, R * .4)}px);width:${(R * .26).toFixed(1)}px;margin-left:${(-R * .13).toFixed(1)}px;height:${rnd(44, 64)}%;animation-delay:${rnd(.25, .7)}s"></i>`;
    }
    html += `<svg viewBox="${-S / 2} ${-S / 2} ${S} ${S}"><path d="${splatPath(R)}" fill="url(#splatGrad)"/>`;
    for (const [gx, gy, rx, ry, rot] of [[-.26, -.24, .2, .075, -38], [.06, -.42, .11, .045, -12], [-.44, .1, .07, .035, -62]]) {
      const cx = R * gx, cy = R * gy;
      html += `<ellipse class="gloss" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(R * rx).toFixed(1)}" ry="${(R * ry).toFixed(1)}" transform="rotate(${rot} ${cx.toFixed(1)} ${cy.toFixed(1)})"/>`;
    }
    wrap.innerHTML = html + '</svg>';
    const stains = stage.querySelectorAll('.splat');
    if (stains.length >= 6) stains[0].remove();
    stage.appendChild(wrap);
    wrap.querySelector('svg').animate([{transform:'scale(.36) rotate(9deg)'},{transform:'scale(1.1) rotate(-2deg)',offset:.58},{transform:'scale(1)'}],350);
    setTimeout(() => wrap.remove(), 3100);

    const ring = document.createElement('i');
    ring.className = 'ring';
    ring.style.cssText = `left:${x}px;top:${y}px;width:${R * 1.5}px;height:${R * 1.5}px;margin:${-R * .75}px 0 0 ${-R * .75}px`;
    stage.appendChild(ring);
    once(ring, () => ring.remove());

    for (let i = 0; i < 18; i++) spawn(x, y);
    if (performance.now() - lastShake < 300) return;
    lastShake = performance.now();
    article.animate([[0,0],[-3,2],[2,-2],[-1,1],[1,0],[0,0]].map(([x,y]) => ({ transform: `translate(${x}px,${y}px)` })), 320);
  }

  const parts = [];
  let ticking = false, last = 0;
  function spawn(x, y) {
    const el = document.createElement('i');
    el.className = 'drop';
    el.style.width = el.style.height = rnd(8, 22) + 'px';
    const a = rnd(0, Math.PI * 2), v = rnd(340, 1180);
    const p = { el, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 160, life: rnd(.6, 1.1), t: 0 };
    draw(p);
    stage.appendChild(el);
    parts.push(p);
    if (!ticking) { ticking = true; last = performance.now(); requestAnimationFrame(tick); }
  }
  function draw(p) {
    const k = p.t / p.life, s = 1 - .45 * k;
    const stretch = 1 + Math.min(.8, Math.hypot(p.vx, p.vy) / 1400);
    p.el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-50%) rotate(${Math.atan2(p.vy, p.vx)}rad) scale(${s * stretch},${s})`;
    p.el.style.opacity = k < .6 ? 1 : 1 - (k - .6) / .4;
  }
  function tick(now) {
    const dt = Math.min(.032, (now - last) / 1000);
    last = now;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt;
      if (p.t >= p.life) { p.el.remove(); parts.splice(i, 1); continue; }
      p.vx *= 1 - 1.6 * dt;
      p.vy += 2400 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      draw(p);
    }
    if (parts.length) requestAnimationFrame(tick);
    else ticking = false;
  }

  /* 按钮旁飘出 +1 */
  function plusOne() {
    const r = btn.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'plus-one';
    el.textContent = '+1';
    el.style.left = r.left - 34 + rnd(-6, 6) + 'px';
    el.style.top = r.top - 22 + 'px';
    stage.appendChild(el);
    once(el, () => el.remove());
  }

  /* 鼠标靠近时眼睛跟着转，悬停时身体朝鼠标倾斜 */
  const look = (e, tracking = false) => {
    if (reduced.matches) return;
    if (!tracking) { pointer=e; if (performance.now() < watching) return; }
    const r = btn.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy) || 1;
    const k = tracking ? 1 : Math.max(0, Math.min(1, 1 - (d - r.width / 2) / 220));
    const ux = dx / d, uy = dy / d;
    const s = btn.style;
    s.setProperty('--px', (ux * 2.4 * k).toFixed(2) + 'px');
    s.setProperty('--py', (uy * (uy > 0 ? 1.5 : 2.1) * k).toFixed(2) + 'px');
    s.setProperty('--lx', (ux * 2 * k).toFixed(2) + 'px');
    s.setProperty('--ly', (uy * 1.6 * k).toFixed(2) + 'px');
    s.setProperty('--lean', Math.max(-9, Math.min(9, dx / 3.4)).toFixed(2) + 'deg');
  };
  const rest = () => {
    pointer = null;
    for (const p of ['--px', '--py', '--lx', '--ly']) btn.style.setProperty(p, '0px');
    btn.style.setProperty('--lean', '0deg');
  };
  let gazeFrame;
  addEventListener('pointermove', event => {
    pointer = event;
    if (gazeFrame || performance.now() < watching) return;
    gazeFrame = requestAnimationFrame(() => { gazeFrame = 0; if (pointer) look(pointer); });
  }, {passive:true,signal});
  document.documentElement.addEventListener('pointerleave', rest, {signal});

  const status = root.querySelector('[role=status]');
  const increment = await counter(id,(value,message) => {
    if (value !== null) {
      badge.textContent = value || '';
      btn.setAttribute('aria-label','扔大便，已投掷 ' + value + ' 次');
    }
    if (message !== undefined) status.textContent = message;
  },signal);
  btn.addEventListener('click', () => {
    increment();
    const now = performance.now();
    if (reduced.matches || now - lastLaunch < 100 || stage.querySelectorAll('.poop').length >= 8) return;
    lastLaunch = now;
    restart(btn,'launch');
    const box = btn.getBoundingClientRect();
    const ring = document.createElement('i');
    ring.className = 'ring';
    ring.style.cssText = 'width:36px;height:36px;left:'+(box.left+14)+'px;top:'+(box.top+14)+'px';
    stage.append(ring);
    once(ring,()=>ring.remove());
    plusOne();
    throwPoop();
  });
  return host;
}
