/* Metal Watch — dashboard app */
(() => {
'use strict';
const CFG = window.MW_CONFIG || {};
const OZ_G = 31.1034768;
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem('mw:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('mw:' + k, JSON.stringify(v)); } catch {} },
};

// ---------- where the data lives ----------
function repoName() {
  if (CFG.repo) return CFG.repo;
  const h = location.hostname;
  if (h.endsWith('.github.io')) return h.split('.')[0] + '/' + (location.pathname.split('/')[1] || '');
  return null;
}
const REPO = repoName();
const SOURCES = REPO ? [`https://raw.githubusercontent.com/${REPO}/main/docs/data/`, './data/'] : ['./data/'];

const ASSETS = {
  gold:   { key: 'g', label: 'Gold',   icon: '🥇', color: '#e8b84a', metal: true },
  silver: { key: 's', label: 'Silver', icon: '🥈', color: '#c9d1dc', metal: true },
  usd:    { key: 'u', label: 'Dollar', icon: '💵', color: '#5fd39a', metal: false },
};

const S = {
  hist: null, latest: null, alerts: [], live: {}, news: null, events: null,
  newsFor: 'all', whyWin: store.get('whyWin', '24h'), newsMax: 12,
  sel: store.get('sel', 'gold'), range: store.get('range', '1M'),
  cur: store.get('cur', 'USD'), unit: store.get('unit', 'oz'), compare: false,
};

// ---------- formatting ----------
const nf = (v, d = 2) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const sgn = (v, d = 2) => v == null ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf(Math.abs(v), d) + '%';
const cls = (v) => v > 0 ? 'up' : v < 0 ? 'down' : '';
const LOC = () => S.latest?.currency || S.hist?.currency || 'MKD';
const DXY = () => (S.latest?.measure || S.hist?.measure) === 'DXY';
const fxOf = (p) => p.l || S.latest?.prices?.local || (DXY() ? 1 : p.u) || 1;
const unitDiv = () => S.unit === 'g' ? OZ_G : S.unit === 'kg' ? OZ_G / 1000 : 1;
function digits(v) { return v >= 100000 ? 0 : v >= 1 ? 2 : 4; }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); }
function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 6e4);
  if (m < 1) return 'just now'; if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 24) return h + ' h ago';
  return Math.round(h / 24) + ' d ago';
}

// display value of an asset at a data point (handles currency + unit)
function disp(name, p) {
  const a = ASSETS[name]; const v = p[a.key];
  if (v == null) return null;
  if (!a.metal) return v;
  const fx = S.cur === 'LOCAL' ? fxOf(p) : 1;
  return (v * fx) / unitDiv();
}
function nowPoint() {
  const p = { ...(S.hist?.intraday?.at(-1) || {}) };
  const L = S.latest?.prices;
  if (L) { p.g = L.gold; p.s = L.silver; p.u = L.usd; if (L.local) p.l = L.local; }
  if (S.live.g) p.g = S.live.g;
  if (S.live.s) p.s = S.live.s;
  return p;
}
function unitLabel(name) {
  if (!ASSETS[name].metal) return DXY() ? 'Index (DXY)' : LOC() + ' per USD';
  return (S.cur === 'LOCAL' ? LOC() : 'USD') + ' / ' + (S.unit === 'oz' ? 'oz' : S.unit);
}
function priceText(name, v) {
  if (v == null) return '—';
  if (!ASSETS[name].metal) return nf(v, DXY() ? 2 : 3);
  const sym = S.cur === 'LOCAL' ? '' : '$';
  return sym + nf(v, digits(v)) + (S.cur === 'LOCAL' ? ' ' + LOC() : '');
}

