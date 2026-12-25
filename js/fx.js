// Visual + audio effects: confetti, odometer numbers, flying XP orbs, overlays, sounds, starfield, ripples.
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------------------------- confetti --------------------------------- */
const canvas = document.getElementById('confetti');
const ctx = canvas.getContext('2d');
let particles = [];
let running = false;
const COLORS = ['#ffd54a', '#2df5a6', '#8b7bff', '#ff6bd5', '#4cc9ff', '#ffffff', '#ff8a4c'];

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function spawn(x, y, angle, spread, speed, count) {
  for (let i = 0; i < count; i++) {
    const a = angle + (Math.random() - 0.5) * spread, v = speed * (0.55 + Math.random() * 0.6);
    const r = Math.random();
    particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      w: 6 + Math.random() * 7, h: 4 + Math.random() * 6,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.35,
      c: COLORS[(Math.random() * COLORS.length) | 0], life: 0, max: 170 + Math.random() * 90,
      shape: r < 0.22 ? 'circle' : r < 0.36 ? 'star' : 'rect', wob: Math.random() * 10,
    });
  }
}

// Burst from a point (x/y are 0–1 viewport fractions), or fire two cannons from the bottom corners.
export function confetti({ count = 160, x = 0.5, y = 0.35, cannons = false } = {}) {
  if (reduceMotion()) return;
  resize();
  if (cannons) {
    spawn(0, innerHeight, -Math.PI / 3, 0.7, 20, count / 2);
    spawn(innerWidth, innerHeight, (-Math.PI * 2) / 3, 0.7, 20, count / 2);
  } else spawn(innerWidth * x, innerHeight * y, -Math.PI / 2, Math.PI * 2, 11, count);
  if (!running) { running = true; requestAnimationFrame(tick); }
}

function star(c, s) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 ? s * 0.45 : s, a = (i * Math.PI) / 5 - Math.PI / 2;
    c.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  c.closePath(); c.fill();
}

function tick() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  particles = particles.filter((p) => p.life < p.max && p.y < innerHeight + 60);
  for (const p of particles) {
    p.life++; p.vy += 0.32; p.vx *= 0.985; p.vy *= 0.985;
    p.x += p.vx + Math.sin((p.life + p.wob) / 9) * 0.6; p.y += p.vy; p.r += p.vr;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, (p.max - p.life) / 40));
    ctx.translate(p.x, p.y); ctx.rotate(p.r);
    ctx.fillStyle = p.c;
    if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.h / 1.5, 0, Math.PI * 2); ctx.fill(); }
    else if (p.shape === 'star') star(ctx, p.w * 0.75);
    else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.life / 7)));
    ctx.restore();
  }
  if (particles.length) requestAnimationFrame(tick);
  else { running = false; ctx.clearRect(0, 0, innerWidth, innerHeight); }
}
addEventListener('resize', () => { if (running) resize(); });

/* ------------------------------ floating effects ----------------------------- */
const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r]; };

// Gold coins that pop out of an element.
export function coinBurst(el, { n = 10 } = {}) {
  if (reduceMotion() || !el) return;
  const [cx, cy] = center(el);
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span');
    s.className = 'coin-fx';
    s.style.left = `${cx}px`; s.style.top = `${cy}px`;
    document.body.appendChild(s);
    const dx = (Math.random() - 0.5) * 220, dy = -90 - Math.random() * 140;
    s.animate([
      { transform: 'translate(-50%,-50%) scale(.3) rotateY(0deg)', opacity: 0 },
      { transform: `translate(calc(-50% + ${dx * 0.6}px), calc(-50% + ${dy}px)) scale(1.1) rotateY(360deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy * 0.2 + 60}px)) scale(.7) rotateY(720deg)`, opacity: 0 },
    ], { duration: 1000 + Math.random() * 400, easing: 'cubic-bezier(.2,.7,.4,1)', delay: i * 22, fill: 'both' }).onfinish = () => s.remove();
  }
}

