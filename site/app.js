(function () {
'use strict';
const ZRH = 'Europe/Zurich';
const MARKETS = {
  us: { label: 'US-Aktien', short: 'US' },
  ch: { label: 'Schweizer Aktien', short: 'CH' },
  asia: { label: 'Asien', short: 'Asien' },
  fx: { label: 'Forex', short: 'FX' },
  crypto: { label: 'Krypto', short: 'Krypto' },
  cmd: { label: 'Rohstoffe', short: 'Rohstoffe' }
};
const EXCHANGES = [
  { name: 'Tokio', sub: 'TSE', cal: 'XTKS', market: 'asia', tz: 'Asia/Tokyo', type: 'ex', sessions: [['09:00', '11:30'], ['12:30', '15:30']] },
  { name: 'Hongkong', sub: 'HKEX', cal: 'XHKG', market: 'asia', tz: 'Asia/Hong_Kong', type: 'ex', sessions: [['09:30', '12:00'], ['13:00', '16:00']] },
  { name: 'Shanghai', sub: 'SSE', cal: 'XSHG', market: 'asia', tz: 'Asia/Shanghai', type: 'ex', sessions: [['09:30', '11:30'], ['13:00', '15:00']] },
  { name: 'Zürich', sub: 'SIX', cal: 'XSWX', market: 'ch', tz: 'Europe/Zurich', type: 'ex', sessions: [['09:00', '17:30']] },
  { name: 'New York', sub: 'NYSE · Nasdaq', cal: 'XNYS', market: 'us', tz: 'America/New_York', type: 'ex', sessions: [['09:30', '16:00']], pre: ['04:00', '09:30'], post: ['16:00', '20:00'] },
  { name: 'Forex', sub: '24 h, Mo–Fr', market: 'fx', tz: 'America/New_York', type: 'fx', hot: ['08:00', '12:00'] },
  { name: 'Gold · Öl', sub: 'CME Globex', market: 'cmd', tz: 'America/Chicago', type: 'cme' },
  { name: 'Krypto', sub: '24/7', market: 'crypto', tz: 'UTC', type: 'always' }
];
const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const PAGE = 30;

let DATA = null;
let newsShown = PAGE;
const state = { markets: new Set(Object.keys(MARKETS)), watch: false };
try {
  const s = JSON.parse(localStorage.getItem('mb-filter') || 'null');
  if (s && Array.isArray(s.markets)) { state.markets = new Set(s.markets.filter(k => MARKETS[k])); state.watch = !!s.watch; }
  if (!state.markets.size) state.markets = new Set(Object.keys(MARKETS));
} catch (e) { /* ohne Speicher weiter */ }
function save() { try { localStorage.setItem('mb-filter', JSON.stringify({ markets: [...state.markets], watch: state.watch })); } catch (e) { /* egal */ } }

// ---------- Zeit
let offCache = {};
function offMin(tz, d) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const p = {}; for (const x of f.formatToParts(d)) p[x.type] = x.value;
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute);
  return Math.round((asUTC - Math.floor(d.getTime() / 60000) * 60000) / 60000);
}
function off(tz, now) { if (!(tz in offCache)) offCache[tz] = offMin(tz, now); return offCache[tz]; }
function local(tz, t, now) { const d = new Date(t + off(tz, now) * 60000); return { dow: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes(), key: d.toISOString().slice(0, 10) }; }
const hm = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const inR = (x, a, b) => x >= hm(a) && x < hm(b);
const fmtHM = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, hour: '2-digit', minute: '2-digit' });
const fmtWD = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, weekday: 'short' });
const todayKey = now => local(ZRH, now.getTime(), now).key;

