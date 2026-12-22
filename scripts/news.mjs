// Metal Watch news: collects headlines about gold, silver and the dollar,
// and works out which known price driver each headline is about.
// Matching is done with simple word rules (free, no AI key needed).

const gnews = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
const yahoo = (s) => `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(s)}&region=US&lang=en-US`;
export const FEEDS = [
  { name: 'Yahoo Finance', url: yahoo('GC=F') },
  { name: 'Yahoo Finance', url: yahoo('SI=F') },
  { name: 'Yahoo Finance', url: yahoo('DX-Y.NYB') },
  { name: 'Google News', url: gnews('"gold price" OR "gold prices" OR bullion when:3d') },
  { name: 'Google News', url: gnews('"silver price" OR "silver prices" when:3d') },
  { name: 'Google News', url: gnews('"US dollar" OR "dollar index" forex when:3d') },
  { name: 'Google News', url: gnews('"Federal Reserve" interest rates inflation when:3d') },
];

// Usual effect on [gold, silver, dollar]: 1 pushes up, -1 pushes down, 0 unclear
export const DRIVERS = {
  hawkish:   { icon: '🏦', label: 'Higher US interest rates', fx: [-1, -1, 1], why: 'Higher rates make savings and bonds pay more. Gold and silver pay no interest, so money moves to the dollar.' },
  dovish:    { icon: '🏦', label: 'Lower US interest rates', fx: [1, 1, -1], why: 'Lower rates make the dollar less attractive, and metals that pay no interest look better.' },
  yieldsUp:  { icon: '📜', label: 'Bond yields rising', fx: [-1, -1, 1], why: 'US government bonds pay more, so they compete with gold and silver and attract money into dollars.' },
  yieldsDown:{ icon: '📜', label: 'Bond yields falling', fx: [1, 1, -1], why: 'US government bonds pay less, so gold and silver look better next to them.' },
  usdUp:     { icon: '💵', label: 'Stronger dollar', fx: [-1, -1, 1], why: 'Metals are priced in dollars. A stronger dollar makes them more expensive for other countries, so demand falls.' },
  usdDown:   { icon: '💵', label: 'Weaker dollar', fx: [1, 1, -1], why: 'Metals are priced in dollars. A weaker dollar makes them cheaper for other countries, so demand grows.' },
  inflUp:    { icon: '🛒', label: 'High inflation', fx: [0, 0, 1], why: 'It can lead to higher US rates, which helps the dollar. For gold it works both ways: people buy it as protection, but higher rates hurt it.' },
  inflDown:  { icon: '🛒', label: 'Cooling inflation', fx: [1, 1, -1], why: 'It gives the US central bank room to lower rates, which usually helps metals and weakens the dollar.' },
  jobsUp:    { icon: '👷', label: 'Strong US economy', fx: [-1, -1, 1], why: 'A strong economy lets US rates stay high, which helps the dollar and weighs on metals.' },
  jobsDown:  { icon: '👷', label: 'Weak US economy', fx: [1, 0, -1], why: 'Weak data raises hopes for lower rates and sends people to gold for safety.' },
  risk:      { icon: '🛡️', label: 'War and world tension', fx: [1, 0, 1], why: 'When people are worried they move money to safe places, mainly gold and the dollar.' },
  calm:      { icon: '🕊️', label: 'World tension easing', fx: [-1, 0, -1], why: 'When worries fade, people need less safety and sell some gold and dollars.' },
  tariffs:   { icon: '🚢', label: 'Tariffs and trade disputes', fx: [1, 0, 0], why: 'Trade fights make markets nervous, which usually brings buyers to gold.' },
  cbBuy:     { icon: '🏛️', label: 'Central banks buying gold', fx: [1, 0, 0], why: 'Countries buying gold for their reserves is large, steady demand.' },
  demandUp:  { icon: '🛍️', label: 'Investors buying metals', fx: [1, 1, 0], why: 'More money is going into gold and silver, which pushes prices up.' },
  demandDown:{ icon: '💸', label: 'Investors selling metals', fx: [-1, -1, 0], why: 'Investors are taking profits or leaving, which pushes prices down.' },
  silverInd: { icon: '🔌', label: 'Silver shortage or factory demand', fx: [0, 1, 0], why: 'Silver is used in solar panels and electronics. More use or less supply pushes its price up.' },
};

