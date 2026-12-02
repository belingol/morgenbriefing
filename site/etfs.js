(function () {
'use strict';
const M = window.MB;
const { esc, fmtP, fmtPct, cur, dir, label, badge, spark, colorFor } = M;
const RANGES = ['1T', '5T', '1M', '3M', '6M', '1J'];
const wide = window.matchMedia('(min-width: 1000px)');
let DATA = null;
const state = { q: '', g: '', sort: 'aum', sel: null, range: '1J' };
try {
  const s = JSON.parse(localStorage.getItem('mb-etf') || 'null');
  if (s) Object.assign(state, { g: s.g || '', sort: s.sort || 'aum', sel: s.sel || null, range: RANGES.includes(s.range) ? s.range : '1J' });
} catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-etf', JSON.stringify({ g: state.g, sort: state.sort, sel: state.sel, range: state.range })); } catch (e) { /* egal */ } }

// Farbe nach Anlageart, über die Branchenfarben aus common.js
const kind = it => /gold|silber/i.test(it.art || '') ? 'Rohstoffe' : /krypto/i.test(it.art || '') ? 'Krypto' : /anleihen/i.test(it.art || '') ? 'Gesundheit' : 'Technologie';
function items() {
  if (!DATA) return [];
  const rank = {};
  for (const g of DATA.gruppen) g.ids.forEach((id, k) => { rank[id] = k + 1; });
  return Object.values(DATA.items).filter(it => rank[it.id]).map(it => Object.assign({}, it, { cls: 'stock', sector: kind(it), rank: rank[it.id], q: it.q || {} }));
}
const byId = id => items().find(i => i.id === id);
const fmtAum = v => v == null ? '–' : v >= 100 ? M.num(v, 0) + ' Mrd.' : v >= 1 ? M.num(v, 1) + ' Mrd.' : M.num(v * 1000, 0) + ' Mio.';
const ca = (src) => src === 'yahoo' ? '' : 'ca. ';
const SHORT = { welt: 'Welt', ch: 'Schweiz', europa: 'Europa' };
const groupName = id => ((DATA && DATA.gruppen.find(g => g.id === id)) || {}).name || '';

function sorter(a, b) {
  if (state.sort === 'name') return a.name.localeCompare(b.name, 'de');
  if (state.sort === 'chg') return Math.abs(b.q.c ?? 0) - Math.abs(a.q.c ?? 0);
  if (state.sort === 'j1') return ((b.perf || {}).j1 ?? -999) - ((a.perf || {}).j1 ?? -999);
  if (state.sort === 'ter') return (a.ter ?? 99) - (b.ter ?? 99);
  return a.rank - b.rank;
}
function filtered() {
  const q = state.q.trim().toLowerCase();
  return items().filter(it => (!state.g || it.gruppe === state.g) &&
    (!q || [it.name, it.id, label(it), it.index, it.art].some(x => String(x || '').toLowerCase().includes(q))));
}
function rowHtml(it) {
  const q = it.q, j1 = (it.perf || {}).j1;
  return `<button class="wr etf" data-id="${esc(it.id)}"${it.id === state.sel ? ' aria-current="true"' : ''}>
    ${badge(it)}
    <span class="wn"><b>${state.sort === 'aum' ? `<i class="rk">${it.rank}</i>` : ''}${esc(label(it))}</b><small>${esc(it.name)}</small></span>
    ${spark(q.spark, q.prev)}
    <span class="wp">${fmtP(q.p, it)}</span>
    <span class="wc ${dir(q.c)}">${fmtPct(q.c)}</span>
    <span class="wc y1 ${dir(j1)}">${j1 != null ? fmtPct(j1, 0) : '–'}</span>
  </button>`;
}
function renderList() {
  const el = document.getElementById('list');
  if (!DATA) return;
  const all = filtered();
  document.getElementById('wlCount').textContent = `${all.length} ETFs`;
  if (!all.length) { el.innerHTML = '<div class="empty">Keine ETFs gefunden.</div>'; return; }
  let html = '';
  for (const g of DATA.gruppen) {
    const list = all.filter(i => i.gruppe === g.id);
    if (!list.length) continue;
    const avg = list.filter(i => i.q.c != null), avgC = avg.length ? avg.reduce((s, i) => s + i.q.c, 0) / avg.length : null;
    html += `<div class="wl-cls">${esc(g.name)}<span class="${dir(avgC)}" title="Durchschnitt heute">Ø ${fmtPct(avgC, 1)}</span></div>` + list.sort(sorter).map(rowHtml).join('');
  }
  el.innerHTML = html;
}
// Kurzer Überblick oben: Durchschnitt heute und über ein Jahr je Gruppe
function renderSum() {
  const all = items();
  document.getElementById('sum').innerHTML = DATA.gruppen.map(g => {
    const l = all.filter(i => i.gruppe === g.id); if (!l.length) return '';
    const mean = f => { const v = l.map(f).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const d = mean(i => i.q.c), y = mean(i => (i.perf || {}).j1);
    const aum = l.reduce((s, i) => s + (i.aum || 0), 0);
    const top = l.slice().sort((a, b) => (b.q.c ?? -99) - (a.q.c ?? -99))[0];
    return `<button class="es" data-g="${esc(g.id)}" aria-pressed="${state.g === g.id}">
      <span class="es-h">${esc(g.name)}<small>${l.length} ETFs · ${fmtAum(aum)} USD</small></span>
      <span class="es-s">${esc(SHORT[g.id] || g.name)}</span>
      <span class="es-v"><b class="${dir(d)}">${fmtPct(d, 2)}</b><small>heute im Schnitt</small></span>
      <span class="es-v es-y"><b class="${dir(y)}">${fmtPct(y, 1)}</b><small>1 Jahr im Schnitt</small></span>
      ${top && top.q.c != null ? `<span class="es-t">Stärkster heute: <b>${esc(label(top))}</b> <span class="${dir(top.q.c)}">${fmtPct(top.q.c, 1)}</span></span>` : ''}
    </button>`;
  }).join('');
}
function renderStamp() {
  if (!DATA || !DATA.generated) return;
  const g = new Date(DATA.generated), mins = Math.round((Date.now() - g) / 60000);
  document.getElementById('stamp').textContent = `Stand ${M.stampOf(g / 1000)}` + (mins > 60 ? ' · Aktualisierung hängt gerade' : ` · vor ${Math.max(0, mins)} Min.`);
}

// ---------- Detail
function bars(rows, unit) {
  const max = Math.max(...rows.map(r => r[1]), 1);
  return `<ul class="ebars">${rows.map(([n, v]) => `<li><span class="en">${esc(n)}</span><span class="eb"><i style="width:${(v / max * 100).toFixed(1)}%"></i></span><b>${M.num(v, 1)}${unit}</b></li>`).join('')}</ul>`;
}
function perfBox(it) {
  const p = it.perf || {};
  const cells = [['1 Monat', p.m1], ['3 Monate', p.m3], ['Seit Januar', p.ytd], ['1 Jahr', p.j1], ['3 Jahre', p.j3], ['5 Jahre', p.j5]];
  return `<div class="box"><h3>Wertentwicklung</h3><div class="eperf">${cells.map(([l, v]) => `<div><span>${l}</span><b class="${dir(v)}">${v != null ? fmtPct(v, 1) : '–'}</b></div>`).join('')}</div>
    <p class="note">Kursentwicklung ohne Ausschüttungen, in ${esc(cur(it))}.</p></div>`;
}
function factsBox(it) {
  const t = it.trend;
  return `<div class="box"><h3>Eckdaten</h3><dl class="kv">
    <dt>Bildet ab</dt><dd>${esc(it.index || '–')}</dd><dt>Anlage</dt><dd>${esc(it.art || '–')}</dd>
    <dt>Fondsvermögen</dt><dd>${ca(it.aumSrc)}${fmtAum(it.aum)} USD</dd><dt>Gebühr pro Jahr</dt><dd>${it.ter != null ? ca(it.terSrc) + M.num(it.ter, 2) + ' %' : '–'}</dd>
    ${it.yld != null ? `<dt>Ausschüttungsrendite</dt><dd>${M.num(it.yld, 2)} %</dd>` : ''}
    <dt>Schwankung 30 Tage</dt><dd>${it.vol30 != null ? M.num(it.vol30, 1) + ' % p. a.' : '–'}</dd>
    ${t ? `<dt>Trend</dt><dd>${esc(t.label)}${t.rsi != null ? ' · RSI ' + t.rsi : ''}</dd>` : ''}
    <dt>Kürzel</dt><dd>${esc(it.yq)} · ${esc(cur(it))}</dd></dl></div>`;
}
function holdBox(it) {
  if (!it.hold || !it.hold.length) return `<div class="box"><h3>Grösste Positionen</h3><p>${/gold|silber/i.test(it.art || '') ? `Der ETF hält physisches ${esc(it.art)}, keine Aktien.` : /krypto/i.test(it.art || '') ? 'Der ETF hält Bitcoin direkt, keine Aktien.' : 'Für diesen ETF liefert die Quelle keine Positionen.'}</p></div>`;
  const sum = it.hold.reduce((s, h) => s + h[1], 0);
  return `<div class="box"><h3>Grösste Positionen</h3>${bars(it.hold, ' %')}<p class="note">Die ${it.hold.length} grössten machen ${M.num(sum, 0)} % des Fonds aus.</p></div>`;
}
function sectBox(it) {
  if (!it.sect || !it.sect.length) return '';
  return `<div class="box"><h3>Branchen</h3>${bars(it.sect.slice(0, 8), ' %')}</div>`;
}
function detailHtml(it, inSheet) {
  const q = it.q, j1 = (it.perf || {}).j1;
  return `
    <div class="dh">${badge(it, 'lg')}
      <div class="dh-t"><h2>${esc(it.name)}</h2><div class="dsub"><b>${esc(label(it))}</b> · ${esc(it.index || '')} · Platz ${it.rank} in „${esc(groupName(it.gruppe))}“</div></div>
      ${inSheet ? '<button class="close" data-close aria-label="Schliessen">✕</button>' : ''}
    </div>
    <div class="dprice-row"><span class="dprice">${fmtP(q.p, it)}</span><span class="ccy">${esc(cur(it))}</span><span class="chg ${dir(q.c)}">${fmtPct(q.c)}</span><span class="note">${q.t ? 'Stand ' + M.stampOf(q.t) : ''}</span></div>
    <div class="kpis">
      <div class="kpi"><span>Fondsvermögen</span><b>${fmtAum(it.aum)}</b><small>${ca(it.aumSrc)}USD</small></div>
      <div class="kpi"><span>Gebühr pro Jahr</span><b>${it.ter != null ? M.num(it.ter, 2) + ' %' : '–'}</b><small>${it.terSrc === 'yahoo' ? 'laut Anbieter' : 'ca.'}</small></div>
      <div class="kpi k-${j1 == null ? 'none' : j1 >= 0 ? 'buy' : 'sell'}"><span>1 Jahr</span><b>${j1 != null ? fmtPct(j1, 1) : '–'}</b></div>
      <div class="kpi k-${it.trend ? (it.trend.label === 'Aufwärts' ? 'buy' : it.trend.label === 'Abwärts' ? 'sell' : 'hold') : 'none'}"><span>Trend</span><b>${it.trend ? esc(it.trend.label) : '–'}</b>${it.trend && it.trend.rsi != null ? `<small>RSI ${it.trend.rsi}</small>` : ''}</div>
    </div>
    <div class="chartcard">
      <div class="chart-top"><div class="seg-ctl ranges" role="group" aria-label="Zeitraum">${RANGES.map(r => `<button data-r="${r}" aria-pressed="${r === state.range}">${r}</button>`).join('')}</div><div class="tip"></div></div>
      <div class="chart"><svg role="img" aria-label="Kursverlauf ${esc(it.name)}"></svg></div>
    </div>
    <div class="dgrid">${perfBox(it)}${factsBox(it)}${holdBox(it)}${sectBox(it)}</div>
    <p class="note">Keine Anlageberatung. Kurse, Fondsvermögen und Positionen von Yahoo Finance.</p>`;
}
function wire(root, it) {
  const cc = root.querySelector('.chartcard');
  const draw = () => M.chart(cc, it, state.range, wide.matches ? 340 : 230);
  root.querySelector('.ranges').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; state.range = b.dataset.r; save();
    for (const x of root.querySelectorAll('.ranges button')) x.setAttribute('aria-pressed', String(x.dataset.r === state.range));
    draw();
  });
  requestAnimationFrame(draw);
  root._draw = draw;
}
const focusEl = document.getElementById('focus');
const sheet = document.getElementById('sheet'), sheetBody = document.getElementById('sheetBody');
function showFocus(it) { focusEl.innerHTML = detailHtml(it, false); wire(focusEl, it); }
function showSheet(it) {
  sheetBody.innerHTML = detailHtml(it, true);
  sheetBody.querySelector('[data-close]').addEventListener('click', () => sheet.close());
  if (!sheet.open) { try { sheet.showModal(); } catch (e) { sheet.setAttribute('open', ''); } }
  sheetBody.scrollTop = 0;
  wire(sheetBody, it);
}
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
function select(id, user) {
  const it = byId(id); if (!it) return;
  state.sel = id; save();
  for (const r of document.querySelectorAll('.wr')) r.toggleAttribute('aria-current', r.dataset.id === id);
  if (wide.matches) showFocus(it); else if (user) showSheet(it);
  try { history.replaceState(null, '', '#' + encodeURIComponent(id)); } catch (e) { /* egal */ }
}
function refreshOpen() {
  const it = state.sel && byId(state.sel); if (!it) return;
  if (wide.matches) showFocus(it); else if (sheet.open) { const top = sheetBody.scrollTop; showSheet(it); sheetBody.scrollTop = top; }
}
wide.addEventListener('change', () => {
  if (wide.matches) { if (sheet.open) sheet.close(); const it = byId(state.sel) || items()[0]; if (it) select(it.id, false); } else focusEl.innerHTML = '';
});
let rt = null;
window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { const el = wide.matches ? focusEl : (sheet.open ? sheetBody : null); if (el && el._draw) el._draw(); }, 150); });

