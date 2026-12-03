(function () {
'use strict';
const M = window.MB;
const { esc, fmtP, fmtPct, cur, dir, label, badge, heat, HEAT_TOP, HEAT_VOL, spark, colorFor } = M;
const CLASSES = [['stock', 'Aktien'], ['crypto', 'Krypto'], ['fx', 'Forex'], ['cmd', 'Rohstoffe']];
const SECTOR_ORDER = ['Technologie', 'Gesundheit', 'Finanzen', 'Konsum', 'Kommunikation', 'Industrie', 'Energie & Material', 'Immobilien', 'Versorger', 'Sonstige'];
const REGION = { us: 'USA', ch: 'Schweiz', asia: 'Asien' };
const RANGES = ['1T', '5T', '1M', '3M', '6M', '1J'];
const DB_RANGES = ['1M', '3M', '6M', '1J'];  // Datenbank: nur Tageskurse, kein Intraday
const MKT = [['us', 'USA'], ['asia', 'Asien'], ['ch', 'Schweiz']];
const wide = window.matchMedia('(min-width: 1000px)');

let BASIS = null, KURSE = null, NEWS = null, KORR = null;
let DB = null, DBI = [], DBMAP = {}; const CHUNK = {}, CHUNK_LOADING = {};
let FUND = null, SCR = null, fundLoading = null;
// view: 'wl' = Watchlist, 'alle' = alle Aktien (Watchlist und Datenbank) plus Wege zu allen ETFs und Rohstoffen
const state = { q: '', view: 'wl', region: '', sort: 'top', sel: null, range: '1T', closed: [], dbOpen: [] };
try {
  const s = JSON.parse(localStorage.getItem('mb-kurse') || 'null');
  if (s) Object.assign(state, { view: s.view === 'alle' || s.region === 'db' ? 'alle' : 'wl', region: s.region === 'db' ? '' : s.region || '', sort: s.sort || 'top', sel: s.sel || null, range: RANGES.includes(s.range) ? s.range : '1T', closed: s.closed || [], dbOpen: s.dbOpen || [] });
} catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-kurse', JSON.stringify({ view: state.view, region: state.region, sort: state.sort, sel: state.sel, range: state.range, closed: state.closed, dbOpen: state.dbOpen })); } catch (e) { /* egal */ } }
// Titel aus dem Link (z. B. vom Screener). Wird einmal gelesen, weil select() den Hash später überschreibt.
const INIT = decodeURIComponent(location.hash.slice(1));

function items() {
  if (!BASIS) return [];
  const q = (KURSE && KURSE.items) || {};
  return BASIS.items.map(b => Object.assign({}, b, { q: q[b.id] || {} }));
}
const byId = id => items().find(i => i.id === id) || DBMAP[id];

// ---------- Datenbank: Liste mit Kursen in datenbank.json, Details pro Titel in db/b0.json … b31.json
const NCH = 32;
function chunkOf(id) { let h = 0; for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0; return h % NCH; }
function dbItem(r) {
  const k = chunkOf(r.i), b = (CHUNK[k] || {})[r.i] || {};
  return { id: r.i, name: r.n, cls: 'stock', region: r.m, sector: r.s || 'Sonstige', sub: r.u || 'Sonstige', cur: r.k, city: r.city, seit: r.seit, dv: r.dv,
    tags: ['db'], db: true, loaded: !!CHUNK[k], volRank: r.vr, an: b.an || null, anT: b.anT, trend: b.trend || null, vol30: b.vol30, dvol: b.dvol,
    daily: b.daily, links: b.links, kz: b.kz, q: { p: r.p, prev: r.pv, c: r.c, t: r.t, spark: r.sp } };
}
function dbBuild() { DBMAP = {}; DBI = ((DB && DB.items) || []).map(r => (DBMAP[r.i] = dbItem(r))); }
function loadChunk(id) {
  const k = chunkOf(id);
  if (CHUNK[k]) return Promise.resolve();
  if (!CHUNK_LOADING[k]) CHUNK_LOADING[k] = M.getJSON(`db/b${k}.json`).then(d => { CHUNK[k] = (d && d.items) || {}; dbBuild(); });
  return CHUNK_LOADING[k];
}
const isNew = it => it.seit && Date.now() - Date.parse(it.seit) < 36 * 3600000;
function fmtDV(v) { return v == null ? '–' : v >= 1e9 ? M.num(v / 1e9, 1) + ' Mrd.' : M.num(v / 1e6, v >= 1e8 ? 0 : 1) + ' Mio.'; }

// ---------- Watchlist
function rowHtml(it) {
  const q = it.q;
  const ad = (it.tags || []).includes('adaptive') ? '<span class="tag ad">adaptiv</span>' : it.db && isNew(it) ? '<span class="tag nw">neu</span>' : '';
  return `<button class="wr" data-id="${esc(it.id)}"${it.id === state.sel ? ' aria-current="true"' : ''}>
    ${badge(it)}
    <span class="wn"><b>${esc(label(it))}${ad}</b><small>${esc(it.name)}</small></span>
    ${spark(q.spark, q.prev)}
    <span class="wp">${fmtP(q.p, it)}</span>
    <span class="wc ${dir(q.c)}">${fmtPct(q.c)}</span>
    <span class="wks"><span class="wk" style="${heat(q.top, HEAT_TOP)}" title="Aktualität ${q.top ?? '–'} von 100"><i>Akt.</i>${q.top ?? '–'}</span><span class="wk" style="${heat(it.volRank, HEAT_VOL)}" title="Volatilität ${it.volRank ?? '–'} von 100"><i>Vol.</i>${it.volRank ?? '–'}</span></span>
  </button>`;
}
function sorter(a, b) {
  if (state.sort === 'name') return a.name.localeCompare(b.name, 'de');
  if (state.sort === 'vol') return (b.volRank ?? -1) - (a.volRank ?? -1);
  if (state.sort === 'chg') return Math.abs(b.q.c ?? 0) - Math.abs(a.q.c ?? 0);
  if (a.db !== b.db) return a.db ? 1 : -1;  // Watchlist zuerst, die Datenbank hat keine Aktualität
  if (a.db && b.db) return (b.dv ?? -1) - (a.dv ?? -1);  // Datenbank: meistgehandelte zuerst
  return (b.q.top ?? -1) - (a.q.top ?? -1);
}
const matches = (it, q) => it.name.toLowerCase().includes(q) || it.id.toLowerCase().includes(q) || label(it).toLowerCase().includes(q);
function dbFiltered() {
  const q = state.q.trim().toLowerCase();
  if (state.view === 'alle') return [];
  if (!q || state.region === 'adaptive') return [];
  return DBI.filter(it => matches(it, q) && (!state.region || it.region === state.region));
}
// Alle Aktien: Watchlist-Aktien und Datenbank zusammen
function allStocks() {
  const q = state.q.trim().toLowerCase();
  return items().filter(i => i.cls === 'stock').concat(DBI)
    .filter(it => (!q || matches(it, q)) && (!state.region || state.region === 'adaptive' || it.region === state.region));
}
function filtered() {
  const q = state.q.trim().toLowerCase();
  return items().filter(it => {
    if (q && !matches(it, q)) return false;
    if (state.region === 'adaptive') return (it.tags || []).includes('adaptive');
    if (state.region && it.cls === 'stock' && it.region !== state.region) return false;
    if (state.region && it.cls !== 'stock') return false;
    return true;
  });
}
function subRows(list) {
  const subs = {};
  for (const it of list) (subs[it.sub || 'Sonstige'] = subs[it.sub || 'Sonstige'] || []).push(it);
  return Object.keys(subs).sort((a, b) => subs[b].length - subs[a].length || a.localeCompare(b, 'de'))
    .map(s => `<div class="wl-sub">${esc(s)}<span>${subs[s].length}</span></div>` + subs[s].sort(sorter).map(rowHtml).join('')).join('');
}
const secOrder = keys => keys.sort((a, b) => {
  const ia = SECTOR_ORDER.indexOf(a), ib = SECTOR_ORDER.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'de');
});
function dbSections(all) {
  const groups = {};
  for (const it of all) ((groups[it.region] = groups[it.region] || {})[it.sector] = groups[it.region][it.sector] || []).push(it);
  return groups;
}
function renderAll(el) {
  const all = allStocks(), q = state.q.trim();
  const nNew = DBI.filter(isNew).length, other = otherMatches();
  document.getElementById('wlCount').textContent = `${M.num(all.length, 0)} Aktien` + (other.length ? ` · ${other.length} ETFs und Rohstoffe` : '');
  let html = `<div class="db-note">${DB ? `Alle Aktien aus Watchlist und Datenbank, Watchlist zuerst, dann nach Handelsvolumen.${nNew ? ` <b>${nNew} neu</b> seit gestern.` : ''} Klick auf einen Titel öffnet die Grossansicht.` : 'Die Datenbank wird geladen …'}</div>`;
  if (!q) html += otherCards();
  if (DB && !all.length && !other.length) html += '<div class="empty">Keine Titel gefunden.</div>';
  const groups = dbSections(all);
  for (const [m, ml] of MKT) {
    const g = groups[m]; if (!g) continue;
    html += `<div class="wl-cls">Aktien ${ml}<span>${Object.values(g).reduce((s, l) => s + l.length, 0)}</span></div>`;
    for (const sec of secOrder(Object.keys(g))) {
      const list = g[sec], key = `db|${m}|${sec}`;
      const open = (!!q && all.length <= 300) || state.dbOpen.includes(key);
      const avg = list.filter(i => i.q.c != null), avgC = avg.length ? avg.reduce((s, i) => s + i.q.c, 0) / avg.length : null;
      html += `<details class="wl-sec" data-key="${esc(key)}" data-db${open ? ' open' : ''} style="--b:${colorFor(list[0])}">
        <summary><span class="dot"></span>${esc(sec)}<span class="cnt">${list.length}</span><span class="avg ${dir(avgC)}" title="Durchschnitt heute">Ø ${fmtPct(avgC, 1)}</span></summary>${open ? subRows(list) : ''}</details>`;
    }
  }
  el.innerHTML = html + otherRows(other);
}
function renderList() {
  const el = document.getElementById('list');
  if (!BASIS) return;
  document.getElementById('wlHead').textContent = state.view === 'alle' ? 'Alle Titel' : 'Watchlist';
  if (state.view === 'alle') { renderAll(el); return; }
  const all = filtered(), extra = dbFiltered(), other = otherMatches();
  document.getElementById('wlCount').textContent = `${all.length} Titel` + (extra.length ? ` · ${extra.length} weitere Aktien` : '') + (other.length ? ` · ${other.length} ETFs und Rohstoffe` : '');
  if (!all.length && !extra.length && !other.length) { el.innerHTML = '<div class="empty">Keine Titel gefunden.</div>'; return; }
  let html = '';
  for (const [cls, clsLabel] of CLASSES) {
    const ofCls = all.filter(i => i.cls === cls);
    if (!ofCls.length) continue;
    html += `<div class="wl-cls">${clsLabel}<span>${ofCls.length}</span></div>`;
    const sectors = {};
    for (const it of ofCls) (sectors[it.sector || 'Sonstige'] = sectors[it.sector || 'Sonstige'] || []).push(it);
    const order = Object.keys(sectors).sort((a, b) => {
      const ia = SECTOR_ORDER.indexOf(a), ib = SECTOR_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'de');
    });
    for (const sec of order) {
      const list = sectors[sec];
      const subs = {};
      for (const it of list) (subs[it.sub || 'Sonstige'] = subs[it.sub || 'Sonstige'] || []).push(it);
      const subOrder = Object.keys(subs).sort((a, b) => subs[b].length - subs[a].length || a.localeCompare(b, 'de'));
      const key = cls + '|' + sec;
      const open = state.q || !state.closed.includes(key);
      const avg = list.filter(i => i.q.c != null);
      const avgC = avg.length ? avg.reduce((s, i) => s + i.q.c, 0) / avg.length : null;
      const title = cls === 'stock' ? sec : clsLabel;
      html += `<details class="wl-sec" data-key="${esc(key)}"${open ? ' open' : ''} style="--b:${colorFor(list[0])}">
        <summary><span class="dot"></span>${esc(title)}<span class="cnt">${list.length}</span><span class="avg ${dir(avgC)}" title="Durchschnitt heute">Ø ${fmtPct(avgC, 1)}</span></summary>`;
      for (const s of subOrder) {
        if (cls === 'stock' || subOrder.length > 1) html += `<div class="wl-sub">${esc(s)}<span>${subs[s].length}</span></div>`;
        html += subs[s].sort(sorter).map(rowHtml).join('');
      }
      html += '</details>';
    }
  }
  if (extra.length) {
    const top = extra.slice().sort(sorter).slice(0, 40);
    html += `<div class="wl-cls">Weitere Aktien<span>${extra.length}</span></div>` + top.map(rowHtml).join('');
    if (extra.length > top.length) html += `<div class="db-note">Weitere ${extra.length - top.length} Treffer unter <button class="lnk" data-go-db>Alle Titel</button>.</div>`;
  }
  el.innerHTML = html + otherRows(other);
}

