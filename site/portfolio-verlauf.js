// Portfolio-Verlauf: Wertentwicklung deines Portfolios in Franken über Zeit, verglichen mit SMI und MSCI World
// Gerechnet wird zeitgewichtet: Käufe (Kaufdatum) zählen nicht als Gewinn, nur die Kursbewegung danach.
(function () {
'use strict';
const M = window.MB;
const { esc, num } = M;
const P = () => window.MBPF;
const DAY = 86400000;
const KEY = 'mb-pf-verlauf';
const PERIODS = [['1M', '1 Monat', 30, 'in einem Monat'], ['3M', '3 Monate', 91, 'in 3 Monaten'], ['6M', '6 Monate', 182, 'in 6 Monaten'],
  ['YTD', 'Seit Januar', 0, 'seit Jahresbeginn'], ['1J', '1 Jahr', 365, 'in einem Jahr']];
// Vergleich über grosse ETFs, in Franken umgerechnet (SMI in CHF, MSCI World in EUR -> CHF)
const BENCH = [
  { k: 'smi', name: 'SMI', long: 'Swiss Market Index', ids: ['CSSMI.SW', 'SMICHA.SW'], col: 'var(--pv-b1)' },
  { k: 'world', name: 'MSCI World', long: 'Aktien weltweit', ids: ['EUNL.DE', 'XDWD.DE', 'SPPW.DE'], col: 'var(--pv-b2)' },
];
const ME = { k: 'me', name: 'Dein Portfolio', col: 'var(--pv-me)' };

const st = { per: '1J', mode: 'rel', cash: true };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s) { if (PERIODS.some(p => p[0] === s.per)) st.per = s.per; if (s.mode === 'val') st.mode = 'val'; if (s.cash === false) st.cash = false; }
} catch (e) { /* kein Speicher */ }
function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* egal */ } }

// ---------- Kursverläufe
// SIX-ETFs aus etf-liste.json haben ihren Verlauf in etfl/b0 … b15.json
const HCH = {}, HLOAD = {};
function chunk16(id) { let h = 0; for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0; return h % 16; }
// Verlauf {d0, t, c} eines Titels, null wenn es keinen gibt, undefined solange er lädt
function hist(it) {
  if (!it) return null;
  if (it.daily && it.daily.t && it.daily.t.length >= 2) return it.daily;
  if (it.db) return it.loaded ? null : undefined;
  if (it.list) {
    const k = chunk16(it.id);
    if (HCH[k]) { const h = HCH[k][it.id]; return h && h.daily && h.daily.t && h.daily.t.length >= 2 ? h.daily : null; }
    if (!HLOAD[k]) HLOAD[k] = M.getJSON(`etfl/b${k}.json`).then(d => { HCH[k] = (d && d.items) || {}; P().render(); });
    return undefined;
  }
  return null;
}
// Schlusskurse auf das Tagesraster legen (letzter bekannter Kurs gilt weiter), heute = aktueller Kurs
function onGrid(h, q, grid) {
  const out = new Array(grid.length).fill(null);
  let j = 0, last = null;
  const n = h.t.length;
  for (let g = 0; g < grid.length; g++) {
    while (j < n && h.d0 + h.t[j] <= grid[g]) { if (h.c[j] > 0) last = h.c[j]; j++; }
    out[g] = last;
  }
  if (q && q.p > 0 && out[grid.length - 1] != null) out[grid.length - 1] = q.p;
  return out;
}
function backfill(a) {
  const f = a.findIndex(v => v != null);
  if (f < 0) return null;
  for (let i = 0; i < f; i++) a[i] = a[f];
  return a;
}
// Wechselkurs-Faktor pro Tag relativ zu heute (1 am letzten Tag); null = Franken oder kein Verlauf
const FXC = {};
function fxRatio(cur, grid) {
  const c = P().normCur(cur).cur;
  if (c === 'CHF') return null;
  const key = c + ':' + grid[0] + ':' + grid.length;
  if (key in FXC) return FXC[key];
  const pair = (a, b) => {
    const d = P().byId(a + b); if (d && d.cls === 'fx' && d.daily) return backfill(onGrid(d.daily, d.q, grid));
    const r = P().byId(b + a); if (r && r.cls === 'fx' && r.daily) { const x = backfill(onGrid(r.daily, r.q, grid)); return x && x.map(v => 1 / v); }
    return null;
  };
  let a = pair(c, 'CHF');
  if (!a) for (const via of ['USD', 'EUR']) {
    if (via === c) continue;
    const a1 = pair(c, via), a2 = pair(via, 'CHF');
    if (a1 && a2) { a = a1.map((v, i) => v * a2[i]); break; }
  }
  let out = null;
  if (a) { const last = a[a.length - 1]; out = a.map(v => v / last); }
  FXC[key] = out;
  return out;
}