const RATE = String.raw`(?:interest[- ])?rates?`;
const R = (s) => new RegExp(s, 'i');
const FADE = String.raw`(?:fad\w+|dim\w*|eas(?:e|es|ed|ing)|cool\w*|wan(?:e|es|ed|ing)|shrink\w*|scal\w+ back|pare\w*|trim\w*|slash\w*|recede\w*|vanish\w*)`;
const UP = String.raw`(?:ris(?:e|es|ing)|rose|climb\w*|jump\w*|surg\w+|gain\w*|rall(?:y|ies|ied)|strength\w*|firm(?:s|ed|er|ing)?|advanc\w+|soar\w*|spik\w+|hits? .{0,20}high|breach\w*|exceed\w*|top(?:s|ped)?|edges? (?:up|higher)|higher|stronger|rebound\w*)`;
const DOWN = String.raw`(?:fall(?:s|ing)?|fell|drop\w*|slip\w*|slid\w*|declin\w+|weak\w*|eas(?:e|es|ed|ing)|retreat\w*|tumbl\w+|sink\w*|sank|dip(?:s|ped)?|soft\w*|cools?|los(?:es|ing)|lower|plung\w+|slump\w*)`;
// a word right after the subject ("dollar slips") or right before it ("weaker dollar")
const moves = (subj, dir, before) => R(String.raw`\b${subj}\b(?:\s+(?:index|also|again|slightly|modestly|sharply|briefly|is|are|to|extends?|\w+ly)){0,2}\s+${dir}\b|\b${before}\s+(?:(?:us|u\.s\.|treasury|bond|the)\s+)*${subj}\b`);
const DOLLAR = String.raw`(?:dollar|greenback|dxy)`;
const YIELD = String.raw`(?:yields?)`;

