'use strict';
const C = window.RADWATCH;
const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

async function get(name) {
  const r = await fetch(C.data + name + '?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error(name + ' ' + r.status);
  return r.json();
}

const fmt = {
  usvh: (v) => v == null ? '–' : v.toFixed(3),
  n: (v, d = 1) => v == null || isNaN(v) ? '–' : (+v).toFixed(d),
  ago(ts) {
    const s = Math.round(Date.now() / 1000 - ts);
    if (s < 90) return s + ' s ago';
    if (s < 5400) return Math.round(s / 60) + ' min ago';
    return Math.round(s / 3600) + ' h ago';
  },
  time: (t) => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  date: (t) => new Date(t * 1000).toLocaleDateString([], { day: '2-digit', month: 'short' }),
  full: (t) => new Date(t * 1000).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
};

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1, raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

// series: [{t:[...], y:[...], color, width, kind:'line'|'band', y2:[...]}]
function chart(host, series, opt) {
  host.innerHTML = '';
  const W = host.clientWidth || 600, H = host.clientHeight || 220;
  const m = { l: 40, r: 10, t: 10, b: 24 };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opt.label }, host);
  let t0 = Infinity, t1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of series) s.t.forEach((t, i) => {
    const a = s.y[i], b = s.y2 ? s.y2[i] : a;
    if (a == null) return;
    t0 = Math.min(t0, t); t1 = Math.max(t1, t);
    y0 = Math.min(y0, a, b); y1 = Math.max(y1, a, b);
  });
  if (!isFinite(t0)) { el('text', { x: W / 2, y: H / 2, fill: css('--dim'), 'text-anchor': 'middle' }, svg).textContent = 'no data yet'; return; }
  if (opt.minSpan && t1 - t0 < opt.minSpan) t0 = t1 - opt.minSpan;  // young history: a sensible window, not one dot stretched
  y0 = Math.max(0, Math.floor(y0 * 0.9)); y1 = Math.ceil(y1 * 1.08 + 0.5);
  const X = (t) => m.l + (t - t0) / (t1 - t0 || 1) * (W - m.l - m.r);
  const Y = (v) => H - m.b - (v - y0) / (y1 - y0 || 1) * (H - m.t - m.b);
  for (const v of niceTicks(y0, y1)) {
    el('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), stroke: css('--grid') }, svg);
    el('text', { x: m.l - 6, y: Y(v) + 4, fill: css('--dim'), 'font-size': 11, 'text-anchor': 'end' }, svg).textContent = v;
  }
  const nx = Math.max(2, Math.floor((W - m.l - m.r) / 90));
  let lastLabel = '';
  const xfmt = opt.xfmtShort && t1 - t0 < 2 * 86400 ? opt.xfmtShort : opt.xfmt;
  for (let i = 0; i <= nx; i++) {
    const t = t0 + (t1 - t0) * i / nx, label = xfmt(t);
    if (label === lastLabel) continue;
    lastLabel = label;
    el('text', { x: X(t), y: H - 6, fill: css('--dim'), 'font-size': 11, 'text-anchor': i === 0 ? 'start' : i === nx ? 'end' : 'middle' }, svg)
      .textContent = label;
  }
  if (opt.ref != null && opt.ref > y0 && opt.ref < y1) {
    el('line', { x1: m.l, x2: W - m.r, y1: Y(opt.ref), y2: Y(opt.ref), stroke: css('--cyan'), 'stroke-dasharray': '4 4', opacity: .6 }, svg);
  }
  for (const s of series) {
    if (s.kind === 'band') {
      let up = '', dn = '';
      s.t.forEach((t, i) => { if (s.y[i] != null && s.y2[i] != null) { up += `${X(t)},${Y(s.y2[i])} `; dn = `${X(t)},${Y(s.y[i])} ` + dn; } });
      el('polygon', { points: up + dn, fill: s.color, opacity: .22 }, svg);
    } else {
      let d = '', pen = false;
      s.t.forEach((t, i) => {
        if (s.y[i] == null) { pen = false; return; }
        d += (pen ? 'L' : 'M') + X(t).toFixed(1) + ',' + Y(s.y[i]).toFixed(1); pen = true;
        // a point with no neighbour draws no line: show it as a dot
        if (s.y[i - 1] == null && s.y[i + 1] == null)
          el('circle', { cx: X(t), cy: Y(s.y[i]), r: 2.5, fill: s.color }, svg);
      });
      el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 1.2, 'stroke-linejoin': 'round' }, svg);
    }
  }
  const cur = el('line', { y1: m.t, y2: H - m.b, stroke: css('--orange'), opacity: 0 }, svg);
  const tip = $('tip'), main = series[opt.tipSeries || 0];
  svg.addEventListener('pointermove', (ev) => {
    const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * W / r.width;
    const t = t0 + (x - m.l) / (W - m.l - m.r) * (t1 - t0);
    let best = 0, bd = Infinity;
    main.t.forEach((tt, i) => { const d = Math.abs(tt - t); if (d < bd) { bd = d; best = i; } });
    cur.setAttribute('x1', X(main.t[best])); cur.setAttribute('x2', X(main.t[best])); cur.setAttribute('opacity', 1);
    tip.hidden = false; tip.textContent = opt.tip(best);
    tip.style.left = Math.min(ev.clientX + 12, innerWidth - tip.offsetWidth - 8) + 'px';
    tip.style.top = (ev.clientY - 30) + 'px';
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; cur.setAttribute('opacity', 0); });
}

