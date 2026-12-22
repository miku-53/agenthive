// SVG 图表引擎：bar / line / pie 三种图，纯字符串拼接，零依赖。
// 图表元素带 class（ah-*），配色随前端明暗主题的 CSS 变化。

const PALETTE = ['#5b8cff', '#8b5cf6', '#3ecf8e', '#f0a35e', '#ef6a6a', '#38bdf8'];

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function niceMax(v) {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return n * exp;
}

function fmt(v) {
  if (Math.abs(v) >= 1000) return (v / 1000).toFixed(v % 1000 === 0 ? 0 : 1) + 'k';
  return String(Number(v.toFixed(2)));
}

function barChart(title, data, unit) {
  const W = 660, H = 340, L = 52, R = 16, T = 40, B = 42;
  const iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(...data.map((d) => d.value)) * 1.1);
  const bw = Math.min(64, (iw / data.length) * 0.6);
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const y = T + ih - (ih * i) / 4;
    g += '<line class="ah-grid" x1="' + L + '" y1="' + y + '" x2="' + (W - R) + '" y2="' + y + '"/>';
    g += '<text class="ah-tick" x="' + (L - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + fmt((max * i) / 4) + '</text>';
  }
  let bars = '';
  data.forEach((d, i) => {
    const cx = L + (iw / data.length) * (i + 0.5);
    const h = (d.value / max) * ih;
    const x = cx - bw / 2, y = T + ih - h;
    bars += '<rect class="ah-bar" x="' + x + '" y="' + y + '" width="' + bw + '" height="' + Math.max(h, 2) + '" rx="6" fill="' + PALETTE[i % PALETTE.length] + '"/>';
    bars += '<text class="ah-val" x="' + cx + '" y="' + (y - 6) + '" text-anchor="middle">' + fmt(d.value) + '</text>';
    bars += '<text class="ah-cat" x="' + cx + '" y="' + (T + ih + 20) + '" text-anchor="middle">' + esc(d.label) + '</text>';
  });
  return wrap(W, H, title, unit, g + bars);
}

function lineChart(title, data, unit) {
  const W = 660, H = 340, L = 52, R = 20, T = 40, B = 42;
  const iw = W - L - R, ih = H - T - B;
  const max = niceMax(Math.max(...data.map((d) => d.value)) * 1.1);
  const px = (i) => (data.length === 1 ? L + iw / 2 : L + (iw * i) / (data.length - 1));
  const py = (v) => T + ih - (v / max) * ih;
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const y = T + ih - (ih * i) / 4;
    g += '<line class="ah-grid" x1="' + L + '" y1="' + y + '" x2="' + (W - R) + '" y2="' + y + '"/>';
    g += '<text class="ah-tick" x="' + (L - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + fmt((max * i) / 4) + '</text>';
  }
  const pts = data.map((d, i) => [px(i), py(d.value)]);
  const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  let marks = '';
  data.forEach((d, i) => {
    marks += '<circle class="ah-dot" cx="' + pts[i][0] + '" cy="' + pts[i][1] + '" r="4" fill="' + PALETTE[0] + '"/>';
    marks += '<text class="ah-val" x="' + pts[i][0] + '" y="' + (pts[i][1] - 10) + '" text-anchor="middle">' + fmt(d.value) + '</text>';
    marks += '<text class="ah-cat" x="' + pts[i][0] + '" y="' + (T + ih + 20) + '" text-anchor="middle">' + esc(d.label) + '</text>';
  });
  const line = '<path class="ah-line" d="' + path + '" fill="none" stroke="' + PALETTE[0] + '" stroke-width="2.5"/>';
  return wrap(W, H, title, unit, g + line + marks);
}

function pieChart(title, data, unit) {
  const W = 660, H = 340, cx = 200, cy = 185, r = 118;
  const total = data.reduce((n, d) => n + Math.max(d.value, 0), 0) || 1;
  let angle = -Math.PI / 2;
  let slices = '', legend = '';
  data.forEach((d, i) => {
    const frac = Math.max(d.value, 0) / total;
    const a2 = angle + frac * Math.PI * 2;
    const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
    const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
    const large = frac > 0.5 ? 1 : 0;
    if (frac > 0.999) {
      slices += '<circle class="ah-bar" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + PALETTE[i % PALETTE.length] + '"/>';
    } else if (frac > 0.0001) {
      slices += '<path class="ah-bar" d="M' + cx + ' ' + cy + ' L' + x1.toFixed(2) + ' ' + y1.toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x2.toFixed(2) + ' ' + y2.toFixed(2) + ' Z" fill="' + PALETTE[i % PALETTE.length] + '"/>';
    }
    const lx = 372, ly = 78 + i * 32;
    legend += '<rect x="' + lx + '" y="' + (ly - 10) + '" width="14" height="14" rx="3" fill="' + PALETTE[i % PALETTE.length] + '"/>';
    legend += '<text class="ah-cat" x="' + (lx + 22) + '" y="' + ly + '">' + esc(d.label) + '（' + (frac * 100).toFixed(1) + '%）</text>';
    angle = a2;
  });
  return wrap(W, H, title, unit, slices + legend);
}

function wrap(W, H, title, unit, inner) {
  const unitSuffix = unit && title.indexOf(unit) < 0 ? '（' + esc(unit) + '）' : '';
  return '<svg class="ah-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(title) + '">'
    + '<text class="ah-title" x="' + (W / 2) + '" y="24" text-anchor="middle">' + esc(title) + unitSuffix + '</text>'
    + inner
    + '</svg>';
}

// 入口：type ∈ bar | line | pie
function renderChart({ type = 'bar', title = '图表', data = [], unit = '', id = '' }) {
  const clean = data
    .map((d) => ({ label: String(d.label || ''), value: Number(d.value) }))
    .filter((d) => d.label && Number.isFinite(d.value));
  if (clean.length < 2) return { ok: false, error: '图表至少需要 2 个有效数据点' };
  const t = ['bar', 'line', 'pie'].includes(type) ? type : 'bar';
  const svg = t === 'pie' ? pieChart(title, clean, unit)
    : t === 'line' ? lineChart(title, clean, unit)
    : barChart(title, clean, unit);
  return { ok: true, type: t, title, unit, data: clean, svg, id };
}

module.exports = { renderChart };