// Particles that arc from one element into another (e.g. XP orbs into the level badge).
export function flyTo(from, to, { n = 7, cls = 'orb-fx', duration = 720, onArrive, onEach } = {}) {
  if (!from || !to || reduceMotion()) { onArrive?.(); return; }
  const [sx, sy] = center(from), [ex, ey] = center(to);
  const dx = ex - sx, dy = ey - sy;
  let arrived = 0;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span');
    s.className = cls;
    s.style.left = `${sx}px`; s.style.top = `${sy}px`;
    document.body.appendChild(s);
    const cx = (Math.random() - 0.5) * 220, cy = -80 - Math.random() * 120;
    const frames = [];
    for (let k = 0; k <= 12; k++) {
      const t = k / 12, u = 1 - t;
      const x = 2 * u * t * cx + t * t * dx, y = 2 * u * t * cy + t * t * dy;
      frames.push({ transform: `translate(${x}px, ${y}px) scale(${t < 0.2 ? 0.4 + t * 3.5 : 1.1 - t * 0.6})`, opacity: t < 0.08 ? t * 12 : 1 });
    }
    s.animate(frames, { duration: duration + Math.random() * 220, delay: i * 55, easing: 'cubic-bezier(.45,0,.7,1)', fill: 'both' }).onfinish = () => {
      s.remove();
      arrived++;
      if (arrived === 1) onArrive?.();
      onEach?.(arrived);
    };
  }
}

// Rising text such as "−₹50" damage numbers or "+2 XP".
export function floatText(el, text, { cls = '', dy = 0 } = {}) {
  if (!el) return;
  const [cx, , r] = center(el);
  const t = document.createElement('span');
  t.className = `float-fx ${cls}`;
  t.textContent = text;
  t.style.left = `${cx}px`; t.style.top = `${r.top + r.height * 0.35 + dy}px`;
  document.body.appendChild(t);
  if (reduceMotion()) { setTimeout(() => t.remove(), 1200); return; }
  t.animate([
    { transform: 'translate(-50%, 0) scale(.4)', opacity: 0 },
    { transform: 'translate(-50%, -30px) scale(1.3)', opacity: 1, offset: 0.22 },
    { transform: 'translate(-50%, -44px) scale(1)', opacity: 1, offset: 0.6 },
    { transform: 'translate(-50%, -78px) scale(.9)', opacity: 0 },
  ], { duration: 1400, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }).onfinish = () => t.remove();
}

// Full-screen vignette flash: "danger" (red), "gold", "unp" (violet).
export function flash(kind = 'danger') {
  if (reduceMotion()) return;
  const f = document.createElement('div');
  f.className = `flash ${kind}`;
  document.body.appendChild(f);
  f.addEventListener('animationend', () => f.remove());
}

// Restart a one-shot CSS animation class.
export function replay(el, cls, ms = 700) {
  if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ms);
}

/* ---------------------------------- numbers ---------------------------------- */
// Animate every [data-count] element inside root from 0 to its value.
export function countUp(root, format) {
  root.querySelectorAll('[data-count]').forEach((el) => {
    const to = Number(el.dataset.count) || 0;
    const fmt = el.dataset.fmt === 'int' ? (v) => Math.round(v).toLocaleString() : el.dataset.fmt === 'pct' ? (v) => `${Math.round(v)}%` : format;
    if (reduceMotion() || !to) { el.textContent = fmt(to); return; }
    const start = performance.now(), dur = 1000;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(t === 1 ? to : Math.round(to * e));
      if (t < 1) requestAnimationFrame(step);
      else replay(el, 'bump', 500);
    };
    requestAnimationFrame(step);
  });
}

