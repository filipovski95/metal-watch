// Metal Watch tracker — runs on GitHub Actions every 15 minutes.
// Fetches gold, silver and USD prices, keeps history, and sends phone alerts via ntfy.
import fs from 'node:fs/promises';
import path from 'node:path';
import { collectNews } from './news.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = path.join(ROOT, 'docs', 'data');
await fs.mkdir(DATA, { recursive: true });
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
const CUR = (cfg.localCurrency || 'MKD').toUpperCase();
const cur = CUR.toLowerCase();
const MEASURE = (cfg.dollarMeasure || 'DXY').toUpperCase(); // 'DXY' or 'LOCAL'
const TOPIC = process.env.NTFY_TOPIC || cfg.ntfyTopic;
const NTFY = (cfg.ntfyServer || 'https://ntfy.sh').replace(/\/$/, '');
const REPO = process.env.GITHUB_REPOSITORY || 'owner/metal-watch';
const [OWNER, NAME] = REPO.split('/');
const SITE = `https://${OWNER.toLowerCase()}.github.io/${NAME}/`;
const DRY = process.argv.includes('--dry');

const ASSETS = {
  gold:   { key: 'g', label: 'Gold',   emoji: '🥇', unit: 'USD/oz' },
  silver: { key: 's', label: 'Silver', emoji: '🥈', unit: 'USD/oz' },
  usd:    { key: 'u', label: MEASURE === 'DXY' ? 'US Dollar Index' : `Dollar (USD/${CUR})`, emoji: '💵', unit: MEASURE === 'DXY' ? 'DXY' : CUR },
};

