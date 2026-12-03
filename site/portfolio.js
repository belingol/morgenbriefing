// Portfolio: Positionen nur im Browser (localStorage), Werte in Franken, Diversifikation und Vorschläge
(function () {
'use strict';
const M = window.MB;
const { esc, num, fmtP, fmtPct, dir, label, badge, spark, colorFor, PALETTE, SECTOR_COLOR } = M;
const KEY = 'mb-portfolio';
const wide = window.matchMedia('(min-width: 1000px)');

// ---------- Konstanten
const PLATFORMS = ['Swissquote', 'PostFinance', 'Yuh', 'neon', 'Saxo', 'Interactive Brokers', 'Revolut', 'UBS', 'Raiffeisen', 'ZKB', 'Binance', 'Coinbase'];
const CASH_CUR = ['CHF', 'USD', 'EUR'];
const REGIONS = { us: 'USA', ch: 'Schweiz', asia: 'Asien' };
const REGION_COLOR = { 'USA': '#2563EB', 'Schweiz': '#DC2626', 'Asien': '#16A34A', 'Krypto': '#EA580C', 'Forex': '#0284C7', 'Rohstoffe': '#A16207', 'Bargeld': '#64748B', 'Andere': '#94A3B8' };
const CUR_COLOR = { CHF: '#DC2626', USD: '#2563EB', EUR: '#7C3AED', GBP: '#0D9488', JPY: '#DB2777', HKD: '#EA580C', CNY: '#B45309', KRW: '#0284C7', TWD: '#16A34A', INR: '#C026D3', SGD: '#4D7C0F' };
const SEC_EXTRA = { 'Immobilien': '#0F766E', 'Versorger': '#4D7C0F', 'Bargeld': '#94A3B8' };
// Ungefähre Kurse in US-Dollar pro Einheit, nur falls die Kursdaten kein Paar liefern
const APPROX_USD = { USD: 1, CHF: 1.25, EUR: 1.165, GBP: 1.33, JPY: 0.0064, HKD: 0.1285, CNY: 0.141, KRW: 0.00068, TWD: 0.032, INR: 0.0113, SGD: 0.77,
  CAD: 0.72, AUD: 0.65, SEK: 0.105, NOK: 0.098, DKK: 0.156, ILS: 0.30, ZAR: 0.057, BRL: 0.18, MXN: 0.054 };
// Yahoo nennt einige Börsen in Untereinheiten (Pence, Agorot, Cent)
const SUBUNIT = { GBp: ['GBP', 100], GBX: ['GBP', 100], ILA: ['ILS', 100], ZAc: ['ZAR', 100], ZAC: ['ZAR', 100] };
const EXAMPLE = [
  { id: 'NVDA', qty: 12, plat: 'Swissquote', cost: 118, date: '2024-11-04' },
  { id: 'AAPL', qty: 8, plat: 'Swissquote', cost: 192 },
  { id: 'MSFT', qty: 5, plat: 'Interactive Brokers', cost: 405, date: '2025-02-10' },
  { id: 'NESN', qty: 30, plat: 'PostFinance', cost: 86.5 },
  { id: 'NOVN', qty: 14, plat: 'PostFinance', cost: 92 },
  { id: 'UBSG', qty: 60, plat: 'Yuh', cost: 24.8 },
  { id: 'AMD', qty: 10, plat: 'Interactive Brokers', cost: 140 },
  { id: 'BTC', qty: 0.04, plat: 'Revolut', cost: 61000, date: '2024-08-15' },
  { id: 'ETH', qty: 0.6, plat: 'Coinbase', cost: 2600 },
  { cash: 'CHF', qty: 2500, plat: 'Yuh' },
  { cash: 'USD', qty: 800, plat: 'Interactive Brokers' },
];

// ---------- Zustand
let BASIS = null, KURSE = null, KORR = null, NEWS = null, DB = null;
let store = { v: 1, positions: [], platforms: [] };
const ui = { dim: 'region', sort: 'value' };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s && Array.isArray(s.positions)) store = { v: 1, positions: s.positions.filter(validPos), platforms: Array.isArray(s.platforms) ? s.platforms.filter(x => typeof x === 'string').slice(0, 30) : [] };
  if (s && s.ui) Object.assign(ui, { dim: ['plat', 'region', 'sector', 'cur'].includes(s.ui.dim) ? s.ui.dim : 'region', sort: ['value', 'chg', 'pl', 'name', 'plat'].includes(s.ui.sort) ? s.ui.sort : 'value' });
} catch (e) { /* kein Speicher verfügbar */ }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ v: 1, positions: store.positions, platforms: store.platforms, ui })); return true; } catch (e) { toast('Speichern ist in diesem Browser gerade nicht möglich (privates Fenster?).'); return false; }
}
function validPos(p) {
  if (!p || typeof p !== 'object') return false;
  if (!(typeof p.qty === 'number' && isFinite(p.qty) && p.qty > 0)) return false;
  if (p.cash) return typeof p.cash === 'string' && /^[A-Z]{3}$/.test(p.cash);
  return typeof p.id === 'string' && p.id.length > 0 && p.id.length < 40;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function cleanPos(p) {
  const o = { uid: typeof p.uid === 'string' ? p.uid.slice(0, 20) : uid(), qty: +p.qty, plat: String(p.plat || 'Andere').slice(0, 40) };
  if (p.cash) o.cash = p.cash; else o.id = String(p.id);
  if (!p.cash && typeof p.cost === 'number' && isFinite(p.cost) && p.cost > 0) o.cost = p.cost;
  if (!p.cash && typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date)) o.date = p.date;
  if (p.ex) o.ex = true;
  return o;
}
store.positions = store.positions.map(cleanPos);

// ---------- Daten
let ITEMS = [], BYID = {};
function merge() {
  const q = (KURSE && KURSE.items) || {};
  ITEMS = ((BASIS && BASIS.items) || []).map(b => Object.assign({}, b, { q: q[b.id] || {} }));
  BYID = {}; for (const it of ITEMS) BYID[it.id] = it;
  // Titel aus der wachsenden Datenbank (datenbank.json), damit auch Aktien ausserhalb der Watchlist eingetragen werden können
  for (const r of ((DB && DB.items) || [])) {
    if (!r || !r.i || BYID[r.i]) continue;
    const it = { id: r.i, yq: r.i, name: r.n || r.i, cls: 'stock', region: r.m, sector: r.s || 'Sonstige', sub: r.u || 'Sonstige', cur: r.k, db: true, volRank: r.vr,
      q: { p: r.p, prev: r.pv, c: r.c, t: r.t, spark: r.sp } };
    ITEMS.push(it); BYID[it.id] = it;
  }
}
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Währung eines Titels: Aktien aus den Basisdaten, Devisenpaar = Kurswährung, sonst US-Dollar
function curOf(it) {
  if (!it) return 'USD';
  if (it.cls === 'fx') return /^[A-Z]{6}$/.test(it.id) ? it.id.slice(3) : 'USD';
  return it.cur || 'USD';
}
function normCur(c) { const s = SUBUNIT[c]; return s ? { cur: s[0], div: s[1] } : { cur: String(c || 'USD').toUpperCase(), div: 1 }; }
// Devisenpaare aus den Kursdaten, z. B. USDCHF, EURUSD, GBPUSD, USDJPY
function pairRate(a, b) {
  if (a === b) return 1;
  const d = BYID[a + b]; if (d && d.cls === 'fx' && d.q.p > 0) return d.q.p;
  const r = BYID[b + a]; if (r && r.cls === 'fx' && r.q.p > 0) return 1 / r.q.p;
  return null;
}
const fxCache = {};
function toCHF(c) {
  if (fxCache[c]) return fxCache[c];
  const n = normCur(c);
  let rate = null, est = false;
  if (n.cur === 'CHF') rate = 1;
  if (rate == null) rate = pairRate(n.cur, 'CHF');
  if (rate == null) for (const via of ['USD', 'EUR', 'GBP']) {
    const r1 = pairRate(n.cur, via), r2 = pairRate(via, 'CHF');
    if (r1 && r2) { rate = r1 * r2; break; }
  }
  if (rate == null) {
    est = true;
    const usdChf = pairRate('USD', 'CHF') || 1 / APPROX_USD.CHF;
    const u = APPROX_USD[n.cur];
    rate = u != null ? u * usdChf : null;
  }
  const out = { rate: rate == null ? null : rate / n.div, est, cur: n.cur, missing: rate == null };
  fxCache[c] = out;
  return out;
}
function regionOf(it) {
  if (!it) return 'Andere';
  if (it.cls === 'crypto') return 'Krypto';
  if (it.cls === 'fx') return 'Forex';
  if (it.cls === 'cmd') return 'Rohstoffe';
  return REGIONS[it.region] || 'Andere';
}