// ---------- ETFs und Rohstoffe: haben eigene Seiten mit Grossansicht. Hier nur Suche und Wege dorthin.
let OTHER = null, otherLoading = null;
const ETF_COLOR = { rohstoffe: 'Rohstoffe', krypto: 'Krypto', anleihen: 'Gesundheit', geldmarkt: 'Forex', immobilien: 'Konsum' };
const ROH_COLOR = { edelmetalle: 'Rohstoffe', energie: 'Energie & Material', industriemetalle: 'Industrie', agrar: 'Gesundheit', vieh: 'Konsum' };
function loadOther() {
  if (!otherLoading) otherLoading = Promise.all([M.getJSON('etf.json'), M.getJSON('etf-liste.json'), M.getJSON('rohstoffe.json')]).then(([e, l, r]) => {
    const out = [];
    for (const it of Object.values((r && r.items) || {})) out.push({ id: it.id, name: it.name, short: it.short, cls: 'stock', sector: ROH_COLOR[it.kat] || 'Rohstoffe', kind: 'Rohstoff', href: 'rohstoffe.html', cur: it.cur, q: it.q || {} });
    for (const it of Object.values((e && e.items) || {})) out.push({ id: it.id, name: it.name, short: it.short, isin: it.isin, cls: 'stock', sector: ETF_COLOR[it.kat] || 'Technologie', kind: 'ETF', href: 'etfs.html', cur: it.cur, q: it.q || {} });
    for (const x of (l && l.items) || []) out.push({ id: x.i, name: x.n, isin: x.isin, cls: 'stock', sector: ETF_COLOR[x.kat] || 'Technologie', kind: 'ETF', href: 'etfs.html', cur: x.k, q: { p: x.p, prev: x.pv, c: x.c, t: x.t, spark: x.sp } });
    OTHER = { items: out, nEtf: Object.keys((e && e.items) || {}).length, nSix: ((l && l.items) || []).length, nRoh: Object.keys((r && r.items) || {}).length };
    renderList();
  });
  return otherLoading;
}
function otherMatches() {
  const q = state.q.trim().toLowerCase();
  if (q.length < 2) return [];
  if (!OTHER) { loadOther(); return []; }
  return OTHER.items.filter(it => matches(it, q) || String(it.isin || '').toLowerCase() === q);
}
function otherRows(list) {
  if (!list.length) return '';
  const top = list.slice(0, 40);
  return `<div class="wl-cls">ETFs und Rohstoffe<span>${list.length}</span></div>` + top.map(it => `<a class="wr" href="${it.href}#${encodeURIComponent(it.id)}">
    ${badge(it)}<span class="wn"><b>${esc(label(it))}<span class="tag">${esc(it.kind)}</span></b><small>${esc(it.name)}</small></span>
    ${spark(it.q.spark, it.q.prev)}<span class="wp">${fmtP(it.q.p, it)}</span><span class="wc ${dir(it.q.c)}">${fmtPct(it.q.c)}</span><span class="wks"></span></a>`).join('') +
    (list.length > top.length ? `<div class="db-note">Weitere ${list.length - top.length} Treffer, Suche genauer eingrenzen.</div>` : '');
}
function otherCards() {
  if (!OTHER) loadOther();
  const o = OTHER || {};
  return `<div class="all-go">
    <a class="all-card" href="etfs.html" style="--b:var(--c-teal, #0f9d8a)"><b>ETFs</b><span>${o.nEtf ? M.num(o.nEtf, 0) + ' ausgewählte' + (o.nSix ? ' und ' + M.num(o.nSix, 0) + ' weitere an der SIX' : '') : 'Alle ETFs und ETCs'}</span><i>Öffnen →</i></a>
    <a class="all-card" href="rohstoffe.html" style="--b:var(--c-amber, #d98a00)"><b>Rohstoffe</b><span>${o.nRoh ? M.num(o.nRoh, 0) + ' Rohstoffe' : 'Gold, Öl, Kupfer und mehr'}</span><i>Öffnen →</i></a>
  </div>`;
}
document.getElementById('list').addEventListener('toggle', e => {
  const d = e.target; if (!d.matches || !d.matches('details.wl-sec')) return;
  const k = d.dataset.key;
  if (d.hasAttribute('data-db')) {
    if (d.open && !d.querySelector('.wr')) {
      const [, m, sec] = k.split('|');
      d.insertAdjacentHTML('beforeend', subRows(allStocks().filter(i => i.region === m && i.sector === sec)));
    }
    if (state.q.trim()) return;
    state.dbOpen = state.dbOpen.filter(x => x !== k); if (d.open) state.dbOpen.push(k); save();
    return;
  }
  if (state.q) return;
  state.closed = state.closed.filter(x => x !== k); if (!d.open) state.closed.push(k); save();
}, true);

