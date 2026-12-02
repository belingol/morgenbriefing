(function () {
'use strict';
const M = window.MB;
const { esc, fmtP, fmtPct, cur, dir, label, badge, heat, HEAT_TOP, HEAT_VOL, spark, colorFor } = M;
const CLASSES = [['stock', 'Aktien'], ['crypto', 'Krypto'], ['fx', 'Forex'], ['cmd', 'Rohstoffe']];
const SECTOR_ORDER = ['Technologie', 'Gesundheit', 'Finanzen', 'Konsum', 'Kommunikation', 'Industrie', 'Energie & Material', 'Immobilien', 'Versorger', 'Sonstige'];
const REGION = { us: 'USA', ch: 'Schweiz', asia: 'Asien' };
const RANGES = ['1T', '5T', '1M', '3M', '6M', '1J'];
const wide = window.matchMedia('(min-width: 1000px)');

let BASIS = null, KURSE = null, NEWS = null, KORR = null;
const state = { q: '', region: '', sort: 'top', sel: null, range: '1T', closed: [] };
try {
  const s = JSON.parse(localStorage.getItem('mb-kurse') || 'null');
  if (s) Object.assign(state, { region: s.region || '', sort: s.sort || 'top', sel: s.sel || null, range: RANGES.includes(s.range) ? s.range : '1T', closed: s.closed || [] });
} catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-kurse', JSON.stringify({ region: state.region, sort: state.sort, sel: state.sel, range: state.range, closed: state.closed })); } catch (e) { /* egal */ } }

function items() {
  if (!BASIS) return [];
  const q = (KURSE && KURSE.items) || {};
  return BASIS.items.map(b => Object.assign({}, b, { q: q[b.id] || {} }));
}
const byId = id => items().find(i => i.id === id);

// ---------- Watchlist
function rowHtml(it) {
  const q = it.q;
  const ad = (it.tags || []).includes('adaptive') ? '<span class="tag ad">adaptiv</span>' : '';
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
  return (b.q.top ?? -1) - (a.q.top ?? -1);
}
function filtered() {
  const q = state.q.trim().toLowerCase();
  return items().filter(it => {
    if (q && !(it.name.toLowerCase().includes(q) || it.id.toLowerCase().includes(q) || label(it).toLowerCase().includes(q))) return false;
    if (state.region === 'adaptive') return (it.tags || []).includes('adaptive');
    if (state.region && it.cls === 'stock' && it.region !== state.region) return false;
    if (state.region && it.cls !== 'stock') return false;
    return true;
  });
}
function renderList() {
  const el = document.getElementById('list');
  if (!BASIS) return;
  const all = filtered();
  document.getElementById('wlCount').textContent = `${all.length} Titel`;
  if (!all.length) { el.innerHTML = '<div class="empty">Keine Titel gefunden.</div>'; return; }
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
  el.innerHTML = html;
}
document.getElementById('list').addEventListener('toggle', e => {
  const d = e.target; if (!d.matches || !d.matches('details.wl-sec') || state.q) return;
  const k = d.dataset.key; state.closed = state.closed.filter(x => x !== k); if (!d.open) state.closed.push(k); save();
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
    <div class="kpi" style="${heat(q.top, HEAT_TOP)}"><span>Aktualität</span><b>${q.top ?? '–'}<small>/100</small></b></div>
    <div class="kpi" style="${heat(it.volRank, HEAT_VOL)}"><span>Volatilität</span><b>${it.volRank ?? '–'}<small>/100</small></b></div>
    <div class="kpi k-${a && a.rec ? recClass(a.rec) : 'none'}"><span>Analysten</span><b>${a && a.rec ? esc(a.rec) : '–'}</b>${pot != null ? `<small>Ziel Ø ${fmtP(a.tMean, it)} · ${fmtPct(pot, 1)}</small>` : ''}</div>
    <div class="kpi k-${t ? tcls : 'none'}"><span>Trend</span><b>${t ? esc(t.label) : '–'}</b>${t && t.rsi != null ? `<small>RSI ${t.rsi}</small>` : ''}</div>
  </div>`;
}
function analystBox(it) {
  const a = it.an;
  if (!a) return `<div class="box"><h3>Analysten</h3><p>${it.cls === 'stock' ? 'Für diesen Titel liefert die Quelle gerade keine Analystendaten.' : 'Analystenempfehlungen und Kursziele gibt es nur für Aktien.'}</p></div>`;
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
function newsBox(it) {
  const list = ((NEWS && NEWS.news) || []).filter(n => n.w && (n.w === it.news || n.w === it.name)).slice(0, 6);
  return `<div class="box wide"><h3>Schlagzeilen</h3>${list.length ? `<ul class="news">${list.map(n => {
    const u = M.safeUrl(n.url);
    return `<li><span class="note">${M.fmtHM.format(new Date(n.t * 1000))} · ${esc(n.src)}</span>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<span>${esc(n.title)}</span>`}</li>`;
  }).join('')}</ul>` : '<p>Keine Schlagzeilen in den letzten 30 Stunden.</p>'}</div>`;
}
function corrBox(it) {
  if (!KORR || !KORR.periods) return '';
  const per = KORR.periods.max || KORR.periods['10j'] || KORR.periods['3j'] || KORR.periods['1j']; if (!per) return '';
  const i = per.ids.indexOf(it.id); if (i < 0) return '';
  const all = {}; for (const b of items()) all[b.id] = b;
  const row = per.m[i].map((r, j) => [r, j]).filter(([r, j]) => j !== i && r != null);
  const pos = row.slice().sort((a, b) => b[0] - a[0]).slice(0, 5);
  const neg = row.slice().sort((a, b) => a[0] - b[0]).filter(x => x[0] < -10).slice(0, 3);
  const li = ([r, j]) => { const o = all[per.ids[j]] || { id: per.ids[j], name: per.ids[j] };
    return `<li><button class="lnk" data-id="${esc(o.id)}">${badge(o, 'xs')}${esc(o.name)}</button><span class="rbar ${r < 0 ? 'neg' : ''}"><i style="width:${Math.abs(r)}%"></i></span><b class="${r < 0 ? 'down' : 'up'}">${(r > 0 ? '+' : '−') + M.num(Math.abs(r) / 100)}</b></li>`; };
  return `<div class="box"><h3>Bewegt sich oft mit</h3><ul class="corr">${pos.map(li).join('')}</ul>
    ${neg.length ? `<h3>Bewegt sich oft gegenläufig</h3><ul class="corr">${neg.map(li).join('')}</ul>` : ''}
    <p class="note">Wochenkurse seit ${esc(per.from || '')}. <a href="netz.html#${encodeURIComponent(it.id)}">Im Netz ansehen →</a></p></div>`;
}
// Nächste Quartalszahlen aus data.json (Briefing), Details im gemeinsamen Dialog (earnings.js)
function nextEarn(it) {
  const evs = ((NEWS && NEWS.events) || []).filter(e => e.k === 'earnings' && (e.id === it.id || e.tk === it.id));
  return evs.sort((a, b) => a.d.localeCompare(b.d))[0] || null;
}
function earnBox(it) { const ev = nextEarn(it); return ev && window.MBE ? window.MBE.nextBox(ev) : ''; }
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
    ${kpis(it)}
    <div class="chartcard">
      <div class="chart-top"><div class="seg-ctl ranges" role="group" aria-label="Zeitraum">${RANGES.map(r => `<button data-r="${r}" aria-pressed="${r === state.range}">${r}</button>`).join('')}</div><div class="tip"></div></div>
      <div class="chart"><svg role="img" aria-label="Kursverlauf ${esc(it.name)}"></svg></div>
    </div>
    <div class="dgrid">${earnBox(it)}${analystBox(it)}${trendBox(it)}${corrBox(it)}${scoreBox(it)}${newsBox(it)}</div>
    <p class="note">Keine Anlageberatung. Kurse und Analystendaten von Yahoo Finance, Schlagzeilen von Finnhub und Marketaux.</p>`;
}
function wire(root, it) {
  const cc = root.querySelector('.chartcard');
  const draw = () => M.chart(cc, it, state.range, wide.matches ? 360 : 240);
  root.querySelector('.ranges').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; state.range = b.dataset.r; save();
    for (const x of root.querySelectorAll('.ranges button')) x.setAttribute('aria-pressed', String(x.dataset.r === state.range));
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
document.getElementById('list').addEventListener('click', e => { const b = e.target.closest('.wr'); if (b) select(b.dataset.id, true); });
document.getElementById('hot').addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) select(b.dataset.id, true); });
document.getElementById('q').addEventListener('input', e => { state.q = e.target.value; renderList(); });
document.getElementById('sort').value = state.sort;
document.getElementById('sort').addEventListener('change', e => { state.sort = e.target.value; save(); renderList(); });
const regionEl = document.getElementById('region');
function syncRegion() { for (const b of regionEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.r === state.region)); }
syncRegion();
regionEl.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.region = b.dataset.r; save(); syncRegion(); renderList(); });

function load(first) {
  const jobs = [M.getJSON('kurse.json')];
  if (first) jobs.push(M.getJSON('kurse-basis.json'), M.getJSON('data.json'), M.getJSON('korrelation.json'));
  return Promise.all(jobs).then(([k, b, d, c]) => {
    if (k) KURSE = k;
    if (first) { BASIS = b; NEWS = d; KORR = c; }
    if (!BASIS) { document.getElementById('list').innerHTML = '<div class="stale">Die Kursdaten fehlen gerade. Lade die Seite in ein paar Minuten neu.</div>'; return; }
    renderHot(); renderList(); renderStamp();
    if (first) {
      const h = decodeURIComponent(location.hash.slice(1));
      if (h && byId(h)) { state.sel = h; if (wide.matches) select(h, false); else select(h, true); }
      else if (wide.matches) { const it = byId(state.sel) || hottest(); if (it) select(it.id, false); }
    } else refreshOpen();
  });
}
load(true);
setInterval(renderStamp, 30000);
setInterval(() => { if (!document.hidden) load(false); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(false); });
})();