// Positionen mit Werten in Franken
function rows() {
  for (const k in fxCache) delete fxCache[k];
  const out = [];
  for (const p of store.positions) {
    if (p.cash) {
      const fx = toCHF(p.cash);
      const v = fx.rate != null ? p.qty * fx.rate : null;
      out.push({ p, cash: true, key: 'cash:' + p.cash, name: 'Bargeld ' + p.cash, lbl: p.cash, cur: p.cash, fx, value: v, prevValue: v, chg: 0, pl: null, region: 'Bargeld', sector: 'Bargeld' });
      continue;
    }
    const it = BYID[p.id];
    const c = curOf(it); const fx = toCHF(c);
    const price = it && it.q.p != null ? it.q.p : null;
    const prev = it && it.q.prev != null ? it.q.prev : null;
    const value = price != null && fx.rate != null ? price * p.qty * fx.rate : null;
    const prevValue = prev != null && fx.rate != null ? prev * p.qty * fx.rate : value;
    const pl = p.cost && value != null ? value - p.cost * p.qty * fx.rate : null;
    out.push({ p, it, key: p.id, name: it ? it.name : p.id, lbl: it ? label(it) : p.id, cur: c, fx, price, value, prevValue,
      chg: value != null && prevValue != null ? value - prevValue : null, pl, plPct: pl != null ? pl / (p.cost * p.qty * fx.rate) * 100 : null,
      region: regionOf(it), sector: it ? (it.sector || 'Sonstige') : 'Sonstige' });
  }
  const total = out.reduce((s, r) => s + (r.value || 0), 0);
  for (const r of out) r.w = total > 0 && r.value != null ? r.value / total : 0;
  return { rows: out, total };
}

// ---------- Formatierung
const chf = (v, d) => v == null || !isFinite(v) ? '–' : num(v, d != null ? d : Math.abs(v) >= 10000 ? 0 : 2);
const sChf = v => v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + chf(Math.abs(v));
const pct0 = (w, d = 1) => num(w * 100, d) + ' %';
function parseNum(s) {
  const t = String(s == null ? '' : s).trim().replace(/[\s'’]/g, '').replace(',', '.');
  if (!t) return null;
  const v = Number(t);
  return isFinite(v) ? v : NaN;
}
const qtyFmt = q => { const d = Math.abs(q) < 1 ? 6 : Math.abs(q) < 100 ? 4 : 2; return new Intl.NumberFormat('de-CH', { maximumFractionDigits: d }).format(q); };
const fmtDate = iso => { try { const [y, m, d] = iso.split('-').map(Number); return `${d}.${m}.${String(y).slice(2)}`; } catch (e) { return iso; } };
function colorOf(dim, k, i) {
  if (dim === 'region') return REGION_COLOR[k] || PALETTE[i % PALETTE.length];
  if (dim === 'sector') return SECTOR_COLOR[k] || SEC_EXTRA[k] || PALETTE[i % PALETTE.length];
  if (dim === 'cur') return CUR_COLOR[k] || PALETTE[(i + 5) % PALETTE.length];
  return PALETTE[i % PALETTE.length];
}
const DIMS = [['region', 'Region'], ['sector', 'Branche'], ['plat', 'Plattform'], ['cur', 'Währung']];
function groupBy(rs, dim) {
  const g = {};
  for (const r of rs) {
    if (!r.value) continue;
    const k = dim === 'plat' ? r.p.plat : dim === 'cur' ? r.fx.cur : r[dim];
    g[k] = (g[k] || 0) + r.value;
  }
  const total = Object.values(g).reduce((a, b) => a + b, 0) || 1;
  return Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, v], i) => ({ k, v, w: v / total, c: colorOf(dim, k, i) }));
}

// ---------- Risiko: Schwankung und Korrelation aus korrelation.json (Wochenrenditen)
function period() {
  const P = (KORR && KORR.periods) || {};
  for (const k of ['3j', '1j', '10j', 'max']) if (P[k]) return { key: k, ...P[k], idx: Object.fromEntries(P[k].ids.map((id, i) => [id, i])) };
  return null;
}
let PER = null;
function riskId(r) { if (r.cash) return r.fx.cur === 'CHF' ? null : r.fx.cur + 'CHF'; return r.key; }
function sdOf(id, it, cash) {
  if (cash && id == null) return 0;
  if (PER && id != null && PER.idx[id] != null && PER.wsd[PER.idx[id]] != null) return PER.wsd[PER.idx[id]] * Math.sqrt(52);
  if (cash) return 0.07;
  if (it && it.vol30 != null) return it.vol30 / 100;
  return it && it.cls === 'crypto' ? 0.6 : 0.3;
}
function rho(a, b, ia, ib) {
  if (a === b && a != null) return 1;
  if (a == null || b == null) return 0;
  if (PER && PER.idx[a] != null && PER.idx[b] != null) { const v = PER.m[PER.idx[a]][PER.idx[b]]; if (v != null) return v / 100; }
  const sa = ia && ia.cls === 'stock', sb = ib && ib.cls === 'stock';
  return sa && sb ? 0.35 : 0.1;
}
// Positionen gleichen Titels zusammenfassen (z. B. Nvidia auf zwei Plattformen)
function holdings(rs) {
  const h = {};
  for (const r of rs) {
    if (!r.value) continue;
    const k = r.key;
    if (!h[k]) h[k] = { key: k, rid: riskId(r), it: r.it, cash: !!r.cash, name: r.name, lbl: r.lbl, w: 0, value: 0, sector: r.sector, region: r.region, cur: r.fx.cur };
    h[k].w += r.w; h[k].value += r.value;
  }
  const list = Object.values(h).sort((a, b) => b.w - a.w);
  for (const x of list) x.sd = sdOf(x.rid, x.it, x.cash);
  return list;
}
function portVol(H) {
  let v = 0;
  for (const a of H) for (const b of H) v += a.w * b.w * a.sd * b.sd * rho(a.rid, b.rid, a.it, b.it);
  return Math.sqrt(Math.max(0, v));
}
function covWith(H, id, it, sdc) { let c = 0; for (const a of H) c += a.w * a.sd * sdc * rho(a.rid, id, a.it, it); return c; }
const herf = ws => ws.reduce((s, w) => s + w * w, 0);