function renderHot() {
  const hot = items().filter(i => i.q.top != null).sort((a, b) => b.q.top - a.q.top).slice(0, 10);
  document.getElementById('hot').innerHTML = hot.map(it => `<button class="hc" data-id="${esc(it.id)}" style="--b:${colorFor(it)}">
      <span class="hc-top">${badge(it, 'sm')}<b>${esc(label(it))}</b><span class="wk" style="${heat(it.q.top, HEAT_TOP)}" title="Aktualität">${it.q.top}</span></span>
      <span class="hc-name">${esc(it.name)}</span>
      ${spark(it.q.spark, it.q.prev, 150, 34)}
      <span class="hc-p"><span>${fmtP(it.q.p, it)}</span><b class="${dir(it.q.c)}">${fmtPct(it.q.c, 1)}</b></span>
    </button>`).join('') || '<div class="empty">Noch keine Werte.</div>';
}
function renderStamp() {
  const now = new Date();
  if (KURSE && KURSE.generated) {
    const g = new Date(KURSE.generated);
    const mins = Math.round((now - g) / 60000);
    document.getElementById('stamp').textContent = `Stand ${M.stampOf(g / 1000)}` + (mins > 60 ? ' · Aktualisierung hängt gerade' : ` · vor ${Math.max(0, mins)} Min. · nächste in höchstens 15 Min.`);
  }
}