function override(ex, t, now) {
  if (!ex.cal || !DATA || !DATA.overrides) return null;
  const o = DATA.overrides[ex.cal];
  return o ? o[local(ZRH, t, now).key] || null : null;
}
function basePhase(ex, t, now) {
  if (ex.type === 'always') return 'open';
  const { dow, min } = local(ex.tz, t, now);
  if (ex.type === 'fx') {
    if (dow === 6 || (dow === 0 && min < 1020) || (dow === 5 && min >= 1020)) return 'closed';
    return 'open';
  }
  if (ex.type === 'cme') {
    if (dow === 6 || (dow === 0 && min < 1020) || (dow === 5 && min >= 960)) return 'closed';
    if (min >= 960 && min < 1020) return 'break';
    return 'open';
  }
  if (dow === 0 || dow === 6) return 'closed';
  for (const s of ex.sessions) if (inR(min, s[0], s[1])) return 'open';
  if (min >= hm(ex.sessions[0][0]) && min < hm(ex.sessions[ex.sessions.length - 1][1])) return 'break';
  if (ex.pre && inR(min, ex.pre[0], ex.pre[1])) return 'pre';
  if (ex.post && inR(min, ex.post[0], ex.post[1])) return 'post';
  return 'closed';
}
function phase(ex, t, now) {
  const p = basePhase(ex, t, now);
  const o = override(ex, t, now);
  if (!o) return p;
  if (o.status === 'closed') return 'closed';
  if (o.status === 'early' && o.close && local(ZRH, t, now).min >= hm(o.close) && p !== 'pre') return 'closed';
  return p;
}
function nextChange(ex, t, now) {
  const cur = phase(ex, t, now); const step = 300000;
  let x = Math.ceil((t + 1) / step) * step;
  for (let i = 0; i < 2600; i++) { if (phase(ex, x, now) !== cur) return x; x += step; }
  return null;
}
function when(x, now) {
  const same = local(ZRH, x, now).key === todayKey(now);
  return (same ? '' : fmtWD.format(new Date(x)).replace('.', '') + ' ') + fmtHM.format(new Date(x));
}
function statusOf(ex, now) {
  const t = now.getTime(); const p = phase(ex, t, now);
  if (ex.type === 'always') return { p, label: 'Offen', next: 'rund um die Uhr' };
  const o = override(ex, t, now);
  const nc = nextChange(ex, t, now); const w = nc ? when(nc, now) : '';
  const np = nc ? phase(ex, nc, now) : '';
  if (p === 'open') return { p, label: 'Offen', next: (np === 'break' ? 'Pause ab ' : 'bis ') + w + (o && o.status === 'early' ? ' (verkürzt)' : '') };
  if (p === 'pre') return { p, label: 'Vorbörse', next: 'Eröffnung ' + w };
  if (p === 'post') return { p, label: 'Nachbörse', next: 'bis ' + w };
  if (p === 'break') return { p, label: ex.type === 'cme' ? 'Tagespause' : 'Mittagspause', next: 'bis ' + w };
  const holiday = o && o.status === 'closed' ? (o.name || 'Feiertag') + ', ' : '';
  return { p, label: 'Geschlossen', next: holiday + (np === 'pre' ? 'Vorbörse ab ' : 'öffnet ') + w };
}
function conv(tz, s, now) { return ((hm(s) - off(tz, now) + off(ZRH, now)) % 1440 + 1440) % 1440; }
function segs(ex, now) {
  const out = [];
  const add = (a, b, cls) => { if (b <= a) { out.push({ s: a, e: 1440, cls }); if (b > 0) out.push({ s: 0, e: b, cls }); } else out.push({ s: a, e: b, cls }); };
  if (ex.type === 'always') { out.push({ s: 0, e: 1440, cls: 'main' }); return out; }
  if (ex.type === 'fx') { out.push({ s: 0, e: 1440, cls: 'main' }); add(conv(ex.tz, ex.hot[0], now), conv(ex.tz, ex.hot[1], now), 'hot'); return out; }
  if (ex.type === 'cme') { add(conv(ex.tz, '17:00', now), conv(ex.tz, '16:00', now), 'main'); return out; }
  const o = override(ex, now.getTime(), now);
  if (o && o.status === 'closed') return out;
  if (ex.pre) add(conv(ex.tz, ex.pre[0], now), conv(ex.tz, ex.pre[1], now), 'ext');
  if (ex.post && !(o && o.status === 'early')) add(conv(ex.tz, ex.post[0], now), conv(ex.tz, ex.post[1], now), 'ext');
  for (const s of ex.sessions) add(conv(ex.tz, s[0], now), conv(ex.tz, s[1], now), 'main');
  if (o && o.status === 'early' && o.close) {
    const c = hm(o.close);
    return out.filter(s => s.cls !== 'main' || s.s < c).map(s => (s.cls === 'main' && s.e > c ? { s: s.s, e: c, cls: s.cls } : s));
  }
  return out;
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
const pass = (m, w) => state.markets.has(m) && (!state.watch || !!w);
const star = (w, adaptive) => w ? `<span class="star${adaptive ? ' adaptive' : ''}" title="${adaptive ? 'Adaptive' : 'Feste'} Watchlist: ${esc(w)}">★</span>` : '';

// ---------- Zeitachse
function renderTimeline(now) {
  const el = document.getElementById('timeline');
  const nowMin = local(ZRH, now.getTime(), now).min;
  const pct = m => (m / 1440 * 100).toFixed(3) + '%';
  let html = '<div class="tl-row tl-axis" aria-hidden="true"><div class="axis">';
  for (let h = 0; h <= 24; h += 3) html += `<span class="${h % 6 ? 'odd' : ''}" style="left:${pct(h * 60)}">${String(h).padStart(2, '0')}</span>`;
  html += '</div></div>';
  const rows = EXCHANGES.filter(ex => state.markets.has(ex.market));
  for (const ex of rows) {
    const st = statusOf(ex, now);
    html += `<div class="tl-row">
      <div class="tl-name"><strong>${esc(ex.name)}</strong><span>${esc(ex.sub)}</span></div>
      <div class="tl-status"><span class="chip ${st.p}">${st.label}</span><span class="tl-next">${esc(st.next)}</span></div>
      <div class="tl-track" role="img" aria-label="${esc(ex.name)}: ${st.label}, ${esc(st.next)}">
        ${segs(ex, now).map(s => `<div class="seg ${s.cls}" style="left:${pct(s.s)};width:${pct(s.e - s.s)}"></div>`).join('')}
        <div class="now" style="left:${pct(nowMin)}"></div>
      </div></div>`;
  }
  if (!rows.length) html += '<div class="empty">Keine Märkte ausgewählt.</div>';
  el.innerHTML = html;
}

// ---------- Termine
function dinfo(key) { const [y, m, d] = key.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); return { dow: dt.getUTCDay(), d, m: m - 1 }; }
const SORT = { 0: '00:00', 1: '12:00', 2: '16:00', 3: '22:00', 4: '23:58' };
function sortKey(e) { return e.k === 'earnings' ? SORT[e.sk] || '23:58' : (e.t || '00:00'); }
function evRow(e) {
  const earn = e.k === 'earnings', makro = e.k === 'makro';
  const kind = earn ? '<span class="kind earnings">Earnings</span>' : makro ? `<span class="kind makro">${esc(e.thema || 'Wirtschaft')}</span>${e.imp === 3 ? '<span class="imp" title="Hohe Wirkung auf die Märkte">wichtig</span>' : ''}` : '<span class="kind trading">Handelstag</span>';
  const tcls = earn ? ' class="k"' : '';
  const open = earn && window.MBE && e._i != null;
  const attrs = open ? ` ev-earn" tabindex="0" role="button" data-ei="${e._i}" aria-label="${esc(e.title)}: Details zu den Quartalszahlen` : '';
  const mine = earn && window.MBP && (window.MBP.held(e.tk) || window.MBP.held(e.id)) ? '<span class="mine" title="In deinem Portfolio">Portfolio</span>' : '';
  return `<li class="ev${attrs}"><time${tcls}>${esc(e.t || '–')}</time>
    <div><div class="ev-title">${esc(e.title)}${e.tk ? `<span class="tk">${esc(e.tk)}</span>` : ''}${star(e.w, e.adaptive)}${mine}${open ? window.MBE.chip(e) : ''}</div>
    <div class="ev-sub">${kind} · ${esc(e.sub)}</div></div>
    <span class="mtag">${MARKETS[e.m] ? MARKETS[e.m].short : ''}</span></li>`;
}
// Gestern gemeldete Earnings erscheinen oben bei heute, solange die Daten von heute sind
function eventsFor(key) {
  const first = (DATA.days || [])[0] === key;
  return (DATA.events || []).filter(e => (e.late ? first : e.d === key) && pass(e.m, e.w)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}
function emptyText() { return state.watch ? 'Keine Termine zu deiner Watchlist.' : 'Keine Termine für die gewählten Märkte.'; }
function dayKeys(now) {
  const days = DATA.days || [];
  const i = Math.max(0, days.indexOf(todayKey(now)));
  return days.slice(i);
}

function renderTwo(now) {
  const keys = dayKeys(now);
  document.getElementById('twoDays').innerHTML = keys.slice(0, 2).map((key, i) => {
    const di = dinfo(key); const evs = eventsFor(key);
    return `<div class="card"><div class="card-head"><div class="day-title"><h2>${i ? 'Morgen' : 'Heute'}</h2><span class="d">${WD[di.dow]}, ${di.d}. ${MON[di.m]}</span></div><span class="legend">${evs.length} Termin${evs.length === 1 ? '' : 'e'}</span></div>
      ${evs.length ? `<ul class="evs">${evs.map(evRow).join('')}</ul>` : `<div class="empty">${emptyText()}</div>`}</div>`;
  }).join('') || '<div class="empty">Keine Daten für heute. Die nächste Aktualisierung holt sie nach.</div>';
  renderNews(now);
}
let pfOnly = false;
const mineOf = n => (window.MBP && window.MBP.mine ? window.MBP.mine(n) : null);
function renderNews(now) {
  const pfBtn = document.getElementById('pfNews');
  const hasPf = !!(window.MBP && window.MBP.any && window.MBP.any());
  if (pfBtn) { pfBtn.hidden = !hasPf; pfBtn.setAttribute('aria-pressed', String(pfOnly && hasPf)); }
  const all = (DATA.news || []).filter(n => (pfOnly && hasPf) ? !!mineOf(n) : pass(n.m, n.w));
  const list = all.slice(0, newsShown);
  const tk = todayKey(now);
  document.getElementById('news').innerHTML = list.length ? list.map(n => {
    const t = n.t * 1000; const day = local(ZRH, t, now).key === tk ? '' : '<span class="kind" style="display:block;color:var(--muted)">gestern</span>';
    const url = safeUrl(n.url);
    const title = url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : esc(n.title);
    const wl = n.w ? `<span class="wname${n.adaptive ? ' adaptive' : ''}">${esc(n.w)}</span>` : '';
    const mine = mineOf(n) ? '<span class="mine" title="Betrifft einen Titel in deinem Portfolio">Portfolio</span>' : '';
    return `<li class="ev"><time>${fmtHM.format(new Date(t))}${day}</time>
      <div><div class="ev-title">${n.prio ? '<span class="prio">Wichtig</span>' : ''}${title}${star(n.w, n.adaptive)}${wl}${mine}</div>
      <div class="ev-sub">${esc(n.src)}${n.sub ? ' · ' + esc(n.sub.length > 160 ? n.sub.slice(0, 157) + '…' : n.sub) : ''}</div></div>
      <span class="mtag">${MARKETS[n.m] ? MARKETS[n.m].short : ''}</span></li>`;
  }).join('') : `<li class="empty">${pfOnly ? 'Keine Schlagzeilen zu deinen Portfolio-Titeln.' : state.watch ? 'Keine Schlagzeilen zu deiner Watchlist.' : 'Keine Schlagzeilen für die gewählten Märkte.'}</li>`;
  const more = document.getElementById('moreNews');
  more.hidden = all.length <= newsShown;
  more.textContent = `Mehr Schlagzeilen anzeigen (${all.length - list.length} weitere)`;
}
document.getElementById('moreNews').addEventListener('click', () => { newsShown += PAGE; renderNews(new Date()); });
document.getElementById('pfNews').addEventListener('click', () => { pfOnly = !pfOnly; newsShown = PAGE; renderNews(new Date()); });
// Sobald das Portfolio geladen ist (Namen für die Zuordnung), Schlagzeilen neu zeichnen
window.MBNews = () => { if (DATA) renderNews(new Date()); };
// Earnings antippen: Details mit Stand, Erwartung und Wahrscheinlichkeit
function openEarn(el) { const ev = DATA && DATA.events && DATA.events[+el.dataset.ei]; if (ev && window.MBE) window.MBE.open(ev); }
document.addEventListener('click', e => { const li = e.target.closest('.ev-earn'); if (li && !e.target.closest('a')) openEarn(li); });
document.addEventListener('keydown', e => { const li = e.target.closest && e.target.closest('.ev-earn'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openEarn(li); } });

const CAL_SHORT = { XNYS: 'US', XSWX: 'CH', XTKS: 'Tokio', XHKG: 'HK', XSHG: 'Shanghai' };
function dayChips(key, dow) {
  const out = [];
  const cal = DATA.calendar || {};
  const exFor = { us: ['XNYS'], ch: ['XSWX'], asia: ['XTKS', 'XHKG', 'XSHG'] };
  for (const m of Object.keys(MARKETS)) {
    if (!state.markets.has(m)) continue;
    if (exFor[m]) {
      for (const cid of exFor[m]) {
        const x = (cal[cid] || {})[key] || { status: dow === 0 || dow === 6 ? 'weekend' : 'open' };
        let c = 'open', t = 'offen';
        if (x.status === 'closed') { c = 'closed'; t = 'zu (' + (x.name || 'Feiertag') + ')'; }
        else if (x.status === 'early') { c = 'pre'; t = 'bis ' + x.close; }
        else if (x.status === 'weekend') { c = 'closed'; t = 'zu'; }
        else if (x.status === 'unknown') { c = 'open'; t = 'offen?'; }
        out.push(`<span class="chip ${c}">${CAL_SHORT[cid]} ${esc(t)}</span>`);
      }
    } else {
      let c = 'open', t = 'offen';
      if (m !== 'crypto') {
        if (dow === 6) { c = 'closed'; t = 'zu'; }
        else if (dow === 0) { if (m === 'fx') { c = 'pre'; t = 'ab 23:00'; } else { c = 'closed'; t = 'zu'; } }
        else if (dow === 5) { t = 'bis 23:00'; }
      }
      out.push(`<span class="chip ${c}">${MARKETS[m].short} ${t}</span>`);
    }
  }
  return out.join('');
}
function renderWeek(now) {
  const keys = dayKeys(now);
  document.getElementById('week').innerHTML = keys.map((key, i) => {
    const di = dinfo(key); const evs = eventsFor(key); const we = di.dow === 0 || di.dow === 6;
    return `<article class="wday${we ? ' weekend' : ''}">
      <div class="wdate"><div class="n">${di.d}.</div><div class="w">${WD[di.dow]}</div>${i === 0 ? '<span class="badge">Heute</span>' : i === 1 ? '<span class="badge">Morgen</span>' : ''}</div>
      <div style="min-width:0"><div class="mstat">${dayChips(key, di.dow)}</div>
      ${evs.length ? `<ul class="evs">${evs.map(evRow).join('')}</ul>` : `<div class="empty">${emptyText()}</div>`}</div></article>`;
  }).join('');
  const ah = (DATA.ahead || []).filter(a => a.m.some(m => state.markets.has(m)));
  document.getElementById('ahead').innerHTML = ah.length ? ah.map(a => `<li><b>${esc(a.label)}</b><span>${esc(a.text)}</span></li>`).join('') : '<li class="empty">Nichts für die gewählten Märkte in den nächsten 60 Tagen.</li>';
}

function renderWatchlist() {
  const wl = DATA.watchlist || { fixed: [], adaptive: [], groups: {} };
  const ad = wl.adaptive.filter(a => state.markets.has(a.market));
  document.getElementById('adaptive').innerHTML = ad.length ? ad.map(a => `<li><div><strong>${esc(a.name)}</strong><span class="tk">${esc(a.id)}</span></div><span class="mtag">${MARKETS[a.market].short}</span><div class="why">${esc(a.reason)}</div></li>`).join('')
    : '<li class="empty">Gerade keine zusätzlichen Titel.</li>';
  const groups = wl.groups || {};
  const fixed = wl.fixed.filter(i => state.markets.has(i.market));
  document.getElementById('fixedCount').textContent = `${wl.fixed.length} Titel, doppelte zusammengelegt`;
  document.getElementById('fixed').innerHTML = Object.entries(groups).map(([g, label]) => {
    const its = fixed.filter(i => i.groups.includes(g));
    if (!its.length) return '';
    return `<div class="wl-group"><h3>${esc(label)}<span>${its.length}</span></h3><div class="wl-chips">${its.map(i => `<span>${esc(i.name)}</span>`).join('')}</div></div>`;
  }).join('') || '<div class="empty">Keine Titel für die gewählten Märkte.</div>';
}

function renderSummary(now) {
  const keys = dayKeys(now);
  const today = keys.length ? eventsFor(keys[0]) : [];
  const earn = today.filter(e => e.k === 'earnings' && !e.late).length;
  const mk = today.filter(e => e.k === 'makro' && e.imp === 3).length;
  const news = (DATA.news || []).filter(n => pass(n.m, n.w));
  const imp = news.filter(n => n.prio).length;
  const open = EXCHANGES.filter(ex => state.markets.has(ex.market) && phase(ex, now.getTime(), now) === 'open').length;
  const hol = keys.reduce((s, k) => s + (DATA.events || []).filter(e => e.d === k && e.k === 'trading' && /geschlossen|früher/.test(e.title) && state.markets.has(e.m)).length, 0);
  document.getElementById('summary').innerHTML =
    `<span><b>${earn}</b> Earnings heute</span><span><b>${mk}</b> wichtige Wirtschaftsdaten heute</span><span><b>${news.length}</b> Schlagzeilen, davon <b>${imp}</b> wichtig</span><span><b>${open}</b> Märkte gerade offen</span><span>${hol ? `<b>${hol}</b> Feiertag${hol === 1 ? '' : 'e'} oder verkürzte Tage diese Woche` : 'Keine Feiertage diese Woche'}</span>`;
}

// ---------- Filter und Tabs
function renderFilters() {
  document.getElementById('filters').innerHTML = Object.entries(MARKETS).map(([k, v]) => `<button class="fchip" data-m="${k}" aria-pressed="${state.markets.has(k)}">${v.label}</button>`).join('')
    + '<span class="sep" aria-hidden="true"></span>'
    + `<button class="fchip watch" data-w="1" aria-pressed="${state.watch}">★ Nur Watchlist</button>`;
}
document.getElementById('filters').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.m) {
    const k = b.dataset.m; const all = Object.keys(MARKETS).length;
    if (state.markets.has(k) && state.markets.size === 1) state.markets = new Set(Object.keys(MARKETS));
    else if (state.markets.size === all) state.markets = new Set([k]);
    else if (state.markets.has(k)) state.markets.delete(k); else state.markets.add(k);
  } else if (b.dataset.w) { state.watch = !state.watch; }
  newsShown = PAGE; save(); renderAll();
});
const VIEWS = ['heute', 'woche', 'news', 'zeiten', 'watchlist'];
function showView(v) {
  if (!VIEWS.includes(v)) v = 'heute';
  for (const b of document.querySelectorAll('.tab')) b.setAttribute('aria-selected', String(b.dataset.view === v));
  for (const x of VIEWS) document.getElementById('view-' + x).hidden = x !== v;
  document.getElementById('filters').hidden = v === 'watchlist';
}
document.querySelector('.tabs').addEventListener('click', e => {
  const b = e.target.closest('.tab'); if (!b) return;
  try { history.replaceState(null, '', '#' + b.dataset.view); } catch (err) { /* egal */ }
  showView(b.dataset.view);
});
window.addEventListener('hashchange', () => showView(location.hash.slice(1)));