function analyse(R) {
  const H = holdings(R.rows);
  if (!H.length) return null;
  const hhi = herf(H.map(h => h.w));
  const effN = hhi > 0 ? 1 / hhi : 0;
  const sec = groupBy(R.rows.filter(r => !r.cash), 'sector');
  const reg = groupBy(R.rows, 'region');
  const curs = groupBy(R.rows, 'cur');
  const effS = sec.length ? 1 / herf(sec.map(s => s.w)) : 0;
  const effR = reg.length ? 1 / herf(reg.map(s => s.w)) : 0;
  const vol = portVol(H);
  const avg = H.reduce((s, h) => s + h.w * h.sd, 0);
  const effect = avg > 0 ? 1 - vol / avg : 0;
  const s1 = 1 - Math.exp(-(effN - 1) / 6);
  const s2 = Math.min(1, Math.max(0, (effS - 1) / 4));
  const s3 = Math.min(1, Math.max(0, (effR - 1) / 2.5));
  const s4 = Math.min(1, Math.max(0, effect / 0.4));
  const score = Math.round(100 * (0.35 * s1 + 0.2 * s2 + 0.15 * s3 + 0.3 * s4));
  const inKorr = PER ? H.filter(h => h.rid == null || PER.idx[h.rid] != null).length : 0;
  return { H, hhi, effN, sec, reg, curs, effS, effR, vol, avg, effect, s1, s2, s3, s4, score, inKorr };
}
function warnings(A, R) {
  const out = [];
  const top = A.H[0];
  const secTop = A.sec[0];
  const stockW = R.rows.filter(r => !r.cash).reduce((s, r) => s + r.w, 0);
  if (secTop && secTop.w * stockW > 0.4) out.push(['bad', `Über 40 % in einem Sektor: ${secTop.k} macht ${pct0(secTop.w * stockW, 0)} deines Portfolios aus.`]);
  if (top && !top.cash && top.w >= 0.25) out.push(['bad', `Ein Titel macht ${pct0(top.w, 0)} aus: ${top.name}. Fällt er, zieht er alles mit.`]);
  else if (top && !top.cash && top.w >= 0.15) out.push(['warn', `${top.name} ist mit ${pct0(top.w, 0)} deine grösste Position.`]);
  const chfW = (A.curs.find(c => c.k === 'CHF') || { w: 0 }).w;
  if (chfW < 0.2) out.push(['warn', `Kaum Franken-Anteil: nur ${pct0(chfW, 0)} in CHF. Wechselkurse bewegen deinen Wert in Franken mit.`]);
  const cr = A.reg.find(r => r.k === 'Krypto');
  if (cr && cr.w > 0.2) out.push(['bad', `Krypto macht ${pct0(cr.w, 0)} aus. Das schwankt sehr stark.`]);
  const topReg = A.reg[0];
  if (topReg && topReg.k !== 'Bargeld' && topReg.w > 0.7 && A.H.length > 1) out.push(['warn', `Fast alles in einer Region: ${topReg.k} mit ${pct0(topReg.w, 0)}.`]);
  // fast gleiche Bewegung
  const pairs = [];
  const H = A.H.filter(h => !h.cash && h.w >= 0.02);
  for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) {
    const r = rho(H[i].rid, H[j].rid, H[i].it, H[j].it);
    if (PER && PER.idx[H[i].rid] != null && PER.idx[H[j].rid] != null && r >= 0.8) pairs.push([r, H[i], H[j]]);
  }
  pairs.sort((a, b) => b[0] - a[0]).slice(0, 3).forEach(([r, a, b]) => out.push(['warn', `${a.name} und ${b.name} bewegen sich fast gleich (Korrelation ${num(r, 2)}). Zusammen streuen sie kaum.`]));
  const cashW = A.H.filter(h => h.cash).reduce((s, h) => s + h.w, 0);
  if (cashW > 0.5) out.push(['info', `${pct0(cashW, 0)} liegen als Bargeld. Das schwankt kaum, bringt aber auch kaum Ertrag.`]);
  if (A.effN < 3 && A.H.length >= 1) out.push(['warn', `Effektiv nur ${num(A.effN, 1)} Titel: wenige Positionen bestimmen fast alles.`]);
  if (!out.length) out.push(['ok', 'Keine grossen Klumpen gefunden. Weiter so.']);
  return out;
}

// ---------- Vorschläge
function candidates(owned) { return ITEMS.filter(it => !it.db && !owned.has(it.id) && it.cls !== 'fx' && it.q && it.q.p != null); }
function suggestRelated(A) {
  if (!A) return [];
  const owned = new Set(A.H.map(h => h.key));
  const best = {};
  const hs = A.H.filter(h => !h.cash && h.it).slice(0, 10);
  for (const c of candidates(owned)) {
    const ci = PER ? PER.idx[c.id] : null;
    for (const h of hs) {
      const it = h.it;
      const hi = PER ? PER.idx[h.key] : null;
      const r = ci != null && hi != null && PER.m[hi][ci] != null ? PER.m[hi][ci] / 100 : null;
      const sameSub = it.sub && c.sub === it.sub && it.sub !== 'Sonstige';
      const sameCl = ci != null && hi != null && PER.cluster && PER.cluster[hi] >= 0 && PER.cluster[hi] === PER.cluster[ci];
      if (!(sameSub || (r != null && r >= 0.55))) continue;
      const s = (0.3 + Math.sqrt(h.w)) * ((r != null ? Math.max(0, r) : 0.3) + (sameSub ? 0.35 : 0) + (sameCl ? 0.2 : 0));
      if (!best[c.id] || best[c.id].s < s) {
        const why = [];
        if (sameSub) why.push(`gleiche Branche (${it.sub})`);
        else if (sameCl) why.push(`gleiche Gruppe (${PER.clusterNames[PER.cluster[hi]]})`);
        if (r != null) why.push(`Korrelation ${num(r, 2)}`);
        best[c.id] = { it: c, s, head: `Wer ${it.name} hat, schaut oft auch auf ${c.name}.`, why: why.join(' · ') };
      }
    }
  }
  const list = Object.values(best).sort((a, b) => b.s - a.s);
  // höchstens zwei Vorschläge pro Ausgangstitel, damit es abwechslungsreich bleibt
  const per = {}, out = [];
  for (const x of list) { const k = x.head.split(' hat')[0]; per[k] = (per[k] || 0) + 1; if (per[k] <= 2) out.push(x); if (out.length >= 4) break; }
  return out;
}
function suggestBalance(A) {
  if (!A) return [];
  const owned = new Set(A.H.map(h => h.key));
  const secW = Object.fromEntries(A.sec.map(s => [s.k, s.w]));
  const regW = Object.fromEntries(A.reg.map(s => [s.k, s.w]));
  const v0 = A.vol;
  const list = [];
  for (const c of candidates(owned)) {
    const sdc = sdOf(c.id, c, false);
    const cov = covWith(A.H, c.id, c, sdc);
    const a = 0.05;
    const v1 = Math.sqrt(Math.max(0, (1 - a) * (1 - a) * v0 * v0 + 2 * (1 - a) * a * cov + a * a * sdc * sdc));
    const corrP = v0 > 0 && sdc > 0 ? cov / (v0 * sdc) : 0;
    const reg = regionOf(c), sec = c.sector || 'Sonstige';
    const gap = (secW[sec] ? 0 : 0.6) + (regW[reg] ? Math.max(0, 0.15 - regW[reg]) * 4 : 0.6);
    list.push({ it: c, d: v1 - v0, corrP, sec, reg, rank: (v1 - v0) * 100 - gap * 0.25, secMiss: !secW[sec], regLow: (regW[reg] || 0) < 0.1 });
  }
  list.sort((a, b) => a.rank - b.rank);
  const perSec = {}, out = [];
  for (const x of list) {
    const k = x.it.cls === 'stock' ? x.sec : x.it.cls;
    perSec[k] = (perSec[k] || 0) + 1;
    if (perSec[k] > 1) continue;
    if (x.d >= 0) continue;
    const why = [];
    why.push(x.corrP < 0.15 ? `bewegt sich kaum mit deinem Portfolio (Korrelation ${num(x.corrP, 2)})` : `Korrelation mit deinem Portfolio ${num(x.corrP, 2)}`);
    if (x.it.cls === 'stock' && x.secMiss) why.push(`${x.sec} fehlt bisher`);
    if (x.regLow && x.reg !== 'Andere') why.push(`wenig ${x.reg}`);
    out.push(Object.assign(x, { why: why.join(' · ') }));
    if (out.length >= 4) break;
  }
  return out;
}

