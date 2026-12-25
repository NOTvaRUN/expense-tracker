// Lightweight, dependency-free SVG charts. All charts animate via CSS classes in styles.css.
let uidCounter = 0;
const gid = (p) => `${p}${++uidCounter}`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const escText = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function ring(pct, { size = 58, stroke = 6, color = 'var(--mint)', track = 'rgba(5,2,20,.5)', cls = '' } = {}) {
  const r = (size - stroke) / 2, c = size / 2, C = 2 * Math.PI * r;
  const p = clamp(pct, 0, 100);
  return `<svg class="ring ${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>
    <circle class="ring-val" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}"
      stroke-linecap="round" stroke-dasharray="${C}" style="--c:${C};stroke-dashoffset:${C * (1 - p / 100)}"
      ${p === 0 ? 'stroke-opacity="0"' : ''} transform="rotate(-90 ${c} ${c})"/>
  </svg>`;
}

export function donut(segments, { size = 190, stroke = 24, center = '' } = {}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = (size - stroke) / 2, c = size / 2, C = 2 * Math.PI * r;
  let acc = 0;
  const gap = segments.length > 1 ? 3 : 0;
  const segs = total > 0 ? segments.map((s, i) => {
    const len = (s.value / total) * C;
    const el = `<circle class="donut-seg" style="--d:${i * 90}ms" cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${s.color}"
      stroke-width="${stroke}" stroke-dasharray="${Math.max(len - gap, 0.5)} ${C}" stroke-dashoffset="${-acc}" transform="rotate(-90 ${c} ${c})"/>`;
    acc += len;
    return el;
  }).join('') : '';
  return `<div class="donut" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
      <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="${stroke}"/>${segs}
    </svg><div class="donut-center">${center}</div></div>`;
}