const RULES = [
  ['hawkish', R(String.raw`hawkish|hawks\b|\b${RATE}[- ]hikes?|\b${RATE} increases?|(?:rais\w+|hik\w+|lift\w*) ${RATE}|higher[- ]for[- ]longer|tighten\w*|(?:fewer|no|less|delay\w*) ${RATE}[- ]cuts?`)],
  ['dovish', R(String.raw`dovish|\b${RATE}[- ]cuts?|(?:cut\w*|lower\w*|slash\w*) ${RATE}|policy easing|monetary easing`)],
  ['yieldsUp', R(moves(YIELD, UP, '(?:higher|rising|surging|climbing)').source + String.raw`|(?:lift|lifts|boost|boosts|push up|pushes up) (?:\w+ )?yields|\byields? weighs?\b|\b[5-9](?:\.\d+)?% yields`)],
  ['yieldsDown', moves(YIELD, DOWN, '(?:lower|falling|easing|declining)')],
  ['usdUp', R(moves(DOLLAR, UP, '(?:stronger|strong|firmer|firm|rising|surging)').source + String.raw`|dollar strength|strength in the dollar`)],
  ['usdDown', R(moves(DOLLAR, DOWN, '(?:weaker|weak|softer|soft|falling|sliding)').source + String.raw`|dollar weakness`)],
  ['inflUp', R(String.raw`(?:hot\w*|sticky|high\w*|rising|stubborn|accelerat\w+) (?:\w+ )?(?:inflation|cpi|pce)|inflation (?:fears?|worr\w+|risks?|concerns?|${UP})|(?:fuels?|revives?|stokes?) (?:\w+ )?inflation`)],
  ['inflDown', R(String.raw`(?:cool\w*|soft\w*|easing|slow\w*|lower|tame) (?:\w+ )?(?:inflation|cpi|pce)|inflation (?:cool\w*|slow\w*|${DOWN})`)],
  ['jobsUp', R(String.raw`(?:strong\w*|solid|robust|upbeat|hot) (?:us |u\.s\. )?(?:jobs?|payrolls?|labor|economic|economy|gdp|retail sales)`)],
  ['jobsDown', R(String.raw`(?:weak\w*|soft\w*|disappointing|slowing) (?:us |u\.s\. )?(?:jobs?|payrolls?|labor|economic|economy|gdp|retail sales)|recession|unemployment ${UP}`)],
  ['calm', R(String.raw`cease-?fire|truce|peace (?:deal|talks?|hopes?|agreement)|de-?escalat\w+|tensions? (?:ease|eases|eased|easing|cool\w*)`)],
  ['risk', R(String.raw`safe[- ]haven (?:demand|buying|bids?|flows?)|geopolitic\w*|\bwar\b|missile|air ?strikes?|invasion|escalat\w+|tensions?\b|\bconflict\b`)],
  ['tariffs', R(String.raw`tariffs?|trade war`)],
  ['cbBuy', R(String.raw`central banks? (?:gold )?(?:buy\w*|purchas\w+|demand|add\w*)|(?:pboc|china|poland|india|turkey).{0,25}gold (?:reserves?|buying|purchases)`)],
  ['demandUp', R(String.raw`etf inflows?|bargain[- ]hunt\w*|dip[- ]buy\w*|record inflows?|(?:strong|robust|rising) (?:investor |physical |investment )?demand`)],
  ['demandDown', R(String.raw`profit[- ]taking|etf (?:outflows?|exit)|liquidat\w+|sell-?off|outflows?|(?:weak|soft|falling) (?:investor |physical |investment )?demand`)],
  ['silverInd', R(String.raw`silver.{0,40}(?:deficit|shortage|industrial demand|solar|supply squeeze|tight supply)|(?:deficit|shortage|solar demand).{0,30}silver`)],
];
const OPPOSITE = [['usdUp', 'usdDown'], ['yieldsUp', 'yieldsDown'], ['inflUp', 'inflDown'], ['demandUp', 'demandDown'], ['jobsUp', 'jobsDown']];

export function classify(title) {
  // other countries' dollars and store names are not the US dollar
  const t = title.replace(/\b(australian|canadian|new zealand|hong kong|singapore|aussie|kiwi|taiwan)\s+dollars?\b/gi, 'fx').replace(/[’‘]/g, "'");
  const hit = new Set(RULES.filter(([, re]) => re.test(t)).map(([id]) => id));
  // "rate hike bets fade" means the opposite of "rate hike"
  const cutFades = R(String.raw`${RATE}[- ]cut\w*(?: \w+){0,2} ${FADE}\b|(?:${FADE}|fewer|no|less|delay\w*) (?:\w+ ){0,3}${RATE}[- ]cuts?`).test(t);
  const hikeFades = R(String.raw`${RATE}[- ]hike\w*(?: \w+){0,2} ${FADE}\b|${FADE} (?:\w+ ){0,3}${RATE}[- ]hikes?`).test(t);
  if (cutFades) { hit.delete('dovish'); hit.add('hawkish'); }
  else if (hikeFades) { hit.delete('hawkish'); hit.add('dovish'); }
  else if (hit.has('hawkish') && hit.has('dovish')) { hit.delete('hawkish'); hit.delete('dovish'); }
  if (/over.?hyped|overdone|scope to weaken|room for weakness/i.test(t)) { hit.delete('hawkish'); hit.delete('dovish'); }
  if (hit.has('calm')) hit.delete('risk');
  for (const [a, b] of OPPOSITE) if (hit.has(a) && hit.has(b)) { hit.delete(a); hit.delete(b); }
  return [...hit];
}