// ---------- Darstellung
const left = document.getElementById('left'), right = document.getElementById('right');
function donut(parts, size = 168, inner) {
  const r = 15.9155, C = 100; let acc = 0;
  const arcs = parts.filter(p => p.w > 0).map(p => {
    const len = Math.max(0, p.w * C - (parts.length > 1 ? 0.6 : 0));
    const s = `<circle r="${r}" cx="21" cy="21" fill="none" stroke="${p.c}" stroke-width="6.2" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(25 - acc).toFixed(2)}"><title>${esc(p.k)} ${pct0(p.w)}</title></circle>`;
    acc += p.w * C; return s;
  }).join('');
  return `<svg class="donut" viewBox="0 0 42 42" width="${size}" height="${size}" role="img" aria-label="Aufteilung"><circle r="${r}" cx="21" cy="21" fill="none" stroke="var(--surface-2)" stroke-width="6.2"/>${arcs}${inner || ''}</svg>`;
}
function stack(parts) {
  return `<span class="stk">${parts.map(p => `<i style="width:${(p.w * 100).toFixed(2)}%;background:${p.c}" title="${esc(p.k)} ${pct0(p.w)}"></i>`).join('')}</span>`;
}
function emptyHtml() {
  return `<div class="pf-empty">
    <div class="pe-art" aria-hidden="true">${donut([{ k: 'a', w: .42, c: '#2563EB' }, { k: 'b', w: .23, c: '#DC2626' }, { k: 'c', w: .2, c: '#16A34A' }, { k: 'd', w: .15, c: '#EA580C' }], 132)}</div>
    <h2>Dein Portfolio auf einen Blick</h2>
    <p>Trag ein, welche Aktien, Kryptos und wie viel Bargeld du auf welcher Plattform hast. Die Seite rechnet alles in Franken um, zeigt dir wie gut du gestreut bist und was dazu passen würde.</p>
    <ol class="pe-steps"><li><b>Positionen eintragen</b> einzeln, oder mehrere auf einmal per Screenshot aus deiner Broker-App oder eingefügtem Text.</li><li><b>Optional Einstandspreis</b> dann siehst du Gewinn und Verlust.</li><li><b>Diversifikation lesen</b> Punkte, Warnungen und Vorschläge rechts.</li></ol>
    <div class="pe-btns"><button class="pbtn primary big" data-act="bulk" type="button">Screenshot oder Liste einlesen</button><button class="pbtn big" data-act="add" type="button">Einzeln hinzufügen</button><button class="pbtn big" data-act="example" type="button">Beispiel-Portfolio laden</button></div>
    <p class="pe-lock"><svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Deine Positionen bleiben nur auf diesem Gerät gespeichert. Mit Export und Import nimmst du sie auf ein anderes Gerät mit.</p>
  </div>`;
}
function kpiHtml(R) {
  const val = R.rows.filter(r => r.value != null);
  const chg = val.reduce((s, r) => s + (r.chg || 0), 0);
  const prevT = val.reduce((s, r) => s + (r.prevValue || 0), 0);
  const chgPct = prevT > 0 ? chg / prevT * 100 : null;
  const withCost = R.rows.filter(r => r.pl != null);
  const pl = withCost.reduce((s, r) => s + r.pl, 0);
  const costT = withCost.reduce((s, r) => s + (r.value - r.pl), 0);
  const plPct = costT > 0 ? pl / costT * 100 : null;
  const nSec = R.rows.filter(r => !r.cash).length, nCash = R.rows.length - nSec;
  const plats = new Set(R.rows.map(r => r.p.plat)).size;
  return `<div class="pf-kpis">
    <div class="pk total"><span>Gesamtwert</span><b>${chf(R.total, 0)}<small>CHF</small></b><small>${fxNote(R)}</small></div>
    <div class="pk ${dir(chg)}"><span>Heute</span><b>${sChf(chg)}<small>CHF</small></b><small class="${dir(chgPct)}">${fmtPct(chgPct)}</small></div>
    <div class="pk ${withCost.length ? dir(pl) : ''}"><span>Gewinn / Verlust</span><b>${withCost.length ? sChf(pl) + '<small>CHF</small>' : '–'}</b><small>${withCost.length ? `${fmtPct(plPct, 1)} seit Kauf` : 'Einstandspreis eintragen'}</small></div>
    <div class="pk"><span>Positionen</span><b>${nSec}${nCash ? `<small>+ ${nCash} Bargeld</small>` : ''}</b><small>auf ${plats} Plattform${plats === 1 ? '' : 'en'}</small></div>
  </div>`;
}
function fxNote(R) {
  const est = [...new Set(R.rows.filter(r => r.fx.est && r.fx.cur !== 'CHF').map(r => r.fx.cur))];
  const miss = R.rows.filter(r => !r.cash && r.price == null).length;
  let s = est.length ? `Wechselkurs geschätzt: ${est.join(', ')}` : 'in Franken umgerechnet';
  if (miss) s += ` · ${miss} ohne Kurs`;
  return esc(s);
}
function breakdownHtml(R) {
  const parts = groupBy(R.rows, ui.dim);
  const big = parts[0];
  const inner = big ? `<text x="21" y="20.2" text-anchor="middle" class="dn-v">${pct0(big.w, 0)}</text><text x="21" y="25.6" text-anchor="middle" class="dn-k">${esc(big.k.length > 13 ? big.k.slice(0, 12) + '…' : big.k)}</text>` : '';
  return `<div class="pcard">
    <div class="pc-h"><h2>Aufteilung</h2><div class="seg-ctl" id="dims" role="group" aria-label="Aufteilung nach">${DIMS.map(([k, l]) => `<button type="button" data-d="${k}" aria-pressed="${k === ui.dim}">${l}</button>`).join('')}</div></div>
    <div class="bd">
      <div class="bd-d">${donut(parts, 176, inner)}</div>
      <ul class="bd-l">${parts.map(p => `<li><i style="background:${p.c}"></i><span class="k">${esc(p.k)}</span><span class="bar"><i style="width:${(p.w / (big.w || 1) * 100).toFixed(1)}%;background:${p.c}"></i></span><b>${pct0(p.w)}</b><span class="v">${chf(p.v, 0)}</span></li>`).join('')}</ul>
    </div>
    <div class="bd-all">${DIMS.filter(([k]) => k !== ui.dim).map(([k, l]) => `<button type="button" class="bd-row" data-d="${k}"><span>${l}</span>${stack(groupBy(R.rows, k))}</button>`).join('')}</div>
  </div>`;
}
const SORTS = [['value', 'Wert'], ['chg', 'Heute'], ['pl', 'Gewinn / Verlust'], ['name', 'Name'], ['plat', 'Plattform']];
function sortRows(rs) {
  const s = rs.slice();
  const by = { value: (a, b) => (b.value || 0) - (a.value || 0), chg: (a, b) => (pctChg(b) ?? -1e9) - (pctChg(a) ?? -1e9), pl: (a, b) => (b.plPct ?? -1e9) - (a.plPct ?? -1e9),
    name: (a, b) => a.name.localeCompare(b.name, 'de'), plat: (a, b) => a.p.plat.localeCompare(b.p.plat, 'de') || (b.value || 0) - (a.value || 0) }[ui.sort];
  return s.sort(by);
}
const pctChg = r => r.cash ? null : r.it && r.it.q.c != null ? r.it.q.c : null;
function posRow(r) {
  const it = r.it;
  const av = r.cash ? `<span class="av cash" aria-hidden="true">${esc(r.p.cash === 'CHF' ? 'Fr' : r.p.cash === 'EUR' ? '€' : r.p.cash === 'USD' ? '$' : r.p.cash.slice(0, 2))}</span>` : it ? badge(it) : '<span class="av" style="--b:#94A3B8" aria-hidden="true">?</span>';
  const sub = r.cash ? `${qtyFmt(r.p.qty)} ${esc(r.p.cash)}` : `${qtyFmt(r.p.qty)} × ${r.price != null ? fmtP(r.price, it) : '–'} ${esc(normCur(r.cur).cur === r.cur ? r.cur : r.cur)}`;
  const main = r.cash ? `<span class="pn"><b>Bargeld ${esc(r.p.cash)}</b><small>${sub}</small></span>`
    : `<a class="pn" href="kurse.html#${encodeURIComponent(r.p.id)}" title="${esc(r.name)} in den Kursen öffnen"><b>${esc(r.lbl)}</b><small>${esc(r.name)}${it ? '' : ' · nicht mehr in den Kursdaten'}${r.p.date ? ' · seit ' + fmtDate(r.p.date) : ''}</small></a>`;
  const c = pctChg(r);
  return `<div class="pr${r.p.ex ? ' ex' : ''}" data-uid="${esc(r.p.uid)}">
    ${av}
    ${main}
    <span class="pplat"><span class="chip-pl">${esc(r.p.plat)}</span></span>
    ${r.cash ? '<span class="psp"></span>' : spark(it && it.q.spark, it && it.q.prev)}
    <span class="pv"><b>${chf(r.value)}</b><small>${r.cash ? '' : sub}</small></span>
    <span class="pw"><b>${pct0(r.w)}</b><span class="wbar"><i style="width:${Math.min(100, r.w * 100 * 2).toFixed(1)}%"></i></span></span>
    <span class="pc ${dir(c)}">${r.cash ? '<span class="muted">–</span>' : fmtPct(c)}</span>
    <span class="ppl ${dir(r.pl)}">${r.pl != null ? `<b>${sChf(r.pl)}</b><small>${fmtPct(r.plPct, 1)}</small>` : '<span class="muted">–</span>'}</span>
    <button class="pedit" type="button" data-edit="${esc(r.p.uid)}" aria-label="${esc(r.name)} bearbeiten"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg></button>
  </div>`;
}
function listHtml(R) {
  return `<div class="pcard plist">
    <div class="pc-h"><h2>Positionen <span class="cnt">${R.rows.length}</span></h2>
      <label class="sortl">Sortieren <select class="select" id="sort">${SORTS.map(([k, l]) => `<option value="${k}"${k === ui.sort ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="pr-cols" aria-hidden="true"><span></span><span>Titel</span><span>Plattform</span><span>Verlauf</span><span>Wert CHF</span><span>Anteil</span><span>Heute</span><span>Gewinn / Verlust</span><span></span></div>
    <div class="pr-body">${sortRows(R.rows).map(posRow).join('')}</div>
    <div class="add-rows"><button class="pbtn add-row" data-act="add" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Weitere Position</button><button class="pbtn add-row" data-act="bulk" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m21 15-5-5-8 9"/></svg>Mehrere auf einmal</button></div>
  </div>`;
}
function exampleBanner() {
  const n = store.positions.filter(p => p.ex).length;
  if (!n) return '';
  return `<div class="pf-exb"><span><b>Beispiel-Portfolio</b> Das sind ${n} erfundene Positionen zum Ausprobieren, nicht deine eigenen.</span><button class="pbtn" data-act="clear-example" type="button">Beispiel entfernen</button></div>`;
}
function gaugeHtml(score) {
  const C = 2 * Math.PI * 42, L = C * 0.75;
  const col = score >= 75 ? 'var(--up)' : score >= 55 ? '#65A30D' : score >= 35 ? '#D97706' : 'var(--down)';
  return `<svg class="gauge" viewBox="0 0 100 100" role="img" aria-label="Diversifikation ${score} von 100">
    <circle cx="50" cy="50" r="42" fill="none" stroke="var(--surface-2)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${L.toFixed(1)} ${C.toFixed(1)}" transform="rotate(135 50 50)"/>
    <circle class="g-arc" cx="50" cy="50" r="42" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(L * score / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(135 50 50)"/>
    <text x="50" y="52" text-anchor="middle" class="g-v">${score}</text><text x="50" y="66" text-anchor="middle" class="g-k">von 100</text></svg>`;
}
function divHtml(A, R) {
  if (!A) return '';
  const lbl = A.score >= 75 ? 'Breit gestreut' : A.score >= 55 ? 'Ordentlich gestreut' : A.score >= 35 ? 'Etwas einseitig' : 'Stark konzentriert';
  const nH = A.H.length;
  const parts = [
    ['Konzentration', A.s1, `Effektive Anzahl Titel <b>${num(A.effN, 1)}</b> von ${nH}`, 'Herfindahl-Index über die Gewichte: 1 geteilt durch die Summe der quadrierten Anteile. 10 gleich grosse Positionen ergeben 10, eine riesige und neun kleine viel weniger.'],
    ['Branchen', A.s2, `<b>${num(A.effS, 1)}</b> effektive Branchen · grösste ${esc(A.sec[0] ? A.sec[0].k : '–')}`, 'Gleiche Rechnung über die Branchen deiner Wertpapiere. Ab etwa 5 effektiven Branchen gibt es volle Punkte.'],
    ['Regionen', A.s3, `<b>${num(A.effR, 1)}</b> effektive Regionen · grösste ${esc(A.reg[0] ? A.reg[0].k : '–')}`, 'USA, Schweiz, Asien, Krypto, Rohstoffe und Bargeld zählen als Regionen.'],
    ['Diversifikationseffekt', A.s4, `Schwankung <b>${num(A.vol * 100, 1)}&nbsp;%</b> statt ${num(A.avg * 100, 1)}&nbsp;% pro Jahr · <b>${A.effect >= 0 ? '−' : '+'}${num(Math.abs(A.effect) * 100, 0)} %</b>`, 'Geschätzte Jahresschwankung deines Portfolios aus Wochenrenditen und Korrelationen, verglichen mit dem gewichteten Durchschnitt der Einzeltitel. Je weniger sich deine Titel gemeinsam bewegen, desto grösser der Effekt.'],
  ];
  const W = warnings(A, R);
  const ico = { bad: '!', warn: '!', info: 'i', ok: '✓' };
  return `<div class="pcard div">
    <div class="pc-h"><h2>Diversifikation</h2><span class="note">${PER ? `Korrelation ${PER.key === 'max' ? 'seit ' + esc(PER.from || '') : esc(PER.key.replace('j', ' Jahre').replace('1 Jahre', '1 Jahr'))}` : 'ohne Korrelationsdaten'}</span></div>
    <div class="dv-top">${gaugeHtml(A.score)}<div class="dv-t"><b class="dv-l">${lbl}</b><p>Aus Konzentration, Branchen, Regionen und wie stark sich deine Titel gemeinsam bewegen.</p></div></div>
    <ul class="dv-parts">${parts.map(([k, s, t, h]) => `<li><div class="dv-ph"><span>${k}</span><span class="dv-pts">${Math.round(s * 100)}</span></div><span class="dv-bar"><i style="width:${(s * 100).toFixed(0)}%"></i></span><div class="dv-pt">${t}</div><details><summary>So gerechnet</summary><p>${h}</p></details></li>`).join('')}</ul>
    <ul class="dv-warn">${W.map(([k, t]) => `<li class="${k}"><i aria-hidden="true">${ico[k]}</i><span>${esc(t)}</span></li>`).join('')}</ul>
    ${A.inKorr < nH && PER ? `<p class="note">${nH - A.inKorr} von ${nH} Positionen ohne Korrelationsdaten, dort ist die Schätzung grober.</p>` : ''}
  </div>`;
}
function sugCard(x, kind) {
  const it = x.it;
  const extra = kind === 'bal' ? `<span class="sg-d up">${num(x.d * 100, 1).replace('-', '−')} Pp. Schwankung</span>` : '';
  return `<div class="sg" style="--b:${colorFor(it)}">
    <div class="sg-h">${badge(it, 'sm')}<a class="sg-n" href="kurse.html#${encodeURIComponent(it.id)}"><b>${esc(it.name)}</b><small>${esc(label(it))} · ${esc(it.sub || it.sector || '')}</small></a></div>
    ${kind === 'rel' ? `<p class="sg-r">${esc(x.head)}</p><p class="sg-w">${esc(x.why)}</p>` : `<p class="sg-r">Mit 5 % ${esc(it.name)} sinkt die geschätzte Schwankung von ${num(currentA.vol * 100, 1)} % auf ${num((currentA.vol + x.d) * 100, 1)} %.</p><p class="sg-w">${esc(x.why.charAt(0).toUpperCase() + x.why.slice(1))}</p>`}
    <div class="sg-f">${extra}<button class="pbtn sm" type="button" data-prefill="${esc(it.id)}">Hinzufügen</button></div>
  </div>`;
}
let currentA = null;
function sugHtml(A) {
  if (!A) return '';
  const rel = suggestRelated(A), bal = suggestBalance(A);
  return `${bal.length ? `<div class="pcard"><div class="pc-h"><h2>Würde ausgleichen</h2></div><p class="note">Titel, die sich anders bewegen als dein Portfolio. Gerechnet mit 5 % Anteil.</p><div class="sgs">${bal.map(x => sugCard(x, 'bal')).join('')}</div></div>` : ''}
    ${rel.length ? `<div class="pcard"><div class="pc-h"><h2>Passt dazu</h2></div><p class="note">Ähnliche Titel zu dem, was du hast. Achtung: Sie streuen dein Risiko kaum, sondern verstärken deine Schwerpunkte.</p><div class="sgs">${rel.map(x => sugCard(x, 'rel')).join('')}</div></div>` : ''}
    <p class="note pad">Vorschläge sind rein rechnerisch aus Kursverlauf und Branche. Keine Anlageberatung.</p>`;
}
function eventsHtml(R) {
  if (!NEWS) return '';
  const held = R.rows.filter(r => r.it).map(r => r.it);
  const names = new Set(held.map(i => i.name)), ids = new Set(held.map(i => i.id)), news = new Set(held.map(i => i.news || i.name));
  const today = M.keyZ(new Date());
  const ev = (NEWS.events || []).filter(e => e.k === 'earnings' && e.d >= today && ((e.w && names.has(e.w)) || ids.has(e.tk))).sort((a, b) => a.d.localeCompare(b.d)).slice(0, 6);
  const nw = (NEWS.news || []).filter(n => n.w && (news.has(n.w) || names.has(n.w))).sort((a, b) => b.t - a.t).slice(0, 6);
  if (!ev.length && !nw.length) return '';
  const byName = {}; for (const i of held) { byName[i.name] = i; byName[i.news || i.name] = i; }
  const dayLbl = iso => { const d = new Date(iso + 'T12:00:00Z'); return `${M.wd(d)} ${M.fmtDay.format(d)}`; };
  return `<div class="pcard">
    ${ev.length ? `<div class="pc-h"><h2>Termine deiner Titel</h2></div><ul class="pf-ev">${ev.map(e => { const it = byName[e.w] || BYID[e.tk]; return `<li><span class="ev-d">${esc(dayLbl(e.d))}</span>${it ? badge(it, 'xs') : ''}<span class="ev-t"><b>${esc(e.title)}</b> Quartalszahlen<small>${esc(e.sub || '')}</small></span></li>`; }).join('')}</ul>` : ''}
    ${nw.length ? `<div class="pc-h${ev.length ? ' mt' : ''}"><h2>Schlagzeilen zu deinen Titeln</h2></div><ul class="news">${nw.map(n => { const u = M.safeUrl(n.url); return `<li><span class="note">${esc(n.w)} · ${M.fmtHM.format(new Date(n.t * 1000))} · ${esc(n.src)}</span>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<span>${esc(n.title)}</span>`}</li>`; }).join('')}</ul>` : ''}
  </div>`;
}
function render() {
  merge();
  PER = period();
  const R = rows();
  if (!store.positions.length) {
    left.innerHTML = emptyHtml();
    right.innerHTML = BASIS ? '' : '<div class="stale">Die Kursdaten fehlen gerade. Lade die Seite in ein paar Minuten neu.</div>';
    document.getElementById('grid').classList.add('is-empty');
    renderStamp();
    return;
  }
  document.getElementById('grid').classList.remove('is-empty');
  const A = analyse(R); currentA = A;
  left.innerHTML = exampleBanner() + kpiHtml(R) + breakdownHtml(R) + listHtml(R) + eventsHtml(R);
  right.innerHTML = (BASIS ? '' : '<div class="stale">Die Kursdaten fehlen gerade, Werte sind unvollständig.</div>') + divHtml(A, R) + sugHtml(A);
  renderStamp();
}
function renderStamp() {
  const el = document.getElementById('stamp');
  if (KURSE && KURSE.generated) {
    const g = new Date(KURSE.generated); const mins = Math.round((Date.now() - g) / 60000);
    el.textContent = `Kurse Stand ${M.stampOf(g / 1000)}` + (mins > 60 ? ' · Aktualisierung hängt gerade' : ` · vor ${Math.max(0, mins)} Min.`) + ' · nur auf diesem Gerät gespeichert';
  } else if (BASIS === null && KURSE === null) el.textContent = 'Kurse werden geladen …';
  else el.textContent = 'Keine aktuellen Kurse · nur auf diesem Gerät gespeichert';
}