// ---------- Detail (rechts neben der Liste auf dem Computer, als Blatt auf dem Handy)
function recClass(rec) { return /verkaufen/i.test(rec || '') ? 'sell' : /kaufen/i.test(rec || '') ? 'buy' : 'hold'; }
function kpis(it) {
  const a = it.an, t = it.trend, q = it.q;
  const pot = a && a.tMean && q.p ? (a.tMean / q.p - 1) * 100 : null;
  const tcls = t ? (t.label === 'Aufwärts' ? 'buy' : t.label === 'Abwärts' ? 'sell' : 'hold') : 'hold';
  return `<div class="kpis">
    ${it.db ? `<div class="kpi"><span>Handel pro Tag</span><b>${fmtDV(it.dv)}</b><small>USD, Ø 20 Tage</small></div>`
    : `<div class="kpi" style="${heat(q.top, HEAT_TOP)}"><span>Aktualität</span><b>${q.top ?? '–'}<small>/100</small></b></div>`}
    <div class="kpi" style="${heat(it.volRank, HEAT_VOL)}"><span>Volatilität</span><b>${it.volRank ?? '–'}<small>/100</small></b></div>
    <div class="kpi k-${a && a.rec ? recClass(a.rec) : 'none'}"><span>Analysten</span><b>${a && a.rec ? esc(a.rec) : '–'}</b>${pot != null ? `<small>Ziel Ø ${fmtP(a.tMean, it)} · ${fmtPct(pot, 1)}</small>` : ''}</div>
    <div class="kpi k-${t ? tcls : 'none'}"><span>Trend</span><b>${t ? esc(t.label) : '–'}</b>${t && t.rsi != null ? `<small>RSI ${t.rsi}</small>` : ''}</div>
  </div>`;
}
function analystBox(it) {
  const a = it.an;
  if (!a) return `<div class="box"><h3>Analysten</h3><p>${it.db && !it.anT ? 'Analystendaten für die Datenbank werden reihum geholt, dieser Titel kommt in den nächsten Läufen dran.' : it.cls === 'stock' ? 'Für diesen Titel liefert die Quelle gerade keine Analystendaten.' : 'Analystenempfehlungen und Kursziele gibt es nur für Aktien.'}</p></div>`;
  const p = it.q.p;
  const pot = a.tMean && p ? (a.tMean / p - 1) * 100 : null;
  let bar = '';
  if (a.tLow && a.tHigh && p) {
    const lo = Math.min(a.tLow, p), hi = Math.max(a.tHigh, p); const pc = v => ((v - lo) / (hi - lo || 1) * 100).toFixed(1) + '%';
    bar = `<div class="tgt" aria-hidden="true"><div class="bar"></div><div class="rng" style="left:${pc(a.tLow)};width:calc(${pc(a.tHigh)} - ${pc(a.tLow)})"></div>
      <div class="mk cur" style="left:${pc(p)}"></div>${a.tMean ? `<div class="mk mean" style="left:${pc(a.tMean)}"></div>` : ''}</div>
      <p class="note"><i class="lgd cur"></i>aktueller Kurs <i class="lgd mean"></i>Kursziel Ø <i class="lgd rng"></i>tiefstes bis höchstes Ziel</p>`;
  }
  return `<div class="box"><h3>Analysten</h3>
    <div>${a.rec ? `<span class="pill ${recClass(a.rec)}">${esc(a.rec)}</span>` : ''} <span class="note">${a.n ? a.n + ' Analysten' : ''}${a.mean ? ' · Note ' + a.mean.toFixed(1) + ' (1 = stark kaufen, 5 = verkaufen)' : ''}</span></div>
    <dl class="kv"><dt>Kursziel Ø</dt><dd>${a.tMean ? fmtP(a.tMean, it) + ' ' + esc(cur(it)) : '–'}</dd>
    <dt>Potenzial</dt><dd class="${dir(pot)}">${pot != null ? fmtPct(pot, 1) : '–'}</dd>
    <dt>Höchstes Ziel</dt><dd>${a.tHigh ? fmtP(a.tHigh, it) : '–'}</dd><dt>Tiefstes Ziel</dt><dd>${a.tLow ? fmtP(a.tLow, it) : '–'}</dd></dl>${bar}</div>`;
}
function trendBox(it) {
  const t = it.trend; const q = it.q;
  const dv = it.dvol ? Math.abs((q.c || 0) / 100) / it.dvol : null;
  const rsiTxt = t && t.rsi != null ? (t.rsi >= 70 ? 'überkauft' : t.rsi <= 30 ? 'überverkauft' : 'neutral') : '';
  const cls = t ? (t.label === 'Aufwärts' ? 'buy' : t.label === 'Abwärts' ? 'sell' : 'hold') : 'hold';
  return `<div class="box"><h3>Was der Markt macht</h3>
    ${t ? `<div><span class="pill ${cls}">Trend ${esc(t.label)}</span></div>
    <dl class="kv"><dt>50-Tage-Linie</dt><dd>${fmtP(t.ma50, it)} ${t.above50 ? '<span class="up">darüber</span>' : '<span class="down">darunter</span>'}</dd>
    ${t.ma200 != null ? `<dt>200-Tage-Linie</dt><dd>${fmtP(t.ma200, it)} ${t.above200 ? '<span class="up">darüber</span>' : '<span class="down">darunter</span>'}</dd>` : ''}
    <dt>RSI (14 Tage)</dt><dd>${t.rsi ?? '–'} ${rsiTxt}</dd>
    <dt>Heute</dt><dd class="${dir(q.c)}">${fmtPct(q.c)}${dv != null ? ` · ${dv.toFixed(1)}× normal` : ''}</dd></dl>` : '<p>Zu wenig Kursverlauf für eine Trendaussage.</p>'}
    <p class="note">Technische Einschätzung aus dem Kursverlauf, kein Kauf- oder Verkaufssignal.</p></div>`;
}
function scoreBox(it) {
  const tp = it.q.topParts || {};
  return `<div class="box"><h3>So entstehen die Werte</h3>
    <dl class="kv"><dt>Meldungen in 24 h</dt><dd>${tp.news ?? 0}</dd><dt>Bewegung heute</dt><dd>${tp.move ?? 0} / 100</dd><dt>Earnings in 2 Tagen</dt><dd>${tp.earn ? 'ja' : 'nein'}</dd>
    <dt>Schwankung 30 Tage</dt><dd>${it.vol30 != null ? String(it.vol30) + ' % p. a.' : '–'}</dd></dl>
    <p class="note">Aktualität mischt News, Tagesbewegung und anstehende Earnings. Volatilität 100 heißt: schwankt am stärksten in deiner Watchlist.</p></div>`;
}
// Meldungen der Watchlist aus dem Briefing, im Format der Infos pro Titel
const wlNews = it => ((NEWS && NEWS.news) || []).filter(n => n.w && (n.w === it.news || n.w === it.name) && n.title).map(n => [n.t, n.title, n.url, n.src]);
function newsBox(it) {
  const list = ((NEWS && NEWS.news) || []).filter(n => n.w && (n.w === it.news || n.w === it.name)).slice(0, 6);
  return `<div class="box wide"><h3>Schlagzeilen</h3>${list.length ? `<ul class="news">${list.map(n => {
    const u = M.safeUrl(n.url);
    return `<li><span class="note">${M.fmtHM.format(new Date(n.t * 1000))} · ${esc(n.src)}</span>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<span>${esc(n.title)}</span>`}</li>`;
  }).join('')}</ul>` : '<p>Keine Schlagzeilen in den letzten 30 Stunden.</p>'}</div>`;
}
function corrLi(id, r) {
  const o = byId(id) || { id, name: id };
  return `<li><button class="lnk" data-id="${esc(o.id)}">${badge(o, 'xs')}${esc(o.name)}</button><span class="rbar ${r < 0 ? 'neg' : ''}"><i style="width:${Math.abs(r)}%"></i></span><b class="${r < 0 ? 'down' : 'up'}">${(r > 0 ? '+' : '−') + M.num(Math.abs(r) / 100)}</b></li>`;
}
function dbCorrBox(it) {
  const l = it.links; if (!l || !l.p || !l.p.length) return '';
  return `<div class="box"><h3>Bewegt sich oft mit</h3><ul class="corr">${l.p.slice(0, 6).map(([id, r]) => corrLi(id, r)).join('')}</ul>
    ${l.n && l.n.length ? `<h3>Bewegt sich oft gegenläufig</h3><ul class="corr">${l.n.slice(0, 3).map(([id, r]) => corrLi(id, r)).join('')}</ul>` : ''}
    <p class="note">Wochenkurse der letzten 3 Jahre, verglichen mit allen Titeln der Watchlist und der Datenbank.</p></div>`;
}
function dbBox(it) {
  return `<div class="box"><h3>Datenbank</h3><dl class="kv"><dt>Markt</dt><dd>${esc(REGION[it.region] || '–')}</dd><dt>Hauptsitz</dt><dd>${esc(it.city || '–')}</dd>
    <dt>Aufgenommen</dt><dd>${it.seit ? esc(new Date(it.seit).toLocaleDateString('de-CH')) : '–'}</dd><dt>Schwankung 30 Tage</dt><dd>${it.vol30 != null ? String(it.vol30) + ' % p. a.' : '–'}</dd></dl>
    <p class="note">Titel der Datenbank haben Tageskurse, Trend, Analysten und Zusammenhänge. Schlagzeilen und Intraday-Kurse gibt es für die Watchlist.</p></div>`;
}
function corrBox(it) {
  if (it.db) return dbCorrBox(it);
  if (!KORR || !KORR.periods) return '';
  const per = KORR.periods.max || KORR.periods['10j'] || KORR.periods['3j'] || KORR.periods['1j']; if (!per) return '';
  const i = per.ids.indexOf(it.id); if (i < 0) return '';
  const all = {}; for (const b of items()) all[b.id] = b;
  const row = per.m[i].map((r, j) => [r, j]).filter(([r, j]) => j !== i && r != null);
  const pos = row.slice().sort((a, b) => b[0] - a[0]).slice(0, 5);
  const neg = row.slice().sort((a, b) => a[0] - b[0]).filter(x => x[0] < -10).slice(0, 3);
  const li = ([r, j]) => corrLi((all[per.ids[j]] || { id: per.ids[j] }).id, r);
  return `<div class="box"><h3>Bewegt sich oft mit</h3><ul class="corr">${pos.map(li).join('')}</ul>
    ${neg.length ? `<h3>Bewegt sich oft gegenläufig</h3><ul class="corr">${neg.map(li).join('')}</ul>` : ''}
    <p class="note">Wochenkurse seit ${esc(per.from || '')}. <a href="netz.html#${encodeURIComponent(it.id)}">Im Netz ansehen →</a></p></div>`;
}
// ---------- Fundamentaldaten: Kennzahlen (Yahoo, mit Branchen-Median aus screener.json) und Verlauf (fundamental.json)
function loadFund() {
  if (!fundLoading) fundLoading = Promise.all([M.getJSON('fundamental.json'), M.getJSON('screener.json')]).then(([f, sc]) => { FUND = f || { items: {} }; SCR = sc || { med: {} }; });
  return fundLoading;
}
const fmtMio = v => v == null ? '–' : Math.abs(v) >= 1e6 ? M.num(v / 1e6, 2) + ' Bio.' : Math.abs(v) >= 1000 ? M.num(v / 1000, 1) + ' Mrd.' : M.num(v, 0) + ' Mio.';
const KZ_ROWS = [['pe', 'KGV', 1, -1], ['fpe', 'KGV erwartet', 1, -1], ['pb', 'Kurs-Buchwert', 2, -1], ['dy', 'Dividende', 2, 1, ' %'],
  ['rg', 'Umsatzwachstum*', 1, 1, ' %'], ['eg', 'Gewinnwachstum*', 1, 1, ' %'], ['pm', 'Nettomarge', 1, 1, ' %'], ['om', 'Operative Marge', 1, 1, ' %'],
  ['roe', 'Eigenkapitalrendite', 1, 1, ' %'], ['de', 'Schulden / Eigenkapital', 2, -1]];
function finBars(rows) {
  // Umsatz und Gewinn pro Jahr als Säulen
  const W = 300, H = 120, B = 18, n = rows.length; if (!n) return '';
  const vals = rows.flatMap(r => [r[1], r[2]]).filter(v => v != null);
  const hi = Math.max(...vals, 0), lo = Math.min(...vals, 0), span = hi - lo || 1;
  const y = v => 6 + (hi - v) / span * (H - B - 6);
  const gw = W / n, bw = Math.min(26, gw / 3);
  let g = `<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)"/>`;
  rows.forEach((r, k) => {
    const x = k * gw + gw / 2;
    [[r[1], 'var(--chart)', -bw - 1], [r[2], r[2] < 0 ? 'var(--down)' : 'var(--up)', 1]].forEach(([v, col, dx]) => {
      if (v == null) return;
      const top = Math.min(y(v), y(0)), h = Math.max(1.5, Math.abs(y(v) - y(0)));
      g += `<rect x="${(x + dx).toFixed(1)}" y="${top.toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="3" fill="${col}"><title>${r[0]}: ${fmtMio(v)}</title></rect>`;
    });
    g += `<text x="${x}" y="${H - 4}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(String(r[0]))}</text>`;
  });
  return `<svg class="fbars" viewBox="0 0 ${W} ${H}" role="img" aria-label="Umsatz und Gewinn pro Jahr">${g}</svg>`;
}
function fundBox(it) {
  if (it.cls !== 'stock') return '';
  if (!FUND) return '<div class="box wide"><h3>Fundamentaldaten</h3><p>Werden geladen …</p></div>';
  const kz = it.kz || {}, f = (FUND.items || {})[it.id] || {}, md = ((SCR && SCR.med) || {})[it.sector] || {};
  const fc = kz.fcur || cur(it);
  const rows = KZ_ROWS.filter(r => kz[r[0]] != null).map(([k, l, d, better, unit = '']) => {
    const v = kz[k], m = md[k];
    const good = m == null ? '' : (better > 0 ? v > m : (v > 0 && v < m)) ? 'up' : 'down';
    return `<tr><th scope="row">${l}</th><td class="${good}">${M.num(v, d)}${unit}</td><td>${m != null ? M.num(m, d) + unit : '–'}</td></tr>`;
  }).join('');
  const y = f.y || [], q = f.q || [], bs = f.bs;
  const last = y[y.length - 1];
  const yRows = y.map(r => `<tr><th scope="row">${r[0]}</th><td>${fmtMio(r[1])}</td><td class="${dir(r[2])}">${fmtMio(r[2])}</td><td>${r[5] != null ? M.num(r[5], 2) : '–'}</td></tr>`).join('');
  const qRows = q.map(r => `<span><b>${esc(r[0].slice(5))}/${esc(r[0].slice(2, 4))}</b>${fmtMio(r[1])}<i class="${dir(r[2])}">${fmtMio(r[2])}</i></span>`).join('');
  const any = rows || y.length || bs;
  if (!any) return `<div class="box wide"><h3>Fundamentaldaten</h3><p>${it.db ? 'Für Titel der Datenbank kommen die Fundamentaldaten reihum dazu.' : 'Für diesen Titel liefert die Quelle gerade keine Fundamentaldaten.'}</p></div>`;
  return `<div class="box wide fund"><h3>Fundamentaldaten</h3><div class="fgrid">
    ${rows ? `<div><h4>Kennzahlen im Branchenvergleich</h4><table class="ftab"><thead><tr><th></th><th>${esc(label(it))}</th><th>Branche</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="note">Branche: Median aller Aktien aus „${esc(it.sector)}“ in Watchlist und Datenbank${md.n ? ` (${md.n} Titel)` : ''}. Grün heisst günstiger bzw. besser als der Schnitt.${kz.rg != null || kz.eg != null ? ' * Wachstum: letztes gemeldetes Quartal gegenüber dem gleichen Quartal im Vorjahr.' : ''}</p></div>` : ''}
    ${y.length ? `<div><h4>Umsatz und Gewinn pro Jahr</h4>${finBars(y)}<p class="note"><i class="lgd" style="background:var(--chart)"></i>Umsatz <i class="lgd" style="background:var(--up)"></i>Gewinn, in ${esc(fc)}</p>
      <table class="ftab"><thead><tr><th>Jahr</th><th>Umsatz</th><th>Gewinn</th><th>Gewinn/Aktie</th></tr></thead><tbody>${yRows}</tbody></table></div>` : ''}
    ${qRows || bs ? `<div>${qRows ? `<h4>Letzte Quartale (Umsatz · Gewinn)</h4><div class="fq">${qRows}</div>` : ''}
    ${bs ? `<h4>Bilanz ${bs.y || ''}</h4><dl class="kv"><dt>Bilanzsumme</dt><dd>${fmtMio(bs.ta)}</dd><dt>Eigenkapital</dt><dd>${fmtMio(bs.eq)}</dd>
      <dt>Schulden</dt><dd>${fmtMio(bs.td)}</dd><dt>Flüssige Mittel</dt><dd>${fmtMio(bs.cash)}</dd>
      ${bs.td != null && bs.cash != null ? `<dt>Nettoschulden</dt><dd class="${bs.td - bs.cash > 0 ? '' : 'up'}">${fmtMio(bs.td - bs.cash)}</dd>` : ''}
      ${last && last[1] && last[2] != null ? `<dt>Nettomarge ${last[0]}</dt><dd>${M.num(last[2] / last[1] * 100, 1)} %</dd>` : ''}</dl>
      <p class="note">In ${esc(fc)}. Werte aus dem letzten Jahresabschluss.</p>` : ''}</div>` : ''}
  </div><p class="note">Daten von Yahoo Finance${f.t ? `, Abschlüsse geholt am ${esc(new Date(f.t).toLocaleDateString('de-CH'))}` : ''}.</p></div>`;
}
// Nächste Quartalszahlen aus data.json (Briefing), Details im gemeinsamen Dialog (earnings.js)
function nextEarn(it) {
  const evs = ((NEWS && NEWS.events) || []).filter(e => e.k === 'earnings' && (e.id === it.id || e.tk === it.id));
  return evs.sort((a, b) => a.d.localeCompare(b.d))[0] || null;
}
function earnBox(it) { const ev = nextEarn(it); return ev && window.MBE ? window.MBE.nextBox(ev) : ''; }
const rangesFor = it => it.db ? DB_RANGES : RANGES;
const rangeFor = it => rangesFor(it).includes(state.range) ? state.range : '1M';
function detailHtml(it, inSheet) {
  const q = it.q;
  const path = it.cls === 'stock' ? `Aktien › ${it.sector} › ${it.sub}` : `${CLASSES.find(c => c[0] === it.cls)[1]} › ${it.sub}`;
  return `
    <div class="dh">
      ${badge(it, 'lg')}
      <div class="dh-t"><h2>${esc(it.name)}</h2><div class="dsub"><b>${esc(label(it))}</b> · ${esc(path)}${it.region ? ' · ' + REGION[it.region] : ''}</div></div>
      ${inSheet ? '<button class="close" data-close aria-label="Schliessen">✕</button>' : ''}
    </div>
    <div class="dprice-row"><span class="dprice">${fmtP(q.p, it)}</span><span class="ccy">${esc(cur(it))}</span><span class="chg ${dir(q.c)}">${fmtPct(q.c)}</span><span class="note">${q.t ? 'Stand ' + M.stampOf(q.t) : ''}</span></div>
    ${it.reason ? `<div class="note">Adaptiv auf der Watchlist: ${esc(it.reason)}</div>` : ''}
    ${it.db ? `<div class="note">Aus der Datenbank${it.city ? ' · Hauptsitz ' + esc(it.city) : ''}${it.loaded ? '' : ' · Details werden geladen …'}</div>` : ''}
    ${M.infoBox(it, M.info(it.id, () => { if (state.sel === it.id) refreshOpen(); }), wlNews(it))}
    ${kpis(it)}
    <div class="chartcard">
      <div class="chart-top"><div class="seg-ctl ranges" role="group" aria-label="Zeitraum">${rangesFor(it).map(r => `<button data-r="${r}" aria-pressed="${r === rangeFor(it)}">${r}</button>`).join('')}</div><div class="tip"></div></div>
      <div class="chart"><svg role="img" aria-label="Kursverlauf ${esc(it.name)}"></svg></div>
    </div>
    <div class="dgrid">${it.db ? analystBox(it) + trendBox(it) + corrBox(it) + dbBox(it) + fundBox(it) : earnBox(it) + analystBox(it) + trendBox(it) + corrBox(it) + fundBox(it) + scoreBox(it) + newsBox(it)}</div>
    <p class="note">Keine Anlageberatung. Kurse und Analystendaten von Yahoo Finance, Schlagzeilen von Finnhub und Marketaux.</p>`;
}
function wire(root, it) {
  const cc = root.querySelector('.chartcard');
  const draw = () => M.chart(cc, it, rangeFor(it), wide.matches ? 360 : 240);
  root.querySelector('.ranges').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; state.range = b.dataset.r; save();
    for (const x of root.querySelectorAll('.ranges button')) x.setAttribute('aria-pressed', String(x.dataset.r === rangeFor(it)));
    draw();
  });
  root.addEventListener('click', e => {
    const l = e.target.closest('.lnk[data-id]'); if (l) select(l.dataset.id, true);
    const eb = e.target.closest('[data-earn]'); const ev = eb && nextEarn(it);
    if (ev && window.MBE) { window.MBE.setKurse(BASIS, KURSE); window.MBE.open(ev, { noLink: true }); }
  });
  requestAnimationFrame(draw);
  root._draw = draw;
}
const focusEl = document.getElementById('focus');
const sheet = document.getElementById('sheet'), sheetBody = document.getElementById('sheetBody');
function showFocus(it) {
  focusEl.innerHTML = detailHtml(it, false);
  focusEl.classList.remove('in'); void focusEl.offsetWidth; focusEl.classList.add('in');
  wire(focusEl, it);
}
function showSheet(it) {
  sheetBody.innerHTML = detailHtml(it, true);
  sheetBody.querySelector('[data-close]').addEventListener('click', () => sheet.close());
  if (!sheet.open) { try { sheet.showModal(); } catch (e) { sheet.setAttribute('open', ''); } }
  sheetBody.scrollTop = 0;
  wire(sheetBody, it);
}
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
sheet.addEventListener('close', () => { if (!wide.matches) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* egal */ } } });