// ---------- data loading ----------
async function getJSON(file) {
  let err;
  for (const base of SOURCES) {
    try {
      const r = await fetch(base + file + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.ok) return await r.json();
      err = new Error('HTTP ' + r.status);
    } catch (e) { err = e; }
  }
  throw err;
}
async function load(manual) {
  const btn = $('#refreshBtn'); btn.classList.add('spin');
  try {
    const [hist, latest, alerts] = await Promise.all([getJSON('history.json'), getJSON('latest.json'), getJSON('alerts.json').catch(() => [])]);
    S.hist = hist; S.latest = latest; S.alerts = alerts || [];
    store.set('cache', { hist, latest, alerts });
    if (manual) toast('Prices updated');
    loadNews();
  } catch (e) {
    const c = store.get('cache', null);
    if (c && !S.hist) { Object.assign(S, { hist: c.hist, latest: c.latest, alerts: c.alerts }); toast('Offline — showing saved prices'); }
    else if (!S.hist) { $('#updated').textContent = 'Waiting for the first price update…'; }
    else if (manual) toast('Could not reach the server');
  } finally { btn.classList.remove('spin'); }
  if (S.hist) renderAll();
}

async function loadNews() {
  const [news, events] = await Promise.all([getJSON('news.json').catch(() => null), getJSON('events.json').catch(() => null)]);
  if (news) S.news = news;
  if (events) S.events = events;
  if (news || events) store.set('newsCache', { news: S.news, events: S.events });
  if (S.hist) News.render();
}

// live tick for metals (best effort; falls back silently)
async function liveTick() {
  try {
    const [g, s] = await Promise.all(['XAU', 'XAG'].map((x) => fetch('https://api.gold-api.com/price/' + x, { cache: 'no-store' }).then((r) => r.ok ? r.json() : null)));
    const prev = { ...S.live };
    if (g?.price) S.live.g = g.price;
    if (s?.price) S.live.s = s.price;
    S.live.at = Date.now();
    if (S.hist) { renderCards(prev); News.render(); }
  } catch {}
}

// ---------- change helpers ----------
function change(name, win) {
  const c = S.latest?.changes?.[name]?.[win];
  if (c == null) return null;
  const k = ASSETS[name].key;
  if ((k === 'g' || k === 's') && S.live[k] && S.latest.prices) {
    // re-base the stored change on the live price
    const stored = S.latest.prices[name === 'gold' ? 'gold' : 'silver'];
    const then = stored / (1 + c / 100);
    return (S.live[k] / then - 1) * 100;
  }
  return c;
}

// ---------- cards ----------
function sparkSVG(name) {
  const k = ASSETS[name].key;
  let pts = (S.hist.intraday || []).filter((p) => Date.now() - new Date(p.t) < 7 * 864e5).map((p) => p[k]);
  if (pts.length < 6) pts = (S.hist.daily || []).slice(-30).map((p) => p[k]);
  pts = pts.filter((v) => v != null);
  if (pts.length < 2) return '';
  const min = Math.min(...pts), max = Math.max(...pts), W = 110, H = 46, pad = 3;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * W, H - pad - ((v - min) / (max - min || 1)) * (H - pad * 2)]);
  const d = xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  const col = pts.at(-1) >= pts[0] ? 'var(--up)' : 'var(--down)';
  const id = 'sg' + name;
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs><path d="${d}L${W} ${H}L0 ${H}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}
function nextAlert(name) {
  const r = S.latest?.rules?.[name];
  if (!r) return '';
  const sign = r.direction === 'up' ? 1 : -1, step = r.stepPercent || 2;
  const ch = change(name, '24h');
  if (ch == null) return '';
  const m = sign * ch;
  const target = (Math.floor(Math.max(0, m) / step) + 1) * step;
  const prog = Math.max(0, Math.min(1, m / target));
  const word = sign < 0 ? 'drop' : 'rise';
  return `<div class="next"><div class="bar"><i style="width:${(prog * 100).toFixed(0)}%"></i></div>
    <div class="lbl"><span>Next alert: ${sign < 0 ? '−' : '+'}${target}% ${word} (24h)</span><span>${Math.round(prog * 100)}%</span></div></div>`;
}
function renderCards(prevLive = {}) {
  const p = nowPoint();
  $('#cards').innerHTML = Object.keys(ASSETS).map((name) => {
    const a = ASSETS[name];
    const v = disp(name, p);
    const c24 = change(name, '24h'), c7 = change(name, '7d');
    const live = a.metal && S.live[a.key] && Date.now() - S.live.at < 180000;
    const moved = a.metal && prevLive[a.key] && S.live[a.key] !== prevLive[a.key] ? (S.live[a.key] > prevLive[a.key] ? 'flash-up' : 'flash-down') : '';
    return `<div class="card ${S.sel === name ? 'sel' : ''}" data-a="${name}" style="--accent:${a.color}">
      <div class="name">${a.icon} ${a.label} <span class="unit">${unitLabel(name)}</span></div>
      ${sparkSVG(name)}
      <div class="price ${moved}">${priceText(name, v)}</div>
      <div class="meta"><span class="chip ${cls(c24)}">24h ${sgn(c24)}</span><span class="chip ${cls(c7)}">7d ${sgn(c7)}</span>${live ? '<span class="live">LIVE</span>' : ''}</div>
      ${nextAlert(name)}
    </div>`;
  }).join('');
  $$('.card').forEach((el) => el.onclick = () => { S.sel = el.dataset.a; S.compare = false; store.set('sel', S.sel); renderCards(); renderChart(); News.render(); });
}