function renderHeader(now) {
  const di = dinfo(todayKey(now));
  document.getElementById('briefDate').textContent = `${WD[di.dow]}, ${di.d}. ${MON[di.m]} ${todayKey(now).slice(0, 4)}`;
  document.getElementById('clock').textContent = fmtHM.format(now);
  if (DATA && DATA.generated) {
    const g = new Date(DATA.generated);
    const sameDay = local(ZRH, g.getTime(), now).key === todayKey(now);
    document.getElementById('stamp').textContent = 'Stand: ' + (sameDay ? 'heute' : fmtWD.format(g).replace('.', '')) + ' ' + fmtHM.format(g);
    const hours = (now - g) / 3600000;
    const note = document.getElementById('staleNote');
    note.hidden = hours < 20;
    note.className = 'stale';
    note.textContent = 'Die Daten sind älter als 20 Stunden. Die automatische Aktualisierung ist wohl ausgefallen.';
  }
}

function tick() {
  const now = new Date(); offCache = {};
  renderHeader(now);
  renderTimeline(now);
  if (DATA) renderSummary(now);
}
function renderAll() {
  const now = new Date(); offCache = {};
  renderFilters();
  if (DATA) { renderTwo(now); renderWeek(now); renderWatchlist(); }
  if (window.MBP) window.MBP.render(DATA);
  tick();
}

showView(location.hash.slice(1));
renderAll();
setInterval(tick, 30000);
fetch('data.json?t=' + Date.now(), { cache: 'no-store' })
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => { DATA = d; (DATA.events || []).forEach((e, i) => { e._i = i; }); renderAll(); })
  .catch(() => {
    document.getElementById('stamp').textContent = 'Daten konnten nicht geladen werden.';
    if (window.MBP) window.MBP.render(null);
    document.getElementById('twoDays').innerHTML = '<div class="stale">Die Daten fehlen gerade. Lade die Seite in ein paar Minuten neu.</div>';
  });
})();