// ---------- Rechnung
function gridFor(per) {
  const today = Math.floor(Date.now() / DAY);
  const p = PERIODS.find(x => x[0] === per) || PERIODS[4];
  const start = per === 'YTD' ? Math.floor(Date.UTC(new Date().getUTCFullYear(), 0, 1) / DAY) - 1 : today - p[2];
  const grid = [];
  for (let d = start; d <= today; d++) { const wd = new Date(d * DAY).getUTCDay(); if ((wd !== 0 && wd !== 6) || d === today) grid.push(d); }
  return grid;
}
function series(it, grid) {
  const h = hist(it);
  if (!h) return h;
  const px = onGrid(h, it.q, grid);
  const f = P().toCHF(P().curOf(it));
  if (f.rate == null) return null;
  const fx = fxRatio(P().curOf(it), grid);
  return px.map((v, g) => v == null ? null : v * f.rate * (fx ? fx[g] : 1));
}
function compute(R, per, withCash) {
  const grid = gridFor(per);
  const G = grid.length;
  const pos = [], missing = [], loading = [], later = [];
  let noDate = 0;
  for (const r of R.rows) {
    if (r.cash) {
      if (!withCash || r.fx.rate == null) continue;
      const fx = fxRatio(r.cur, grid);
      pos.push({ r, cash: true, name: r.name, key: null, si: 0, vals: grid.map((d, g) => r.p.qty * r.fx.rate * (fx ? fx[g] : 1)) });
      continue;
    }
    const s = series(r.it, grid);
    if (s === undefined) { loading.push(r.name); continue; }
    if (!s || s[G - 1] == null) { missing.push(r.name); continue; }
    let si = 0;
    if (r.p.date) {
      const dd = Math.floor(Date.parse(r.p.date + 'T00:00:00Z') / DAY);
      if (dd > grid[0]) { si = grid.findIndex(d => d >= dd); later.push(r.name); }
      if (si < 0) si = G - 1;
    } else noDate++;
    pos.push({ r, name: r.name, key: r.key, si, vals: s.map(v => v == null ? null : v * r.p.qty) });
  }
  // zeitgewichtete Rendite: Tagesrendite der Positionen, die am Vortag schon im Depot waren
  const idx = [100], V = [], rets = [];
  let first = -1;
  for (const p of pos) { p.pl = 0; p.v0 = null; }
  for (let g = 0; g < G; g++) {
    let numr = 0, den = 0, tot = 0;
    for (const p of pos) {
      const b = p.vals[g];
      if (g >= p.si && b != null) { tot += b; if (p.v0 == null) p.v0 = b; }
      if (g === 0) continue;
      const a = p.vals[g - 1];
      if (g - 1 >= p.si && a != null && b != null) { numr += b; den += a; p.pl += b - a; }
    }
    V.push(tot);
    if (first < 0 && tot > 0) first = g;
    if (g === 0) continue;
    const r = den > 0 ? numr / den - 1 : 0;
    if (den > 0) rets.push(r);
    idx.push(idx[g - 1] * (1 + r));
  }
  for (const p of pos) { const last = p.vals[G - 1]; p.pct = p.v0 > 0 && last != null ? (last / p.v0 - 1) * 100 : null; }
  // Vergleichsindizes
  const bench = [];
  for (const B of BENCH) {
    let s = null, used = null;
    for (const id of B.ids) { const it = P().byId(id); const x = it ? series(it, grid) : null; if (x && x[G - 1] != null) { s = x; used = it; break; } }
    if (!s) { bench.push(Object.assign({}, B, { idx: null })); continue; }
    const f = s.findIndex(v => v != null);
    const base = s[Math.max(f, first)] || s[f];
    bench.push(Object.assign({}, B, { idx: s.map((v, g) => v == null || g < first ? null : v / base * 100), via: used }));
  }
  // Kennzahlen
  let peak = 0, mdd = 0;
  for (let g = Math.max(first, 0); g < G; g++) { if (idx[g] > peak) peak = idx[g]; const dd = idx[g] / peak - 1; if (dd < mdd) mdd = dd; }
  const mean = rets.length ? rets.reduce((s, x) => s + x, 0) / rets.length : 0;
  const vol = rets.length > 10 ? Math.sqrt(rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1)) * Math.sqrt(252) : null;
  const ret = first >= 0 ? idx[G - 1] / idx[first] * 100 - 100 : null;
  for (const b of bench) b.ret = b.idx && b.idx[G - 1] != null ? b.idx[G - 1] - 100 : null;
  const pl = pos.reduce((s, p) => s + p.pl, 0);
  return { grid, idx, V, first, pos, bench, ret, mdd: mdd * 100, vol, pl, missing, loading, later, noDate, nSec: pos.filter(p => !p.cash).length };
}