// ---------- chart ----------
let chart, series = [];
function chartInit() {
  const LW = window.LightweightCharts;
  chart = LW.createChart($('#chart'), {
    autoSize: true,
    layout: { background: { type: 'solid', color: 'transparent' }, textColor: '#8d8f99', fontFamily: 'system-ui, sans-serif', fontSize: 11, attributionLogo: true },
    grid: { vertLines: { visible: false }, horzLines: { color: '#20232a' } },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.05 } },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, fixLeftEdge: true, fixRightEdge: true },
    crosshair: { vertLine: { color: '#e8b84a66', labelBackgroundColor: '#2a2d35' }, horzLine: { color: '#e8b84a44', labelBackgroundColor: '#2a2d35' } },
    handleScroll: { vertTouchDrag: false }, localization: { locale: 'en-US' },
  });
  chart.subscribeCrosshairMove((param) => {
    if (!series.length) return;
    if (!param.time || !param.seriesData?.size) return setReadout();
    if (S.compare) {
      const parts = series.map((s) => { const d = param.seriesData.get(s.api); return d ? `${ASSETS[s.name].icon} ${sgn(d.value)}` : ''; });
      $('#roPrice').innerHTML = parts.join(' &nbsp;');
      $('#roChange').style.display = 'none';
    } else {
      const d = param.seriesData.get(series[0].api); if (!d) return;
      $('#roPrice').textContent = priceText(S.sel, d.value);
      const ch = (d.value / series[0].data[0].value - 1) * 100;
      $('#roChange').style.display = ''; $('#roChange').className = 'chip ' + cls(ch); $('#roChange').textContent = sgn(ch);
    }
    $('#roDate').textContent = new Date(param.time * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', ...(['1D', '1W'].includes(S.range) ? { hour: 'numeric', minute: '2-digit' } : {}) });
  });
}
function pointsFor(range) {
  const H = S.hist; const now = Date.now();
  const intr = (days) => H.intraday.filter((p) => now - new Date(p.t) <= days * 864e5).map((p) => ({ ...p, time: Math.floor(new Date(p.t) / 1000) }));
  const daily = (days) => H.daily.slice(days ? -days : 0).map((p) => ({ ...p, time: Math.floor(Date.parse(p.d + 'T12:00:00Z') / 1000) }));
  let pts;
  if (range === '1D') { pts = intr(1); if (pts.length < 4) pts = daily(7); }
  else if (range === '1W') { pts = intr(7); if (pts.length < 8) pts = daily(8); }
  else pts = daily({ '1M': 31, '3M': 92, '1Y': 366, MAX: 0 }[range]);
  // replace the newest point with the freshest price so charts end "now"
  const np = nowPoint(); if (pts.length) Object.assign(pts[pts.length - 1], { g: np.g, s: np.s, u: np.u, l: np.l });
  const out = []; let lastT = -1;
  for (const p of pts) { if (p.time > lastT) { out.push(p); lastT = p.time; } }
  return out;
}
function renderChart() {
  if (!chart) chartInit();
  const LW = window.LightweightCharts;
  series.forEach((s) => chart.removeSeries(s.api)); series = [];
  const pts = pointsFor(S.range);
  const names = S.compare ? Object.keys(ASSETS) : [S.sel];
  for (const name of names) {
    const a = ASSETS[name];
    let data = pts.map((p) => ({ time: p.time, value: disp(name, p) })).filter((d) => d.value != null);
    if (S.compare && data.length) { const b = data[0].value; data = data.map((d) => ({ time: d.time, value: (d.value / b - 1) * 100 })); }
    const fmt = S.compare ? { type: 'custom', formatter: (v) => sgn(v), minMove: 0.01 } : { type: 'price', precision: a.metal ? Math.min(digits(data.at(-1)?.value || 1), 2) : 3, minMove: a.metal ? 0.01 : 0.001 };
    const api = S.compare
      ? chart.addSeries(LW.LineSeries, { color: a.color, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, priceFormat: fmt })
      : chart.addSeries(LW.AreaSeries, { lineColor: a.color, topColor: a.color + '55', bottomColor: a.color + '00', lineWidth: 2, priceLineVisible: false, priceFormat: fmt });
    api.setData(data);
    series.push({ name, api, data });
  }
  chart.timeScale().fitContent();
  $('#chartTitle').innerHTML = S.compare
    ? 'Comparison · % change <div class="legend">' + names.map((n) => `<span><i style="background:${ASSETS[n].color}"></i>${ASSETS[n].label}</span>`).join('') + '</div>'
    : `${ASSETS[S.sel].icon} ${ASSETS[S.sel].label} · ${unitLabel(S.sel)}`;
  $('#compareBtn').classList.toggle('on', S.compare);
  $$('#ranges button').forEach((b) => b.classList.toggle('on', b.dataset.r === S.range));
  setReadout(); renderStats();
}
function setReadout() {
  const s = series[0]; if (!s?.data.length) { $('#roPrice').textContent = 'Collecting data…'; return; }
  $('#roDate').innerHTML = '&nbsp;';
  if (S.compare) {
    $('#roPrice').innerHTML = series.map((x) => `${ASSETS[x.name].icon} ${sgn(x.data.at(-1)?.value)}`).join(' &nbsp;');
    $('#roChange').style.display = 'none'; return;
  }
  const last = s.data.at(-1).value, ch = (last / s.data[0].value - 1) * 100;
  $('#roPrice').textContent = priceText(S.sel, last);
  $('#roChange').style.display = ''; $('#roChange').className = 'chip ' + cls(ch); $('#roChange').textContent = sgn(ch) + ' · ' + S.range;
}
function renderStats() {
  const s = series[0];
  if (S.compare || !s?.data.length) { $('#stats').innerHTML = ''; return; }
  const v = s.data.map((d) => d.value);
  const hi = Math.max(...v), lo = Math.min(...v), last = v.at(-1);
  const rets = v.slice(1).map((x, i) => Math.log(x / v[i]));
  const mean = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
  const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length || 1)) * 100;
  const fromHi = (last / hi - 1) * 100;
  const short = (x) => S.sel === 'usd' ? nf(x, DXY() ? 2 : 3) : nf(x, digits(x));
  $('#stats').innerHTML = [
    ['High', short(hi)], ['Low', short(lo)], ['From high', `<span class="${cls(fromHi)}" style="color:var(--${fromHi < 0 ? 'down' : 'up'})">${sgn(fromHi)}</span>`], ['Swings', nf(sd, 2) + '%'],
  ].map(([k, x]) => `<div class="stat"><b>${x}</b><span>${k}</span></div>`).join('');
}

