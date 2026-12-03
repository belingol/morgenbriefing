(function () {
'use strict';
const M = window.MB;
const { esc, fmtP, fmtPct, dir, label, badge } = M;
const REGION = { us: 'USA', ch: 'Schweiz', asia: 'Asien' };
const PAGE = 150;
let DATA = null, shown = PAGE;
const state = { q: '', mkt: '', src: '', sec: '', f: {}, a200: false, preset: '', sort: 'mc', dir: -1 };
try { const s = JSON.parse(localStorage.getItem('mb-screener') || 'null'); if (s) Object.assign(state, s, { q: '' }); } catch (e) { /* egal */ }
function save() { try { const { q, ...rest } = state; localStorage.setItem('mb-screener', JSON.stringify(rest)); } catch (e) { /* egal */ } }

const med = r => (DATA.med || {})[r.s] || {};
// Vorlagen: setzen Filter, die man danach weiter anpassen kann
const PRESETS = [
  { id: '', name: 'Alle Aktien', f: {}, a200: false },
  { id: 'value', name: 'Günstig bewertet', hint: 'KGV unter dem Branchenschnitt, Gewinn positiv', test: r => r.pe > 0 && med(r).pe && r.pe < med(r).pe * 0.8, sort: 'pe', dir: 1 },
  { id: 'div', name: 'Dividenden', f: { dy: 3 }, hint: 'Dividende ab 3 %', sort: 'dy', dir: -1 },
  { id: 'growth', name: 'Wachstum', f: { rg: 15, eg: 15 }, hint: 'Umsatz und Gewinn je mindestens 15 % gewachsen', sort: 'rg', dir: -1 },
  { id: 'mom', name: 'Momentum', f: { j1: 20, m3: 0 }, a200: true, hint: '1 Jahr ab +20 %, 3 Monate im Plus, über der 200-Tage-Linie', sort: 'j1', dir: -1 },
  { id: 'quality', name: 'Qualität', f: { pm: 15 }, hint: 'Nettomarge ab 15 %, Eigenkapitalrendite ab 15 %, wenig Schulden', test: r => r.roe >= 15 && (r.de == null || r.de <= 1), sort: 'roe', dir: -1 },
];
const COLS = [
  { k: 'n', l: 'Aktie', cls: 'nm' },
  { k: 'p', l: 'Kurs', num: true },
  { k: 'c', l: 'Heute', num: true, pct: 2 },
  { k: 'pe', l: 'KGV', num: true, dec: 1, tip: 'Kurs-Gewinn-Verhältnis, letzte 12 Monate' },
  { k: 'fpe', l: 'KGV erw.', num: true, dec: 1, tip: 'KGV auf Basis der erwarteten Gewinne' },
  { k: 'dy', l: 'Div.', num: true, pctPlain: 1, tip: 'Dividendenrendite' },
  { k: 'rg', l: 'Umsatz Q/Vj.', num: true, pct: 0, tip: 'Umsatzwachstum: letztes Quartal gegenüber dem gleichen Quartal im Vorjahr' },
  { k: 'eg', l: 'Gewinn Q/Vj.', num: true, pct: 0, tip: 'Gewinnwachstum: letztes Quartal gegenüber dem gleichen Quartal im Vorjahr' },
  { k: 'pm', l: 'Marge', num: true, pctPlain: 0, tip: 'Nettomarge' },
  { k: 'm3', l: '3 Mon.', num: true, pct: 0 },
  { k: 'j1', l: '1 Jahr', num: true, pct: 0 },
  { k: 'mc', l: 'Börsenwert', num: true, tip: 'Börsenwert in Mrd. USD (ungefähr umgerechnet)' },
];
const fmtMc = v => v == null ? '–' : v >= 1000 ? M.num(v / 1000, 2) + ' Bio.' : v >= 10 ? M.num(v, 0) + ' Mrd.' : M.num(v, 1) + ' Mrd.';
function cell(r, c) {
  const v = r[c.k];
  if (c.k === 'n') return `<a href="kurse.html#${encodeURIComponent(r.i)}">${badge({ name: r.n, sector: r.s }, 'sm')}<span><b>${esc(label({ id: r.i }))}</b>${r.w ? '<span class="tag">Watchlist</span>' : ''}<small>${esc(r.n)} · ${esc(REGION[r.m] || '')} · ${esc(r.u)}</small></span></a>`;
  if (v == null) return '<span class="na">–</span>';
  if (c.k === 'p') return `${fmtP(v)} <small>${esc(r.k || '')}</small>`;
  if (c.k === 'mc') return fmtMc(v);
  if (c.pct != null) return `<span class="${dir(v)}">${fmtPct(v, c.pct)}</span>`;
  if (c.pctPlain != null) return M.num(v, c.pctPlain) + ' %';
  const m = med(r)[c.k];
  const good = m != null && (c.k === 'pe' || c.k === 'fpe') ? (v > 0 && v < m) : null;
  return `<span class="${good === true ? 'up' : ''}" title="${m != null ? 'Branche: ' + M.num(m, 1) : ''}">${M.num(v, c.dec ?? 1)}</span>`;
}
function filtered() {
  const q = state.q.trim().toLowerCase();
  const pre = PRESETS.find(p => p.id === state.preset);
  return DATA.rows.filter(r => {
    if (q && !(r.n.toLowerCase().includes(q) || r.i.toLowerCase().includes(q))) return false;
    if (state.mkt && r.m !== state.mkt) return false;
    if (state.src === 'w' && !r.w) return false;
    if (state.src === 'db' && r.w) return false;
    if (state.sec && r.s !== state.sec) return false;
    if (state.a200 && !r.a200) return false;
    for (const [k, f] of Object.entries(state.f)) {
      if (f.v === '' || f.v == null || isNaN(f.v)) continue;
      const v = r[k]; if (v == null) return false;
      if (f.op === 'max' && !(v <= f.v && (k === 'dy' || v > 0 || !['pe', 'fpe', 'pb'].includes(k)))) return false;
      if (f.op === 'min' && !(v >= f.v)) return false;
    }
    if (pre && pre.test && !pre.test(r)) return false;
    return true;
  });
}
function sortRows(rows) {
  const k = state.sort, d = state.dir;
  return rows.sort((a, b) => {
    if (k === 'n') return d * a.n.localeCompare(b.n, 'de');
    const x = a[k], y = b[k];
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return d * (x - y);
  });
}
function render() {
  if (!DATA) return;
  const rows = sortRows(filtered());
  const pre = PRESETS.find(p => p.id === state.preset);
  document.getElementById('count').innerHTML = `<b>${M.num(rows.length, 0)}</b> von ${M.num(DATA.rows.length, 0)} Aktien${pre && pre.hint ? ` · ${esc(pre.hint)}` : ''}`;
  const tbl = document.getElementById('tbl');
  tbl.tHead.innerHTML = '<tr>' + COLS.map(c => `<th class="${c.num ? 'num' : ''} ${c.cls || ''}" scope="col"${c.tip ? ` title="${esc(c.tip)}"` : ''}><button data-k="${c.k}" aria-sort="${state.sort === c.k ? (state.dir > 0 ? 'ascending' : 'descending') : 'none'}">${c.l}${state.sort === c.k ? (state.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('') + '</tr>';
  tbl.tBodies[0].innerHTML = rows.slice(0, shown).map(r => '<tr>' + COLS.map(c => `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${cell(r, c)}</td>`).join('') + '</tr>').join('')
    || `<tr><td colspan="${COLS.length}" class="empty">Keine Aktie erfüllt alle Filter. Lockere einen Filter oder setze sie zurück.</td></tr>`;
  const more = document.getElementById('moreRows');
  more.hidden = rows.length <= shown;
  more.textContent = `Mehr anzeigen (${M.num(rows.length - shown, 0)} weitere)`;
  for (const b of document.querySelectorAll('#presets button')) b.setAttribute('aria-pressed', String(b.dataset.p === state.preset));
  for (const [id, key] of [['mkt', 'mkt'], ['src', 'src']]) for (const b of document.querySelectorAll(`#${id} button`)) b.setAttribute('aria-pressed', String(b.dataset.v === state[key]));
}
function syncInputs() {
  for (const inp of document.querySelectorAll('[data-f]')) { const f = state.f[inp.dataset.f]; inp.value = f && f.v !== '' && f.v != null ? f.v : ''; }
  document.getElementById('a200').checked = !!state.a200;
  document.getElementById('sec').value = state.sec;
}
function update() { shown = PAGE; save(); render(); }

document.getElementById('presets').innerHTML = PRESETS.map(p => `<button type="button" class="fchip" data-p="${p.id}" aria-pressed="false"${p.hint ? ` title="${esc(p.hint)}"` : ''}>${esc(p.name)}</button>`).join('');
document.getElementById('presets').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const p = PRESETS.find(x => x.id === b.dataset.p);
  state.preset = p.id; state.f = {};
  for (const inp of document.querySelectorAll('[data-f]')) { const v = (p.f || {})[inp.dataset.f]; if (v != null) state.f[inp.dataset.f] = { op: inp.dataset.op, v }; }
  state.a200 = !!p.a200;
  if (p.sort) { state.sort = p.sort; state.dir = p.dir; } else { state.sort = 'mc'; state.dir = -1; }
  syncInputs(); update();
});
document.getElementById('filter').addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') state.q = t.value;
  else if (t.id === 'sec') state.sec = t.value;
  else if (t.id === 'a200') state.a200 = t.checked;
  else if (t.dataset.f) state.f[t.dataset.f] = { op: t.dataset.op, v: t.value === '' ? '' : parseFloat(t.value) };
  update();
});
document.getElementById('filter').addEventListener('submit', e => e.preventDefault());
for (const id of ['mkt', 'src']) document.getElementById(id).addEventListener('click', e => { const b = e.target.closest('button'); if (b) { state[id] = b.dataset.v; update(); } });
document.getElementById('reset').addEventListener('click', () => { Object.assign(state, { mkt: '', src: '', sec: '', f: {}, a200: false, preset: '', sort: 'mc', dir: -1 }); syncInputs(); update(); });
document.getElementById('tbl').addEventListener('click', e => {
  const b = e.target.closest('th button'); if (!b) return;
  const k = b.dataset.k;
  if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = ['n', 'pe', 'fpe'].includes(k) ? 1 : -1; }
  update();
});
document.getElementById('moreRows').addEventListener('click', () => { shown += PAGE; render(); });

if (window.matchMedia('(max-width: 760px)').matches) document.getElementById('fx').open = false;
M.getJSON('screener.json').then(d => {
  if (!d || !d.rows) { document.getElementById('count').innerHTML = '<div class="stale">Die Screener-Daten fehlen noch. Sie kommen mit der nächsten Aktualisierung.</div>'; return; }
  DATA = d;
  const secs = [...new Set(d.rows.map(r => r.s))].sort((a, b) => a.localeCompare(b, 'de'));
  document.getElementById('sec').insertAdjacentHTML('beforeend', secs.map(s => `<option>${esc(s)}</option>`).join(''));
  document.getElementById('stamp').textContent = `Stand ${M.stampOf(new Date(d.generated) / 1000)}`;
  syncInputs(); render();
});
})();