document.getElementById('list').addEventListener('click', e => { const b = e.target.closest('.wr'); if (b) select(b.dataset.id, true); });
document.getElementById('q').addEventListener('input', e => { state.q = e.target.value; renderList(); });
const sortEl = document.getElementById('sort'); sortEl.value = state.sort;
sortEl.addEventListener('change', e => { state.sort = e.target.value; save(); renderList(); });
const grpEl = document.getElementById('grp');
function syncGroup() {
  for (const b of grpEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.g === state.g));
  for (const b of document.querySelectorAll('.es')) b.setAttribute('aria-pressed', String(b.dataset.g === state.g));
}
function setGroup(g) { state.g = g; save(); syncGroup(); renderList(); }
grpEl.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setGroup(b.dataset.g); });
document.getElementById('sum').addEventListener('click', e => { const b = e.target.closest('.es'); if (b) setGroup(state.g === b.dataset.g ? '' : b.dataset.g); });
syncGroup();

function load(first) {
  return M.getJSON('etf.json').then(d => {
    if (d && d.items) DATA = d;
    if (!DATA) { document.getElementById('list').innerHTML = '<div class="stale">Die ETF-Daten fehlen noch. Sie kommen mit der nächsten Aktualisierung.</div>'; return; }
    renderSum(); syncGroup(); renderList(); renderStamp();
    if (first) {
      const h = decodeURIComponent(location.hash.slice(1));
      if (h && byId(h)) select(h, !wide.matches);
      else if (wide.matches) { const it = byId(state.sel) || items().sort((a, b) => a.rank - b.rank)[0]; if (it) select(it.id, false); }
    } else refreshOpen();
  });
}
load(true);
setInterval(renderStamp, 30000);
setInterval(() => { if (!document.hidden) load(false); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(false); });
})();