function select(id, user) {
  const it = byId(id); if (!it) return;
  state.sel = id; save();
  if (it.db && !it.loaded) loadChunk(id).then(() => { if (state.sel === id) refreshOpen(); });
  if (it.cls === 'stock' && !FUND) loadFund().then(() => { if (state.sel === id) refreshOpen(); });
  for (const r of document.querySelectorAll('.wr')) r.toggleAttribute('aria-current', r.dataset.id === id);
  if (wide.matches) {
    showFocus(it);
    if (user) { const row = document.querySelector(`.wr[data-id="${CSS.escape(id)}"]`); if (row) row.scrollIntoView({ block: 'nearest' }); }
  } else if (user) showSheet(it);
  try { history.replaceState(null, '', '#' + encodeURIComponent(id)); } catch (e) { /* egal */ }
}
function refreshOpen() {
  if (!state.sel) return;
  const it = byId(state.sel); if (!it) return;
  if (wide.matches) showFocus(it);
  else if (sheet.open) { const top = sheetBody.scrollTop; showSheet(it); sheetBody.scrollTop = top; }
}
wide.addEventListener('change', () => {
  if (wide.matches) { if (sheet.open) sheet.close(); const it = byId(state.sel) || hottest(); if (it) { state.sel = it.id; showFocus(it); } }
  else focusEl.innerHTML = '';
});
let rt = null;
window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { const el = wide.matches ? focusEl : (sheet.open ? sheetBody : null); if (el && el._draw) el._draw(); }, 150); });
const hottest = () => items().filter(i => i.q.top != null).sort((a, b) => b.q.top - a.q.top)[0];