// ---------- gold/silver ratio ----------
function renderRatio() {
  const p = nowPoint(); if (!p.g || !p.s) return;
  const r = p.g / p.s;
  const yr = S.hist.daily.slice(-366).filter((d) => d.g && d.s).map((d) => d.g / d.s);
  const lo = Math.min(...yr, r), hi = Math.max(...yr, r);
  const pos = (r - lo) / (hi - lo || 1);
  const note = pos > 0.75 ? 'Near its 1-year high: silver is cheap relative to gold right now.'
    : pos < 0.25 ? 'Near its 1-year low: gold is cheap relative to silver right now.'
    : 'In the middle of its 1-year range.';
  $('#ratioPanel').innerHTML = `<div class="row"><h2>⚖️ Gold / Silver ratio</h2><b style="font-size:22px">${nf(r, 1)}</b></div>
    <div class="gauge"><i style="left:calc(${(pos * 100).toFixed(1)}% - 2px)"></i></div>
    <div class="row muted small"><span>1y low ${nf(lo, 1)}</span><span>1y high ${nf(hi, 1)}</span></div>
    <p class="small" style="margin:8px 0 0">${note} It takes ${nf(r, 0)} oz of silver to buy 1 oz of gold.</p>`;
}

// ---------- alerts tab ----------
function renderAlerts() {
  const topic = S.latest?.topic || CFG.topic || '';
  const server = (S.latest?.ntfyServer || 'https://ntfy.sh').replace(/\/$/, '');
  const host = server.replace(/^https?:\/\//, '');
  $('#topicName').textContent = topic ? `${topic}` : '—';
  Setup.topic = topic; Setup.server = server; Setup.host = host;
  $('#subLink').href = topic ? `ntfy://${host}/${topic}` : '#';
  $('#subLink').onclick = (e) => { e.preventDefault(); Setup.subscribe(); };
  $('#playLink').onclick = (e) => { e.preventDefault(); Setup.openPlay(); };
  $('#testBtn').onclick = () => Setup.test();
  $('#openSetup').onclick = () => Setup.open();
  Setup.refresh();
  if (REPO) $('#editRules').href = `https://github.com/${REPO}/edit/main/config.json`; else $('#editRules').classList.add('hidden');
  const rules = S.latest?.rules || {};
  $('#rules').innerHTML = Object.entries(rules).map(([n, r]) => {
    const a = ASSETS[n]; if (!a) return '';
    const up = r.direction === 'up';
    return `<div class="rule"><span class="ic">${a.icon}</span><div><b>${a.label} ${up ? 'rises' : 'drops'} ${r.stepPercent}%</b>
      <span class="muted small">Every further ${r.stepPercent}% step alerts again · measured over ${(r.windows || ['24h']).join(', ')}</span></div></div>`;
  }).join('') + '<div class="rule"><span class="ic">☀️</span><div><b>Daily report</b><span class="muted small">One summary every morning</span></div></div>';
  const list = S.alerts || [];
  $('#history').innerHTML = list.length ? list.slice(0, 60).map((x) => {
    const a = ASSETS[x.asset] || {};
    const price = x.asset === 'usd' ? (DXY() ? 'DXY ' + nf(x.price, 2) : nf(x.price, 3) + ' ' + LOC()) : '$' + nf(x.price, 2);
    return `<div class="item"><span>${a.icon || '•'}</span><div><b>${a.label || x.asset} ${sgn(x.change)}</b> <span class="muted small">in ${x.window}</span><br><span class="muted small">${price}</span></div><span class="muted small">${ago(x.t)}</span></div>`;
  }).join('') : '<div class="empty">No alerts yet — you\'ll see every alert here.</div>';
  const seen = store.get('seen', '');
  $('#alertDot').classList.toggle('hidden', !(list[0] && list[0].t > seen));
}

// ---------- alert setup guide (ntfy) ----------
const NTFY_PKG = 'io.heckel.ntfy';
const PLAY_WEB = 'https://play.google.com/store/apps/details?id=' + NTFY_PKG;
const Setup = {
  topic: '', server: 'https://ntfy.sh', host: 'ntfy.sh', installed: null,
  st: store.get('setup', { sub: false, test: false, done: false, later: 0 }),
  save() { store.set('setup', this.st); },
  native() { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); },
  launcher() {
    const C = window.Capacitor; if (!this.native()) return null;
    try { return (C.Plugins && C.Plugins.AppLauncher) || (C.registerPlugin && C.registerPlugin('AppLauncher')); } catch { return null; }
  },
  async openUrl(url, fallback) {
    const L = this.launcher();
    if (L) { try { await L.openUrl({ url }); return true; } catch {} }
    if (fallback) { window.open(fallback, '_blank'); return true; }
    location.href = url; return true;
  },
  async checkInstalled() {
    const L = this.launcher();
    if (!L) return (this.installed = null); // can't tell in a web browser
    try { this.installed = !!(await L.canOpenUrl({ url: NTFY_PKG })).value; } catch { this.installed = null; }
    return this.installed;
  },
  openPlay() { this.openUrl('market://details?id=' + NTFY_PKG, this.native() ? null : PLAY_WEB); },
  subscribe() {
    if (!this.topic) return toast('Alerts are still being set up, try again in a minute');
    if (this.installed === false) { toast('Install ntfy first'); return this.openPlay(); }
    this.st.sub = true; this.save(); this.refresh();
    this.openUrl(`ntfy://${this.host}/${this.topic}`);
  },
  async test() {
    if (!this.topic) return toast('No alert topic yet');
    try {
      const r = await fetch(this.server, { method: 'POST', body: JSON.stringify({ topic: this.topic, title: '✅ Metal Watch test', message: 'Alerts are working. You will be notified when prices move.', tags: ['white_check_mark'], priority: 3 }) });
      if (r.ok) { this.st.test = true; this.save(); this.refresh(); toast('Test sent — check your notifications'); }
      else toast('Test failed (' + r.status + ')');
    } catch { toast('Could not send the test — check your internet'); }
  },
  open() { $('#setup').classList.remove('hidden'); this.checkInstalled().then(() => this.refresh()); },
  close() { $('#setup').classList.add('hidden'); },
  refresh() {
    const inst = this.installed === true || (this.installed === null && (this.st.sub || this.st.test));
    const step = (id, done) => $('#' + id).classList.toggle('done', !!done);
    step('st1', inst); step('st2', this.st.sub); step('st3', this.st.test);
    $('#st1txt').textContent = this.installed === true ? 'Installed ✓' : this.installed === false ? 'Not installed yet — tap to get it' : 'Free app from Google Play';
    $('#st1btn').textContent = this.installed === true ? 'Open Play' : 'Get it on Google Play';
    const allDone = this.st.done || (this.st.sub && this.st.test);
    $('#setupBanner').classList.toggle('hidden', allDone);
    $('#setupBannerTxt').textContent = this.installed === false ? 'ntfy is missing — tap to install it' : !this.st.sub ? 'Subscribe in ntfy to get price alerts' : 'Send a test alert to finish';
  },
  init() {
    $('#st1btn').onclick = () => this.openPlay();
    $('#st2btn').onclick = () => this.subscribe();
    $('#st3btn').onclick = () => this.test();
    $('#setupLater').onclick = () => { this.st.later = Date.now(); this.save(); this.close(); };
    $('#setupDone').onclick = () => { this.st.done = true; this.save(); this.close(); this.refresh(); toast('Alerts are set up 🎉'); };
    $('#setupBanner').onclick = () => this.open();
    $('#setup').onclick = (e) => { if (e.target.id === 'setup') this.close(); };
    // come back from Google Play / ntfy → re-check
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.checkInstalled().then(() => this.refresh()); });
    this.checkInstalled().then(() => {
      this.refresh();
      // ntfy uninstalled later? show setup again
      if (this.installed === false && this.st.done) { this.st.done = false; this.save(); this.refresh(); }
      const snoozed = Date.now() - (this.st.later || 0) < 3 * 864e5;
      if (!this.st.done && !(this.st.sub && this.st.test) && !snoozed) setTimeout(() => this.open(), 900);
    });
  },
};