// ---------- Meldungen und Bestätigung
let toastT = null;
function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200);
}
function confirmBar(text, buttons) {
  const c = document.getElementById('confirm');
  c.innerHTML = `<p>${esc(text)}</p><div class="cf-b">${buttons.map((b, i) => `<button type="button" class="pbtn${b.danger ? ' danger' : b.primary ? ' primary' : ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}<button type="button" class="pbtn" data-i="x">Abbrechen</button></div>`;
  c.hidden = false;
  c.querySelector('button').focus();
  c.onclick = e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    c.hidden = true; c.innerHTML = '';
    if (b.dataset.i !== 'x') buttons[+b.dataset.i].run();
  };
  c.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------- Export / Import
function doExport() {
  const data = { app: 'morgenbriefing-portfolio', v: 1, exported: new Date().toISOString(), positions: store.positions, platforms: store.platforms };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `portfolio-${M.keyZ(new Date())}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`${store.positions.length} Positionen exportiert.`);
}
function doImport(file) {
  const rd = new FileReader();
  rd.onload = () => {
    let d = null;
    try { d = JSON.parse(rd.result); } catch (e) { d = null; }
    const list = d && Array.isArray(d.positions) ? d.positions : Array.isArray(d) ? d : null;
    if (!list) { toast('Diese Datei ist kein Portfolio-Export.'); return; }
    const ok = list.filter(validPos).map(p => cleanPos(Object.assign({}, p, { uid: uid() })));
    if (!ok.length) { toast('In der Datei sind keine gültigen Positionen.'); return; }
    const apply = replace => {
      store.positions = replace ? ok : store.positions.concat(ok);
      for (const p of (d.platforms || [])) rememberPlat(p);
      for (const p of ok) rememberPlat(p.plat);
      save(); render(); toast(`${ok.length} Positionen importiert.`);
    };
    if (!store.positions.length) apply(true);
    else confirmBar(`Die Datei enthält ${ok.length} Positionen. Du hast hier schon ${store.positions.length}.`, [
      { label: 'Ersetzen', primary: true, run: () => apply(true) }, { label: 'Dazunehmen', run: () => apply(false) }]);
  };
  rd.readAsText(file);
}
function rememberPlat(p) {
  if (!p || typeof p !== 'string') return;
  store.platforms = [p].concat(store.platforms.filter(x => x !== p)).slice(0, 30);
}

// ---------- Formular (Dialog, auf dem Handy als Blatt)
const dlg = document.getElementById('dlg'), form = document.getElementById('form');
const fs = { mode: 'sec', id: null, uid: null };
function platOptions(sel) {
  const used = store.platforms.filter(p => !PLATFORMS.includes(p));
  const all = store.platforms.filter(p => PLATFORMS.includes(p)).concat(PLATFORMS.filter(p => !store.platforms.includes(p)));
  const known = used.concat(all);
  const isOther = sel && !known.includes(sel);
  return `${used.length ? `<optgroup label="Von dir">${used.map(p => `<option${p === sel ? ' selected' : ''}>${esc(p)}</option>`).join('')}</optgroup>` : ''}
    <optgroup label="Plattformen">${all.map(p => `<option${p === sel ? ' selected' : ''}>${esc(p)}</option>`).join('')}</optgroup>
    <option value="__other"${isOther ? ' selected' : ''}>Andere …</option>`;
}
function openForm(opts = {}) {
  const pos = opts.uid ? store.positions.find(p => p.uid === opts.uid) : null;
  fs.uid = pos ? pos.uid : null;
  fs.mode = pos ? (pos.cash ? 'cash' : 'sec') : (opts.mode || 'sec');
  fs.id = pos && pos.id ? pos.id : opts.id || null;
  const plat = pos ? pos.plat : (store.platforms[0] || 'Swissquote');
  const knownPlat = store.platforms.concat(PLATFORMS).includes(plat);
  const it = fs.id ? BYID[fs.id] : null;
  form.innerHTML = `
    <div class="fm-h"><h2 id="dlgTitle">${pos ? 'Position bearbeiten' : 'Position hinzufügen'}</h2><button type="button" class="close" data-x aria-label="Schliessen">✕</button></div>
    ${pos ? '' : `<div class="seg-ctl fm-mode" role="group" aria-label="Art"><button type="button" data-m="sec" aria-pressed="${fs.mode === 'sec'}">Aktie, Krypto, Rohstoff</button><button type="button" data-m="cash" aria-pressed="${fs.mode === 'cash'}">Bargeld</button></div>`}
    <div class="fm-sec"${fs.mode === 'sec' ? '' : ' hidden'}>
      <label class="fld"><span>Titel</span>
        <div class="ac">
          <input class="search" id="fQ" type="search" placeholder="Name oder Kürzel, z. B. Nestlé, NVDA, Bitcoin" role="combobox" aria-expanded="false" aria-controls="acList" aria-autocomplete="list" value="${it ? esc(it.name) : ''}">
          <div class="ac-list" id="acList" role="listbox" hidden></div>
        </div>
      </label>
      <div class="fm-pick" id="fPick">${pickHtml(it)}</div>
    </div>
    <div class="fm-cash"${fs.mode === 'cash' ? '' : ' hidden'}>
      <label class="fld"><span>Währung</span><div class="seg-ctl" id="fCur" role="group" aria-label="Währung">${CASH_CUR.map(c => `<button type="button" data-c="${c}" aria-pressed="${(pos && pos.cash ? pos.cash : 'CHF') === c}">${c}</button>`).join('')}</div></label>
    </div>
    <div class="fm-row">
      <label class="fld"><span id="qtyLbl">${fs.mode === 'cash' ? 'Betrag' : 'Anzahl'}</span><input class="search" id="fQty" inputmode="decimal" placeholder="${fs.mode === 'cash' ? 'z. B. 2500' : 'z. B. 10 oder 0.05'}" value="${pos ? esc(String(pos.qty)) : ''}"></label>
      <label class="fld"><span>Plattform</span><select class="select" id="fPlat">${platOptions(plat)}</select></label>
    </div>
    <label class="fld" id="fOtherWrap"${knownPlat ? ' hidden' : ''}><span>Name der Plattform</span><input class="search" id="fOther" maxlength="40" placeholder="z. B. Cornèrtrader" value="${knownPlat ? '' : esc(plat)}"></label>
    <div class="fm-row fm-opt"${fs.mode === 'sec' ? '' : ' hidden'}>
      <label class="fld"><span>Einstandspreis pro Stück <em>optional</em></span><div class="inp-suf"><input class="search" id="fCost" inputmode="decimal" placeholder="Kaufpreis" value="${pos && pos.cost ? esc(String(pos.cost)) : ''}"><span id="fCostCur">${esc(it ? normCur(curOf(it)).cur === curOf(it) ? curOf(it) : curOf(it) : '')}</span></div></label>
      <label class="fld"><span>Kaufdatum <em>optional</em></span><input class="search" id="fDate" type="date" value="${pos && pos.date ? esc(pos.date) : ''}" max="${M.keyZ(new Date())}"></label>
    </div>
    <p class="fm-err" id="fErr" role="alert"></p>
    <div class="fm-btns">
      ${pos ? '<button type="button" class="pbtn danger" data-del>Löschen</button>' : ''}
      <span class="sp"></span>
      <button type="button" class="pbtn" data-x>Abbrechen</button>
      <button type="submit" class="pbtn primary">${pos ? 'Speichern' : 'Hinzufügen'}</button>
    </div>
    <div class="fm-del" id="fDel" hidden><span>Diese Position wirklich löschen?</span><button type="button" class="pbtn danger" data-del-yes>Ja, löschen</button><button type="button" class="pbtn" data-del-no>Nein</button></div>
    <p class="note fm-note">Wird nur auf diesem Gerät gespeichert. Kommastellen sind erlaubt, z. B. für Krypto oder Bruchteile von Aktien.</p>`;
  if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
  wireForm();
  const first = fs.mode === 'sec' && !fs.id ? form.querySelector('#fQ') : form.querySelector('#fQty');
  setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) { /* egal */ } }, 60);
}
function pickHtml(it) {
  if (!it) return '';
  const fx = toCHF(curOf(it));
  return `${badge(it, 'sm')}<span class="pk-n"><b>${esc(it.name)}</b><small>${esc(label(it))} · ${esc(regionOf(it))} · ${esc(it.sub || it.sector || '')}</small></span><span class="pk-p"><b>${fmtP(it.q.p, it)} ${esc(curOf(it))}</b><small class="${dir(it.q.c)}">${fmtPct(it.q.c)}</small></span>${fx.est && fx.cur !== 'CHF' ? '<small class="pk-fx">Wechselkurs geschätzt</small>' : ''}`;
}
function search(q) {
  const f = fold(q).trim();
  if (!f) return [];
  const scored = [];
  for (const it of ITEMS) {
    const n = fold(it.name), l = fold(label(it)), id = fold(it.id), s = fold(it.short);
    let sc = -1;
    if (l === f || id === f) sc = 0;
    else if (l.startsWith(f) || id.startsWith(f)) sc = 1;
    else if (n.startsWith(f)) sc = 2;
    else if (n.split(/[\s\-&.]+/).some(w => w.startsWith(f))) sc = 3;
    else if (n.includes(f) || id.includes(f) || (s && s.includes(f))) sc = 4;
    if (sc >= 0) scored.push([sc + (it.cls === 'fx' ? 3 : 0) + (it.db ? 0.5 : 0), it]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name, 'de')).slice(0, 8).map(x => x[1]);
}
function wireForm() {
  const $ = s => form.querySelector(s);
  const qI = $('#fQ'), list = $('#acList');
  let hits = [], act = -1;
  const owned = new Set(store.positions.map(p => p.id));
  const draw = () => {
    if (!hits.length) { list.hidden = true; qI.setAttribute('aria-expanded', 'false'); list.innerHTML = qI.value.trim() ? '<div class="ac-none">Nichts gefunden. Es gibt nur Titel aus der Watchlist und der Datenbank.</div>' : ''; list.hidden = !qI.value.trim(); return; }
    list.innerHTML = hits.map((it, i) => `<div class="ac-it" role="option" id="ac${i}" data-id="${esc(it.id)}" aria-selected="${i === act}">${badge(it, 'sm')}<span class="ac-n"><b>${esc(it.name)}</b><small>${esc(label(it))} · ${esc(it.cls === 'stock' ? regionOf(it) + ' · ' + (it.sub || '') : it.sub || '')}</small></span><span class="ac-p">${fmtP(it.q.p, it)} <small>${esc(curOf(it))}</small>${owned.has(it.id) ? '<small class="ac-own">hast du</small>' : ''}</span></div>`).join('');
    list.hidden = false; qI.setAttribute('aria-expanded', 'true');
    if (act >= 0) qI.setAttribute('aria-activedescendant', 'ac' + act); else qI.removeAttribute('aria-activedescendant');
  };
  const choose = id => {
    const it = BYID[id]; if (!it) return;
    fs.id = id; qI.value = it.name; hits = []; act = -1; list.hidden = true; qI.setAttribute('aria-expanded', 'false');
    $('#fPick').innerHTML = pickHtml(it);
    $('#fCostCur').textContent = curOf(it);
    $('#fErr').textContent = '';
    $('#fQty').focus();
  };
  if (qI) {
    qI.addEventListener('input', () => { hits = search(qI.value); act = hits.length ? 0 : -1; draw(); });
    qI.addEventListener('focus', () => { if (qI.value && !fs.id) { hits = search(qI.value); draw(); } });
    qI.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' && hits.length) { act = (act + 1) % hits.length; draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp' && hits.length) { act = (act - 1 + hits.length) % hits.length; draw(); e.preventDefault(); }
      else if (e.key === 'Enter' && hits.length && act >= 0) { choose(hits[act].id); e.preventDefault(); }
      else if (e.key === 'Escape' && !list.hidden) { list.hidden = true; e.preventDefault(); e.stopPropagation(); }
    });
    list.addEventListener('pointerdown', e => { const o = e.target.closest('.ac-it'); if (o) { e.preventDefault(); choose(o.dataset.id); } });
  }
  const mode = form.querySelector('.fm-mode');
  if (mode) mode.addEventListener('click', e => {
    const b = e.target.closest('button[data-m]'); if (!b) return;
    fs.mode = b.dataset.m;
    for (const x of mode.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.m === fs.mode));
    $('.fm-sec').hidden = fs.mode !== 'sec'; $('.fm-cash').hidden = fs.mode !== 'cash'; $('.fm-opt').hidden = fs.mode !== 'sec';
    $('#qtyLbl').textContent = fs.mode === 'cash' ? 'Betrag' : 'Anzahl';
    $('#fQty').placeholder = fs.mode === 'cash' ? 'z. B. 2500' : 'z. B. 10 oder 0.05';
    $('#fErr').textContent = '';
  });
  $('#fCur').addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (!b) return; for (const x of $('#fCur').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b)); });
  $('#fPlat').addEventListener('change', () => { const o = $('#fPlat').value === '__other'; $('#fOtherWrap').hidden = !o; if (o) $('#fOther').focus(); });
  form.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', () => dlg.close()));
  const del = form.querySelector('[data-del]');
  if (del) {
    del.addEventListener('click', () => { $('#fDel').hidden = false; $('.fm-btns').hidden = true; $('[data-del-yes]').focus(); });
    $('[data-del-no]').addEventListener('click', () => { $('#fDel').hidden = true; $('.fm-btns').hidden = false; });
    $('[data-del-yes]').addEventListener('click', () => {
      const p = store.positions.find(x => x.uid === fs.uid);
      store.positions = store.positions.filter(x => x.uid !== fs.uid); save(); dlg.close(); render();
      toast(`${p && p.cash ? 'Bargeld ' + p.cash : (BYID[p && p.id] || { name: p && p.id }).name} gelöscht.`);
    });
  }
  form.onsubmit = e => {
    e.preventDefault();
    const err = $('#fErr');
    const qty = parseNum($('#fQty').value);
    let plat = $('#fPlat').value;
    if (plat === '__other') plat = $('#fOther').value.trim();
    if (fs.mode === 'sec' && !fs.id) { err.textContent = 'Bitte zuerst einen Titel aus der Liste wählen.'; qI && qI.focus(); return; }
    if (qty == null || isNaN(qty) || qty <= 0) { err.textContent = fs.mode === 'cash' ? 'Bitte einen Betrag grösser als 0 eingeben.' : 'Bitte eine Anzahl grösser als 0 eingeben.'; $('#fQty').focus(); return; }
    if (!plat) { err.textContent = 'Bitte einen Namen für die Plattform eingeben.'; $('#fOther').focus(); return; }
    let pos;
    if (fs.mode === 'cash') {
      const c = ($('#fCur').querySelector('[aria-pressed="true"]') || {}).dataset;
      pos = { cash: (c && c.c) || 'CHF', qty, plat };
    } else {
      const cost = parseNum($('#fCost').value);
      if (cost != null && (isNaN(cost) || cost <= 0)) { err.textContent = 'Der Einstandspreis muss eine Zahl grösser als 0 sein, oder leer bleiben.'; $('#fCost').focus(); return; }
      const date = $('#fDate').value;
      pos = { id: fs.id, qty, plat };
      if (cost) pos.cost = cost;
      if (date) pos.date = date;
    }
    rememberPlat(plat);
    if (fs.uid) {
      const i = store.positions.findIndex(p => p.uid === fs.uid);
      if (i >= 0) store.positions[i] = cleanPos(Object.assign({ uid: fs.uid }, pos));
    } else store.positions.push(cleanPos(Object.assign({ uid: uid() }, pos)));
    save(); dlg.close(); render();
    toast(fs.uid ? 'Gespeichert.' : 'Hinzugefügt.');
  };
}
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener('close', () => render());

// ---------- Bedienung
document.getElementById('addBtn').addEventListener('click', () => openForm({ mode: 'sec' }));
document.getElementById('cashBtn').addEventListener('click', () => openForm({ mode: 'cash' }));
const menuBtn = document.getElementById('menuBtn'), menu = document.getElementById('menu');
function setMenu(open) { menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open)); }
menuBtn.addEventListener('click', e => { e.stopPropagation(); setMenu(menu.hidden); });
document.addEventListener('click', e => { if (!menu.hidden && !e.target.closest('.pf-menu')) setMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) setMenu(false); });
const fileIn = document.getElementById('importFile');
fileIn.addEventListener('change', () => { if (fileIn.files && fileIn.files[0]) doImport(fileIn.files[0]); fileIn.value = ''; });
function loadExample() {
  const ex = EXAMPLE.filter(e => e.cash || BYID[e.id]).map(e => cleanPos(Object.assign({ uid: uid(), ex: true }, e)));
  store.positions = store.positions.filter(p => !p.ex).concat(ex);
  save(); render(); window.scrollTo(0, 0); toast('Beispiel-Portfolio geladen. Oben kannst du es wieder entfernen.');
}
document.getElementById('app').addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (a) {
    const act = a.dataset.act;
    if (act !== 'add' && act !== 'example') setMenu(false);
    if (act === 'add') openForm({ mode: 'sec' });
    else if (act === 'bulk') { if (window.MBPI) window.MBPI.open(); }
    else if (act === 'example') loadExample();
    else if (act === 'clear-example') { store.positions = store.positions.filter(p => !p.ex); save(); render(); toast('Beispiel entfernt.'); }
    else if (act === 'export') { if (!store.positions.length) toast('Noch nichts zum Exportieren.'); else doExport(); }
    else if (act === 'import') fileIn.click();
    else if (act === 'clear') {
      if (!store.positions.length) { toast('Es sind keine Positionen gespeichert.'); return; }
      confirmBar(`Wirklich alle ${store.positions.length} Positionen auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen. Tipp: vorher exportieren.`, [
        { label: 'Exportieren', run: () => { doExport(); } },
        { label: 'Ja, alles löschen', danger: true, run: () => { store.positions = []; save(); render(); toast('Alle Positionen gelöscht.'); } }]);
    }
    return;
  }
  const ed = e.target.closest('[data-edit]'); if (ed) { openForm({ uid: ed.dataset.edit }); return; }
  const pf = e.target.closest('[data-prefill]'); if (pf) { openForm({ mode: 'sec', id: pf.dataset.prefill }); return; }
  const d = e.target.closest('button[data-d]'); if (d) { ui.dim = d.dataset.d; save(); render(); return; }
  const row = e.target.closest('.pr');
  if (row && !e.target.closest('a,button')) {
    const p = store.positions.find(x => x.uid === row.dataset.uid);
    if (p && p.id) location.href = 'kurse.html#' + encodeURIComponent(p.id); else if (p) openForm({ uid: p.uid });
  }
});
document.getElementById('app').addEventListener('change', e => { if (e.target.id === 'sort') { ui.sort = e.target.value; save(); render(); } });

function loadDb() {
  return M.getJSON('datenbank.json').then(d => { if (!d) return; DB = d; merge(); if (!dlg.open && !(window.MBPI && window.MBPI.isOpen())) render(); });
}
function load(first) {
  const jobs = [M.getJSON('kurse.json')];
  if (first) jobs.push(M.getJSON('kurse-basis.json'), M.getJSON('korrelation.json'), M.getJSON('data.json'));
  loadDb();
  return Promise.all(jobs).then(([k, b, c, d]) => {
    if (k) KURSE = k;
    if (first) { BASIS = b || false; KORR = c; NEWS = d; }
    if (!KURSE) KURSE = false;
    if (dlg.open || (window.MBPI && window.MBPI.isOpen())) { merge(); return; }
    render();
  });
}
// Schnittstelle für den Import mehrerer Positionen (portfolio-import.js)
window.MBPF = {
  items: () => ITEMS, byId: id => BYID[id], search, curOf, regionOf, toCHF, normCur, parseNum, uid, fold,
  platOptions, platforms: () => store.platforms.concat(PLATFORMS.filter(p => !store.platforms.includes(p))),
  positions: () => store.positions,
  owned: () => new Set(store.positions.map(p => p.id)),
  addMany(list, opts = {}) {
    const ok = list.filter(validPos).map(p => cleanPos(Object.assign({ uid: uid() }, p)));
    if (!ok.length) return 0;
    let keep = store.positions;
    if (opts.replacePlat) keep = keep.filter(p => p.plat !== opts.replacePlat);
    store.positions = keep.filter(p => !p.ex).concat(ok);
    for (const p of ok) rememberPlat(p.plat);
    save(); render(); return ok.length;
  },
  toast, render,
};
load(true);
setInterval(renderStamp, 30000);
setInterval(() => { if (!document.hidden) load(false); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && KURSE !== null) load(false); });
window.addEventListener('storage', e => { if (e.key === KEY) { try { const s = JSON.parse(e.newValue || 'null'); if (s && Array.isArray(s.positions)) { store.positions = s.positions.filter(validPos).map(cleanPos); render(); } } catch (x) { /* egal */ } } });
})();