// Slot-machine digits. Rolls from `from` (same place values) or spins up from zero.
export function odometer(el, value, format, from = null) {
  const target = format(value);
  el.setAttribute('aria-label', target);
  const prevDigits = from == null ? [] : [...format(from)].filter((c) => /\d/.test(c)).reverse();
  const chars = [...target];
  const total = chars.filter((c) => /\d/.test(c)).length;
  let place = total;
  const cells = '0123456789'.split('').map((d) => `<i>${d}</i>`).join('');
  el.innerHTML = chars.map((c) => {
    if (!/\d/.test(c)) return `<span class="odo-c" aria-hidden="true">${esc(c)}</span>`;
    place--;
    const n = Number(c);
    const start = from == null ? 0 : Number(prevDigits[place] ?? 0);
    const end = from == null ? n + 10 : n >= start ? n : n + 10;
    return `<span class="odo-d" aria-hidden="true"><span class="odo-s" data-from="${start}" data-to="${end}" data-p="${total - 1 - place}">${cells}${cells}</span></span>`;
  }).join('');
  const strips = [...el.querySelectorAll('.odo-s')];
  strips.forEach((s) => {
    const a = Number(s.dataset.from), b = Number(s.dataset.to), p = Number(s.dataset.p);
    s.style.transform = `translateY(${-b * 1.1}em)`;
    if (a === b || reduceMotion()) return;
    s.animate([{ transform: `translateY(${-a * 1.1}em)` }, { transform: `translateY(${-b * 1.1}em)` }], {
      duration: (from == null ? 900 : 650) + p * 130, delay: from == null ? 120 : 0,
      easing: 'cubic-bezier(.15,.9,.25,1.04)', fill: 'backwards',
    });
  });
}

/* ------------------------------ spotlight overlay ---------------------------- */
// Full-screen "LEVEL UP!" / "BADGE UNLOCKED" moments, shown one at a time.
const spotQueue = [];
let spotBusy = false;
const idleWaiters = [];

export function spotlight(opts) {
  spotQueue.push(opts);
  if (!spotBusy) nextSpot();
}

// Resolves once every queued spotlight has been shown and dismissed.
export const spotlightIdle = () => (spotBusy || spotQueue.length ? new Promise((r) => idleWaiters.push(r)) : Promise.resolve());