// ---------- helpers ----------
async function getJSON(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'metal-watch/1.0' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function first(label, fns) {
  for (const fn of fns) {
    try { const v = await fn(); if (Number.isFinite(v) && v > 0) return v; }
    catch (e) { console.warn(`[${label}] source failed: ${e.message}`); }
  }
  return null;
}
async function readJSON(file, fallback) {
  try { return JSON.parse(await fs.readFile(path.join(DATA, file), 'utf8')); } catch { return fallback; }
}
const writeJSON = (file, obj) => fs.writeFile(path.join(DATA, file), JSON.stringify(obj));
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const pct = (now, then) => ((now - then) / then) * 100;
const fmt = (v, d = 2) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const isoDay = (d) => d.toISOString().slice(0, 10);

// fawazahmed0 currency-api (free, no key, includes XAU/XAG and every currency)
const fxUrls = (date = 'latest') => [
  `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/usd.min.json`,
  `https://${date}.currency-api.pages.dev/v1/currencies/usd.min.json`,
];
async function fxTable(date = 'latest') {
  for (const u of fxUrls(date)) {
    try { const j = await getJSON(u); if (j?.usd) return j.usd; } catch (e) { /* try next */ }
  }
  return null;
}

// US Dollar Index from the official ICE formula (rates are "per 1 USD")
function dxy(t) {
  const k = ['eur', 'jpy', 'gbp', 'cad', 'sek', 'chf'];
  if (!t || k.some((c) => !(t[c] > 0))) return null;
  return 50.14348112 * t.eur ** 0.576 * t.jpy ** 0.136 * t.gbp ** 0.119 * t.cad ** 0.091 * t.sek ** 0.042 * t.chf ** 0.036;
}
const dollarOf = (t) => (MEASURE === 'DXY' ? dxy(t) : t?.[cur]);

// ---------- 1. current prices ----------
let fxCache;
const fx = async () => (fxCache ??= await fxTable('latest'));
const gold = await first('gold', [
  async () => (await getJSON('https://api.gold-api.com/price/XAU')).price,
  async () => 1 / (await fx()).xau,
]);
const silver = await first('silver', [
  async () => (await getJSON('https://api.gold-api.com/price/XAG')).price,
  async () => 1 / (await fx()).xag,
]);
let erCache;
const er = async () => (erCache ??= Object.fromEntries(Object.entries((await getJSON('https://open.er-api.com/v6/latest/USD')).rates).map(([k, v]) => [k.toLowerCase(), v])));
const usd = await first('usd', [async () => dollarOf(await er()), async () => dollarOf(await fx())]);
const local = await first('local', [async () => (await er())[cur], async () => (await fx())[cur]]);
console.log({ gold, silver, usd, local, measure: MEASURE, currency: CUR });
if (!gold && !silver && !usd) { console.error('All sources failed — nothing to save.'); process.exit(0); }

// ---------- 2. history ----------
const now = new Date();
let hist = await readJSON('history.json', null);
if (!hist || hist.currency !== CUR || hist.measure !== MEASURE) hist = { currency: CUR, measure: MEASURE, daily: [], intraday: [] };

if (hist.daily.length < 30) {
  console.log('Backfilling one year of daily history…');
  const days = [];
  for (let i = 365; i >= 1; i--) days.push(isoDay(new Date(now - i * 864e5)));
  const have = new Set(hist.daily.map((p) => p.d));
  const todo = days.filter((d) => !have.has(d));
  for (let i = 0; i < todo.length; i += 10) {
    const batch = todo.slice(i, i + 10);
    const res = await Promise.all(batch.map((d) => fxTable(d).catch(() => null)));
    res.forEach((t, k) => {
      const u = dollarOf(t);
      if (t?.xau && t?.xag && u && t?.[cur]) hist.daily.push({ d: batch[k], g: round(1 / t.xau, 2), s: round(1 / t.xag, 3), u: round(u, 4), l: round(t[cur], 4) });
    });
  }
  hist.daily.sort((a, b) => a.d.localeCompare(b.d));
  console.log(`History now has ${hist.daily.length} days.`);
}

const last = hist.intraday.at(-1) || hist.daily.at(-1) || {};
const point = {
  t: now.toISOString(),
  g: gold ? round(gold, 2) : last.g,
  s: silver ? round(silver, 3) : last.s,
  u: usd ? round(usd, 4) : last.u,
  l: local ? round(local, 4) : last.l,
};
hist.intraday.push(point);
hist.intraday = hist.intraday.filter((p) => now - new Date(p.t) <= 8 * 864e5);
const today = isoDay(now);
const dIdx = hist.daily.findIndex((p) => p.d === today);
const dayPoint = { d: today, g: point.g, s: point.s, u: point.u, l: point.l };
if (dIdx >= 0) hist.daily[dIdx] = dayPoint; else hist.daily.push(dayPoint);
hist.daily = hist.daily.slice(-3650);
hist.updatedAt = point.t;
await writeJSON('history.json', hist);

// ---------- 3. changes over windows ----------
const HOURS = { '1h': 1, '24h': 24, '7d': 168, '30d': 720, '1y': 8760 };
function valueAgo(key, hours) {
  const target = now - hours * 36e5;
  if (hours <= 168) {
    let best = null, gap = Infinity;
    for (const p of hist.intraday) {
      const g = Math.abs(new Date(p.t) - target);
      if (g < gap && p[key]) { gap = g; best = p; }
    }
    if (best && gap <= Math.max(2, hours * 0.15) * 36e5) return best[key];
  }
  const day = isoDay(new Date(target));
  let best = null;
  for (const p of hist.daily) if (p.d <= day && p[key]) best = p;
  return best?.[key] ?? null;
}
const changes = {};
for (const [name, a] of Object.entries(ASSETS)) {
  changes[name] = {};
  for (const [w, h] of Object.entries(HOURS)) {
    const then = valueAgo(a.key, h);
    changes[name][w] = then ? round(pct(point[a.key], then), 3) : null;
  }
}

// ---------- 4. alerts ("every 2% step") ----------
const WIN = { '1h': 'the last hour', '24h': 'the last 24 hours', '7d': 'the last 7 days', '30d': 'the last 30 days', '1y': 'the last year' };
const NAMES = { gold: 'Gold', silver: 'Silver', usd: MEASURE === 'DXY' ? 'The US dollar' : `The dollar (vs ${CUR})` };
function nowText(name) {
  if (name === 'usd') return MEASURE === 'DXY' ? `Dollar Index now ${fmt(point.u)}` : `Now 1 USD = ${fmt(point.u, 3)} ${CUR}`;
  const k = ASSETS[name].key, g = point[k] / 31.1034768;
  return `Now $${fmt(point[k])} per ounce ($${fmt(g)} per gram${point.l ? `, ${fmt(g * point.l, 0)} ${CUR}` : ''})`;
}
function alertMessage(name, rule, top, hits, example = false) {
  const a = ASSETS[name];
  const step = rule.stepPercent || 2, down = rule.direction !== 'up';
  const passed = Math.max(1, top.level) * step;
  const verb = down ? 'dropped' : (name === 'usd' ? 'grew' : 'rose');
  const others = hits.filter((h) => h !== top).map((h) => `${down ? 'Down' : 'Up'} ${fmt(Math.abs(h.ch), 1)}% in ${WIN[h.w]}`);
  return {
    title: `${example ? 'Example: ' : ''}${a.emoji} ${NAMES[name]} ${verb} more than ${passed}%`,
    message: [
      `${down ? 'Down' : 'Up'} ${fmt(Math.abs(top.ch), 1)}% in ${WIN[top.w]}`,
      ...others,
      nowText(name),
      `Next alert if it ${down ? 'drops' : 'rises'} ${passed + step}%`,
    ].join('\n'),
    priority: top.level >= 2 ? 5 : 4,
    tags: [down ? 'chart_with_downwards_trend' : 'chart_with_upwards_trend'],
    record: example ? null : { t: point.t, asset: name, window: top.w, change: top.ch, price: point[a.key], level: top.level },
  };
}

const state = await readJSON('state.json', { steps: {}, lastSummary: null });
let alerts = await readJSON('alerts.json', []);
const outgoing = [];

for (const [name, rule] of Object.entries(cfg.rules || {})) {
  const a = ASSETS[name];
  if (!a || !point[a.key]) continue;
  const sign = rule.direction === 'up' ? 1 : -1;
  const step = rule.stepPercent || 2;
  const hits = [];
  for (const w of rule.windows || ['24h']) {
    const ch = changes[name][w];
    if (ch == null) continue;
    const id = `${name}:${w}`;
    const level = Math.max(0, Math.floor((sign * ch) / step));
    const prev = state.steps[id] || 0;
    if (level > prev) { hits.push({ w, ch, level }); state.steps[id] = level; }
    // once the move recovers (with a half-step buffer so it doesn't flicker), re-arm the alert
    else if (level < prev && sign * ch < prev * step - step / 2) state.steps[id] = level;
  }
  if (!hits.length) continue;
  const top = hits.sort((x, y) => Math.abs(y.ch) - Math.abs(x.ch))[0];
  outgoing.push(alertMessage(name, rule, top, hits));
}

// example alerts (run the workflow with "Send example alerts" ticked)
const EX_FLAG = path.join(ROOT, '.send-examples');
const wantExamples = process.argv.includes('--examples') || (await fs.access(EX_FLAG).then(() => true, () => false));
if (wantExamples) {
  await fs.rm(EX_FLAG, { force: true });
  for (const [name, rule] of Object.entries(cfg.rules || {})) {
    const step = rule.stepPercent || 2, sign = rule.direction === 'up' ? 1 : -1;
    const ch = sign * (step + 0.4);
    const h = { w: '24h', ch, level: 1 };
    outgoing.push(alertMessage(name, rule, h, [h], true));
  }
}

// daily summary at the configured local hour
const localHour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: cfg.timezone || 'UTC' }).format(now)) % 24;
const localDay = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.timezone || 'UTC' }).format(now);
if (cfg.dailySummaryHour != null && localHour >= cfg.dailySummaryHour && state.lastSummary !== localDay) {
  const c = (n) => { const v = changes[n]['24h']; return v == null ? '' : ` (${v >= 0 ? '+' : ''}${fmt(v)}%)`; };
  outgoing.push({
    title: '☀️ Daily metals & dollar report',
    message: `🥇 Gold $${fmt(point.g)}${c('gold')}\n🥈 Silver $${fmt(point.s)}${c('silver')}\n💵 Dollar Index ${fmt(point.u)}${c('usd')}\n💱 1 USD = ${fmt(point.l, 2)} ${CUR}\nGold/Silver ratio ${fmt(point.g / point.s, 1)}`,
    priority: 2,
    tags: ['sunny'],
  });
  state.lastSummary = localDay;
}

