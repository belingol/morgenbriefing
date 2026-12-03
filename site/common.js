// Gemeinsame Helfer für die Seiten Kurse und Zusammenhänge
(function () {
'use strict';
const ZRH = 'Europe/Zurich';
const fmtHM = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, hour: '2-digit', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, day: 'numeric', month: 'numeric' });
const fmtDayY = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, day: 'numeric', month: 'numeric', year: '2-digit' });
const fmtWD = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, weekday: 'short' });
const keyZ = d => new Intl.DateTimeFormat('en-CA', { timeZone: ZRH }).format(d);
const wd = d => fmtWD.format(d).replace('.', '');

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
const num = (v, d = 2) => new Intl.NumberFormat('de-CH', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
function dec(p, it) {
  if (it && it.cls === 'fx') return 4;
  const a = Math.abs(p);
  return a >= 1000 ? 1 : a >= 1 ? 2 : 4;
}
const fmtP = (p, it) => p == null || !isFinite(p) ? '–' : num(p, dec(p, it));
const fmtPct = (c, d = 2) => c == null || !isFinite(c) ? '–' : (c > 0 ? '+' : c < 0 ? '−' : '') + num(Math.abs(c), d) + ' %';
const cur = it => it.cls === 'fx' ? '' : (it.cur || 'USD');
const dir = c => c > 0 ? 'up' : c < 0 ? 'down' : 'flat';

// Kürzel ohne Börsen-Endung, lange Asien-Kürzel über "short" aus der Konfiguration
function label(it) {
  if (it.short) return it.short;
  const base = String(it.id).split(/[.\-=]/)[0];
  return base.length > 6 ? base.slice(0, 6) : base;
}
// Farbe je Branche bzw. Anlageklasse
const SECTOR_COLOR = {
  'Technologie': '#2563EB', 'Gesundheit': '#0D9488', 'Finanzen': '#7C3AED', 'Konsum': '#EA580C', 'Kommunikation': '#DB2777',
  'Industrie': '#475569', 'Energie & Material': '#B45309', 'Krypto': '#C2410C', 'Forex': '#0284C7', 'Rohstoffe': '#A16207', 'Sonstige': '#64748B'
};
const PALETTE = ['#2563EB', '#EA580C', '#16A34A', '#7C3AED', '#DB2777', '#0D9488', '#B45309', '#0284C7', '#C026D3', '#4D7C0F', '#475569', '#BE123C',
  '#1D4ED8', '#C2410C', '#15803D', '#6D28D9', '#BE185D', '#0F766E'];
const colorFor = it => SECTOR_COLOR[it && it.sector] || SECTOR_COLOR.Sonstige;
function initials(name) {
  const w = String(name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (w.length >= 2 && w[1].length > 1) return (w[0][0] + w[1][0]).toUpperCase();
  return (w[0] || '?').slice(0, 2).toUpperCase();
}
const badge = (it, cls = '') => `<span class="av ${cls}" style="--b:${colorFor(it)}" aria-hidden="true">${esc(initials(it.name))}</span>`;
// Wert 0–100 als farbiges Kästchen
function heat(v, rgb) {
  if (v == null) return 'background:var(--surface-2);color:var(--muted)';
  const a = 0.14 + 0.8 * Math.max(0, Math.min(100, v)) / 100;
  return `background:rgb(${rgb} / ${a.toFixed(2)});color:${a > 0.52 ? '#fff' : 'var(--fg)'}`;
}
const HEAT_TOP = '234 88 12', HEAT_VOL = '124 58 237';

function spark(vals, prev, w = 72, h = 28) {
  if (!vals || vals.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"></svg>`;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (prev != null && prev >= lo - (hi - lo) * 0.5 && prev <= hi + (hi - lo) * 0.5) { lo = Math.min(lo, prev); hi = Math.max(hi, prev); }
  if (hi === lo) { hi += 1; lo -= 1; }
  const x = i => (i / (vals.length - 1) * (w - 2) + 1).toFixed(1);
  const y = v => (h - 2 - (v - lo) / (hi - lo) * (h - 4)).toFixed(1);
  const pts = vals.map((v, i) => x(i) + ',' + y(v)).join(' ');
  const up = prev == null ? vals[vals.length - 1] >= vals[0] : vals[vals.length - 1] >= prev;
  const col = up ? 'var(--up)' : 'var(--down)';
  const base = prev != null ? `<line x1="0" x2="${w}" y1="${y(prev)}" y2="${y(prev)}" stroke="var(--muted)" stroke-opacity=".45" stroke-dasharray="2 3"/>` : '';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${base}<polygon points="1,${h} ${pts} ${w - 1},${h}" fill="${col}" fill-opacity=".12"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.7" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}

// ---------- grosser Chart
function series(it, r) {
  const q = it.q || {};
  if (r === '1T' || r === '5T') {
    const i = q.i; if (!i || !i.t || !i.t.length) return null;
    const pts = i.t.map((m, k) => [(i.t0 + m) * 60000, i.c[k]]);
    if (r === '5T') return { pts, intraday: true };
    const last = pts[pts.length - 1][0];
    const win = (it.cls === 'stock' ? 18 : 24) * 3600000;
    return { pts: pts.filter(p => p[0] >= last - win), intraday: true, prev: q.prev };
  }
  const d = it.daily; if (!d || !d.t || !d.t.length) return null;
  const pts = d.t.map((t, k) => [(d.d0 + t) * 86400000, d.c[k]]);
  if (q.p != null && q.t) {
    const lastDay = pts[pts.length - 1][0];
    if (q.t * 1000 - lastDay > 20 * 3600000) pts.push([q.t * 1000, q.p]);
    else pts[pts.length - 1] = [pts[pts.length - 1][0], q.p];
  }
  const days = { '1M': 31, '3M': 92, '6M': 183, '1J': 366 }[r] || 366;
  const cut = pts[pts.length - 1][0] - days * 86400000;
  return { pts: pts.filter(p => p[0] >= cut), intraday: false };
}
function niceTicks(lo, hi, n = 4) {
  const span = hi - lo || 1; const step0 = span / n; const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= step0) || mag * 10;
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}
let gid = 0;
// box: Element mit <svg> und .tip darin. Gibt die Veränderung im Zeitraum zurück.
function chart(box, it, r, H = 320) {
  const s = series(it, r);
  const svg = box.querySelector('svg'); const tip = box.querySelector('.tip');
  svg.style.height = H + 'px';
  if (!s || s.pts.length < 2) { svg.innerHTML = '<text x="50%" y="50%" text-anchor="middle" fill="var(--muted)" font-size="13">Für diesen Zeitraum gibt es keine Kursdaten.</text>'; if (tip) tip.textContent = ''; return null; }
  const W = Math.max(200, box.clientWidth), L = 4, R = 60, T = 16, B = 26;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const xs = s.pts.map(p => p[0]), ys = s.pts.map(p => p[1]);
  let lo = Math.min(...ys), hi = Math.max(...ys);
  if (s.prev != null) { lo = Math.min(lo, s.prev); hi = Math.max(hi, s.prev); }
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.01 || 1; lo -= pad; hi += pad;
  // Intraday: Nacht und Wochenende zusammenschieben, damit die Linie nicht springt
  const xi = s.intraday ? s.pts.map((p, k) => k) : xs;
  const x0 = xi[0], x1 = xi[xi.length - 1];
  const X = v => L + (v - x0) / (x1 - x0 || 1) * (W - L - R);
  const Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const id = 'cg' + (++gid);
  const line = s.pts.map((p, k) => `${k ? 'L' : 'M'}${X(xi[k]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const area = line + `L${X(x1).toFixed(1)},${H - B}L${X(x0).toFixed(1)},${H - B}Z`;
  let g = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--chart)" stop-opacity=".38"/><stop offset="1" stop-color="var(--chart)" stop-opacity="0"/></linearGradient></defs>`;
  for (const t of niceTicks(lo, hi)) g += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--grid)"/><text x="${W - R + 8}" y="${Y(t) + 4}" font-size="11" fill="var(--muted)" font-family="IBM Plex Mono, monospace">${fmtP(t, it)}</text>`;
  const nl = W < 420 ? 3 : 5;
  for (let k = 0; k <= nl; k++) {
    const ix = Math.round(k / nl * (s.pts.length - 1)); const t = new Date(s.pts[ix][0]);
    const lbl = s.intraday ? (r === '1T' ? fmtHM.format(t) : wd(t) + ' ' + fmtHM.format(t)) : (r === '1J' ? fmtDayY.format(t) : fmtDay.format(t));
    const anchor = k === 0 ? 'start' : k === nl ? 'end' : 'middle';
    g += `<text x="${X(xi[ix])}" y="${H - 7}" font-size="11" fill="var(--muted)" text-anchor="${anchor}">${lbl}</text>`;
  }
  if (s.prev != null) g += `<line x1="${L}" x2="${W - R}" y1="${Y(s.prev)}" y2="${Y(s.prev)}" stroke="var(--muted)" stroke-dasharray="3 4"/><text x="${L + 4}" y="${Y(s.prev) - 5}" font-size="10.5" fill="var(--muted)">Vortag ${fmtP(s.prev, it)}</text>`;
  const lastV = ys[ys.length - 1];
  g += `<path d="${area}" fill="url(#${id})" class="c-area"/><path d="${line}" fill="none" stroke="var(--chart)" stroke-width="2.4" stroke-linejoin="round" class="c-line" pathLength="1"/>`;
  g += `<circle cx="${X(x1)}" cy="${Y(lastV)}" r="4" fill="var(--chart)" class="c-dot"/><rect x="${W - R + 2}" y="${Y(lastV) - 10}" width="${R - 4}" height="20" rx="4" fill="var(--chart)"/><text x="${W - R + 8}" y="${Y(lastV) + 4}" font-size="11" fill="#fff" font-weight="600" font-family="IBM Plex Mono, monospace">${fmtP(lastV, it)}</text>`;
  g += `<line class="hx" y1="${T}" y2="${H - B}" stroke="var(--muted)" stroke-dasharray="3 3" visibility="hidden"/><circle class="hd" r="5" fill="var(--chart)" stroke="var(--surface)" stroke-width="2" visibility="hidden"/>`;
  g += `<rect x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent" class="hz"/>`;
  svg.innerHTML = g;
  const base = s.prev != null ? s.prev : ys[0];
  const chg = (lastV / base - 1) * 100;
  const defTip = `<b class="${dir(chg)}">${fmtPct(chg)}</b> in ${({ '1T': 'einem Tag', '5T': '5 Tagen', '1M': 'einem Monat', '3M': '3 Monaten', '6M': '6 Monaten', '1J': 'einem Jahr' })[r] || r}`;
  if (tip) tip.innerHTML = defTip;
  const hz = svg.querySelector('.hz'), hx = svg.querySelector('.hx'), hd = svg.querySelector('.hd');
  const move = ev => {
    const rc = svg.getBoundingClientRect(); const px = (ev.clientX - rc.left) / rc.width * W;
    let k;
    if (s.intraday) k = Math.round((px - L) / (W - L - R) * (s.pts.length - 1));
    else { const tv = x0 + (px - L) / (W - L - R) * (x1 - x0); k = 0; let best = Infinity; xs.forEach((x, j) => { const d = Math.abs(x - tv); if (d < best) { best = d; k = j; } }); }
    k = Math.max(0, Math.min(s.pts.length - 1, k));
    const [t, v] = s.pts[k];
    hx.setAttribute('x1', X(xi[k])); hx.setAttribute('x2', X(xi[k])); hx.setAttribute('visibility', 'visible');
    hd.setAttribute('cx', X(xi[k])); hd.setAttribute('cy', Y(v)); hd.setAttribute('visibility', 'visible');
    const when = s.intraday ? wd(new Date(t)) + ' ' + fmtHM.format(new Date(t)) : fmtDayY.format(new Date(t));
    const c = (v / base - 1) * 100;
    if (tip) tip.innerHTML = `${when} · <b>${fmtP(v, it)} ${esc(cur(it))}</b> · <b class="${dir(c)}">${fmtPct(c)}</b>`;
  };
  hz.addEventListener('pointermove', move); hz.addEventListener('pointerdown', move);
  hz.addEventListener('pointerleave', () => { hx.setAttribute('visibility', 'hidden'); hd.setAttribute('visibility', 'hidden'); if (tip) tip.innerHTML = defTip; });
  return chg;
}

function getJSON(u) { return fetch(u + '?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null); }
function stampOf(t) {
  if (!t) return '';
  const d = new Date(t * 1000);
  return (keyZ(d) === keyZ(new Date()) ? 'heute' : wd(d)) + ' ' + fmtHM.format(d);
}

// ---------- Kurz erklärt und Was zuletzt passiert ist (info/b0 … b15.json aus scripts/build_info.py)
const INFO = {}, INFO_LOADING = {};
function infoChunk(id) { let h = 0; for (const ch of String(id)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0; return h % 16; }
// Gibt die Infos sofort zurück, wenn schon geladen (sonst undefined), und lädt sonst im Hintergrund.
function info(id, done) {
  const k = infoChunk(id);
  if (INFO[k]) return INFO[k][id] || null;
  if (!INFO_LOADING[k]) INFO_LOADING[k] = getJSON(`info/b${k}.json`).then(d => { INFO[k] = (d && d.items) || {}; });
  if (done) INFO_LOADING[k].then(done);
  return undefined;
}
const NEWS_KEYS = [[/\b(earnings|results|quarter|q[1-4]|revenue|profit|eps|sales|zahlen|umsatz|gewinn)\b/i, 3], [/\b(guidance|outlook|forecast|raises|cuts|warns?|prognose)\b/i, 3],
  [/\b(upgrade|downgrade|price target|rating|kursziel)\w*/i, 2.5], [/\b(acqui\w+|merger|takeover|buyout|deal|übernahme)\b/i, 2.5],
  [/\b(lawsuit|probe|investigation|antitrust|recall|fda|approv\w+|klage)\b/i, 2], [/\b(ceo|cfo|resign\w*|steps down)\b/i, 2], [/\b(dividend|buyback|split|dividende)\b/i, 1.5]];
const newsScore = n => NEWS_KEYS.reduce((s, [rx, w]) => s + (rx.test(n[1]) ? w : 0), 0) + Math.max(0, 4 - (Date.now() / 1000 - n[0]) / 86400 * 0.5);
// Grösste Tagesbewegungen der letzten 30 Tage aus dem Tagesverlauf, nur deutlich über dem Üblichen
function bigMoves(it) {
  const d = it.daily; if (!d || !d.c || d.c.length < 30) return [];
  const r = []; for (let k = 1; k < d.c.length; k++) if (d.c[k - 1] > 0) r.push([(d.d0 + d.t[k]) * 86400000, (d.c[k] / d.c[k - 1] - 1) * 100]);
  const hist = r.slice(-120, -20).map(x => x[1]); if (hist.length < 20) return [];
  const m = hist.reduce((a, b) => a + b, 0) / hist.length, sd = Math.sqrt(hist.reduce((a, b) => a + (b - m) ** 2, 0) / hist.length);
  const lim = Math.max(it.cls === 'fx' ? 1 : 3, 2.5 * sd), cut = Date.now() - 30 * 86400000;
  return r.filter(x => x[0] >= cut && Math.abs(x[1]) >= lim).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2).sort((a, b) => b[0] - a[0]);
}
// extra: weitere Meldungen im gleichen Format [Zeit, Titel, Link, Quelle], z. B. die der Watchlist aus data.json
function infoBox(it, inf, extra) {
  if (inf === undefined) return '<div class="ibox"><p class="note">Beschreibung und Meldungen werden geladen …</p></div>';
  inf = inf || {};
  const seen = new Set(), all = [];
  for (const n of (extra || []).concat(inf.n || [])) {
    const key = String(n[1]).toLowerCase().replace(/\W+/g, '').slice(0, 60);
    if (!seen.has(key) && Date.now() / 1000 - n[0] < 14 * 86400) { seen.add(key); all.push(n); }
  }
  const top = all.sort((a, b) => newsScore(b) - newsScore(a)).slice(0, 3);
  const moves = bigMoves(it);
  const txt = inf.d ? `<p class="itxt"${inf.de ? '' : ' lang="en"'}>${esc(inf.d)}</p>${inf.de ? '' : '<p class="note">Beschreibung auf Englisch, aus FinanceDatabase.</p>'}` : '';
  const ev = top.map(n => { const u = safeUrl(n[2]); return `<li><span class="note">${fmtDay.format(new Date(n[0] * 1000))} · ${esc(n[3] || '')}</span>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n[1])}</a>` : `<span>${esc(n[1])}</span>`}</li>`; }).join('');
  const mv = moves.length ? `<p class="imoves">Grösste Bewegungen im letzten Monat: ${moves.map(([t, c]) => `<b class="${dir(c)}">${fmtPct(c, 1)}</b> am ${fmtDay.format(new Date(t))}`).join(', ')}</p>` : '';
  if (!txt && !ev && !mv) return '';
  return `<div class="ibox">${txt ? `<div class="iblk"><h3>Kurz erklärt</h3>${txt}</div>` : ''}
    <div class="iblk"><h3>Was zuletzt passiert ist</h3>${ev ? `<ol class="inews">${ev}</ol>` : `<p class="note">${inf.nt ? 'Keine wichtigen Meldungen in den letzten 14 Tagen.' : 'Für diesen Titel gibt es keine Meldungen aus unserer Quelle.'}</p>`}${mv}
    ${ev ? '<p class="note">Die wichtigsten Meldungen der letzten 14 Tage (Zahlen, Prognosen, Analysten, Übernahmen zuerst), meist auf Englisch.</p>' : ''}</div></div>`;
}

window.MB = { ZRH, fmtHM, fmtDay, fmtDayY, keyZ, wd, esc, safeUrl, num, fmtP, fmtPct, cur, dir, label, colorFor, PALETTE, SECTOR_COLOR,
  initials, badge, heat, HEAT_TOP, HEAT_VOL, spark, series, chart, getJSON, stampOf, info, infoBox };
})();