// Grouped bars: budget vs spent per sprint.
export function bars(data, { fmt = String } = {}) {
  const W = 340, H = 200, pl = 6, pr = 6, pt = 18, pb = 30;
  const max = Math.max(1, ...data.flatMap((d) => [d.budget, d.spent])) * 1.12;
  const gw = (W - pl - pr) / Math.max(data.length, 1);
  const bw = Math.min(16, gw * 0.28);
  const y = (v) => H - pb - (v / max) * (H - pt - pb);
  const g1 = gid('gb'), g2 = gid('gs'), g3 = gid('gr');
  const grid = [0.25, 0.5, 0.75, 1].map((f) => `<line x1="${pl}" x2="${W - pr}" y1="${y(max * f / 1.12)}" y2="${y(max * f / 1.12)}" class="gridline"/>`).join('');
  const body = data.map((d, i) => {
    const cx = pl + gw * i + gw / 2;
    const over = d.spent > d.budget;
    return `<g style="--d:${i * 70}ms">
      <rect class="bar" x="${cx - bw - 2}" y="${y(d.budget)}" width="${bw}" height="${Math.max(H - pb - y(d.budget), 0)}" rx="4" fill="url(#${g1})"/>
      <rect class="bar" x="${cx + 2}" y="${y(d.spent)}" width="${bw}" height="${Math.max(H - pb - y(d.spent), 0)}" rx="4" fill="url(#${over ? g3 : g2})"/>
      <text x="${cx}" y="${H - 12}" class="axis" text-anchor="middle">${escText(d.label)}</text>
      ${d.active ? `<circle cx="${cx}" cy="${H - 3}" r="2.5" fill="var(--gold)"/>` : ''}
    </g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Budget versus spent per sprint">
    <defs>
      <linearGradient id="${g1}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b7bff" stop-opacity=".9"/><stop offset="1" stop-color="#8b7bff" stop-opacity=".25"/></linearGradient>
      <linearGradient id="${g2}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3ef0b0"/><stop offset="1" stop-color="#3ef0b0" stop-opacity=".3"/></linearGradient>
      <linearGradient id="${g3}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff4d6d"/><stop offset="1" stop-color="#ff4d6d" stop-opacity=".3"/></linearGradient>
    </defs>${grid}${body}
    <text x="${W - pr}" y="11" class="axis" text-anchor="end">max ${escText(fmt(max / 1.12))}</text>
  </svg>`;
}

// Savings per sprint, positive (green) or negative (red) around a zero line.
export function savingsBars(data, { fmt = String, color = 'var(--mint)', label = 'Savings per sprint' } = {}) {
  const hi = Math.max(0, ...data.map((d) => d.value)), lo = Math.min(0, ...data.map((d) => d.value));
  const W = 340, pl = 6, pr = 6, pt = 18, pb = lo < 0 ? 40 : 26, H = 170 + (lo < 0 ? 14 : 0);
  const span = (hi - lo) || 1;
  const y = (v) => pt + ((hi - v) / span) * (H - pt - pb);
  const gw = (W - pl - pr) / Math.max(data.length, 1), bw = Math.min(24, gw * 0.5);
  const body = data.map((d, i) => {
    const cx = pl + gw * i + gw / 2, top = Math.min(y(d.value), y(0)), h = Math.max(Math.abs(y(d.value) - y(0)), 1.5);
    const pos = d.value >= 0;
    return `<g style="--d:${i * 70}ms">
      <rect class="bar ${pos ? '' : 'bar-down'}" x="${cx - bw / 2}" y="${top}" width="${bw}" height="${h}" rx="4" fill="${pos ? color : 'var(--danger)'}" opacity=".9"/>
      <text x="${cx}" y="${pos ? top - 5 : top + h + 11}" class="axis val" text-anchor="middle">${escText(fmt(d.value))}</text>
      <text x="${cx}" y="${H - 6}" class="axis" text-anchor="middle">${escText(d.label)}</text>
    </g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}"   role="img" aria-label="${escText(label)}">
    <line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" class="gridline strong"/>${body}</svg>`;
}

// Burn-up chart: cumulative spend vs the ideal even pace.
export function burn({ days, budget, cumulative, fmt = String, showIdeal = true }) {
  const W = 340, H = 190, pl = 8, pr = 8, pt = 22, pb = 24;
  const last = cumulative.length ? cumulative[cumulative.length - 1] : 0;
  const max = Math.max(budget, last, 1) * 1.1;
  const x = (i) => pl + (i / Math.max(days, 1)) * (W - pl - pr);
  const y = (v) => H - pb - (v / max) * (H - pt - pb);
  const pts = [[0, 0], ...cumulative.map((v, i) => [i + 1, v])];
  const line = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(pts[pts.length - 1][0]).toFixed(1)} ${y(0)} L${x(0)} ${y(0)} Z`;
  const ga = gid('ga'), gl = gid('gl');
  const over = last > budget;
  const lastPt = pts[pts.length - 1];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending pace">
    <defs>
      <linearGradient id="${ga}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${over ? '#ff4d6d' : '#3ef0b0'}" stop-opacity=".35"/><stop offset="1" stop-color="${over ? '#ff4d6d' : '#3ef0b0'}" stop-opacity="0"/></linearGradient>
      <linearGradient id="${gl}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3ef0b0"/><stop offset="1" stop-color="${over ? '#ff4d6d' : '#f5d77a'}"/></linearGradient>
    </defs>
    <line x1="${pl}" x2="${W - pr}" y1="${y(budget)}" y2="${y(budget)}" class="gridline budget"/>
    <text x="${W - pr}" y="${y(budget) - 6}" class="axis" text-anchor="end">Budget ${escText(fmt(budget))}</text>
    ${showIdeal ? `<path d="M${x(0)} ${y(0)} L${x(days)} ${y(budget)}" class="ideal" pathLength="1"/>` : ''}
    <path d="${area}" fill="url(#${ga})" class="area"/>
    <path d="${line}" fill="none" stroke="url(#${gl})" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" class="draw" pathLength="1"/>
    <circle cx="${x(lastPt[0])}" cy="${y(lastPt[1])}" r="5" class="pulse-dot" fill="${over ? '#ff4d6d' : '#f5d77a'}"/>
    <text x="${pl}" y="${H - 6}" class="axis">Day 1</text>
    <text x="${W - pr}" y="${H - 6}" class="axis" text-anchor="end">Day ${days}</text>
  </svg>`;
}

export function gauge(score, { min = 300, max = 900 } = {}) {
  const pct = score == null ? 0 : clamp((score - min) / (max - min), 0, 1);
  const g = gid('gg');
  const ticks = Array.from({ length: 21 }, (_, i) => {
    const a = Math.PI - (Math.PI * i) / 20, major = i % 5 === 0;
    const r1 = major ? 111 : 114, r2 = 119;
    return `<line x1="${(120 + r1 * Math.cos(a)).toFixed(1)}" y1="${(125 - r1 * Math.sin(a)).toFixed(1)}" x2="${(120 + r2 * Math.cos(a)).toFixed(1)}" y2="${(125 - r2 * Math.sin(a)).toFixed(1)}" class="gauge-tick ${major ? 'major' : ''}"/>`;
  }).join('');
  const knob = score == null ? '' : `<g class="gauge-knob" style="--a:${(pct * 180).toFixed(1)}deg">
      <circle cx="20" cy="125" r="12" fill="#fff"/><circle cx="20" cy="125" r="6.5" fill="${mix(pct)}"/></g>`;
  return `<svg class="gauge" viewBox="0 0 240 140" aria-hidden="true">
    <defs><linearGradient id="${g}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#ff4d6d"/><stop offset=".5" stop-color="#ffb547"/><stop offset="1" stop-color="#2df5a6"/>
    </linearGradient></defs>
    ${ticks}
    <path d="M20 125 A100 100 0 0 1 220 125" fill="none" stroke="rgba(5,2,20,.55)" stroke-width="20" stroke-linecap="round"/>
    <path d="M20 125 A100 100 0 0 1 220 125" fill="none" stroke="url(#${g})" stroke-width="16" stroke-linecap="round"
      pathLength="100" stroke-dasharray="100" class="gauge-val" style="stroke-dashoffset:${100 - pct * 100}" ${score == null ? 'stroke-opacity="0"' : ''}/>
    ${knob}
  </svg>`;
}

// Colour along the red → amber → green gauge at 0–1.
function mix(t) {
  const stops = [[255, 77, 109], [255, 181, 71], [45, 245, 166]];
  const s = t < 0.5 ? 0 : 1, f = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const c = stops[s].map((v, i) => Math.round(v + (stops[s + 1][i] - v) * f));
  return `rgb(${c.join(',')})`;
}
