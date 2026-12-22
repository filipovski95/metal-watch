/* Metal Watch — News tab: why prices move, what comes next, headlines */
window.MWNews = ({ $, S, ASSETS, sgn, cls, ago, change }) => {
  const ORDER = ['gold', 'silver', 'usd'];
  const NAME = { gold: 'Gold', silver: 'Silver', usd: 'Dollar' };
  const FLAT = { '24h': 0.15, '7d': 0.4 }; // smaller moves than this count as "almost unchanged"
  // headlines come from the internet: always escape them
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const link = (u) => (/^https?:\/\//i.test(u) ? esc(u) : '#');
  const effect = (d, name) => S.news?.drivers?.[d]?.fx?.[ORDER.indexOf(name)] || 0;

  // Which drivers in the headlines fit the direction the price really moved?
  function explain(name, win) {
    const ch = change(name, win);
    const dir = ch == null || Math.abs(ch) < FLAT[win] ? 0 : Math.sign(ch);
    const since = Date.now() - (win === '24h' ? 36 : 168) * 36e5;
    const count = {};
    for (const it of S.news?.items || []) {
      if (new Date(it.t) < since) continue;
      for (const d of it.drivers) (count[d] ??= []).push(it);
    }
    const ranked = Object.entries(count).filter(([d]) => effect(d, name)).sort((a, b) => b[1].length - a[1].length)
      // "stronger dollar" is not a reason for the dollar itself to rise
      .filter(([d]) => !(name === 'usd' && d.startsWith('usd')));
    const side = (sign) => ranked.filter(([d]) => effect(d, name) === sign).map(([d, items]) => ({ ...S.news.drivers[d], id: d, items }));
    return { ch, dir, up: side(1), down: side(-1) };
  }
  const plural = (n) => `${n} headline${n === 1 ? '' : 's'}`;
  function reason(r) {
    const it = r.items[0];
    return `<div class="reason"><span>${esc(r.icon)}</span><div><b>${esc(r.label)}</b> <span class="muted small">${plural(r.items.length)}</span>
      <p>${esc(r.why)}</p><a class="small" href="${link(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a></div></div>`;
  }
  function whyBlock(name) {
    const x = explain(name, S.whyWin), a = ASSETS[name];
    const word = x.dir > 0 ? 'is rising' : x.dir < 0 ? 'is falling' : 'is almost unchanged';
    const main = x.dir > 0 ? x.up : x.dir < 0 ? x.down : [];
    const other = x.dir > 0 ? x.down : x.dir < 0 ? x.up : [];
    let body;
    if (x.dir === 0) {
      const l = (t, arr) => arr[0] ? `<p class="small"><b>${t}</b> ${arr.slice(0, 2).map((r) => esc(r.label[0].toLowerCase() + r.label.slice(1))).join(', ')}</p>` : '';
      body = l('Pushing up:', x.up) + l('Pushing down:', x.down) || '<p class="small muted">No strong reason in the news right now.</p>';
    } else {
      body = main.length ? main.slice(0, 2).map(reason).join('') : '<p class="small muted">The headlines don\'t show a clear reason for this move.</p>';
      if (other.length) body += `<p class="small muted">Pushing the other way: ${other.slice(0, 2).map((r) => esc(r.label[0].toLowerCase() + r.label.slice(1))).join(', ')}</p>`;
    }
    return `<div class="why"><div class="why-t"><b>${a.icon} ${NAME[name]} ${x.ch == null ? '' : word}</b><span class="chip ${cls(x.ch)}">${sgn(x.ch)}</span></div>${body}</div>`;
  }

  function renderEvents() {
    const E = S.events, now = Date.now();
    const list = (E?.events || []).filter((e) => new Date(e.t) > now - 36e5 && E.kinds[e.kind]).slice(0, 4);
    $('#eventsPanel').classList.toggle('hidden', !list.length);
    $('#events').innerHTML = list.map((e) => {
      const k = E.kinds[e.kind], d = new Date(e.t);
      const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
      const when = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
      return `<details class="event"><summary><span>${esc(k.icon)}</span><div><b>${esc(k.name)}</b><small>${d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></div><span class="chip">${when}</span></summary>
        <p class="small">${esc(k.up)}</p><p class="small">${esc(k.down)}</p><a class="small" href="${link(k.url)}" target="_blank" rel="noopener">Official schedule</a></details>`;
    }).join('');
  }

  function impact(it) {
    return ORDER.map((n) => {
      const s = Math.sign(it.drivers.reduce((t, d) => t + effect(d, n), 0));
      return s ? `<span class="chip ${s > 0 ? 'up' : 'down'}">${NAME[n]} ${s > 0 ? '▲' : '▼'}</span>` : '';
    }).join('');
  }
  function renderList() {
    const f = S.newsFor;
    const all = (S.news?.items || []).filter((it) => f === 'all' || it.assets.includes(f) || it.drivers.some((d) => effect(d, f)));
    $('#newsList').innerHTML = all.length ? all.slice(0, S.newsMax).map((it) => {
      const chips = impact(it), d = S.news.drivers[it.drivers[0]];
      return `<a class="news" href="${link(it.url)}" target="_blank" rel="noopener"><b>${esc(it.title)}</b>
        <span class="muted small">${esc(it.source)} · ${ago(it.t)}</span>
        ${chips ? `<span class="impact"><span class="muted small">Usual effect</span>${chips}</span>` : ''}
        ${chips && d ? `<span class="muted small">${esc(d.why)}</span>` : ''}</a>`;
    }).join('') : `<div class="empty">${S.news ? 'No news here in the last few days.' : 'News arrives with the next price check.'}</div>`;
    $('#newsMore').classList.toggle('hidden', all.length <= S.newsMax);
    $('#newsUpdated').textContent = S.news ? 'News collected ' + ago(S.news.updatedAt) + '. Tap a headline to read the article.' : '';
  }

  function renderTeaser() {
    const n = S.sel, x = explain(n, '24h');
    const top = x.dir > 0 ? x.up[0] : x.dir < 0 ? x.down[0] : null;
    $('#whyLink').classList.toggle('hidden', !S.news);
    $('#whyLinkTitle').textContent = x.dir > 0 ? `Why is ${NAME[n].toLowerCase()} rising?` : x.dir < 0 ? `Why is ${NAME[n].toLowerCase()} falling?` : `What's moving ${NAME[n].toLowerCase()}?`;
    $('#whyLinkTxt').textContent = top ? top.label : 'See news and upcoming events';
  }

  return {
    render() {
      $('#why').innerHTML = S.news ? ORDER.map(whyBlock).join('') : '<div class="empty">News arrives with the next price check.</div>';
      // don't close an event the reader has open
      if (!$('#events details[open]')) renderEvents();
      renderList(); renderTeaser();
    },
  };
};