function nextSpot() {
  const o = spotQueue.shift();
  if (!o) { spotBusy = false; idleWaiters.splice(0).forEach((r) => r()); return; }
  spotBusy = true;
  const el = document.createElement('div');
  el.className = `spot${o.kind ? ` spot-${o.kind}` : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', o.label || o.eyebrow);
  el.tabIndex = -1;
  const letters = [...o.eyebrow].map((ch, i) => `<span style="--n:${i}">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('');
  el.innerHTML = `<div class="spot-rays" aria-hidden="true"></div><div class="spot-glow" aria-hidden="true"></div>
    <div class="spot-card">
      <div class="spot-eyebrow">${letters}</div>
      <div class="spot-art">${o.art}</div>
      <div class="spot-title">${o.title}</div>
      ${o.sub ? `<div class="spot-sub">${o.sub}</div>` : ''}
      <div class="spot-tap">Tap to continue</div>
    </div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  el.focus({ preventScroll: true });
  o.onShow?.();
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    el.classList.remove('show');
    setTimeout(() => { el.remove(); nextSpot(); }, 380);
  };
  const timer = setTimeout(close, o.duration || 4500);
  // Ignore taps in the first moments so the overlay isn't dismissed by an accidental double tap.
  const born = performance.now();
  el.addEventListener('click', () => { if (performance.now() - born > 450) close(); });
  el.addEventListener('keydown', (e) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); close(); } });
}

/* ----------------------------------- sound ----------------------------------- */
// Tiny chiptune synth — no audio files needed, works offline.
let actx = null, master = null, soundOn = true, gestured = false;
export const setSound = (on) => { soundOn = !!on; };

function audio() {
  if (!gestured) return null;
  if (!actx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    actx = new C();
    master = actx.createGain();
    master.gain.value = 0.2;
    master.connect(actx.destination);
  }
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}

function tone(freq, at, dur, { type = 'sine', vol = 0.4, slide = null } = {}) {
  const t0 = actx.currentTime + at + 0.01;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.03);
}

const SOUNDS = {
  tab: () => tone(620, 0, 0.07, { type: 'triangle', vol: 0.18 }),
  pop: () => tone(330, 0, 0.1, { type: 'sine', vol: 0.3, slide: 760 }),
  coin: () => { tone(988, 0, 0.08, { type: 'square', vol: 0.13 }); tone(1319, 0.07, 0.3, { type: 'square', vol: 0.13 }); },
  xp: () => [784, 988, 1319].forEach((f, i) => tone(f, i * 0.05, 0.14, { type: 'triangle', vol: 0.22 })),
  warn: () => { tone(523, 0, 0.12, { type: 'triangle', vol: 0.3 }); tone(415, 0.13, 0.2, { type: 'triangle', vol: 0.3 }); },
  alarm: () => { tone(260, 0, 0.2, { type: 'sawtooth', vol: 0.14, slide: 150 }); tone(240, 0.22, 0.3, { type: 'sawtooth', vol: 0.14, slide: 120 }); },
  dice: () => { for (let i = 0; i < 5; i++) tone(260 + Math.random() * 600, i * 0.045, 0.045, { type: 'square', vol: 0.08 }); tone(880, 0.26, 0.18, { type: 'triangle', vol: 0.22 }); },
  levelup: () => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.16, { type: 'square', vol: 0.12 })); tone(1319, 0.38, 0.6, { type: 'square', vol: 0.12 }); tone(1568, 0.38, 0.6, { type: 'triangle', vol: 0.15 }); },
  badge: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, i * 0.07, 0.35, { type: 'triangle', vol: 0.2 })),
  star: (i = 0) => { tone(880 * Math.pow(1.26, i), 0, 0.4, { type: 'triangle', vol: 0.26 }); tone(1760 * Math.pow(1.26, i), 0.03, 0.25, { type: 'sine', vol: 0.12 }); },
  start: () => { tone(200, 0, 0.35, { type: 'sawtooth', vol: 0.06, slide: 1200 }); [659, 784, 1047].forEach((f, i) => tone(f, 0.25 + i * 0.08, 0.2, { type: 'square', vol: 0.11 })); },
  remove: () => tone(520, 0, 0.18, { type: 'triangle', vol: 0.25, slide: 160 }),
};

export function sfx(name, arg) {
  if (!soundOn) return;
  try { if (audio()) SOUNDS[name]?.(arg); } catch { /* audio unavailable */ }
}

/* ----------------------------- ambient + touch ------------------------------- */
export function initFx({ rippleSelector }) {
  const unlock = () => { gestured = true; if (soundOn) audio(); };
  addEventListener('pointerdown', unlock, { once: true, capture: true });
  addEventListener('keydown', unlock, { once: true, capture: true });
  // iOS only applies :active styles when a touch listener exists.
  document.addEventListener('touchstart', () => {}, { passive: true });

  const stars = document.getElementById('stars');
  if (stars && !stars.childElementCount) {
    let html = '';
    for (let i = 0; i < 46; i++) {
      const big = Math.random() < 0.18;
      html += `<i class="${big ? 'b' : ''}" style="left:${(Math.random() * 100).toFixed(2)}%;top:${(Math.random() * 100).toFixed(2)}%;--t:${(2.5 + Math.random() * 4).toFixed(2)}s;--d:${(-Math.random() * 6).toFixed(2)}s"></i>`;
    }
    stars.innerHTML = `${html}<b class="shoot"></b>`;
  }

  document.addEventListener('pointerdown', (e) => {
    if (reduceMotion() || e.button > 0) return;
    const t = e.target.closest(rippleSelector);
    if (!t || t.disabled || /^(SELECT|INPUT|TEXTAREA)$/.test(t.tagName)) return;
    const r = t.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.2;
    const s = document.createElement('span');
    s.className = 'ripple';
    s.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    t.appendChild(s);
    setTimeout(() => s.remove(), 700);
  }, { passive: true });
}