for (const n of outgoing) {
  if (n.record) alerts.unshift(n.record);
  await new Promise((r) => setTimeout(r, 400));
  if (DRY || !TOPIC) { console.log('[notify]', n.title, '|', n.message); continue; }
  try {
    const r = await fetch(NTFY, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ topic: TOPIC, title: n.title, message: n.message, priority: n.priority, tags: n.tags, click: SITE }),
    });
    console.log('ntfy', r.status, n.title);
  } catch (e) { console.warn('ntfy failed', e.message); }
}
alerts = alerts.slice(0, 200);

await writeJSON('alerts.json', alerts);
await writeJSON('state.json', state);
await writeJSON('latest.json', {
  updatedAt: point.t, currency: CUR, measure: MEASURE, prices: { gold: point.g, silver: point.s, usd: point.u, local: point.l }, changes,
  rules: cfg.rules, topic: TOPIC, ntfyServer: NTFY,
});
console.log('Saved.', changes);

// ---------- 5. news (a problem here must never stop prices or alerts) ----------
try {
  const news = await collectNews(await readJSON('news.json', null), now);
  if (news) { await writeJSON('news.json', news); console.log(`News: ${news.items.length} headlines saved.`); }
  else console.warn('News: no feed answered, keeping the old headlines.');
} catch (e) { console.warn('News failed:', e.message); }
