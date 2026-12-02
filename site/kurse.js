(function () {
'use strict';
const ZRH = 'Europe/Zurich';
const CLASSES = [['stock', 'Aktien'], ['crypto', 'Krypto'], ['fx', 'Forex'], ['cmd', 'Rohstoffe']];
const SECTOR_ORDER = ['Technologie', 'Gesundheit', 'Finanzen', 'Konsum', 'Kommunikation', 'Industrie', 'Energie & Material', 'Immobilien', 'Versorger', 'Sonstige'];
const REGION = { us: 'USA', ch: 'Schweiz', asia: 'Asien' };
const fmtHM = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, hour: '2-digit', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, day: 'numeric', month: 'numeric' });
const fmtDayY = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, day: 'numeric', month: 'numeric', year: '2-digit' });
const fmtWD = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, weekday: 'short' });
const keyZ = d => new Intl.DateTimeFormat('en-CA', { timeZone: ZRH }).format(d);

let BASIS = null, KURSE = null, NEWS = null, KORR = null;
const state = { q: '', region: '', sort: 'top' };
try { const s = JSON.parse(localStorage.getItem('mb-kurse') || 'null'); if (s) Object.assign(state, { region: s.region || '', sort: s.sort || 'top' }); } catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-kurse', JSON.stringify({ region: state.region, sort: state.sort })); } catch (e) { /* egal */ } }

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
function dec(p, it) {
  if (it && it.cls === 'fx') return 4;
  const a = Math.abs(p);
  return a >= 1000 ? 1 : a >= 1 ? 2 : 4;
}
function fmtP(p, it) { if (p == null) return '–'; const d = dec(p, it); return new Intl.NumberFormat('de-CH', { minimumFractionDigits: d, maximumFractionDigits: d }).format(p); }
function fmtPct(c, digits = 2) { if (c == null || !isFinite(c)) return '–'; return (c > 0 ? '+' : '') + new Intl.NumberFormat('de-CH', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(c) + ' %'; }
const cur = it => it.cls === 'fx' ? '' : (it.cur || 'USD');

function items() {
  if (!BASIS) return [];
  const q = (KURSE && KURSE.items) || {};
  return BASIS.items.map(b => Object.assign({}, b, { q: q[b.id] || {} }));
}
function sparkSvg(vals, prev, w = 112, h = 30) {
  if (!vals || vals.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"></svg>`;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (prev != null && prev >= lo - (hi - lo) * 0.5 && prev <= hi + (hi - lo) * 0.5) { lo = Math.min(lo, prev); hi = Math.max(hi, prev); }
  if (hi === lo) { hi += 1; lo -= 1; }
  const x = i => (i / (vals.length - 1) * (w - 2) + 1).toFixed(1);
  const y = v => (h - 2 - (v - lo) / (hi - lo) * (h - 4)).toFixed(1);
  const pts = vals.map((v, i) => x(i) + ',' + y(v)).join(' ');
  const up = prev == null ? vals[vals.length - 1] >= vals[0] : vals[vals.length - 1] >= prev;
  const base = prev != null ? `<line x1="0" x2="${w}" y1="${y(prev)}" y2="${y(prev)}" stroke="var(--line)" stroke-dasharray="2 3"/>` : '';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${base}<polyline points="${pts}" fill="none" stroke="var(${up ? '--up' : '--down'})" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
function meter(v, cls, label) {
  const n = v == null ? null : Math.round(v);
  return `<span class="meter ${cls}" title="${label}: ${n == null ? 'keine Daten' : n + ' von 100'}"><span class="mlabel">${label}</span><i style="--v:${n == null ? 0 : n}%"></i><b>${n == null ? '–' : n}</b></span>`;
}
function rowHtml(it) {
  const q = it.q; const c = q.c;
  const tags = (it.tags || []).map(t => t === 'ai' ? '<span class="tag">AI</span>' : t === 'chips' ? '<span class="tag">Chips</span>' : t === 'adaptive' ? '<span class="tag ad">adaptiv</span>' : '').join('');
  const sub = [it.id, it.region ? REGION[it.region] : ''].filter(Boolean).join(' · ');
  return `<button class="trow" data-id="${esc(it.id)}">
    <span class="tn"><strong>${esc(it.name)}${tags}</strong><small>${esc(sub)}</small></span>
    ${sparkSvg(q.spark, q.prev)}
    <span class="tp"><b>${fmtP(q.p, it)}</b><span class="${c > 0 ? 'up' : c < 0 ? 'down' : ''}">${fmtPct(c)}</span></span>
    ${meter(q.top, 'top', 'Aktualität')}
    ${meter(it.volRank, 'vol', 'Volatilität')}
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
    if (q && !(it.name.toLowerCase().includes(q) || it.id.toLowerCase().includes(q))) return false;
    if (state.region === 'adaptive') return (it.tags || []).includes('adaptive');
    if (state.region && it.cls === 'stock' && it.region !== state.region) return false;
    if (state.region && it.cls !== 'stock') return false;
    return true;
  });
}
const openSectors = new Set();
function renderList() {
  const all = filtered();
  const el = document.getElementById('list');
  if (!BASIS) return;
  if (!all.length) { el.innerHTML = '<div class="empty">Keine Titel gefunden.</div>'; return; }
  const head = '<div class="thead" aria-hidden="true"><span>Titel</span><span>Heute</span><span>Kurs</span><span>Aktualität</span><span>Volatilität</span></div>';
  let html = '';
  for (const [cls, label] of CLASSES) {
    const ofCls = all.filter(i => i.cls === cls);
    if (!ofCls.length) continue;
    html += `<section class="cls"><h2>${label}</h2>`;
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
      const open = openSectors.has(key) || state.q || cls !== 'stock' || openSectors.size === 0;
      const avgTop = Math.round(list.reduce((s, i) => s + (i.q.top || 0), 0) / list.length);
      const showSubHead = cls === 'stock' || subOrder.length > 1;
      html += `<details class="sector" data-key="${esc(key)}"${open ? ' open' : ''}><summary>${esc(cls === 'stock' ? sec : label)}<span class="cnt">${list.length} Titel · Ø Aktualität ${avgTop}</span></summary>${head}`;
      for (const s of subOrder) {
        html += `<div class="subg">${showSubHead ? `<h3>${esc(s)} · ${subs[s].length}</h3>` : ''}${subs[s].sort(sorter).map(rowHtml).join('')}</div>`;
      }
      html += '</details>';
    }
    html += '</section>';
  }
  el.innerHTML = html;
}
document.getElementById('list').addEventListener('toggle', e => {
  const d = e.target; if (!d.matches || !d.matches('details.sector')) return;
  if (d.open) openSectors.add(d.dataset.key); else openSectors.delete(d.dataset.key);
}, true);
function renderHot() {
  const hot = items().filter(i => i.q.top != null).sort((a, b) => b.q.top - a.q.top).slice(0, 8);
  document.getElementById('hot').innerHTML = hot.map(it => `<button data-id="${esc(it.id)}"><span class="hn">${esc(it.name)}</span>
    <span class="hs">Aktualität <b>${it.q.top}</b> · <span class="${it.q.c > 0 ? 'up' : it.q.c < 0 ? 'down' : ''}">${fmtPct(it.q.c, 1)}</span></span></button>`).join('') || '<div class="empty">Noch keine Werte.</div>';
}
function renderStamp() {
  const now = new Date();
  document.getElementById('clock').textContent = fmtHM.format(now);
  if (KURSE && KURSE.generated) {
    const g = new Date(KURSE.generated);
    const same = keyZ(g) === keyZ(now);
    const mins = Math.round((now - g) / 60000);
    document.getElementById('stamp').textContent = `Kurse von ${same ? 'heute' : fmtWD.format(g).replace('.', '')} ${fmtHM.format(g)}` + (mins > 60 ? ' · Aktualisierung hängt gerade' : ` · vor ${Math.max(0, mins)} Min.`);
  }
}
function renderAll() { renderHot(); renderList(); renderStamp(); }

// ---------- Detailansicht
const dlg = document.getElementById('detail');
let current = null, range = '1T';
function seriesFor(it, r) {
  const q = it.q;
  if (r === '1T' || r === '5T') {
    const i = q.i; if (!i || !i.t || !i.t.length) return null;
    const pts = i.t.map((m, k) => [(i.t0 + m) * 60000, i.c[k]]);
    if (r === '5T') return { pts, intraday: true };
    const last = pts[pts.length - 1][0];
    const win = (it.cls === 'stock' ? 18 : 24) * 3600000;
    return { pts: pts.filter(p => p[0] >= last - win), intraday: true, prev: q.prev };
  }
  const d = it.daily; if (!d || !d.t || !d.t.length) return null;
  let pts = d.t.map((t, k) => [(d.d0 + t) * 86400000, d.c[k]]);
  if (q.p != null && q.t) {
    const lastDay = pts[pts.length - 1][0];
    if (q.t * 1000 - lastDay > 20 * 3600000) pts.push([q.t * 1000, q.p]);
    else pts[pts.length - 1] = [pts[pts.length - 1][0], q.p];
  }
  const days = { '1M': 31, '6M': 183, '1J': 366 }[r];
  const cut = pts[pts.length - 1][0] - days * 86400000;
  return { pts: pts.filter(p => p[0] >= cut), intraday: false };
}
function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1; const step0 = span / n; const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || mag * 10;
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}
function drawChart(it) {
  const box = document.getElementById('chartBox'); if (!box) return;
  const s = seriesFor(it, range);
  const svg = box.querySelector('svg'); const tip = box.querySelector('.tip');
  if (!s || s.pts.length < 2) { svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" fill="var(--muted)" font-size="13">Für diesen Zeitraum gibt es keine Kursdaten.</text>'; tip.textContent = ''; return; }
  const W = box.clientWidth - 12, H = 280, L = 8, R = 58, T = 26, B = 24;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const xs = s.pts.map(p => p[0]), ys = s.pts.map(p => p[1]);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (s.prev != null) { lo = Math.min(lo, s.prev); hi = Math.max(hi, s.prev); }
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.01 || 1; lo -= pad; hi += pad;
  // Intraday: Lücken (Nacht, Wochenende) zusammenschieben, damit die Linie nicht springt
  const xi = s.intraday ? s.pts.map((p, k) => k) : xs;
  const x0 = xi[0], x1 = xi[xi.length - 1];
  const X = v => L + (v - x0) / (x1 - x0 || 1) * (W - L - R);
  const Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const up = ys[ys.length - 1] >= (s.prev != null ? s.prev : ys[0]);
  const col = up ? 'var(--up)' : 'var(--down)';
  const line = s.pts.map((p, k) => `${k ? 'L' : 'M'}${X(xi[k]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const area = line + `L${X(x1).toFixed(1)},${H - B}L${X(x0).toFixed(1)},${H - B}Z`;
  let g = `<defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>`;
  for (const t of niceTicks(lo, hi)) g += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${W - R + 6}" y="${Y(t) + 4}" font-size="11" fill="var(--muted)" font-family="IBM Plex Mono, monospace">${fmtP(t, it)}</text>`;
  const nl = 4;
  for (let k = 0; k <= nl; k++) {
    const idx = Math.round(k / nl * (s.pts.length - 1)); const t = s.pts[idx][0];
    const lbl = s.intraday ? (range === '1T' ? fmtHM.format(new Date(t)) : fmtWD.format(new Date(t)).replace('.', '') + ' ' + fmtHM.format(new Date(t))) : (range === '1J' ? fmtDayY.format(new Date(t)) : fmtDay.format(new Date(t)));
    const anchor = k === 0 ? 'start' : k === nl ? 'end' : 'middle';
    g += `<text x="${X(xi[idx])}" y="${H - 6}" font-size="11" fill="var(--muted)" text-anchor="${anchor}">${lbl}</text>`;
  }
  if (s.prev != null) g += `<line x1="${L}" x2="${W - R}" y1="${Y(s.prev)}" y2="${Y(s.prev)}" stroke="var(--muted)" stroke-dasharray="3 4"/><text x="${L + 2}" y="${Y(s.prev) - 4}" font-size="10.5" fill="var(--muted)">Vortag ${fmtP(s.prev, it)}</text>`;
  g += `<path d="${area}" fill="url(#ga)"/><path d="${line}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>`;
  g += `<line id="hx" y1="${T}" y2="${H - B}" stroke="var(--muted)" stroke-width="1" visibility="hidden"/><circle id="hd" r="4" fill="${col}" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>`;
  g += `<rect x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent" id="hz"/>`;
  svg.innerHTML = g;
  const first = ys[0], lastV = ys[ys.length - 1];
  const base = s.prev != null ? s.prev : first;
  const defTip = `${range}: ${fmtPct((lastV / base - 1) * 100)}`;
  tip.textContent = defTip;
  const hz = svg.querySelector('#hz'), hx = svg.querySelector('#hx'), hd = svg.querySelector('#hd');
  const move = ev => {
    const r = svg.getBoundingClientRect(); const px = (ev.clientX - r.left) / r.width * W;
    let k = Math.round((px - L) / (W - L - R) * (s.pts.length - 1));
    if (!s.intraday) { const tv = x0 + (px - L) / (W - L - R) * (x1 - x0); k = 0; let best = Infinity; xs.forEach((x, j) => { const d = Math.abs(x - tv); if (d < best) { best = d; k = j; } }); }
    k = Math.max(0, Math.min(s.pts.length - 1, k));
    const [t, v] = s.pts[k];
    hx.setAttribute('x1', X(xi[k])); hx.setAttribute('x2', X(xi[k])); hx.setAttribute('visibility', 'visible');
    hd.setAttribute('cx', X(xi[k])); hd.setAttribute('cy', Y(v)); hd.setAttribute('visibility', 'visible');
    const when = s.intraday ? fmtWD.format(new Date(t)).replace('.', '') + ' ' + fmtHM.format(new Date(t)) : fmtDayY.format(new Date(t));
    tip.textContent = `${when} · ${fmtP(v, it)} ${cur(it)} · ${fmtPct((v / base - 1) * 100)}`;
  };
  hz.addEventListener('pointermove', move); hz.addEventListener('pointerdown', move);
  hz.addEventListener('pointerleave', () => { hx.setAttribute('visibility', 'hidden'); hd.setAttribute('visibility', 'hidden'); tip.textContent = defTip; });
}
function recClass(rec) { return /kaufen/i.test(rec || '') && !/verkaufen/i.test(rec) ? 'buy' : /verkaufen/i.test(rec || '') ? 'sell' : 'hold'; }
function analystBox(it) {
  const a = it.an;
  if (!a) return `<div class="box"><h3>Analysten</h3><p>${it.cls === 'stock' ? 'Für diesen Titel liefert die Quelle gerade keine Analystendaten.' : 'Analystenempfehlungen und Kursziele gibt es nur für Aktien.'}</p></div>`;
  const p = it.q.p;
  const pot = a.tMean && p ? (a.tMean / p - 1) * 100 : null;
  let bar = '';
  if (a.tLow && a.tHigh && p) {
    const lo = Math.min(a.tLow, p), hi = Math.max(a.tHigh, p); const pc = v => ((v - lo) / (hi - lo || 1) * 100).toFixed(1) + '%';
    bar = `<div class="tgt" aria-hidden="true"><div class="bar"></div><div class="rng" style="left:${pc(a.tLow)};width:calc(${pc(a.tHigh)} - ${pc(a.tLow)})"></div>
      <div class="mk cur" style="left:${pc(p)}" title="Aktueller Kurs"></div>${a.tMean ? `<div class="mk mean" style="left:${pc(a.tMean)}" title="Kursziel Durchschnitt"></div>` : ''}</div>
      <p class="note">Strich schwarz: aktueller Kurs · grün: Kursziel im Durchschnitt · Band: tiefstes bis höchstes Kursziel</p>`;
  }
  return `<div class="box"><h3>Analysten</h3>
    <div>${a.rec ? `<span class="pill ${recClass(a.rec)}">${esc(a.rec)}</span>` : ''} <span class="note">${a.n ? a.n + ' Analysten' : ''}${a.mean ? ' · Note ' + a.mean.toFixed(1) + ' (1 = stark kaufen, 5 = verkaufen)' : ''}</span></div>
    <dl class="kv"><dt>Kursziel Ø</dt><dd>${a.tMean ? fmtP(a.tMean, it) + ' ' + esc(cur(it)) : '–'}</dd>
    <dt>Potenzial</dt><dd class="${pot > 0 ? 'up' : pot < 0 ? 'down' : ''}">${pot != null ? fmtPct(pot, 1) : '–'}</dd>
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
    <dt>Heute</dt><dd class="${q.c > 0 ? 'up' : q.c < 0 ? 'down' : ''}">${fmtPct(q.c)}${dv != null ? ` · ${dv.toFixed(1)}× normal` : ''}</dd></dl>` : '<p>Zu wenig Kursverlauf für eine Trendaussage.</p>'}
    <p class="note">Technische Einschätzung aus dem Kursverlauf, kein Kauf- oder Verkaufssignal.</p></div>`;
}
function scoreBox(it) {
  const tp = it.q.topParts || {};
  return `<div class="box"><h3>Aktualität</h3><div class="big">${it.q.top ?? '–'}<span class="note"> / 100</span></div>
    <dl class="kv"><dt>Meldungen in 24 h</dt><dd>${tp.news ?? 0}</dd><dt>Bewegung heute</dt><dd>${tp.move ?? 0} / 100</dd><dt>Earnings in 2 Tagen</dt><dd>${tp.earn ? 'ja' : 'nein'}</dd></dl>
    <h3 style="margin-top:8px">Volatilität</h3><div class="big">${it.volRank ?? '–'}<span class="note"> / 100</span></div>
    <p>${it.vol30 != null ? `Schwankung der letzten 30 Tage: ${String(it.vol30)} % aufs Jahr gerechnet. 100 heißt: schwankt am stärksten in deiner Watchlist.` : 'Noch keine Daten.'}</p></div>`;
}
function newsBox(it) {
  const list = ((NEWS && NEWS.news) || []).filter(n => n.w && (n.w === it.news || n.w === it.name)).slice(0, 6);
  return `<div class="box"><h3>Schlagzeilen</h3>${list.length ? `<ul>${list.map(n => {
    const u = safeUrl(n.url); const t = fmtHM.format(new Date(n.t * 1000));
    return `<li><span class="note">${t} · ${esc(n.src)}</span><br>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : esc(n.title)}</li>`;
  }).join('')}</ul>` : '<p>Keine Schlagzeilen in den letzten 30 Stunden.</p>'}</div>`;
}
function corrBox(it) {
  if (!KORR || !KORR.periods) return '';
  const per = KORR.periods.max || KORR.periods['10j'] || KORR.periods['3j'] || KORR.periods['1j']; if (!per) return '';
  const i = per.ids.indexOf(it.id); if (i < 0) return '';
  const byId = {}; for (const b of BASIS.items) byId[b.id] = b;
  const row = per.m[i].map((r, j) => [r, j]).filter(([r, j]) => j !== i && r != null);
  const pos = row.slice().sort((a, b) => b[0] - a[0]).slice(0, 5);
  const neg = row.slice().sort((a, b) => a[0] - b[0]).filter(x => x[0] < -10).slice(0, 3);
  const li = ([r, j]) => `<li><a href="netz.html#${encodeURIComponent(it.id)}">${esc((byId[per.ids[j]] || {}).name || per.ids[j])}</a> <span class="note">${(r / 100).toFixed(2)}</span></li>`;
  return `<div class="box"><h3>Bewegt sich oft mit</h3><ul>${pos.map(li).join('')}</ul>
    ${neg.length ? `<h3 style="margin-top:6px">Bewegt sich oft gegenläufig</h3><ul>${neg.map(li).join('')}</ul>` : ''}
    <p class="note">Korrelation der Wochenkurse seit ${esc(per.from || '')}. <a href="netz.html#${encodeURIComponent(it.id)}">In Zusammenhänge ansehen</a></p></div>`;
}
function openDetail(id) {
  const it = items().find(i => i.id === id); if (!it) return;
  current = it;
  const q = it.q;
  const path = it.cls === 'stock' ? `Aktien › ${it.sector} › ${it.sub}` : `${CLASSES.find(c => c[0] === it.cls)[1]} › ${it.sub}`;
  const stamp = q.t ? `${keyZ(new Date(q.t * 1000)) === keyZ(new Date()) ? 'heute' : fmtWD.format(new Date(q.t * 1000)).replace('.', '')} ${fmtHM.format(new Date(q.t * 1000))}` : '';
  document.getElementById('dBody').innerHTML = `
    <div class="dhead"><div><div class="dpath">${esc(path)}${it.region ? ' · ' + REGION[it.region] : ''}</div>
      <h2 id="dName">${esc(it.name)} <span class="tk" style="font-family:var(--f-mono);font-size:14px;color:var(--muted)">${esc(it.id)}</span></h2>
      <div><span class="dprice">${fmtP(q.p, it)}</span> <span class="note">${esc(cur(it))}</span> <b class="${q.c > 0 ? 'up' : q.c < 0 ? 'down' : ''}" style="font-family:var(--f-mono)">${fmtPct(q.c)}</b> <span class="note">${stamp ? 'Stand ' + stamp : ''}</span></div>
      ${it.reason ? `<div class="note">Adaptiv auf der Watchlist: ${esc(it.reason)}</div>` : ''}</div>
      <button class="close" id="dClose" aria-label="Schließen">✕</button></div>
    <div class="seg-ctl" id="ranges" role="group" aria-label="Zeitraum">${['1T', '5T', '1M', '6M', '1J'].map(r => `<button data-r="${r}" aria-pressed="${r === range}">${r}</button>`).join('')}</div>
    <div class="chart" id="chartBox"><div class="tip"></div><svg role="img" aria-label="Kursverlauf ${esc(it.name)}"></svg></div>
    <div class="dgrid">${analystBox(it)}${trendBox(it)}${scoreBox(it)}${corrBox(it)}${newsBox(it)}</div>
    <p class="note">Keine Anlageberatung. Kurse und Analystendaten von Yahoo Finance, Schlagzeilen von Finnhub und Marketaux.</p>`;
  if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
  document.getElementById('dClose').addEventListener('click', closeDetail);
  document.getElementById('ranges').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; range = b.dataset.r;
    for (const x of document.querySelectorAll('#ranges button')) x.setAttribute('aria-pressed', String(x.dataset.r === range));
    drawChart(current);
  });
  requestAnimationFrame(() => drawChart(it));
  try { history.replaceState(null, '', '#' + encodeURIComponent(id)); } catch (e) { /* egal */ }
}
function closeDetail() { if (dlg.open) dlg.close(); }
dlg.addEventListener('close', () => { current = null; try { history.replaceState(null, '', location.pathname); } catch (e) { /* egal */ } });
dlg.addEventListener('click', e => { if (e.target === dlg) closeDetail(); });
window.addEventListener('resize', () => { if (current) drawChart(current); });

// ---------- Bedienung
document.getElementById('list').addEventListener('click', e => { const b = e.target.closest('.trow'); if (b) openDetail(b.dataset.id); });
document.getElementById('hot').addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) openDetail(b.dataset.id); });
document.getElementById('q').addEventListener('input', e => { state.q = e.target.value; renderList(); });
document.getElementById('sort').value = state.sort;
document.getElementById('sort').addEventListener('change', e => { state.sort = e.target.value; save(); renderList(); });
const regionEl = document.getElementById('region');
function syncRegion() { for (const b of regionEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.r === state.region)); }
syncRegion();
regionEl.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.region = b.dataset.r; save(); syncRegion(); renderList(); });

function getJSON(u) { return fetch(u + '?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null); }
function load(first) {
  const jobs = [getJSON('kurse.json')];
  if (first) jobs.push(getJSON('kurse-basis.json'), getJSON('data.json'), getJSON('korrelation.json'));
  return Promise.all(jobs).then(([k, b, d, c]) => {
    if (k) KURSE = k;
    if (first) { BASIS = b; NEWS = d; KORR = c; }
    if (!BASIS) { document.getElementById('list').innerHTML = '<div class="stale">Die Kursdaten fehlen gerade. Lade die Seite in ein paar Minuten neu.</div>'; return; }
    renderAll();
    if (first && location.hash.length > 1) openDetail(decodeURIComponent(location.hash.slice(1)));
    else if (current) { const id = current.id; current = items().find(i => i.id === id); }
  });
}
load(true);
setInterval(renderStamp, 30000);
setInterval(() => { if (!document.hidden) load(false); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(false); });
})();