const times = (d, n) => Array.from({ length: n }, (_, i) => d.start + i * d.step);
function movAvg(a, w) {
  return a.map((_, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - w + 1); j <= i; j++) if (a[j] != null) { s += a[j]; n++; }
    return n ? s / n : null;
  });
}
const valid = (a) => a.filter((v) => v != null);
// mean CPM of the minute rows in [t0, t1); null with fewer than half the minutes
function windowMean(day, t0, t1) {
  if (!day) return null;
  const v = [];
  day.cpm.forEach((c, i) => { const t = day.start + i * day.step; if (c != null && t >= t0 && t < t1) v.push(c); });
  return v.length >= (t1 - t0) / day.step / 2 ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

// Nearest BfS stations, straight from the open-data service (CORS open); refetched every few minutes.
let bfsCache = null, bfsAt = 0;
async function bfs() {
  const B = C.bfs;
  if (!B) return null;
  if (bfsCache && Date.now() - bfsAt < B.refreshMinutes * 60000) return bfsCache;
  const q = encodeURIComponent(`"id" IN (${B.stations.map((s) => `'${s}'`).join(',')})`);
  const r = await fetch(B.url + q);
  if (!r.ok) throw new Error('BfS ' + r.status);
  const [la0, lo0] = B.ref.map((x) => x * Math.PI / 180);
  bfsCache = (await r.json()).features.map((f) => {
    const [lo, la] = f.geometry.coordinates.map((x) => x * Math.PI / 180), p = f.properties;
    const km = 6371 * Math.acos(Math.min(1, Math.sin(la) * Math.sin(la0) + Math.cos(la) * Math.cos(la0) * Math.cos(lo - lo0)));
    return { name: p.name, km, usvh: p.value, t0: Date.parse(p.start_measure) / 1000, t1: Date.parse(p.end_measure) / 1000 };
  }).sort((a, b) => a.km - b.km);
  bfsAt = Date.now();
  return bfsCache;
}

function compare(st, day, f, h1) {
  const tb = $('cmp');
  if (!st) { tb.innerHTML = '<tr><td class="dim">BfS data not reachable right now</td></tr>'; return; }
  const ok = st.filter((s) => s.usvh != null);
  const hour = ok.length ? ok[0] : null;
  const same = hour && f ? windowMean(day, hour.t0, hour.t1) : null;
  // same hour as BfS when we have it, else our last 60 minutes (BfS publishes about an hour late)
  const mine = same ?? h1, when = same != null ? 'same hour' : 'last 60 min';
  const rows = [`<tr class="me"><td>this counter · Wolnzach, attic</td><td class="num dim">${mine != null ? when : ''}</td><td class="num">${mine != null && f ? fmt.usvh(mine * f) : '–'}</td></tr>`];
  for (const s of st) rows.push(`<tr><td>${s.name}</td><td class="num dim">${Math.round(s.km)} km</td><td class="num">${fmt.usvh(s.usvh)}</td></tr>`);
  if (hour) rows.push(`<tr><td class="dim" colspan="3">hour ${fmt.time(hour.t0)}–${fmt.time(hour.t1)}${ok.length ? ' · BfS mean ' + fmt.usvh(mean(ok.map((s) => s.usvh))) : ''}</td></tr>`);
  tb.innerHTML = rows.join('');
}
const mean = (a) => { const v = valid(a); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };

function scale(usvh, baseUsvh) {
  const svg = $('scale'); svg.innerHTML = '';
  const max = 0.5, X = (v) => Math.min(600, v / max * 600);
  el('rect', { x: 0, y: 18, width: X(0.2), height: 14, fill: css('--green'), opacity: .25 }, svg);
  el('rect', { x: X(0.2), y: 18, width: 600 - X(0.2), height: 14, fill: css('--amber'), opacity: .18 }, svg);
  if (baseUsvh) el('line', { x1: X(baseUsvh), x2: X(baseUsvh), y1: 12, y2: 38, stroke: css('--cyan'), 'stroke-dasharray': '3 3' }, svg);
  if (usvh != null) {
    el('rect', { x: X(usvh) - 2, y: 6, width: 4, height: 42, fill: css('--orange') }, svg);
  }
}

function verdict(usvh, base) {
  const v = $('verdict');
  if (usvh == null) { v.textContent = ''; return; }
  let txt = 'normal natural background', cls = 'ok';
  if (base && usvh > base * 2.5 && usvh > 0.25) { txt = 'clearly above this spot\'s normal level'; cls = 'alert'; }
  else if (usvh > 0.25) { txt = 'a bit high, often rain or radon'; cls = 'stale'; }
  v.innerHTML = `<span class="${cls === 'ok' ? '' : cls}" style="color:var(--${cls === 'ok' ? 'green' : cls === 'stale' ? 'amber' : 'red'})">● ${txt}</span>`;
}

async function refresh() {
  try {
    const [L, day, month, year, meta] = await Promise.all(
      ['latest.json', 'day.json', 'month.json', 'year.json', 'meta.json'].map((f) => get(f).catch(() => null)));
    if (!L) throw new Error('no latest.json');
    const f = L.factor || (L.cpm ? L.usvh / L.cpm : null);
    const stale = Date.now() / 1000 - L.ts > C.staleMinutes * 60;
    const st = stale ? 'stale' : (L.status === 'alert' ? 'alert' : 'ok');
    $('status').innerHTML = `<span class="${st}">● ${st === 'ok' ? 'live' : st === 'stale' ? 'no new data for ' + fmt.ago(L.ts).replace(' ago', '') : 'ALERT'}</span>`;
    // headline = 1-hour mean, like the BfS network; the last minute only as a detail
    const now = L.ts + 60, h1 = windowMean(day, now - 3600, now);
    const usvhH = h1 != null && f ? h1 * f : L.usvh;
    $('usvh').textContent = fmt.usvh(usvhH);
    $('cpm').textContent = h1 != null ? fmt.n(h1) : (L.cpm ?? '–');
    $('last').textContent = `${fmt.usvh(L.usvh)} µSv/h · ${L.cpm ?? '–'} cpm`;
    $('updated').textContent = fmt.ago(L.ts);
    const base = meta && meta.baseline_cpm;
    $('baseline').textContent = base ? `${fmt.n(base, 1)} cpm` : 'learning…';
    scale(usvhH, base && f ? base * f : null);
    verdict(usvhH, base && f ? base * f : null);
    bfs().then((st) => compare(st, day, f, h1)).catch(() => compare(null));

    const stats = [];
    if (day) {
      const v = valid(day.cpm);
      stats.push(['24 h mean', `${fmt.n(mean(day.cpm))} cpm`], ['24 h min…max', v.length ? `${Math.min(...v)}…${Math.max(...v)} cpm` : '–']);
      if (f) stats.push(['dose, last 24 h', `${fmt.n(v.reduce((a, b) => a + b, 0) * f / 60, 2)} µSv`]);
    }
    if (month) stats.push(['30 day mean', `${fmt.n(mean(month.mean))} cpm`]);
    if (year && f) {
      const days = valid(year.mean).length;
      stats.push(['dose since start', `${fmt.n(valid(year.mean).reduce((a, b) => a + b, 0) * f * 24 / 1000, 3)} mSv`], ['days recorded', days]);
    }
    $('stats').innerHTML = stats.map(([k, n]) => `<div class="stat"><div class="k">${k}</div><div class="n">${n}</div></div>`).join('');

    if (day) {
      const t = times(day, day.cpm.length), avg = movAvg(day.cpm, 10);
      chart($('c-day'), [
        { t, y: day.cpm, color: css('--green'), width: 1 },
        { t, y: avg, color: css('--orange'), width: 2 },
      ], { label: 'counts per minute, last 24 hours', xfmt: fmt.time, ref: base, minSpan: 3600,
           tip: (i) => `${fmt.time(t[i])}  ${day.cpm[i] ?? '–'} cpm  (10-min avg ${fmt.n(avg[i])})${f && day.cpm[i] != null ? '  ' + fmt.usvh(day.cpm[i] * f) + ' µSv/h' : ''}` });
    }
    if (month) {
      const t = times(month, month.mean.length);
      chart($('c-month'), [
        { t, y: month.mean, y2: month.max, kind: 'band', color: css('--amber') },
        { t, y: month.mean, color: css('--green'), width: 1.2 },
      ], { label: 'last 30 days', xfmt: fmt.date, xfmtShort: fmt.time, minSpan: 6 * 3600, ref: base, tipSeries: 1,
           tip: (i) => `${fmt.full(t[i])}  mean ${fmt.n(month.mean[i])}  max ${month.max[i] ?? '–'} cpm` });
    }
    if (year) {
      const t = times(year, year.mean.length);
      chart($('c-year'), [
        { t, y: year.min, y2: year.max, kind: 'band', color: css('--cyan') },
        { t, y: year.mean, color: css('--green'), width: 1.5 },
      ], { label: 'daily since start', xfmt: fmt.date, minSpan: 7 * 86400, ref: base, tipSeries: 1,
           tip: (i) => `${fmt.date(t[i])}  mean ${fmt.n(year.mean[i])}  ${year.min[i] ?? '–'}…${year.max[i] ?? '–'} cpm` });
    }

    const dev = [['model', L.device?.model], ['firmware', L.device?.fw], ['conversion', f ? `${+f.toPrecision(4)} µSv/h per cpm` : null],
      ['interval', meta?.interval_s ? meta.interval_s + ' s' : null], ['alert level', meta?.alert_cpm ? meta.alert_cpm + ' cpm' : null]];
    const units = { v: 'V', c: '°C', pct: '%', s: 's', cpm: 'cpm', cps: 'cps', usvh: 'µSv/h' };
    for (const [k, v] of Object.entries(L.extra || {})) {
      const m = k.match(/^(.*)_(v|c|pct|s|cpm|cps|usvh)$/);
      const label = (m ? m[1] : k).replace(/_/g, ' ');
      const val = typeof v === 'object' ? JSON.stringify(v) : v;
      dev.push([label, m ? `${val} ${units[m[2]]}` : val]);
    }
    $('device').innerHTML = dev.filter(([, v]) => v != null && v !== '').map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    $('src').textContent = 'last reading ' + fmt.full(L.ts);
  } catch (e) {
    $('status').innerHTML = `<span class="stale">● data not reachable (${e.message})</span>`;
  }
}

refresh();
setInterval(refresh, C.refreshSeconds * 1000);
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(refresh, 300); });