const JUNK = /\bmedal|olympic|golden\b|dollar (?:general|tree)|silver lake\b|\bira\b|jewel|carat|karat|\b(?:22|24|18)k\b|city[- ]wise|gold rate|silver rate|today in (?:india|delhi|mumbai|chennai|pakistan|dubai)|horoscope|lottery|coupon|how to (?:buy|invest)|best .{0,20}stocks|stocks? to (?:buy|watch)|quarter(?:ly)? results|drill|private placement|\bcrypto|bitcoin|xrp|icymi|intersect(?:s|ing|ed)\b|heap leach|\b(?:tsx|nyse|asx|nasdaq)\b|\bg\/t\b|\bkoz\b|undervalued|mining stocks?|gold stocks?|miners could|how to get|gauntlet|exchange rate|live rate|\btola\b|\bbhari\b|borrowers|price searches|resources (?:reports|targets|announces)|gold (?:accelerates|corp|ltd)/i;
export function assetsOf(title) {
  const a = [];
  if (/\bgold\b|bullion|precious metals?|\bxau/i.test(title)) a.push('gold');
  if (/\bsilver\b|bullion|precious metals?|\bxag/i.test(title)) a.push('silver');
  if (/\b(?:us |u\.s\. )?dollar\b(?! store)|greenback|\bdxy\b/i.test(title.replace(/\b(australian|canadian|new zealand|hong kong|singapore|taiwan)\s+dollars?\b/gi, ''))) a.push('usd');
  return a;
}
const MACRO = /\bfed\b|fomc|federal reserve|treasury yields?|\bcpi\b|\bpce\b|us inflation|u\.s\. inflation|payrolls/i;

// ---------- RSS ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const chr = (n) => { try { return String.fromCodePoint(n); } catch { return ''; } };
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => h ? chr(parseInt(h, 16)) : d ? chr(+d) : ENT[n] ?? m);
const tag = (x, n) => { const m = x.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i')); return m ? decode(m[1]).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : ''; };
export function parseRSS(xml, feedName) {
  return [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(([, x]) => {
    let title = tag(x, 'title');
    const source = tag(x, 'source') || feedName;
    if (title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
    return { title: title.slice(0, 220), source: source.slice(0, 60), url: tag(x, 'link'), t: new Date(tag(x, 'pubDate')) };
  }).filter((i) => i.title && /^https?:\/\//i.test(i.url) && !isNaN(i.t));
}

const words = (s) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
function similar(a, b) { let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.max(1, Math.min(a.size, b.size)) > 0.8; }

export function buildItems(raw, now = new Date(), days = 7, maxReasons = 120, maxOther = 40) {
  // headlines with a clear reason get most of the room, so the 7-day view isn't crowded out
  const out = [], seen = []; let reasons = 0, other = 0;
  const sorted = raw.map((i) => ({ ...i, t: new Date(i.t) })).filter((i) => now - i.t < days * 864e5 && i.t - now < 36e5).sort((a, b) => b.t - a.t);
  for (const i of sorted) {
    if (JUNK.test(i.title)) continue;
    const assets = assetsOf(i.title);
    if (!assets.length && !MACRO.test(i.title)) continue;
    const w = words(i.title);
    if (seen.some((s) => similar(s, w))) continue;
    const drivers = classify(i.title);
    if (drivers.length ? reasons >= maxReasons : other >= maxOther) continue;
    if (drivers.length) reasons++; else other++;
    seen.push(w);
    out.push({ title: i.title, source: i.source, url: i.url, t: i.t.toISOString(), assets, drivers });
  }
  return out;
}

async function getText(url, ms = 12000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'metal-watch/1.0', accept: 'application/rss+xml, application/xml, text/xml' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(timer); }
}

// Returns the new news.json content, or null when every feed failed (the old news stays).
export async function collectNews(previous, now = new Date()) {
  const res = await Promise.allSettled(FEEDS.map(async (f) => {
    const items = parseRSS(await getText(f.url), f.name);
    console.log(`[news] ${f.name}: ${items.length} headlines`);
    return items;
  }));
  res.forEach((r, i) => r.status === 'rejected' && console.warn(`[news] ${FEEDS[i].name} failed: ${r.reason?.message}`));
  const fresh = res.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  if (!fresh.length) return null;
  return { updatedAt: now.toISOString(), drivers: DRIVERS, items: buildItems([...fresh, ...(previous?.items || [])], now) };
}