// ---------- Darstellung
const sPct = (v, d = 1) => v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), d) + ' %';
const sPp = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + num(Math.abs(v), 1) + ' Pp.';
const dirOf = v => v > 0.05 ? 'up' : v < -0.05 ? 'down' : '';
const perTxt = per => (PERIODS.find(p => p[0] === per) || PERIODS[4])[3];
let last = null;

function heroHtml(C) {
  const W = C.bench.find(b => b.k === 'world'), S = C.bench.find(b => b.k === 'smi');
  const cmp = [W, S].filter(b => b && b.ret != null);
  let verdict = '', tone = '';
  if (C.ret != null && cmp.length) {
    const beat = cmp.filter(b => C.ret > b.ret);
    const even = cmp.every(b => Math.abs(C.ret - b.ret) < 0.5);
    tone = even ? 'mixed' : beat.length === cmp.length ? 'good' : beat.length ? 'mixed' : 'bad';
    const parts = cmp.map(b => { const d = C.ret - b.ret; return `<b>${num(Math.abs(d), 1)} Prozentpunkte ${d >= 0 ? 'vor' : 'hinter'}</b> dem ${esc(b.name)}`; });
    verdict = (even ? 'Etwa gleich wie der Markt: ' : tone === 'good' ? 'Du schlägst den Markt: ' : tone === 'bad' ? 'Der Markt war besser: ' : 'Gemischt: ') + 'Du liegst ' + parts.join(' und ') + '.';
  }
  const tiles = [
    `<div class="pvk me"><span><i style="background:${ME.col}"></i>Dein Portfolio</span><b class="${dirOf(C.ret)}">${sPct(C.ret)}</b><small>${C.pl ? (C.pl > 0 ? '+' : '−') + num(Math.abs(C.pl), Math.abs(C.pl) >= 10000 ? 0 : 2) + ' CHF Kursgewinn' : perTxt(st.per)}</small></div>`,
    ...C.bench.map(b => `<div class="pvk"><span><i style="background:${b.col}"></i>${esc(b.name)}</span><b class="${dirOf(b.ret)}">${sPct(b.ret)}</b><small>${b.ret != null && C.ret != null ? `du ${sPp(C.ret - b.ret)}` : 'keine Kursdaten'}</small></div>`),
    `<div class="pvk"><span>Grösster Rückgang</span><b class="${C.mdd < -0.05 ? 'down' : ''}">${sPct(C.mdd)}</b><small>vom Höchststand aus</small></div>`,
    `<div class="pvk"><span>Schwankung</span><b>${C.vol != null ? '±' + num(C.vol * 100, 0) + ' %' : '–'}</b><small>pro Jahr hochgerechnet</small></div>`,
  ];
  return `<div class="pv-hero${tone ? ' t-' + tone : ''}">${verdict ? `<p class="pv-verdict">${verdict}</p>` : ''}<div class="pv-kpis">${tiles.join('')}</div></div>`;
}
function ctrlHtml() {
  return `<div class="pv-ctrl">
    <div class="seg-ctl" role="group" aria-label="Zeitraum">${PERIODS.map(p => `<button type="button" data-pvper="${p[0]}" aria-pressed="${st.per === p[0]}">${p[1]}</button>`).join('')}</div>
    <div class="seg-ctl" role="group" aria-label="Darstellung"><button type="button" data-pvmode="rel" aria-pressed="${st.mode === 'rel'}">Rendite in %</button><button type="button" data-pvmode="val" aria-pressed="${st.mode === 'val'}">Wert in CHF</button></div>
    <label class="pv-cash"><input type="checkbox" data-pvcash ${st.cash ? 'checked' : ''}> Bargeld mitrechnen</label>
  </div>`;
}
function contribHtml(C) {
  const ps = C.pos.filter(p => !p.cash && p.key).sort((a, b) => b.pl - a.pl);
  if (!ps.length) return '';
  const mx = Math.max(...ps.map(p => Math.abs(p.pl))) || 1;
  const row = p => `<li class="pvc" data-open="${esc(p.key)}" tabindex="0" role="button">
      <span class="pvc-n"><b>${esc(p.name)}</b><small>${p.si > 0 ? 'seit Kauf ' : ''}${sPct(p.pct)}</small></span>
      <span class="pvc-bar"><i class="${p.pl >= 0 ? 'up' : 'down'}" style="width:${(Math.abs(p.pl) / mx * 100).toFixed(1)}%"></i></span>
      <span class="pvc-v ${dirOf(p.pl)}">${p.pl > 0 ? '+' : p.pl < 0 ? '−' : ''}${num(Math.abs(p.pl), Math.abs(p.pl) >= 1000 ? 0 : 2)}</span></li>`;
  return `<div class="pcard pv-contrib"><div class="pc-h"><h2>Was hat wie viel gebracht?</h2></div>
    <p class="note">Kursgewinn oder -verlust in Franken ${esc(perTxt(st.per))}, inklusive Wechselkurs. Tippe auf einen Titel für Details.</p>
    <ul class="pvc-l">${ps.map(row).join('')}</ul></div>`;
}
function notesHtml(C) {
  const n = [];
  if (C.later.length) n.push(`Ab Kaufdatum gerechnet: ${esc(C.later.slice(0, 6).join(', '))}${C.later.length > 6 ? ' …' : ''}. Der Kauf selbst zählt nicht als Gewinn.`);
  if (C.noDate) n.push(`${C.noDate} Position${C.noDate === 1 ? '' : 'en'} ohne Kaufdatum: so gerechnet, als hättest du sie schon zu Beginn des Zeitraums gehabt. Trag das Kaufdatum ein, dann wird es genauer.`);
  if (C.missing.length) n.push(`Ohne Kursverlauf, darum nicht mitgerechnet: ${esc(C.missing.slice(0, 6).join(', '))}${C.missing.length > 6 ? ' …' : ''}.`);
  if (C.loading.length) n.push(`Verlauf wird noch geladen: ${esc(C.loading.slice(0, 6).join(', '))}${C.loading.length > 6 ? ' …' : ''}.`);
  const via = C.bench.filter(b => b.via).map(b => `${b.name} über den ETF ${esc(b.via.name)}`);
  if (via.length) n.push(`Vergleich in Franken: ${via.join(', ')} (reine Kursentwicklung ohne Dividenden, wie bei deinen Titeln).`);
  n.push('Frühere Verkäufe kennt die Seite nicht. Gerechnet wird mit deinen heutigen Positionen.');
  return `<ul class="pv-notes">${n.map(x => `<li>${x}</li>`).join('')}</ul>`;
}
function html(R) {
  const C = compute(R, st.per, st.cash);
  last = C;
  if (C.first < 0 || !C.pos.length) {
    const why = C.loading.length ? 'Die Kursverläufe werden noch geladen …' : 'Für deine Positionen gibt es noch keinen Kursverlauf. Sobald Kurse da sind, siehst du hier, wie sich dein Portfolio entwickelt hat.';
    return ctrlHtml() + `<div class="pcard"><p class="note">${why}</p></div>`;
  }
  const legend = [ME, ...C.bench.filter(b => b.idx)].map(s => `<span class="pv-lg"><i style="background:${s.col}"></i>${esc(s.name)}</span>`).join('');
  return ctrlHtml() + heroHtml(C) + `<div class="pf-ovg pv-g">
    <div class="pcard pv-card"><div class="pc-h"><h2>${st.mode === 'val' ? 'Wert deines Portfolios' : 'Rendite im Vergleich'}</h2><div class="pv-legend">${st.mode === 'val' ? `<span class="pv-lg"><i style="background:${ME.col}"></i>Wert in CHF</span>` : legend}</div></div>
      <div class="pv-tip" aria-live="polite"></div>
      <div class="pv-chart"><svg role="img" aria-label="Verlauf deines Portfolios ${esc(perTxt(st.per))}"></svg></div>
      ${tableHtml(C)}
    </div>
    ${contribHtml(C)}
  </div>` + notesHtml(C);
}
// Tabelle als Alternative zum Chart (Monatsende-Werte)
function tableHtml(C) {
  const { grid, idx, first } = C;
  const pick = [];
  for (let g = first; g < grid.length; g++) {
    const d = new Date(grid[g] * DAY), n = grid[g + 1] != null ? new Date(grid[g + 1] * DAY) : null;
    if (g === first || !n || n.getUTCMonth() !== d.getUTCMonth()) pick.push(g);
  }
  const fmt = g => M.fmtDayY.format(new Date(grid[g] * DAY + 12 * 3600000));
  const cols = C.bench.filter(b => b.idx);
  return `<details class="pv-tab"><summary>Als Tabelle zeigen</summary><div class="pv-tw"><table><thead><tr><th>Datum</th><th>Portfolio</th>${cols.map(b => `<th>${esc(b.name)}</th>`).join('')}<th>Wert CHF</th></tr></thead><tbody>
    ${pick.map(g => `<tr><td>${fmt(g)}</td><td>${sPct(idx[g] / idx[first] * 100 - 100)}</td>${cols.map(b => `<td>${sPct(b.idx[g] != null ? b.idx[g] - 100 : null)}</td>`).join('')}<td>${num(C.V[g], 0)}</td></tr>`).join('')}
  </tbody></table></div></details>`;
}