// ---------- wallet ----------
function renderWallet() {
  const p = nowPoint(); if (!p.g) return;
  const g = +$('#hGold').value || 0, s = +$('#hSilver').value || 0, u = +$('#hUsd').value || 0;
  store.set('wallet', { g, s, u });
  const vg = (g / OZ_G) * p.g, vs = (s / OZ_G) * p.s, tot = vg + vs + u;
  const ch = (x, n) => { const c = change(n, '24h'); return c == null ? 0 : x - x / (1 + c / 100); };
  const d24 = ch(vg, 'gold') + ch(vs, 'silver');
  $('#walletTotal').innerHTML = tot ? `${nf(tot * fxOf(p), 0)} ${LOC()}<small>$${nf(tot, 2)} · today ${d24 >= 0 ? '+' : '−'}$${nf(Math.abs(d24), 2)}</small>` : '<small>Enter what you own to see its value.</small>';
  $('#walletSplit').innerHTML = tot ? [[vg, ASSETS.gold.color], [vs, ASSETS.silver.color], [u, ASSETS.usd.color]].map(([v, c]) => `<i style="width:${(v / tot) * 100}%;background:${c}"></i>`).join('') : '';
  const amt = +$('#cAmt').value || 0, what = $('#cWhat .on').dataset.v;
  const usd = what === 'gold' ? (amt / OZ_G) * p.g : what === 'silver' ? (amt / OZ_G) * p.s : amt;
  $('#convOut').innerHTML = `${nf(usd * fxOf(p), 2)} ${LOC()}<small>${what === 'usd' ? '' : '$' + nf(usd, 2)}</small>`;
}