// ---------- Bedienung
document.getElementById('list').addEventListener('click', e => {
  if (e.target.closest('[data-go-db]')) { setView('alle'); return; }
  const b = e.target.closest('.wr'); if (b) select(b.dataset.id, true);
});
document.getElementById('hot').addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) select(b.dataset.id, true); });
document.getElementById('q').addEventListener('input', e => { state.q = e.target.value; renderList(); });
document.getElementById('sort').value = state.sort;
document.getElementById('sort').addEventListener('change', e => { state.sort = e.target.value; save(); renderList(); });
const regionEl = document.getElementById('region');
function syncRegion() {
  for (const b of regionEl.querySelectorAll('button')) { b.setAttribute('aria-pressed', String(b.dataset.r === state.region)); if (b.dataset.r === 'adaptive') b.hidden = state.view === 'alle'; }
  for (const b of viewEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === state.view));
}
const viewEl = document.getElementById('view');
function setView(v) { state.view = v; if (v === 'alle' && state.region === 'adaptive') state.region = ''; save(); syncRegion(); renderList(); document.getElementById('list').scrollTop = 0; }
viewEl.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setView(b.dataset.v); });
syncRegion();
regionEl.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.region = b.dataset.r; save(); syncRegion(); renderList(); });

function updAllN() { const n = items().filter(i => i.cls === 'stock').length + DBI.length; document.getElementById('allN').textContent = n ? M.num(n, 0) : ''; }
function openFirst() {
  // Titel aus dem Link zuerst, sonst der zuletzt gewählte bzw. aktuellste (nur auf dem Computer)
  if (INIT && byId(INIT)) { select(INIT, true); return; }
  if (wide.matches) { const it = byId(state.sel) || hottest(); if (it) select(it.id, false); }
}
function loadDb(first) {
  return M.getJSON('datenbank.json').then(d => {
    if (d) { DB = d; dbBuild(); updAllN(); renderList(); }
    if (first) {
      if (INIT && !byId(INIT) && !DBMAP[INIT]) { goOther(INIT); return; }
      if (INIT && DBMAP[INIT] && !items().some(i => i.id === INIT)) openFirst();
    } else refreshOpen();
  });
}
// Link auf einen ETF oder Rohstoff: dorthin weiterleiten, wo es die Grossansicht gibt
function goOther(id) {
  loadOther().then(() => {
    const o = OTHER.items.find(x => x.id === id);
    if (o) location.replace(`${o.href}#${encodeURIComponent(id)}`); else openFirst();
  });
}
function load(first) {
  const jobs = [M.getJSON('kurse.json')];
  if (first) jobs.push(M.getJSON('kurse-basis.json'), M.getJSON('data.json'), M.getJSON('korrelation.json'));
  return Promise.all(jobs).then(([k, b, d, c]) => {
    if (k) KURSE = k;
    if (first) { BASIS = b; NEWS = d; KORR = c; }
    if (!BASIS) { document.getElementById('list').innerHTML = '<div class="stale">Die Kursdaten fehlen gerade. Lade die Seite in ein paar Minuten neu.</div>'; return; }
    renderHot(); renderList(); renderStamp(); updAllN();
    if (first) {
      // Titel aus der Watchlist sofort zeigen, sonst warten, bis die Datenbank geladen ist (sonst überschreibt der aktuellste Titel den Link)
      if (!INIT || byId(INIT)) openFirst();
    } else refreshOpen();
    if (first || DB) loadDb(first);
  });
}
load(true);
setInterval(renderStamp, 30000);
setInterval(() => { if (!document.hidden) load(false); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(false); });
})();