function ticks(lo, hi, n) {
  const span = hi - lo || 1, s0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(s0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= s0) || mag * 10;
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.abs(v) < 1e-9 ? 0 : v);
  return out;
}
function draw(view) {
  const box = view.querySelector('.pv-chart'); const C = last;
  if (!box || !C || C.first < 0) return;
  const svg = box.querySelector('svg'), tip = view.querySelector('.pv-tip');
  const W = Math.max(260, box.clientWidth), H = W < 520 ? 240 : 320, L = 4, Rm = W < 520 ? 54 : 64, T = 14, B = 26;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.style.height = H + 'px';
  const { grid, first } = C, G = grid.length;
  const val = st.mode === 'val';
  const S = val ? [{ ...ME, v: C.V.map((v, g) => g < first ? null : v) }]
    : [{ ...ME, v: C.idx.map((v, g) => g < first ? null : v / C.idx[first] * 100 - 100) }, ...C.bench.filter(b => b.idx).map(b => ({ ...b, v: b.idx.map(x => x == null ? null : x - 100) }))];
  let lo = Infinity, hi = -Infinity;
  for (const s of S) for (const v of s.v) if (v != null) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!val) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const X = g => L + (g - first) / Math.max(1, G - 1 - first) * (W - L - Rm);
  const Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const yl = v => val ? (Math.abs(v) >= 1e6 ? num(v / 1e6, 2) + ' Mio' : num(v, 0)) : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), Math.abs(hi - lo) < 6 ? 1 : 0) + '%';
  let g = '';
  for (const t of ticks(lo, hi, 4)) g += `<line x1="${L}" x2="${W - Rm}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" stroke="${!val && t === 0 ? 'var(--muted)' : 'var(--grid)'}"${!val && t === 0 ? ' stroke-opacity=".55"' : ''}/><text x="${W - Rm + 8}" y="${(Y(t) + 4).toFixed(1)}" font-size="11" fill="var(--muted)" font-family="IBM Plex Mono, monospace">${yl(t)}</text>`;
  const nl = W < 520 ? 3 : 5;
  for (let k = 0; k <= nl; k++) {
    const gi = Math.round(first + k / nl * (G - 1 - first));
    const lbl = (st.per === '1J' || st.per === 'YTD' ? M.fmtDayY : M.fmtDay).format(new Date(grid[gi] * DAY + 12 * 3600000));
    g += `<text x="${X(gi).toFixed(1)}" y="${H - 7}" font-size="11" fill="var(--muted)" text-anchor="${k === 0 ? 'start' : k === nl ? 'end' : 'middle'}">${lbl}</text>`;
  }
  const path = s => { let d = '', on = false; s.v.forEach((v, i) => { if (v == null) { on = false; return; } d += (on ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1); on = true; }); return d; };
  // Vergleichslinien zuerst, das Portfolio obendrauf
  for (const s of S.slice(1)) g += `<path d="${path(s)}" fill="none" stroke="${s.col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const me = path(S[0]);
  if (val) g += `<defs><linearGradient id="pvGr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--pv-me)" stop-opacity=".32"/><stop offset="1" stop-color="var(--pv-me)" stop-opacity="0"/></linearGradient></defs><path d="${me}L${X(G - 1).toFixed(1)},${H - B}L${X(first).toFixed(1)},${H - B}Z" fill="url(#pvGr)"/>`;
  g += `<path d="${me}" fill="none" stroke="${S[0].col}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" class="pv-me"/>`;
  // Endwerte rechts, ohne Überlappung
  const ends = S.map(s => ({ s, v: s.v[G - 1] })).filter(e => e.v != null).map(e => ({ ...e, y: Y(e.v) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 18) ends[i].y = ends[i - 1].y + 18;
  for (const e of ends) {
    g += `<circle cx="${X(G - 1).toFixed(1)}" cy="${Y(e.v).toFixed(1)}" r="4" fill="${e.s.col}" stroke="var(--surface)" stroke-width="2"/>`;
    g += `<rect x="${W - Rm + 3}" y="${(e.y - 10).toFixed(1)}" width="${Rm - 5}" height="20" rx="5" fill="${e.s.col}"/><text x="${W - Rm + 8}" y="${(e.y + 4).toFixed(1)}" font-size="11" font-weight="700" fill="#fff" font-family="IBM Plex Mono, monospace">${val ? yl(e.v) : (e.v > 0 ? '+' : e.v < 0 ? '−' : '') + num(Math.abs(e.v), 1)}</text>`;
  }
  g += `<line class="hx" y1="${T}" y2="${H - B}" stroke="var(--muted)" stroke-dasharray="3 3" visibility="hidden"/>`;
  S.forEach((s, i) => { g += `<circle class="hd" data-i="${i}" r="5" fill="${s.col}" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>`; });
  g += `<rect x="${L}" y="0" width="${W - L - Rm}" height="${H}" fill="transparent" class="hz"/>`;
  svg.innerHTML = g;
  const fmtV = v => v == null ? '–' : val ? num(v, 0) + ' CHF' : sPct(v);
  const tipAt = gi => `<span class="d">${M.fmtDayY.format(new Date(grid[gi] * DAY + 12 * 3600000))}</span>` + S.map(s => `<span><i style="background:${s.col}"></i>${esc(s.name === ME.name && val ? 'Wert' : s.name)} <b class="${val ? '' : dirOf(s.v[gi])}">${fmtV(s.v[gi])}</b></span>`).join('');
  const defTip = tipAt(G - 1);
  tip.innerHTML = defTip;
  const hz = svg.querySelector('.hz'), hx = svg.querySelector('.hx'), hds = svg.querySelectorAll('.hd');
  const move = ev => {
    const rc = svg.getBoundingClientRect(); const px = (ev.clientX - rc.left) / rc.width * W;
    const gi = Math.max(first, Math.min(G - 1, Math.round(first + (px - L) / (W - L - Rm) * (G - 1 - first))));
    hx.setAttribute('x1', X(gi)); hx.setAttribute('x2', X(gi)); hx.setAttribute('visibility', 'visible');
    hds.forEach(c => { const v = S[+c.dataset.i].v[gi]; if (v == null) { c.setAttribute('visibility', 'hidden'); return; } c.setAttribute('cx', X(gi)); c.setAttribute('cy', Y(v)); c.setAttribute('visibility', 'visible'); });
    tip.innerHTML = tipAt(gi);
  };
  hz.addEventListener('pointermove', move); hz.addEventListener('pointerdown', move);
  hz.addEventListener('pointerleave', () => { hx.setAttribute('visibility', 'hidden'); hds.forEach(c => c.setAttribute('visibility', 'hidden')); tip.innerHTML = defTip; });
}

// Kachel für die Übersicht
function tile(R) {
  const C = compute(R, st.per, st.cash);
  if (C.ret == null) return '';
  const W = C.bench.find(b => b.k === 'world' && b.ret != null) || C.bench.find(b => b.ret != null);
  const per = (PERIODS.find(p => p[0] === st.per) || PERIODS[4])[1];
  return `<button class="pk pv-tile pk-btn" type="button" data-tab="perf"><span>Rendite ${esc(per)}</span><b class="${dirOf(C.ret)}">${sPct(C.ret)}</b><small>${W ? `${sPp(C.ret - W.ret)} vs. ${esc(W.name)}` : 'Verlauf ansehen'}</small></button>`;
}

const view = document.getElementById('view');
view.addEventListener('click', e => {
  const b = e.target.closest('[data-pvper], [data-pvmode]');
  if (!b) return;
  if (b.dataset.pvper) st.per = b.dataset.pvper; else st.mode = b.dataset.pvmode;
  save(); P().render();
});
view.addEventListener('change', e => { if (e.target.matches('[data-pvcash]')) { st.cash = e.target.checked; save(); P().render(); } });
view.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const li = e.target.closest('.pvc[data-open]'); if (li && e.target === li) { e.preventDefault(); li.click(); }
});
let rz = null, lastW = 0;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { const b = view.querySelector('.pv-chart'); if (b && b.clientWidth !== lastW) { lastW = b.clientWidth; draw(view); } }, 150); });

window.MBPV = { html, tile, mount(v) { if (v.querySelector('.pv-chart')) { lastW = v.querySelector('.pv-chart').clientWidth; draw(v); } }, compute };
})();