// ---------- news tab (drawing code is in news.js) ----------
const News = window.MWNews({ $, $$, S, ASSETS, sgn, cls, ago, change });

// ---------- glue ----------
function renderAll() {
  $('#updated').textContent = 'Updated ' + ago(S.latest?.updatedAt || S.hist.updatedAt);
  $('#localBtn').textContent = LOC();
  ASSETS.usd.label = DXY() ? 'Dollar Index' : 'Dollar';
  renderCards(); renderChart(); renderRatio(); renderAlerts(); renderWallet(); News.render();
}
function segment(sel, key, after) {
  $$(sel + ' button').forEach((b) => {
    b.classList.toggle('on', b.dataset.v === S[key]);
    b.onclick = () => { S[key] = b.dataset.v; store.set(key, S[key]); $$(sel + ' button').forEach((x) => x.classList.toggle('on', x === b)); after(); };
  });
}
function init() {
  segment('#curSeg', 'cur', () => S.hist && (renderCards(), renderChart()));
  segment('#unitSeg', 'unit', () => S.hist && (renderCards(), renderChart()));
  segment('#whySeg', 'whyWin', () => News.render());
  $$('#newsSeg button').forEach((b) => b.onclick = () => { S.newsFor = b.dataset.v; S.newsMax = 12; $$('#newsSeg button').forEach((x) => x.classList.toggle('on', x === b)); News.render(); });
  $('#newsMore').onclick = () => { S.newsMax += 20; News.render(); };
  $('#whyLink').onclick = () => $('nav.bottom [data-tab=news]').click();
  $$('#cWhat button').forEach((b) => b.onclick = () => { $$('#cWhat button').forEach((x) => x.classList.toggle('on', x === b)); renderWallet(); });
  $$('#ranges button').forEach((b) => b.onclick = () => { S.range = b.dataset.r; store.set('range', S.range); renderChart(); });
  $('#compareBtn').onclick = () => { S.compare = !S.compare; renderChart(); };
  $('#refreshBtn').onclick = () => { load(true); liveTick(); };
  const w = store.get('wallet', {}); if (w.g) $('#hGold').value = w.g; if (w.s) $('#hSilver').value = w.s; if (w.u) $('#hUsd').value = w.u;
  ['#hGold', '#hSilver', '#hUsd', '#cAmt'].forEach((id) => $(id).oninput = renderWallet);
  $$('nav.bottom button').forEach((b) => b.onclick = () => {
    $$('nav.bottom button').forEach((x) => x.classList.toggle('on', x === b));
    $$('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
    if (b.dataset.tab === 'alerts' && S.alerts[0]) { store.set('seen', S.alerts[0].t); $('#alertDot').classList.add('hidden'); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  // install prompt (Chrome on Android)
  let deferred;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#installBtn').classList.remove('hidden'); });
  $('#installBtn').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#installBtn').classList.add('hidden'); };
  if ('serviceWorker' in navigator && !window.Capacitor && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  const nc = store.get('newsCache', null); if (nc) { S.news = nc.news; S.events = nc.events; }
  const c = store.get('cache', null); if (c?.hist) { Object.assign(S, { hist: c.hist, latest: c.latest, alerts: c.alerts || [] }); renderAll(); }
  Setup.init();
  load(); liveTick();
  setInterval(load, 5 * 60e3); setInterval(liveTick, 60e3);
  setInterval(() => S.latest && ($('#updated').textContent = 'Updated ' + ago(S.latest.updatedAt)), 30e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(); liveTick(); } });
}
init();
})();
