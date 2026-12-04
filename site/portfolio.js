// Portfolio: Positionen nur im Browser (localStorage), Werte in Franken, Analyse, Empfehlungen und Vorschläge
(function () {
'use strict';
const M = window.MB;
const { esc, num, fmtP, fmtPct, dir, label, spark, PALETTE, SECTOR_COLOR } = M;
const KEY = 'mb-portfolio';

// ---------- Konstanten
const PLATFORMS = ['Swissquote', 'PostFinance', 'Yuh', 'neon', 'Saxo', 'Interactive Brokers', 'Revolut', 'UBS', 'Raiffeisen', 'ZKB', 'Trading 212', 'DEGIRO', 'Binance', 'Coinbase'];
const CASH_CUR = ['CHF', 'USD', 'EUR', 'GBP'];
const REGIONS = { us: 'USA', ch: 'Schweiz', asia: 'Asien', eu: 'Europa' };
const REGION_COLOR = { 'USA': '#2563EB', 'Schweiz': '#DC2626', 'Europa': '#7C3AED', 'Asien': '#16A34A', 'Welt': '#0891B2', 'Schwellenländer': '#65A30D',
  'Krypto': '#EA580C', 'Forex': '#0284C7', 'Rohstoffe': '#D97706', 'Bargeld': '#64748B', 'Andere': '#94A3B8' };
const CLASS_COLOR = { 'Aktien': '#2563EB', 'ETFs': '#7C3AED', 'Anleihen': '#0D9488', 'Rohstoffe': '#D97706', 'Krypto': '#EA580C', 'Immobilien': '#DB2777',
  'Devisen': '#0284C7', 'Bargeld': '#64748B', 'Andere': '#94A3B8' };
const CUR_COLOR = { CHF: '#DC2626', USD: '#2563EB', EUR: '#7C3AED', GBP: '#0D9488', JPY: '#DB2777', HKD: '#EA580C', CNY: '#B45309', KRW: '#0284C7', TWD: '#16A34A', INR: '#C026D3', SGD: '#4D7C0F' };
const SEC_EXTRA = { 'Immobilien': '#DB2777', 'Versorger': '#4D7C0F', 'Bargeld': '#94A3B8', 'Breite ETFs': '#7C3AED', 'Themen-ETFs': '#C026D3', 'Anleihen': '#0D9488' };
const KIND = { stock: 'Aktie', etf: 'ETF / Fonds', cmd: 'Rohstoff', crypto: 'Krypto', bond: 'Anleihe', other: 'Andere' };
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
  { id: 'VOO', qty: 6, plat: 'Interactive Brokers', cost: 480 },
  { id: 'CSSMI.SW', qty: 20, plat: 'Swissquote', cost: 118 },
  { id: 'GOLDF', qty: 0.5, plat: 'Swissquote', cost: 2400 },
  { id: 'BTC', qty: 0.04, plat: 'Revolut', cost: 61000, date: '2024-08-15' },
  { cash: 'CHF', qty: 2500, plat: 'Yuh' },
  { cash: 'USD', qty: 800, plat: 'Interactive Brokers' },
];
// Reiter als Gruppen mit Dropdown: [id, Name, Farbe, Kurzbeschrieb]
const GROUPS = [
  { id: 'g-ov', label: 'Übersicht', color: 'blue', items: [['ov', 'Übersicht', 'blue', 'Aufteilung, Kennzahlen, Handlungsbedarf'], ['day', 'Tageszusammenfassung', 'green', 'Was heute passiert ist, mit Heatmap'],
    ['week', 'Wochenübersicht', 'teal', 'Jeden Freitag: Gewinner, Verlierer, News der Woche'], ['perf', 'Verlauf', 'violet', 'Rendite gegen SMI und MSCI World']] },
  { id: 'g-pos', label: 'Positionen', color: 'violet', items: [['pos', 'Alle Positionen', 'violet', 'Mit Anteilen, die in deinen ETFs stecken'], ['risk', 'Risiko', 'pink', 'Diversifikation, Risiko und Chance'],
    ['add', 'Ergänzen', 'teal', 'Bausteine, die fehlen oder ausgleichen'], ['look', 'Durchleuchtung', 'orange', 'Was wirklich in deinen ETFs steckt'],
    ['ins', 'Insider', 'green', 'Kaufen oder verkaufen die Chefs selbst?']] },
  { id: 'g-news', label: 'News', color: 'amber', items: [['ev', 'News & Termine', 'amber', 'Schlagzeilen und Quartalszahlen deiner Titel'], ['buy', 'Neukäufe', 'green', 'Starke Kaufempfehlungen der Analysten']] }
];
const TABS = GROUPS.flatMap(g => g.items);
const groupOf = t => GROUPS.find(g => g.items.some(x => x[0] === t)) || GROUPS[0];

// ---------- Zustand
let BASIS = null, KURSE = null, KORR = null, NEWS = null, DB = null, ETF = null, ETFL = null, CMD = null, FUND = null, SCR = null;
const CHUNK = {}, CHUNK_LOADING = {};
let store = { v: 2, positions: [], platforms: [] };
const ui = { dim: 'pos', sort: 'value', tab: 'ov' };
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s && Array.isArray(s.positions)) store = { v: 2, positions: s.positions.filter(validPos), platforms: Array.isArray(s.platforms) ? s.platforms.filter(x => typeof x === 'string').slice(0, 30) : [] };
  if (s && s.ui) Object.assign(ui, {
    dim: ['pos', 'cls', 'plat', 'region', 'sector', 'cur'].includes(s.ui.dim) ? s.ui.dim : 'pos',
    sort: ['value', 'chg', 'pl', 'name', 'plat', 'rat'].includes(s.ui.sort) ? s.ui.sort : 'value',
    tab: TABS.some(t => t[0] === s.ui.tab) ? s.ui.tab : 'ov' });
} catch (e) { /* kein Speicher verfügbar */ }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ v: 2, positions: store.positions, platforms: store.platforms, ui })); return true; } catch (e) { toast('Speichern ist in diesem Browser gerade nicht möglich (privates Fenster?).'); return false; }
}
function validPos(p) {
  if (!p || typeof p !== 'object') return false;
  if (!(typeof p.qty === 'number' && isFinite(p.qty) && p.qty > 0)) return false;
  if (p.cash) return typeof p.cash === 'string' && /^[A-Z]{3}$/.test(p.cash);
  if (p.man) return typeof p.man === 'object' && typeof p.man.n === 'string' && p.man.n.trim().length > 0 && typeof p.price === 'number' && isFinite(p.price) && p.price > 0;
  return typeof p.id === 'string' && p.id.length > 0 && p.id.length < 40;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const isoDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
function cleanPos(p) {
  const o = { uid: typeof p.uid === 'string' ? p.uid.slice(0, 20) : uid(), qty: +p.qty, plat: String(p.plat || 'Andere').slice(0, 40) };
  if (p.cash) o.cash = p.cash;
  else if (p.man) {
    const m = p.man;
    o.man = { n: String(m.n).trim().slice(0, 80), k: KIND[m.k] ? m.k : 'other', cur: /^[A-Za-z]{3}$/.test(m.cur || '') ? (SUBUNIT[m.cur] ? m.cur : m.cur.toUpperCase()) : 'CHF' };
    if (typeof m.isin === 'string' && /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(m.isin)) o.man.isin = m.isin;
    if (typeof m.sym === 'string' && m.sym.trim()) o.man.sym = m.sym.trim().slice(0, 16);
    o.price = +p.price;
    o.pdate = isoDay(p.pdate) ? p.pdate : M.keyZ(new Date());
  } else o.id = String(p.id);
  if (!p.cash && typeof p.cost === 'number' && isFinite(p.cost) && p.cost > 0) o.cost = p.cost;
  if (!p.cash && isoDay(p.date)) o.date = p.date;
  if (p.ex) o.ex = true;
  return o;
}
store.positions = store.positions.map(cleanPos);

// ---------- Daten zusammenführen
let ITEMS = [], BYID = {}, ISIN = {};
function chunkOf(id) { let h = 0; for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0; return h % 32; }
function merge() {
  const q = (KURSE && KURSE.items) || {};
  ITEMS = ((BASIS && BASIS.items) || []).map(b => Object.assign({}, b, { q: q[b.id] || {} }));
  BYID = {}; ISIN = {};
  const add = it => { if (!it || !it.id || BYID[it.id]) return; ITEMS.push(it); BYID[it.id] = it; if (it.isin) ISIN[it.isin] = it; };
  const base = ITEMS; ITEMS = []; for (const it of base) add(it);
  // ETFs und ETCs (etf.json) und Rohstoffe (rohstoffe.json), Rohstoffe der Watchlist zuerst
  for (const it of Object.values((ETF && ETF.items) || {})) add(Object.assign({}, it, { cls: 'etf', q: it.q || {}, sector: etfSector(it) }));
  for (const it of Object.values((CMD && CMD.items) || {})) add(Object.assign({}, it, { cls: 'cmd', q: it.q || {}, sector: 'Rohstoffe', sub: it.sub || it.kat || 'Rohstoffe' }));
  // alle übrigen ETFs an der SIX (etf-liste.json), vor allem für die Suche und die ISIN im CSV-Import
  for (const r of ((ETFL && ETFL.items) || [])) {
    if (!r || !r.i || BYID[r.i]) continue;
    const it = { id: r.i, yq: r.i, name: r.n || r.i, cls: 'etf', kat: r.kat, isin: r.isin, cur: r.k, list: true, q: { p: r.p, prev: r.pv, c: r.c, t: r.t, old: !!r.alt } };
    it.sector = etfSector(it);
    add(it);
  }
  // Titel aus der wachsenden Datenbank (datenbank.json), Details aus db/bN.json sobald geladen
  for (const r of ((DB && DB.items) || [])) {
    if (!r || !r.i || BYID[r.i]) continue;
    const b = (CHUNK[chunkOf(r.i)] || {})[r.i] || {};
    add({ id: r.i, yq: r.i, name: r.n || r.i, cls: 'stock', region: r.m, sector: r.s || 'Sonstige', sub: r.u || 'Sonstige', cur: r.k || b.cur, db: true, volRank: r.vr,
      an: b.an || null, trend: b.trend || null, vol30: b.vol30, daily: b.daily, kz: b.kz, loaded: !!CHUNK[chunkOf(r.i)],
      q: { p: r.p, prev: r.pv, c: r.c, t: r.t, spark: r.sp } });
  }
  // eigene Titel (nicht in den Kursdaten), z. B. aus einem CSV-Import
  for (const p of store.positions) if (p.man) { const it = manItem(p); BYID[it.id] = it; }
  PERF.clear();
}
function etfSector(it) {
  const k = etfKat(it);
  return k === 'rohstoffe' ? 'Rohstoffe' : k === 'anleihen' || k === 'geldmarkt' ? 'Anleihen' : k === 'immobilien' ? 'Immobilien' : k === 'krypto' ? 'Krypto' : k === 'themen' ? 'Themen-ETFs' : 'Breite ETFs';
}
function etfKat(it) {
  if (it.kat) return it.kat;
  const t = fold([it.art, it.name, it.index].join(' '));
  if (/gold|silber|silver|platin|rohstoff|commodit|\boil\b|erdol|kupfer|copper|etc\b/.test(t)) return 'rohstoffe';
  if (/anleihe|bond|treasury|obligation|aggregate|staatsanl/.test(t)) return 'anleihen';
  if (/immobil|real estate|reit/.test(t)) return 'immobilien';
  if (/bitcoin|ether|krypto|crypto/.test(t)) return 'krypto';
  if (/technolog|halbleiter|semicond|thema|clean|robot|dividend|wachstum|growth|value/.test(t)) return 'themen';
  return 'aktien';
}
function manKey(p) { return 'man:' + (p.man.isin || fold(p.man.n).replace(/[^a-z0-9]+/g, '-').slice(0, 30)); }
function manItem(p) {
  const m = p.man, k = m.k;
  return { id: manKey(p), name: m.n, short: m.sym || (m.isin ? m.isin.slice(0, 6) : null), man: true, isin: m.isin, cls: k === 'other' || k === 'bond' ? k : k, cur: m.cur,
    sector: k === 'etf' ? 'Breite ETFs' : k === 'cmd' ? 'Rohstoffe' : k === 'crypto' ? 'Krypto' : k === 'bond' ? 'Anleihen' : 'Sonstige', sub: KIND[k],
    region: m.isin ? ({ US: 'us', CH: 'ch', JP: 'asia', CN: 'asia', HK: 'asia', KR: 'asia', TW: 'asia', DE: 'eu', FR: 'eu', NL: 'eu', IT: 'eu', ES: 'eu', GB: 'eu', SE: 'eu', DK: 'eu', FI: 'eu', BE: 'eu', AT: 'eu' }[m.isin.slice(0, 2)] || null) : null,
    q: { p: p.price }, pdate: p.pdate };
}
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Währung eines Titels: aus den Daten, Devisenpaar = Kurswährung, sonst aus dem Börsenkürzel
function curOf(it) {
  if (!it) return 'USD';
  if (it.cls === 'fx') return /^[A-Z]{6}$/.test(it.id) ? it.id.slice(3) : 'USD';
  if (it.cur) return it.cur;
  const s = String(it.yq || it.id);
  if (/\.SW$/.test(s)) return 'CHF';
  if (/\.(DE|AS|PA|MI|MC|BR|VI|HE|F)$/.test(s)) return 'EUR';
  if (/\.L$/.test(s)) return 'GBp';
  return 'USD';
}
function normCur(c) { const s = SUBUNIT[c]; return s ? { cur: s[0], div: s[1] } : { cur: String(c || 'USD').toUpperCase(), div: 1 }; }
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
function classOf(it) {
  if (!it) return 'Andere';
  if (it.cls === 'stock') return 'Aktien';
  if (it.cls === 'crypto') return 'Krypto';
  if (it.cls === 'fx') return 'Devisen';
  if (it.cls === 'cmd') return 'Rohstoffe';
  if (it.cls === 'bond') return 'Anleihen';
  if (it.cls === 'etf') { const k = etfKat(it); return k === 'rohstoffe' ? 'Rohstoffe' : k === 'anleihen' || k === 'geldmarkt' ? 'Anleihen' : k === 'immobilien' ? 'Immobilien' : k === 'krypto' ? 'Krypto' : 'ETFs'; }
  return 'Andere';
}
function regionOf(it) {
  if (!it) return 'Andere';
  if (it.cls === 'crypto') return 'Krypto';
  if (it.cls === 'fx') return 'Forex';
  if (it.cls === 'cmd') return 'Rohstoffe';
  if (it.cls === 'etf') {
    const k = etfKat(it);
    if (k === 'rohstoffe') return 'Rohstoffe';
    if (k === 'krypto') return 'Krypto';
    const t = fold([it.art, it.index, it.name].join(' '));
    if (/schwellen|emerging|\bem\b|em imi/.test(t)) return 'Schwellenländer';
    if (/welt|world|global|all.world|acwi|total world|ex us|industrielander|developed|eafe/.test(t)) return 'Welt';
    if (/schweiz|swiss|\bsmi\b|\bspi\b|\bsli\b/.test(t)) return 'Schweiz';
    if (/europ|stoxx|\bdax\b|\bftse 100\b|\buk\b/.test(t)) return 'Europa';
    if (/japan|china|asien|asia|pazifik|pacific|india|indien|korea|taiwan/.test(t)) return 'Asien';
    if (/usa|\bus\b|s&p|nasdaq|amerika|russell|dow|crsp/.test(t)) return 'USA';
    return 'Welt';
  }
  return REGIONS[it.region] || 'Andere';
}

// ---------- Kennzahlen pro Titel (Performance aus dem Tagesverlauf)
const PERF = new Map();
function perfOf(it) {
  if (!it) return {};
  if (PERF.has(it.id)) return PERF.get(it.id);
  let out = {};
  if (it.perf) out = Object.assign({}, it.perf);
  const d = it.daily;
  if (d && d.c && d.t && d.c.length >= 5) {
    const c = d.c, t = d.t, tl = t[t.length - 1];
    const p = it.q && it.q.p > 0 ? it.q.p : c[c.length - 1];
    const at = days => { const cut = tl - days; for (let i = t.length - 1; i >= 0; i--) if (t[i] <= cut) return c[i]; return null; };
    const r = v => v > 0 ? (p / v - 1) * 100 : null;
    if (out.m1 == null) out.m1 = r(at(30));
    if (out.m3 == null) out.m3 = r(at(91));
    if (out.j1 == null && tl - t[0] >= 330) out.j1 = r(c[0]);
    if (out.ytd == null) {
      const jan = Date.UTC(new Date().getUTCFullYear(), 0, 1) / 86400000 - d.d0;
      let v = null; for (let i = t.length - 1; i >= 0; i--) if (t[i] < jan) { v = c[i]; break; }
      out.ytd = v ? r(v) : null;
    }
    let hi = 0; for (const v of c) if (v > hi) hi = v;
    out.fromHi = hi > 0 ? (p / hi - 1) * 100 : null;
  }
  PERF.set(it.id, out);
  return out;
}
function newsCount(it) {
  if (!NEWS || !it) return 0;
  const since = Date.now() / 1000 - 3 * 86400;
  const keys = new Set([it.name, it.news].filter(Boolean));
  return (NEWS.news || []).filter(n => n.w && keys.has(n.w) && n.t >= since).length;
}

// ---------- Positionen mit Werten in Franken
function rows() {
  for (const k in fxCache) delete fxCache[k];
  const out = [];
  for (const p of store.positions) {
    if (p.cash) {
      const fx = toCHF(p.cash);
      const v = fx.rate != null ? p.qty * fx.rate : null;
      out.push({ p, cash: true, key: 'cash:' + p.cash, name: 'Bargeld ' + p.cash, lbl: p.cash, cur: p.cash, fx, value: v, prevValue: v, chg: 0, pl: null, cls: 'Bargeld', region: 'Bargeld', sector: 'Bargeld' });
      continue;
    }
    const it = p.man ? BYID[manKey(p)] : BYID[p.id];
    const c = curOf(it); const fx = toCHF(c);
    const price = it && it.q.p != null ? it.q.p : null;
    const prev = it && it.q.prev != null ? it.q.prev : null;
    const value = price != null && fx.rate != null ? price * p.qty * fx.rate : null;
    const prevValue = prev != null && fx.rate != null ? prev * p.qty * fx.rate : value;
    const costV = p.cost && fx.rate != null ? p.cost * p.qty * fx.rate : null;
    const pl = costV != null && value != null ? value - costV : null;
    out.push({ p, it, key: it ? it.id : p.id, name: it ? it.name : p.id, lbl: it ? label(it) : p.id, cur: c, fx, price, value, prevValue, costV,
      chg: value != null && prevValue != null ? value - prevValue : null, pl, plPct: pl != null ? pl / costV * 100 : null,
      cls: classOf(it), region: regionOf(it), sector: it ? (it.sector || 'Sonstige') : 'Sonstige' });
  }
  const total = out.reduce((s, r) => s + (r.value || 0), 0);
  for (const r of out) r.w = total > 0 && r.value != null ? r.value / total : 0;
  return { rows: out, total };
}

// ---------- Formatierung
const chf = (v, d) => v == null || !isFinite(v) ? '–' : num(v, d != null ? d : Math.abs(v) >= 10000 ? 0 : 2);
const sChf = (v, d) => v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + chf(Math.abs(v), d);
const pct0 = (w, d = 1) => num(w * 100, d) + ' %';
const sPct = (v, d = 1) => v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), d) + ' %';
function parseNum(s) {
  const t = String(s == null ? '' : s).trim().replace(/[\s'’]/g, '').replace(',', '.');
  if (!t) return null;
  const v = Number(t);
  return isFinite(v) ? v : NaN;
}
const qtyFmt = q => { const d = Math.abs(q) < 1 ? 6 : Math.abs(q) < 100 ? 4 : 2; return new Intl.NumberFormat('de-CH', { maximumFractionDigits: d }).format(q); };
const fmtDate = iso => { try { const [y, m, d] = iso.split('-').map(Number); return `${d}.${m}.${String(y).slice(2)}`; } catch (e) { return iso; } };
function colorFor(it) {
  if (!it) return '#94A3B8';
  if (it.cls === 'etf') return SEC_EXTRA[it.sector] || CLASS_COLOR.ETFs;
  if (it.cls === 'cmd') return CLASS_COLOR.Rohstoffe;
  if (it.man) return CLASS_COLOR[classOf(it)] || '#94A3B8';
  return SECTOR_COLOR[it.sector] || SEC_EXTRA[it.sector] || SECTOR_COLOR.Sonstige;
}
function initials(name) {
  const w = String(name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (w.length >= 2 && w[1].length > 1) return (w[0][0] + w[1][0]).toUpperCase();
  return (w[0] || '?').slice(0, 2).toUpperCase();
}
const badge = (it, cls = '') => `<span class="av ${cls}${it && it.cls === 'etf' ? ' etf' : it && it.cls === 'cmd' ? ' cmd' : ''}" style="--b:${colorFor(it)}" aria-hidden="true">${esc(initials(it && it.name))}</span>`;
function colorOf(dim, k, i) {
  if (dim === 'region') return REGION_COLOR[k] || PALETTE[i % PALETTE.length];
  if (dim === 'cls') return CLASS_COLOR[k] || PALETTE[i % PALETTE.length];
  if (dim === 'sector') return SECTOR_COLOR[k] || SEC_EXTRA[k] || PALETTE[i % PALETTE.length];
  if (dim === 'cur') return CUR_COLOR[k] || PALETTE[(i + 5) % PALETTE.length];
  return PALETTE[i % PALETTE.length];
}
const DIMS = [['pos', 'Titel'], ['cls', 'Anlageklasse'], ['region', 'Region'], ['sector', 'Branche'], ['cur', 'Währung'], ['plat', 'Plattform']];
function groupBy(rs, dim) {
  const g = {}, lbl = {};
  for (const r of rs) {
    if (!r.value) continue;
    const k = dim === 'plat' ? r.p.plat : dim === 'cur' ? r.fx.cur : dim === 'pos' ? r.key : r[dim];
    g[k] = (g[k] || 0) + r.value;
    if (dim === 'pos') lbl[k] = r.cash ? r.name : r.it ? r.it.name : r.name;
  }
  const total = Object.values(g).reduce((a, b) => a + b, 0) || 1;
  let list = Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, v], i) => ({ k: dim === 'pos' ? lbl[k] : k, id: k, v, w: v / total, c: colorOf(dim, k, i) }));
  if (dim === 'pos') {
    list.forEach((x, i) => { const r = rs.find(y => y.key === x.id); x.c = r && r.cash ? '#94A3B8' : PALETTE[i % PALETTE.length]; });
    if (list.length > 12) {
      const rest = list.slice(11), v = rest.reduce((s, x) => s + x.v, 0);
      list = list.slice(0, 11).concat([{ k: `${rest.length} weitere`, id: '__rest', v, w: v / total, c: '#CBD5E1' }]);
    }
  }
  return list;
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
  if (it && it.vol30 != null) return Math.max(0.03, it.vol30 / 100);
  if (it && it.cls === 'crypto') return 0.6;
  if (it && it.cls === 'cmd') return 0.25;
  if (it && it.cls === 'bond') return 0.07;
  if (it && it.cls === 'etf') { const k = etfKat(it); return k === 'anleihen' || k === 'geldmarkt' ? 0.07 : k === 'rohstoffe' ? 0.2 : 0.17; }
  return 0.3;
}
// grobe Korrelation, wenn die Wochenkurse fehlen
function rhoGuess(ia, ib) {
  const ca = classOf(ia), cb = classOf(ib);
  const eq = c => c === 'Aktien' || c === 'ETFs' || c === 'Immobilien';
  if (eq(ca) && eq(cb)) {
    const ra = regionOf(ia), rb = regionOf(ib);
    const same = ra === rb || ra === 'Welt' || rb === 'Welt';
    return (ca === 'ETFs' || cb === 'ETFs') ? (same ? 0.75 : 0.55) : (same ? 0.4 : 0.3);
  }
  if (ca === cb) return ca === 'Krypto' ? 0.75 : ca === 'Rohstoffe' ? 0.35 : 0.3;
  if ((ca === 'Anleihen' && eq(cb)) || (cb === 'Anleihen' && eq(ca))) return 0.1;
  if ((ca === 'Rohstoffe' && eq(cb)) || (cb === 'Rohstoffe' && eq(ca))) return 0.12;
  if (ca === 'Krypto' || cb === 'Krypto') return 0.25;
  return 0.1;
}
function rho(a, b, ia, ib) {
  if (a === b && a != null) return 1;
  if (a == null || b == null) return 0;
  if (PER && PER.idx[a] != null && PER.idx[b] != null) { const v = PER.m[PER.idx[a]][PER.idx[b]]; if (v != null) return v / 100; }
  return rhoGuess(ia, ib);
}
// Positionen gleichen Titels zusammenfassen (z. B. Nvidia auf zwei Plattformen)
function holdings(rs) {
  const h = {};
  for (const r of rs) {
    if (!r.value) continue;
    const k = r.key;
    if (!h[k]) h[k] = { key: k, rid: riskId(r), it: r.it, cash: !!r.cash, name: r.name, lbl: r.lbl, w: 0, value: 0, qty: 0, costV: 0, costN: 0, plats: [],
      cls: r.cls, sector: r.sector, region: r.region, cur: r.fx.cur, fx: r.fx, price: r.price, chg: 0, rows: [] };
    const x = h[k];
    x.w += r.w; x.value += r.value; x.qty += r.p.qty; x.chg += r.chg || 0; x.rows.push(r);
    if (!x.plats.includes(r.p.plat)) x.plats.push(r.p.plat);
    if (r.costV != null) { x.costV += r.costV; x.costN += r.value; }
  }
  const list = Object.values(h).sort((a, b) => b.w - a.w);
  for (const x of list) {
    x.sd = sdOf(x.rid, x.it, x.cash);
    x.pl = x.costN > 0 ? x.costN - x.costV : null;
    x.plPct = x.costV > 0 ? (x.costN / x.costV - 1) * 100 : null;
  }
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
  const cls = groupBy(R.rows, 'cls');
  const curs = groupBy(R.rows, 'cur');
  const effS = sec.length ? 1 / herf(sec.map(s => s.w)) : 0;
  const effR = reg.length ? 1 / herf(reg.map(s => s.w)) : 0;
  const vol = portVol(H);
  const avg = H.reduce((s, h) => s + h.w * h.sd, 0);
  const effect = avg > 0 ? 1 - vol / avg : 0;
  // ETFs zählen als viele Titel: ein Welt-ETF streut über tausende Firmen
  const etfW = H.filter(h => h.it && h.it.cls === 'etf' && etfKat(h.it) === 'aktien').reduce((s, h) => s + h.w, 0);
  const s1 = Math.min(1, 1 - Math.exp(-(effN - 1) / 6) + etfW * 0.6);
  const s2 = Math.min(1, Math.max(0, (effS - 1) / 4) + etfW * 0.5);
  const s3 = Math.min(1, Math.max(0, (effR - 1) / 2.5));
  const s4 = Math.min(1, Math.max(0, effect / 0.4));
  const score = Math.round(100 * (0.35 * s1 + 0.2 * s2 + 0.15 * s3 + 0.3 * s4));
  const inKorr = PER ? H.filter(h => h.rid == null || PER.idx[h.rid] != null).length : 0;
  const A = { H, hhi, effN, sec, reg, cls, curs, effS, effR, vol, avg, effect, s1, s2, s3, s4, score, inKorr, etfW };
  // Chance: gewichtetes Kursziel der Analysten
  let upW = 0, upS = 0;
  for (const h of H) { const u = upside(h.it); if (u != null) { upW += h.w; upS += h.w * u; } }
  A.upside = upW > 0.15 ? upS / upW : null; A.upCover = upW;
  let m1W = 0, m1S = 0, dyW = 0, dyS = 0;
  for (const h of H) {
    if (h.cash) { m1W += h.w; continue; }
    const p = perfOf(h.it); if (p.m1 != null) { m1W += h.w; m1S += h.w * p.m1; }
    const dy = h.it && h.it.kz && h.it.kz.dy != null ? h.it.kz.dy : h.it && h.it.yld != null ? h.it.yld : null;
    if (dy != null) { dyW += h.w; dyS += h.w * dy; }
  }
  A.m1 = m1W > 0.3 ? m1S / m1W : null;
  A.dy = dyW > 0.2 ? dyS / dyW : null;
  for (const h of H) h.rat = rate(h, A);
  return A;
}
function upside(it) {
  if (!it || !it.an || !it.an.tMean || !(it.q && it.q.p > 0)) return null;
  const c = curOf(it);
  if (it.an.tCur && normCur(it.an.tCur).cur !== normCur(c).cur) return null;
  const tm = it.an.tMean / (SUBUNIT[c] && !SUBUNIT[it.an.tCur] ? 1 / SUBUNIT[c][1] : 1);
  const u = (tm / it.q.p - 1) * 100;
  return isFinite(u) && Math.abs(u) < 400 ? u : null;
}
function riskLevel(sd) { return sd < 0.12 ? 1 : sd < 0.22 ? 2 : sd < 0.33 ? 3 : sd < 0.55 ? 4 : 5; }
const RISK_TXT = ['', 'tief', 'mässig', 'mittel', 'hoch', 'sehr hoch'];
const CHANCE_TXT = ['', 'klein', 'eher klein', 'mittel', 'gross', 'sehr gross'];
function warnings(A, R) {
  const out = [];
  const top = A.H[0];
  const secTop = A.sec[0];
  const stockW = R.rows.filter(r => !r.cash).reduce((s, r) => s + r.w, 0);
  if (secTop && secTop.k !== 'Breite ETFs' && secTop.w * stockW > 0.4) out.push(['bad', `Über 40 % in einem Bereich: ${secTop.k} macht ${pct0(secTop.w * stockW, 0)} deines Portfolios aus.`]);
  if (top && !top.cash && top.w >= 0.25 && !(top.it && top.it.cls === 'etf' && etfKat(top.it) === 'aktien')) out.push(['bad', `Ein Titel macht ${pct0(top.w, 0)} aus: ${top.name}. Fällt er, zieht er alles mit.`]);
  else if (top && !top.cash && top.w >= 0.15 && !(top.it && top.it.cls === 'etf')) out.push(['warn', `${top.name} ist mit ${pct0(top.w, 0)} deine grösste Position.`]);
  const chfW = (A.curs.find(c => c.k === 'CHF') || { w: 0 }).w;
  if (chfW < 0.2) out.push(['warn', `Kaum Franken-Anteil: nur ${pct0(chfW, 0)} in CHF. Wechselkurse bewegen deinen Wert in Franken mit.`]);
  const cr = A.cls.find(r => r.k === 'Krypto');
  if (cr && cr.w > 0.2) out.push(['bad', `Krypto macht ${pct0(cr.w, 0)} aus. Das schwankt sehr stark.`]);
  const topReg = A.reg[0];
  if (topReg && !['Bargeld', 'Welt'].includes(topReg.k) && topReg.w > 0.7 && A.H.length > 1) out.push(['warn', `Fast alles in einer Region: ${topReg.k} mit ${pct0(topReg.w, 0)}.`]);
  if (!A.cls.some(c => c.k === 'Rohstoffe') && stockW > 0.6 && A.H.length >= 4) out.push(['info', 'Keine Rohstoffe: Gold oder ein Rohstoff-ETF fängt Aktien-Einbrüche oft etwas ab.']);
  const pairs = [];
  const H = A.H.filter(h => !h.cash && h.w >= 0.02);
  for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) {
    const r = rho(H[i].rid, H[j].rid, H[i].it, H[j].it);
    if (PER && PER.idx[H[i].rid] != null && PER.idx[H[j].rid] != null && r >= 0.8) pairs.push([r, H[i], H[j]]);
  }
  pairs.sort((a, b) => b[0] - a[0]).slice(0, 3).forEach(([r, a, b]) => out.push(['warn', `${a.name} und ${b.name} bewegen sich fast gleich (Korrelation ${num(r, 2)}). Zusammen streuen sie kaum.`]));
  const xw = window.MBPX ? window.MBPX.warn(A) : null;
  if (xw) out.push(['warn', xw]);
  else if (!window.MBPX) for (const o of overlaps(A).slice(0, 2)) out.push(['info', o]);
  const cashW = A.H.filter(h => h.cash).reduce((s, h) => s + h.w, 0);
  if (cashW > 0.5) out.push(['info', `${pct0(cashW, 0)} liegen als Bargeld. Das schwankt kaum, bringt aber auch kaum Ertrag.`]);
  if (A.effN < 3 && A.H.length >= 1 && A.etfW < 0.3) out.push(['warn', `Effektiv nur ${num(A.effN, 1)} Titel: wenige Positionen bestimmen fast alles.`]);
  if (!out.length) out.push(['ok', 'Keine grossen Klumpen gefunden. Weiter so.']);
  return out;
}
// Einzelaktien, die auch in einem deiner ETFs stecken
function overlaps(A) {
  const out = [];
  const etfs = A.H.filter(h => h.it && h.it.cls === 'etf');
  const stocks = A.H.filter(h => h.it && h.it.cls === 'stock');
  for (const e of etfs) {
    const hold = e.it.hold || [];
    const reg = regionOf(e.it), t = fold([e.it.index, e.it.name].join(' '));
    const hits = stocks.filter(s => hold.some(([n]) => fold(n).split(' ')[0] === fold(s.it.name).split(' ')[0]) ||
      (!hold.length && /s&p 500|nasdaq|total market|crsp us/.test(t) && s.it.region === 'us' && (s.it.volRank || 0) >= 0 && !s.it.db && (s.it.tags || []).includes('us50')) ||
      (!hold.length && /\bsmi\b|\bspi\b/.test(t) && s.it.region === 'ch'));
    if (hits.length) out.push(`${hits.slice(0, 3).map(s => s.name).join(', ')}${hits.length > 3 ? ' und weitere' : ''} ${hits.length === 1 ? 'steckt' : 'stecken'} auch in ${e.name}${reg === 'Welt' ? '' : ''}. Damit hältst du ${hits.length === 1 ? 'diese Aktie' : 'diese Aktien'} doppelt.`);
  }
  return out;
}

// ---------- Empfehlung pro Position: nachkaufen, halten, reduzieren, abstossen
const ACT = { buy: ['Nachkaufen', 'buy'], hold: ['Halten', 'hold'], trim: ['Reduzieren', 'trim'], sell: ['Abstossen', 'sell'] };
function sectorMed(it) { return SCR && SCR.med && it && it.sector ? SCR.med[it.sector] : null; }
function rate(h, A) {
  if (h.cash) return null;
  const it = h.it;
  if (!it) return { act: 'hold', score: 0, pros: [], cons: ['Für diesen Titel fehlen gerade Kursdaten.'], head: 'Keine Daten, darum keine klare Empfehlung.', risk: 3, chance: 3, conf: 0 };
  const pros = [], cons = [], notes = [];
  let s = 0, info = 0;
  const P = perfOf(it), T = it.trend, an = it.an, kz = it.kz || {};
  const cls = classOf(it), isStock = it.cls === 'stock';
  // 1. Analysten
  const up = upside(it);
  if (an && an.n) {
    info++;
    const wN = an.n >= 5 ? 1 : 0.6;
    if (an.mean != null) {
      const v = (3 - an.mean) * 1.1 * wN;
      s += Math.max(-2.2, Math.min(2.2, v));
      const t = `${an.n} Analysten raten im Schnitt zu «${an.rec || '–'}» (${num(an.mean, 1)}, Skala 1 kaufen bis 5 verkaufen)`;
      (an.mean <= 2.4 ? pros : an.mean >= 3.3 ? cons : notes).push(t);
    }
    if (up != null) {
      const v = up > 25 ? 1.5 : up > 12 ? 0.9 : up > 4 ? 0.3 : up < -15 ? -2 : up < -4 ? -1.1 : 0;
      s += v * wN;
      const t = `Durchschnittliches Kursziel ${fmtP(an.tMean, it)} ${normCur(curOf(it)).cur}: ${up >= 0 ? 'rund ' + num(up, 0) + ' % Luft nach oben' : num(-up, 0) + ' % unter dem heutigen Kurs'}`;
      (v > 0 ? pros : v < 0 ? cons : notes).push(t);
    }
  }
  // 2. Trend und Momentum
  if (T) {
    info++;
    if (T.label === 'Aufwärts') { s += 1; pros.push('Aufwärtstrend: Kurs über dem 50- und 200-Tage-Schnitt'); }
    else if (T.label === 'Abwärts') { s -= 1.3; cons.push('Abwärtstrend: Kurs unter dem 50- und 200-Tage-Schnitt'); }
    else notes.push('Seitwärtstrend ohne klare Richtung');
    if (T.rsi != null && T.rsi >= 75) { s -= 0.7; cons.push(`RSI ${T.rsi}: stark gelaufen, kurzfristig überhitzt. Nachkaufen lieber nach einem Rücksetzer`); }
    else if (T.rsi != null && T.rsi <= 30) { s += T.label === 'Abwärts' ? 0.2 : 0.6; pros.push(`RSI ${T.rsi}: überverkauft, oft folgt eine Gegenbewegung`); }
  }
  if (P.m3 != null) {
    info++;
    if (P.m3 > 15) { s += 0.5; pros.push(`+${num(P.m3, 0)} % in 3 Monaten`); }
    else if (P.m3 < -20) { s -= 0.7; cons.push(`${num(P.m3, 0)} % in 3 Monaten`); }
  }
  // 3. Bewertung und Qualität (Aktien)
  if (isStock && Object.keys(kz).length) {
    info++;
    const med = sectorMed(it) || {};
    if (kz.pe != null && med.pe) {
      if (kz.pe > med.pe * 2.2) { s -= 0.8; cons.push(`Teuer bewertet: KGV ${num(kz.pe, 0)} gegenüber ${num(med.pe, 0)} in der Branche`); }
      else if (kz.pe < med.pe * 0.7 && (kz.eg == null || kz.eg > -10)) { s += 0.6; pros.push(`Günstig bewertet: KGV ${num(kz.pe, 0)} gegenüber ${num(med.pe, 0)} in der Branche`); }
    }
    if (kz.pe == null && kz.pm != null && kz.pm < 0) { s -= 0.6; cons.push(`Schreibt Verlust (Marge ${num(kz.pm, 0)} %)`); }
    if (kz.rg != null) {
      if (kz.rg > 15) { s += 0.6; pros.push(`Umsatz wächst stark (+${num(kz.rg, 0)} % im letzten Quartal ggü. Vorjahresquartal)`); }
      else if (kz.rg < -3) { s -= 0.5; cons.push(`Umsatz schrumpft (${num(kz.rg, 0)} % im letzten Quartal ggü. Vorjahresquartal)`); }
    }
    if (kz.de != null && kz.de > 2.5 && it.sector !== 'Finanzen') { s -= 0.4; cons.push(`Hohe Schulden (Verschuldungsgrad ${num(kz.de, 1)})`); }
    if (kz.dy != null && kz.dy >= 3) { s += 0.2; pros.push(`Dividende ${num(kz.dy, 1)} % pro Jahr`); }
  }
  // 4. ETFs und Rohstoffe
  if (it.cls === 'etf') {
    info++;
    const k = etfKat(it);
    if (it.ter != null && it.ter <= 0.2) { s += 0.3; pros.push(`Günstige Gebühr (${num(it.ter, 2)} % pro Jahr)`); }
    else if (it.ter != null && it.ter >= 0.6) { s -= 0.5; cons.push(`Teure Gebühr (${num(it.ter, 2)} % pro Jahr), es gibt günstigere ETFs auf ähnliche Märkte`); }
    if (k === 'aktien' && /welt|world|all.world|acwi|total/.test(fold([it.name, it.index, it.art].join(' '))) && h.w < 0.4) { s += 0.8; pros.push('Breiter Welt-ETF: gutes Fundament, das automatisch streut'); }
    else if (k === 'aktien' && h.w < 0.3) { s += 0.4; pros.push(`Streut über viele Firmen${it.index || it.art ? ' (' + (it.index || it.art) + ')' : ''}`); }
    if (k === 'themen' && h.w > 0.15) { s -= 0.6; cons.push('Themen-ETF mit grossem Anteil: schwankt stärker als ein breiter Markt'); }
  }
  if (cls === 'Rohstoffe') {
    info++;
    const cmdW = A.cls.filter(c => c.k === 'Rohstoffe').reduce((x, c) => x + c.w, 0);
    const gold = /gold/.test(fold(it.name));
    if (cmdW < 0.1 && gold) { s += 0.6; pros.push('Gold sichert ab: steigt oft, wenn Aktien fallen. 5 bis 10 % gelten als sinnvoller Anteil'); }
    if (cmdW > 0.2) { s -= 0.8; cons.push(`Rohstoffe machen ${pct0(cmdW, 0)} aus: mehr als die üblichen 5 bis 15 %`); }
  }
  // 5. Gewicht im Portfolio
  const isBroad = it.cls === 'etf' && etfKat(it) === 'aktien';
  if (!isBroad) {
    if (h.w > 0.25) { s -= 2; cons.push(`Klumpenrisiko: ${pct0(h.w, 0)} deines Portfolios in einem Titel`); }
    else if (h.w > 0.15) { s -= 1; cons.push(`Schon ${pct0(h.w, 0)} deines Portfolios`); }
    else if (h.w < 0.03 && s > 0) { s += 0.3; pros.push(`Noch kleine Position (${pct0(h.w, 1)})`); }
  }
  if (cls === 'Krypto' && h.w > 0.1) { s -= 1; cons.push(`Krypto mit ${pct0(h.w, 0)}: sehr starke Schwankungen, mehr als 5 bis 10 % ist riskant`); }
  // 6. Gewinn und Verlust seit Kauf
  if (h.plPct != null) {
    if (h.plPct > 100 && h.w > 0.1) { s -= 0.6; cons.push(`Schon ${sPct(h.plPct, 0)} im Plus: ein Teil der Gewinne mitzunehmen senkt das Risiko`); }
    else if (h.plPct < -35 && T && T.label === 'Abwärts') { s -= 0.4; cons.push(`${sPct(h.plPct, 0)} seit Kauf und weiter im Abwärtstrend`); }
  }
  // 7. Streuung im Portfolio
  const others = A.H.filter(x => x !== h && !x.cash);
  if (others.length >= 2) {
    const wsum = others.reduce((x, o) => x + o.w, 0) || 1;
    const avgR = others.reduce((x, o) => x + o.w * rho(h.rid, o.rid, h.it, o.it), 0) / wsum;
    h.avgR = avgR;
    if (avgR > 0.7) { s -= 0.4; cons.push(`Bewegt sich fast wie der Rest deines Portfolios (Korrelation ${num(avgR, 2)})`); }
    else if (avgR < 0.25) { s += 0.4; pros.push(`Streut gut: bewegt sich anders als der Rest (Korrelation ${num(avgR, 2)})`); }
  }
  if (it.man) notes.push(`Eigener Titel: Kurs von dir oder aus der Datei (${fmtDate(it.pdate)}), keine Live-Daten`);
  // Urteil
  const act = info === 0 ? 'hold' : s >= 1.6 ? 'buy' : s <= -2.4 ? 'sell' : s <= -1 ? 'trim' : 'hold';
  const sd = h.sd;
  let risk = riskLevel(sd);
  if (isStock && kz.pm != null && kz.pm < 0) risk = Math.min(5, risk + 1);
  if (h.w > 0.25 && !isBroad) risk = Math.min(5, risk + 1);
  let ch = 3;
  if (up != null) ch = up > 30 ? 5 : up > 15 ? 4 : up > 5 ? 3 : up > -5 ? 2 : 1;
  else if (P.m3 != null) ch = P.m3 > 20 ? 4 : P.m3 > 5 ? 3 : P.m3 > -10 ? 2 : 1;
  if (isStock && kz.rg != null && kz.rg > 20) ch = Math.min(5, ch + 1);
  if (cls === 'Krypto' || sd > 0.55) ch = Math.max(ch, 4);
  if (isBroad) ch = Math.max(2, Math.min(ch, 3));
  // konkrete Menge
  let move = null;
  const price = h.price, rateCHF = h.fx && h.fx.rate;
  const total = A.H.reduce((x, y) => x + y.value, 0);
  if (price > 0 && rateCHF > 0 && total > 0) {
    if (act === 'trim') { const tgt = Math.min(h.w, isBroad ? h.w : Math.max(0.1, Math.min(0.15, h.w * 0.7))); const chfAmt = (h.w - tgt) * total; if (chfAmt > 0) move = { dir: -1, chf: chfAmt, qty: chfAmt / (price * rateCHF), tgt }; }
    else if (act === 'sell') move = { dir: -1, chf: h.value, qty: h.qty, tgt: 0 };
    else if (act === 'buy') { const tgt = Math.min(isBroad ? 0.5 : 0.1, h.w + (isBroad ? 0.1 : 0.03)); const chfAmt = (tgt - h.w) * total; if (chfAmt > 0) move = { dir: 1, chf: chfAmt, qty: chfAmt / (price * rateCHF), tgt }; }
  }
  const head = headline(act, pros, cons);
  return { act, score: s, pros, cons, notes, head, risk, chance: ch, up, conf: Math.min(3, info), move };
}
function headline(act, pros, cons) {
  const t = x => x ? x.replace(/: /, ', ') : '';
  const p0 = t(pros[0]), p1 = t(pros[1]), c0 = t(cons[0]), c1 = t(cons[1]);
  if (act === 'buy') return `Nachkaufen. ${p0}.${p1 ? ' ' + p1 + '.' : ''}${c0 ? ' Im Auge behalten: ' + c0 + '.' : ''}`;
  if (act === 'sell') return `Abstossen. ${c0}.${c1 ? ' ' + c1 + '.' : ''}`;
  if (act === 'trim') return `Teilweise verkaufen. ${c0}.${p0 ? ' Ganz verkaufen musst du nicht, denn: ' + p0 + '.' : c1 ? ' ' + c1 + '.' : ''}`;
  if (!pros.length && !cons.length) return 'Halten. Zu wenig Daten für eine klarere Empfehlung.';
  return `Halten. ${p0 ? 'Dafür: ' + p0 + '.' : ''}${c0 ? ' Dagegen: ' + c0 + '.' : ''}`.replace('Halten.  ', 'Halten. ');
}

// ---------- Vorschläge
function candidates(owned) { return ITEMS.filter(it => !it.db && !it.list && !it.man && !owned.has(it.id) && it.cls !== 'fx' && it.q && it.q.p != null); }
function suggestRelated(A, only) {
  if (!A) return [];
  const owned = new Set(A.H.map(h => h.key));
  const best = {};
  const hs = only ? [only] : A.H.filter(h => !h.cash && h.it).slice(0, 10);
  for (const c of candidates(owned)) {
    const ci = PER ? PER.idx[c.id] : null;
    for (const h of hs) {
      const it = h.it; if (!it) continue;
      const hi = PER ? PER.idx[h.key] : null;
      const r = ci != null && hi != null && PER.m[hi][ci] != null ? PER.m[hi][ci] / 100 : null;
      const sameSub = it.sub && c.sub === it.sub && it.sub !== 'Sonstige' && c.cls === it.cls;
      const sameCl = ci != null && hi != null && PER.cluster && PER.cluster[hi] >= 0 && PER.cluster[hi] === PER.cluster[ci];
      if (!(sameSub || (r != null && r >= 0.55))) continue;
      const s = (0.3 + Math.sqrt(h.w)) * ((r != null ? Math.max(0, r) : 0.3) + (sameSub ? 0.35 : 0) + (sameCl ? 0.2 : 0));
      if (!best[c.id] || best[c.id].s < s) {
        const why = [];
        if (sameSub) why.push(`gleiche Branche (${it.sub})`);
        else if (sameCl) why.push(`gleiche Gruppe (${PER.clusterNames[PER.cluster[hi]]})`);
        if (r != null) why.push(`Korrelation ${num(r, 2)}`);
        best[c.id] = { it: c, s, src: it.name, head: `Wer ${it.name} hat, schaut oft auch auf ${c.name}.`, why: why.join(' · ') };
      }
    }
  }
  const list = Object.values(best).sort((a, b) => b.s - a.s);
  const per = {}, out = [];
  for (const x of list) { per[x.src] = (per[x.src] || 0) + 1; if (per[x.src] <= (only ? 4 : 2)) out.push(x); if (out.length >= 4) break; }
  return out;
}
function suggestBalance(A, n = 4, pool) {
  if (!A) return [];
  const owned = new Set(A.H.map(h => h.key));
  const secW = Object.fromEntries(A.sec.map(s => [s.k, s.w]));
  const regW = Object.fromEntries(A.reg.map(s => [s.k, s.w]));
  const v0 = A.vol;
  const list = [];
  for (const c of (pool || candidates(owned))) {
    const sdc = sdOf(c.id, c, false);
    const cov = covWith(A.H, c.id, c, sdc);
    const a = 0.05;
    const v1 = Math.sqrt(Math.max(0, (1 - a) * (1 - a) * v0 * v0 + 2 * (1 - a) * a * cov + a * a * sdc * sdc));
    const corrP = v0 > 0 && sdc > 0 ? cov / (v0 * sdc) : 0;
    const reg = regionOf(c), sec = c.sector || 'Sonstige';
    const gap = (secW[sec] ? 0 : 0.6) + (regW[reg] ? Math.max(0, 0.15 - regW[reg]) * 4 : 0.6);
    const r = rate({ it: c, w: 0, sd: sdc, rid: c.id, cash: false, value: 0, qty: 0, plPct: null }, A);
    const pen = r && r.act === 'sell' ? 2 : r && r.act === 'trim' ? 1 : r && r.act === 'buy' ? -0.3 : 0;
    list.push({ it: c, d: v1 - v0, corrP, sec, reg, rank: (v1 - v0) * 100 - gap * 0.25 + pen * 0.4, secMiss: !secW[sec], regLow: (regW[reg] || 0) < 0.1, rat: r });
  }
  list.sort((a, b) => a.rank - b.rank);
  const perSec = {}, out = [];
  for (const x of list) {
    const k = x.it.cls === 'stock' ? x.sec : x.it.cls + ':' + (x.it.cls === 'etf' ? etfKat(x.it) : '');
    perSec[k] = (perSec[k] || 0) + 1;
    if (perSec[k] > 1) continue;
    if (x.d >= 0) continue;
    const why = [];
    why.push(x.corrP < 0.15 ? `bewegt sich kaum mit deinem Portfolio (Korrelation ${num(x.corrP, 2)})` : `Korrelation mit deinem Portfolio ${num(x.corrP, 2)}`);
    if (x.it.cls === 'stock' && x.secMiss) why.push(`${x.sec} fehlt bisher`);
    if (x.regLow && !['Andere', 'Rohstoffe', 'Krypto'].includes(x.reg)) why.push(`wenig ${x.reg}`);
    out.push(Object.assign(x, { why: why.join(' · ') }));
    if (out.length >= n) break;
  }
  return out;
}
// Bausteine, die im Portfolio fehlen: breiter ETF, Schweiz, Anleihen, Gold
function suggestBlocks(A) {
  if (!A) return [];
  const owned = new Set(A.H.map(h => h.key));
  const clsW = Object.fromEntries(A.cls.map(c => [c.k, c.w]));
  const regW = Object.fromEntries(A.reg.map(c => [c.k, c.w]));
  const etfs = ITEMS.filter(it => it.cls === 'etf' && !it.list && it.q && it.q.p != null && !owned.has(it.id));
  const pick = (f, sort) => etfs.filter(f).sort(sort || ((a, b) => (b.aum || 0) - (a.aum || 0)))[0];
  const chFirst = (a, b) => (curOf(b) === 'CHF') - (curOf(a) === 'CHF') || (b.aum || 0) - (a.aum || 0);
  const out = [];
  const t = it => fold([it.name, it.index, it.art].join(' '));
  if ((clsW.ETFs || 0) < 0.2) {
    const w = pick(it => etfKat(it) === 'aktien' && /welt|world|all.world|acwi|total world/.test(t(it)), chFirst);
    if (w) out.push({ it: w, head: 'Fundament: ein breiter Welt-ETF', why: `Nur ${pct0(clsW.ETFs || 0, 0)} in ETFs. Ein Welt-ETF streut über tausende Firmen in vielen Ländern und senkt das Einzeltitel-Risiko.` });
  }
  if ((regW.Schweiz || 0) < 0.1) {
    const w = pick(it => /\bsmi\b|\bspi\b|swiss|schweiz/.test(t(it)) && etfKat(it) === 'aktien');
    if (w) out.push({ it: w, head: 'Heimmarkt Schweiz', why: `Nur ${pct0(regW.Schweiz || 0, 0)} Schweiz. Schweizer Titel in Franken dämpfen Wechselkurs-Schwankungen.` });
  }
  if ((clsW.Rohstoffe || 0) < 0.04) {
    const g = pick(it => etfKat(it) === 'rohstoffe' && /gold/.test(t(it)), chFirst) || ITEMS.find(it => it.cls === 'cmd' && /gold/i.test(it.name) && !owned.has(it.id));
    if (g) out.push({ it: g, head: 'Absicherung mit Gold', why: 'Gold bewegt sich oft anders als Aktien und hilft in Krisen. Üblich sind 5 bis 10 % Anteil.' });
  }
  if ((clsW.Anleihen || 0) < 0.05 && A.vol > 0.16) {
    const b = pick(it => etfKat(it) === 'anleihen', chFirst);
    if (b) out.push({ it: b, head: 'Ruhepol: Anleihen', why: `Dein Portfolio schwankt geschätzt ${num(A.vol * 100, 0)} % pro Jahr. Anleihen schwanken viel weniger und glätten das.` });
  }
  if ((regW['Schwellenländer'] || 0) < 0.03 && (regW.Asien || 0) < 0.08) {
    const e = pick(it => /schwellen|emerging/.test(t(it)));
    if (e) out.push({ it: e, head: 'Wachstum aus Schwellenländern', why: 'Kaum Schwellenländer im Portfolio. Ein breiter ETF bringt China, Indien, Taiwan und Brasilien dazu.' });
  }
  return out.slice(0, 4);
}
// Ergänzungen zu einer einzelnen Position: ähnlich (harmoniert) und anders (streut)
function suggestFor(h, A) {
  const rel = suggestRelated(A, h).slice(0, 3);
  const owned = new Set(A.H.map(x => x.key));
  const pool = candidates(owned).filter(c => {
    if (c.cls === 'stock' && c.sector === (h.it && h.it.sector)) return false;
    const r = rho(h.rid, c.id, h.it, c);
    return r < 0.3;
  });
  const div = pool.map(c => ({ it: c, r: rho(h.rid, c.id, h.it, c), rat: rate({ it: c, w: 0, sd: sdOf(c.id, c, false), rid: c.id, value: 0, qty: 0, plPct: null }, A) }))
    .filter(x => !x.rat || x.rat.act !== 'sell')
    .sort((a, b) => (a.r - b.r) + ((b.rat && b.rat.score) || 0) * -0.05 + ((a.rat && a.rat.score) || 0) * 0.05);
  const seen = {}, out = [];
  for (const x of div) { const k = x.it.cls === 'stock' ? x.it.sector : x.it.cls + etfKat(x.it); if (seen[k]) continue; seen[k] = 1; out.push(x); if (out.length >= 3) break; }
  return { rel, div: out };
}

// ---------- Hype und Abwärtstrend
function heatOf(h) {
  const it = h.it; if (!it || h.cash) return null;
  const P = perfOf(it), T = it.trend || {};
  const c = it.q && it.q.c;
  const nc = newsCount(it);
  const ad = (it.tags || []).includes('adaptive');
  const hot = (P.m1 || 0) * 0.6 + (c || 0) * 0.8 + (T.label === 'Aufwärts' ? 4 : T.label === 'Abwärts' ? -4 : 0) + (T.rsi ? (T.rsi - 50) / 5 : 0) + Math.min(6, nc * 1.5) + (ad ? 3 : 0);
  return { hot, m1: P.m1, m3: P.m3, c, nc, ad, T, fromHi: P.fromHi, reason: it.reason };
}
function hypeLists(A) {
  const L = A.H.filter(h => !h.cash && h.it).map(h => Object.assign({ h }, heatOf(h))).filter(x => x.hot != null);
  const up = L.filter(x => x.hot > 5 && ((x.m1 || 0) > 2 || (x.T && x.T.label === 'Aufwärts') || x.nc >= 2 || (x.c || 0) > 2.5)).sort((a, b) => b.hot - a.hot).slice(0, 5);
  const upSet = new Set(up.map(x => x.h.key));
  const down = L.filter(x => !upSet.has(x.h.key) && ((x.T && x.T.label === 'Abwärts') || (x.m1 || 0) < -6 || (x.m3 || 0) < -15)).sort((a, b) => a.hot - b.hot).slice(0, 5);
  return { up, down };
}

// ---------- Darstellung
const $app = document.getElementById('app');
const view = document.getElementById('view');
function donut(parts, size = 168, inner, opts = {}) {
  const r = 15.9155, C = 100; let acc = 0;
  const sw = opts.sw || 6.2;
  const arcs = parts.filter(p => p.w > 0).map((p, i) => {
    const len = Math.max(0, p.w * C - (parts.length > 1 ? 0.5 : 0));
    const s = `<circle class="dn-arc" data-i="${i}" r="${r}" cx="21" cy="21" fill="none" stroke="${p.c}" stroke-width="${sw}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(25 - acc).toFixed(2)}" style="--d:${i * 40}ms"><title>${esc(p.k)} ${pct0(p.w)}</title></circle>`;
    acc += p.w * C; return s;
  }).join('');
  return `<svg class="donut" viewBox="0 0 42 42" width="${size}" height="${size}" role="img" aria-label="${esc(opts.label || 'Aufteilung')}"><circle r="${r}" cx="21" cy="21" fill="none" stroke="var(--surface-2)" stroke-width="${sw}"/>${arcs}${inner || ''}</svg>`;
}
function stack(parts) {
  return `<span class="stk">${parts.map(p => `<i style="width:${(p.w * 100).toFixed(2)}%;background:${p.c}" title="${esc(p.k)} ${pct0(p.w)}"></i>`).join('')}</span>`;
}
const ICON = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="m4 15 5-5 4 4 7-8"/><path d="M15 6h5v5"/>',
  down: '<path d="m4 8 5 5 4-4 7 8"/><path d="M15 18h5v-5"/>',
  flame: '<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2.2-4.8.3 1.5 1 2.4 2 2.8C10.6 8.6 11 5.6 12 3Z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  alert: '<path d="M12 4 2.5 20h19Z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  shield: '<path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8Z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
};
const ico = (k, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
function emptyHtml() {
  return `<div class="pf-empty">
    <div class="pe-art" aria-hidden="true">${donut([{ k: 'a', w: .38, c: '#2563EB' }, { k: 'b', w: .22, c: '#7C3AED' }, { k: 'c', w: .16, c: '#D97706' }, { k: 'd', w: .14, c: '#DC2626' }, { k: 'e', w: .1, c: '#0D9488' }], 140)}</div>
    <h2>Dein Portfolio als Ganzes analysieren</h2>
    <p>Trag deine Aktien, ETFs, Rohstoffe, Kryptos und dein Bargeld ein. Die Seite rechnet alles in Franken um, zeigt dir die Aufteilung, wie riskant und wie gut gestreut du bist, und gibt zu jeder Position eine klare Empfehlung mit Begründung.</p>
    <ol class="pe-steps"><li><b>Depot importieren</b> aus der CSV-Datei deines Brokers, oder einzeln eintragen.</li><li><b>Übersicht lesen</b> Aufteilung, Kenndaten, was gerade läuft und was fällt.</li><li><b>Positionen prüfen</b> nachkaufen, halten oder abstossen, mit Gründen und Links.</li></ol>
    <div class="pe-btns"><button class="pbtn primary big" data-act="bulk" type="button">CSV-Datei importieren</button><button class="pbtn big" data-act="add" type="button">Einzeln hinzufügen</button><button class="pbtn big" data-act="example" type="button">Beispiel-Portfolio laden</button></div>
    <p class="pe-lock"><svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Deine Positionen bleiben nur auf diesem Gerät gespeichert. Die CSV-Datei wird nur in deinem Browser gelesen.</p>
  </div>`;
}
function riskWord(vol) { return vol < 0.08 ? 'Tief' : vol < 0.14 ? 'Mässig' : vol < 0.2 ? 'Mittel' : vol < 0.3 ? 'Hoch' : 'Sehr hoch'; }
function kpiHtml(R, A) {
  const val = R.rows.filter(r => r.value != null);
  const chg = val.reduce((s, r) => s + (r.chg || 0), 0);
  const prevT = val.reduce((s, r) => s + (r.prevValue || 0), 0);
  const chgPct = prevT > 0 ? chg / prevT * 100 : null;
  const withCost = R.rows.filter(r => r.pl != null);
  const pl = withCost.reduce((s, r) => s + r.pl, 0);
  const costT = withCost.reduce((s, r) => s + r.costV, 0);
  const plPct = costT > 0 ? pl / costT * 100 : null;
  const nSec = A.H.filter(h => !h.cash).length;
  const plats = new Set(R.rows.map(r => r.p.plat)).size;
  const sc = A.score, scCol = sc >= 75 ? 'good' : sc >= 55 ? 'ok' : sc >= 35 ? 'mid' : 'bad';
  const rw = riskWord(A.vol);
  const tiles = [
    `<div class="pk total"><span>Gesamtwert</span><b>${chf(R.total, 0)}<small>CHF</small></b><small>${fxNote(R)}</small></div>`,
    `<div class="pk ${dir(chg)}"><span>Heute</span><b>${sChf(chg, 0)}<small>CHF</small></b><small class="${dir(chgPct)}">${fmtPct(chgPct)}</small></div>`,
    `<div class="pk ${withCost.length ? dir(pl) : ''}"><span>Gewinn / Verlust</span><b>${withCost.length ? sChf(pl, 0) + '<small>CHF</small>' : '–'}</b><small>${withCost.length ? `${sPct(plPct, 1)} seit Kauf` : 'Einstandspreis eintragen'}</small></div>`,
    window.MBPV ? window.MBPV.tile(R) : '',
    `<button class="pk tone-${scCol} pk-btn" type="button" data-tab="risk"><span>Diversifikation</span><b>${sc}<small>von 100</small></b><small>${A.effN >= 1 ? 'effektiv ' + num(A.effN, 1) + ' Titel' : ''}</small></button>`,
    `<button class="pk risk-${rw === 'Tief' || rw === 'Mässig' ? 'lo' : rw === 'Mittel' ? 'mid' : 'hi'} pk-btn" type="button" data-tab="risk"><span>Risiko</span><b>${rw}</b><small>schwankt ca. ±${num(A.vol * 100, 0)} % pro Jahr</small></button>`,
    `<div class="pk chance"><span>Chance</span><b>${A.upside != null ? sPct(A.upside, 0) : A.m1 != null ? sPct(A.m1, 1) : '–'}</b><small>${A.upside != null ? `Kursziele der Analysten (${pct0(A.upCover, 0)} abgedeckt)` : A.m1 != null ? 'letzter Monat' : 'zu wenig Daten'}</small></div>`,
    `<div class="pk"><span>Positionen</span><b>${nSec}${A.H.length - nSec ? `<small>+ ${A.H.length - nSec} Bargeld</small>` : ''}</b><small>auf ${plats} Plattform${plats === 1 ? '' : 'en'}</small></div>`,
  ];
  return `<div class="pf-kpis">${tiles.filter(Boolean).join('')}</div>`;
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
  const inner = `<text x="21" y="19.4" text-anchor="middle" class="dn-k" id="dnK">${ui.dim === 'pos' ? 'Gesamt' : esc(big ? (big.k.length > 16 ? big.k.slice(0, 15) + '…' : big.k) : '')}</text><text x="21" y="24.6" text-anchor="middle" class="dn-v" id="dnV">${ui.dim === 'pos' ? esc(chf(R.total, 0)) : big ? pct0(big.w, 0) : ''}</text><text x="21" y="28.4" text-anchor="middle" class="dn-s" id="dnS">${ui.dim === 'pos' ? 'CHF' : big ? esc(chf(big.v, 0) + ' CHF') : ''}</text>`;
  return `<div class="pcard bdc">
    <div class="pc-h"><h2>Aufteilung</h2><div class="seg-ctl dims" id="dims" role="group" aria-label="Aufteilung nach">${DIMS.map(([k, l]) => `<button type="button" data-d="${k}" aria-pressed="${k === ui.dim}">${l}</button>`).join('')}</div></div>
    <div class="bd" data-total="${esc(chf(R.total, 0))}" data-dim="${ui.dim}">
      <div class="bd-d">${donut(parts, 300, inner, { sw: 7.4 })}</div>
      <ul class="bd-l">${parts.map((p, i) => `<li data-i="${i}" data-k="${esc(p.k)}" data-w="${pct0(p.w, 1)}" data-v="${esc(chf(p.v, 0))}"><i style="background:${p.c}"></i><span class="k">${esc(p.k)}</span><span class="bar"><i style="width:${(p.w / (big.w || 1) * 100).toFixed(1)}%;background:${p.c}"></i></span><b>${pct0(p.w)}</b><span class="v">${chf(p.v, 0)}</span></li>`).join('')}</ul>
    </div>
    <div class="bd-all">${DIMS.filter(([k]) => k !== ui.dim && k !== 'pos').map(([k, l]) => `<button type="button" class="bd-row" data-d="${k}"><span>${l}</span>${stack(groupBy(R.rows, k))}</button>`).join('')}</div>
  </div>`;
}
const ratChip = (r, sm) => r ? `<span class="rat ${ACT[r.act][1]}${sm ? ' sm' : ''}">${ACT[r.act][0]}</span>` : '';
function moverRow(x, kind) {
  const h = x.h, it = h.it;
  const bits = [];
  if (x.m1 != null) bits.push(`<span class="${dir(x.m1)}">${sPct(x.m1, 1)}</span> 1 Monat`);
  if (x.c != null) bits.push(`<span class="${dir(x.c)}">${fmtPct(x.c)}</span> heute`);
  const why = [];
  if (x.T && x.T.label) why.push(x.T.label === 'Aufwärts' ? 'Aufwärtstrend' : x.T.label === 'Abwärts' ? 'Abwärtstrend' : 'seitwärts');
  if (x.T && x.T.rsi != null && (x.T.rsi >= 70 || x.T.rsi <= 30)) why.push(`RSI ${x.T.rsi}`);
  if (x.nc) why.push(`${x.nc} Schlagzeile${x.nc === 1 ? '' : 'n'} in 3 Tagen`);
  if (x.ad) why.push('gerade oft in den News');
  if (kind === 'down' && x.fromHi != null && x.fromHi < -10) why.push(`${num(-x.fromHi, 0)} % unter dem Jahreshoch`);
  return `<button type="button" class="mv ${kind}" data-open="${esc(h.key)}">
    ${badge(it, 'sm')}
    <span class="mv-n"><b>${esc(it.name)}</b><small>${why.map(esc).join(' · ') || esc(label(it))}</small></span>
    ${spark(it.q && it.q.spark, it.q && it.q.prev, 64, 26)}
    <span class="mv-p">${bits.slice(0, 1).join('')}<small>${pct0(h.w, 1)} Anteil</small></span>
  </button>`;
}
function hypeHtml(A) {
  const { up, down } = hypeLists(A);
  return `<div class="pf-two">
    <div class="pcard hype"><div class="pc-h"><h2>${ico('flame', 'hot')}Im Hype</h2><span class="note">steigt, Trend nach oben, viel in den News</span></div>
      ${up.length ? `<div class="mvs">${up.map(x => moverRow(x, 'up')).join('')}</div>` : '<p class="note">Gerade läuft keine deiner Positionen auffällig stark.</p>'}</div>
    <div class="pcard slump"><div class="pc-h"><h2>${ico('down', 'cold')}Im Abwärtstrend</h2><span class="note">fällt seit Wochen oder unter den Durchschnitten</span></div>
      ${down.length ? `<div class="mvs">${down.map(x => moverRow(x, 'down')).join('')}</div>` : '<p class="note">Keine deiner Positionen ist gerade klar im Abwärtstrend.</p>'}</div>
  </div>`;
}
function todoHtml(A) {
  const H = A.H.filter(h => h.rat);
  const order = { sell: 0, trim: 1, buy: 2, hold: 3 };
  const act = H.filter(h => h.rat.act !== 'hold').sort((a, b) => order[a.rat.act] - order[b.rat.act] || b.w - a.w);
  const cnt = k => H.filter(h => h.rat.act === k).length;
  return `<div class="pcard todo">
    <div class="pc-h"><h2>Handlungsbedarf</h2><button type="button" class="lnk" data-tab="pos">Alle Positionen</button></div>
    <div class="todo-c">${['buy', 'hold', 'trim', 'sell'].map(k => `<span class="tc ${ACT[k][1]}"><b>${cnt(k)}</b>${ACT[k][0]}</span>`).join('')}</div>
    ${act.length ? `<ul class="todo-l">${act.slice(0, 6).map(h => `<li><button type="button" data-open="${esc(h.key)}">${badge(h.it, 'xs')}<span class="tl-n"><b>${esc(h.name)}</b><small>${esc(h.rat.head.replace(/^(Nachkaufen|Abstossen|Teilweise verkaufen|Halten)\.\s*/, ''))}</small></span>${ratChip(h.rat, true)}</button></li>`).join('')}</ul>` : '<p class="note">Alles im grünen Bereich: für keine Position eine klare Kauf- oder Verkaufsempfehlung.</p>'}
    <p class="note disc">Rechnerische Einschätzung aus Kursen, Analysten, Kennzahlen und deiner Aufteilung. Keine Anlageberatung.</p>
  </div>`;
}
const SORTS = [['value', 'Wert'], ['rat', 'Empfehlung'], ['chg', 'Heute'], ['pl', 'Gewinn / Verlust'], ['name', 'Name'], ['plat', 'Plattform']];
function sortRows(rs, A) {
  const s = rs.slice();
  const ratOf = r => { const h = A && A.H.find(x => x.key === r.key); return h && h.rat ? { sell: 0, trim: 1, buy: 2, hold: 3 }[h.rat.act] : 9; };
  const by = { value: (a, b) => (b.value || 0) - (a.value || 0), chg: (a, b) => (pctChg(b) ?? -1e9) - (pctChg(a) ?? -1e9), pl: (a, b) => (b.plPct ?? -1e9) - (a.plPct ?? -1e9),
    name: (a, b) => a.name.localeCompare(b.name, 'de'), plat: (a, b) => a.p.plat.localeCompare(b.p.plat, 'de') || (b.value || 0) - (a.value || 0),
    rat: (a, b) => ratOf(a) - ratOf(b) || (b.value || 0) - (a.value || 0) }[ui.sort];
  return s.sort(by);
}
const pctChg = r => r.cash ? null : r.it && r.it.q.c != null ? r.it.q.c : null;
function posRow(r, A) {
  const it = r.it;
  const h = A && A.H.find(x => x.key === r.key);
  const av = r.cash ? `<span class="av cash" aria-hidden="true">${esc(r.p.cash === 'CHF' ? 'Fr' : r.p.cash === 'EUR' ? '€' : r.p.cash === 'USD' ? '$' : r.p.cash === 'GBP' ? '£' : r.p.cash.slice(0, 2))}</span>` : it ? badge(it) : '<span class="av" style="--b:#94A3B8" aria-hidden="true">?</span>';
  const sub = r.cash ? `${qtyFmt(r.p.qty)} ${esc(r.p.cash)}` : `${qtyFmt(r.p.qty)} × ${r.price != null ? fmtP(r.price, it) : '–'} ${esc(normCur(r.cur).cur)}`;
  const tag = it && !r.cash ? `<span class="ctag c-${esc(classOf(it).toLowerCase())}">${esc(it.cls === 'etf' ? 'ETF' : it.man ? 'eigener' : classOf(it) === 'Aktien' ? 'Aktie' : classOf(it))}</span>` : '';
  const main = r.cash ? `<span class="pn"><b>Bargeld ${esc(r.p.cash)}</b><small>${sub}</small></span>`
    : `<span class="pn"><b>${esc(r.lbl)}${tag}${window.MBPT ? window.MBPT.rowTag(r.key) : ''}${window.MBPIN ? window.MBPIN.rowTag(r.key, it) : ''}</b><small>${esc(r.name)}${it ? '' : ' · Kursdaten laden …'}${r.p.date ? ' · seit ' + fmtDate(r.p.date) : ''}</small>${viaLine(r)}</span>`;
  const c = pctChg(r);
  const x = !r.cash && IX && IX.byKey[r.key];
  return `<div class="pr${r.p.ex ? ' ex' : ''}" data-uid="${esc(r.p.uid)}"${r.cash ? '' : ` data-open="${esc(r.key)}"`} tabindex="0">
    ${av}
    ${main}
    <span class="pplat"><span class="chip-pl">${esc(r.p.plat)}</span></span>
    ${r.cash ? '<span class="psp"></span>' : spark(it && it.q.spark, it && it.q.prev)}
    <span class="pv"><b>${chf(r.value)}</b><small>${r.cash ? '' : sub}</small></span>
    <span class="pw"><b>${pct0(r.w)}</b><span class="wbar"><i style="width:${Math.min(100, r.w * 100 * 2).toFixed(1)}%"></i>${x && x.v > 0 && IX.total > 0 ? `<i class="via" style="width:${Math.min(100, x.v / IX.total * 100 * 2).toFixed(1)}%"></i>` : ''}</span>${x && x.v > 0 && IX.total > 0 ? `<small class="via-t">+${pct0(x.v / IX.total)} via ETF</small>` : ''}</span>
    <span class="pc ${dir(c)}">${r.cash ? '<span class="muted">–</span>' : fmtPct(c)}</span>
    <span class="ppl ${dir(r.pl)}">${r.pl != null ? `<b>${sChf(r.pl)}</b><small>${sPct(r.plPct, 1)}</small>` : '<span class="muted">–</span>'}</span>
    <span class="prat">${h && h.rat ? ratChip(h.rat) : ''}</span>
    <button class="pedit" type="button" data-edit="${esc(r.p.uid)}" aria-label="${esc(r.name)} bearbeiten"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg></button>
  </div>`;
}
// Anteile, die zusätzlich über ETFs gehalten werden (aus der Durchleuchtung)
let IX = null;
function viaLine(r) {
  if (r.cash || !IX) return '';
  if (r.it && r.it.cls === 'etf') { const e = IX.etf[r.key]; return e ? `<small class="via-l etf">${ico('layers')}antippen: ${e.n ? num(e.n, 0) + ' Firmen' : 'Bestand'} durchleuchtet</small>` : ''; }
  const x = IX.byKey[r.key];
  if (!x || !(x.v > 0)) return '';
  const q = r.price > 0 && r.fx.rate ? x.v / (r.price * r.fx.rate) : null;
  return `<small class="via-l">${ico('layers')}<span class="via-q">+${q != null ? qtyFmt(+q.toPrecision(q >= 10 ? 3 : 2)) + ' Stk.' : esc(chf(x.v, 0)) + ' CHF'}</span> über ${x.via.map(v => esc(v.name)).join(', ')}${q != null ? ` · zusammen ${qtyFmt(+(r.p.qty + q).toPrecision(4))} Stk.` : ''}</small>`;
}
function onlyViaHtml() {
  if (!IX || !IX.only.length) return '';
  return `<div class="pcard plist via-only"><div class="pc-h"><h2>Nur über deine ETFs <span class="cnt">${IX.only.length}</span></h2><button type="button" class="lnk" data-tab="look">Ganze Durchleuchtung</button></div>
    <p class="note">Diese Firmen hältst du nicht direkt, aber über deine ETFs, umgerechnet in Stück. Orange = indirekt über ETFs.</p>
    <div class="vo-l">${IX.only.map(f => {
      const it = f.it, rate = it ? toCHF(curOf(it)).rate : null, q = it && it.q && it.q.p > 0 && rate ? f.v / (it.q.p * rate) : null;
      return `<div class="vo"${it ? ` data-look="${esc(it.id)}"` : ''}>${it ? badge(it, 'sm') : '<span class="av sm" style="--b:#EA580C" aria-hidden="true">' + esc(initials(f.name)) + '</span>'}
        <span class="pn"><b>${esc(it ? label(it) : f.name)}</b><small>${esc(f.name)} · über ${f.via.map(v => esc(v.name)).join(', ')}</small></span>
        <span class="vo-q">${q != null ? '≈ ' + qtyFmt(+q.toPrecision(q >= 10 ? 3 : 2)) + ' Stk.' : ''}</span>
        <span class="pv"><b>${chf(f.v, 0)}</b><small>CHF</small></span><span class="pw"><b>${pct0(f.w)}</b></span></div>`;
    }).join('')}</div></div>`;
}
function listHtml(R, A) {
  IX = window.MBPX && A ? window.MBPX.indirect(A) : null;
  return `<div class="pcard plist">
    <div class="pc-h"><h2>Positionen <span class="cnt">${R.rows.length}</span></h2>
      <label class="sortl">Sortieren <select class="select" id="sort">${SORTS.map(([k, l]) => `<option value="${k}"${k === ui.sort ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <p class="note">Tipp: Tippe auf eine Position für Empfehlung, Kennzahlen, Ergänzungen, Quartalszahlen und Reddit. Bei ETFs siehst du dort die Durchleuchtung. <span class="via-k">Orange</span> = zusätzlich über deine ETFs gehalten.</p>
    <div class="pr-cols" aria-hidden="true"><span></span><span>Titel</span><span>Plattform</span><span>Verlauf</span><span>Wert CHF</span><span>Anteil</span><span>Heute</span><span>Gewinn / Verlust</span><span>Empfehlung</span><span></span></div>
    <div class="pr-body">${sortRows(R.rows, A).map(r => posRow(r, A)).join('')}</div>
    <div class="add-rows"><button class="pbtn add-row" data-act="add" type="button">${ico('plus')}Weitere Position</button><button class="pbtn add-row" data-act="bulk" type="button">${ico('file')}CSV importieren</button></div>
  </div>` + onlyViaHtml();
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
  const lbl = A.score >= 75 ? 'Breit gestreut' : A.score >= 55 ? 'Ordentlich gestreut' : A.score >= 35 ? 'Etwas einseitig' : 'Stark konzentriert';
  const nH = A.H.length;
  const parts = [
    ['Konzentration', A.s1, `Effektive Anzahl Titel <b>${num(A.effN, 1)}</b> von ${nH}${A.etfW > 0.05 ? ` · ${pct0(A.etfW, 0)} in breiten ETFs` : ''}`, 'Herfindahl-Index über die Gewichte: 1 geteilt durch die Summe der quadrierten Anteile. 10 gleich grosse Positionen ergeben 10, eine riesige und neun kleine viel weniger. Breite Aktien-ETFs geben Zusatzpunkte, weil sie selbst über viele Firmen streuen.'],
    ['Branchen', A.s2, `<b>${num(A.effS, 1)}</b> effektive Bereiche · grösster ${esc(A.sec[0] ? A.sec[0].k : '–')}`, 'Gleiche Rechnung über die Branchen deiner Wertpapiere. Ab etwa 5 effektiven Branchen gibt es volle Punkte.'],
    ['Regionen', A.s3, `<b>${num(A.effR, 1)}</b> effektive Regionen · grösste ${esc(A.reg[0] ? A.reg[0].k : '–')}`, 'USA, Schweiz, Europa, Asien, Welt-ETFs, Krypto, Rohstoffe und Bargeld zählen als Regionen.'],
    ['Diversifikationseffekt', A.s4, `Schwankung <b>${num(A.vol * 100, 1)}&nbsp;%</b> statt ${num(A.avg * 100, 1)}&nbsp;% pro Jahr · <b>${A.effect >= 0 ? '−' : '+'}${num(Math.abs(A.effect) * 100, 0)} %</b>`, 'Geschätzte Jahresschwankung deines Portfolios aus Wochenrenditen und Korrelationen, verglichen mit dem gewichteten Durchschnitt der Einzeltitel. Je weniger sich deine Titel gemeinsam bewegen, desto grösser der Effekt.'],
  ];
  const W = warnings(A, R);
  const icoW = { bad: '!', warn: '!', info: 'i', ok: '✓' };
  return `<div class="pcard div">
    <div class="pc-h"><h2>Diversifikation</h2><span class="note">${PER ? `Korrelation ${PER.key === 'max' ? 'seit ' + esc(PER.from || '') : esc(PER.key.replace('j', ' Jahre').replace('1 Jahre', '1 Jahr'))}` : 'ohne Korrelationsdaten'}</span></div>
    <div class="dv-top">${gaugeHtml(A.score)}<div class="dv-t"><b class="dv-l">${lbl}</b><p>Aus Konzentration, Branchen, Regionen und wie stark sich deine Titel gemeinsam bewegen.</p></div></div>
    <ul class="dv-parts">${parts.map(([k, s, t, h]) => `<li><div class="dv-ph"><span>${k}</span><span class="dv-pts">${Math.round(s * 100)}</span></div><span class="dv-bar"><i style="width:${(s * 100).toFixed(0)}%"></i></span><div class="dv-pt">${t}</div><details><summary>So gerechnet</summary><p>${h}</p></details></li>`).join('')}</ul>
    <ul class="dv-warn">${W.map(([k, t]) => `<li class="${k}"><i aria-hidden="true">${icoW[k]}</i><span>${esc(t)}</span></li>`).join('')}</ul>
    ${A.inKorr < nH && PER ? `<p class="note">${nH - A.inKorr} von ${nH} Positionen ohne Korrelationsdaten, dort ist die Schätzung grober.</p>` : ''}
  </div>`;
}
function riskMap(A) {
  // Risiko (Schwankung) gegen Chance pro Position, Kreisgrösse = Anteil
  const H = A.H.filter(h => !h.cash && h.rat);
  if (!H.length) return '';
  const W = 560, Hh = 330, pad = 40;
  const x = v => pad + (v - 0.5) / 5 * (W - pad * 2);
  const y = v => Hh - pad - (v - 0.5) / 5 * (Hh - pad * 2);
  const jit = {};
  const dots = H.map((h, i) => {
    const k = h.rat.risk + ':' + h.rat.chance; jit[k] = (jit[k] || 0) + 1;
    const n = jit[k] - 1, ang = n * 2.4, rr = n ? 9 + n * 3 : 0;
    const cx = x(h.rat.risk) + Math.cos(ang) * rr, cy = y(h.rat.chance) + Math.sin(ang) * rr;
    const r = 5 + Math.sqrt(h.w) * 26;
    return `<g class="rm-d" data-open="${esc(h.key)}" tabindex="0" role="button" aria-label="${esc(h.name)}: Risiko ${RISK_TXT[h.rat.risk]}, Chance ${CHANCE_TXT[h.rat.chance]}"><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${colorFor(h.it)}" fill-opacity=".78" stroke="var(--surface)" stroke-width="1.5"/><text x="${cx.toFixed(1)}" y="${(cy + r + 11).toFixed(1)}" text-anchor="middle">${esc(label(h.it))}</text></g>`;
  }).join('');
  return `<div class="pcard rmap"><div class="pc-h"><h2>Risiko und Chance pro Position</h2><span class="note">Kreisgrösse = Anteil · antippen für Details</span></div>
    <svg viewBox="0 0 ${W} ${Hh}" class="rm" role="img" aria-label="Risiko und Chance">
      <rect x="${x(3)}" y="${pad}" width="${x(5.5) - x(3)}" height="${y(3) - pad}" class="q q-hl"/><rect x="${pad}" y="${pad}" width="${x(3) - pad}" height="${y(3) - pad}" class="q q-gl"/>
      <rect x="${x(3)}" y="${y(3)}" width="${x(5.5) - x(3)}" height="${Hh - pad - y(3)}" class="q q-hr"/><rect x="${pad}" y="${y(3)}" width="${x(3) - pad}" height="${Hh - pad - y(3)}" class="q q-ok"/>
      <text x="${W - pad}" y="${pad - 10}" text-anchor="end" class="ql">lukrativ, aber riskant</text><text x="${pad}" y="${pad - 10}" class="ql">lukrativ und ruhig</text>
      <text x="${W - pad}" y="${Hh - pad + 16}" text-anchor="end" class="ql">riskant, wenig Chance</text><text x="${pad}" y="${Hh - pad + 16}" class="ql">ruhig, wenig Chance</text>
      <text x="${W / 2}" y="${Hh - 6}" text-anchor="middle" class="ax">Risiko →</text><text x="12" y="${Hh / 2}" text-anchor="middle" class="ax" transform="rotate(-90 12 ${Hh / 2})">Chance →</text>
      ${dots}
    </svg></div>`;
}
function riskTable(A) {
  const H = A.H.filter(h => !h.cash);
  const total = A.H.reduce((s, h) => s + h.value, 0);
  return `<div class="pcard"><div class="pc-h"><h2>Was ein schlechtes Jahr kosten könnte</h2></div>
    <p class="note">Grobe Schätzung aus den Schwankungen: In etwa einem von zwanzig Jahren fällt ein Portfolio wie deines um diesen Betrag oder mehr.</p>
    <div class="bad-y"><b class="down">−${chf(total * Math.min(0.95, 1.65 * A.vol), 0)} CHF</b><span>ca. −${num(Math.min(95, 165 * A.vol), 0)} % von ${chf(total, 0)} CHF</span></div>
    <ul class="rk-l">${H.slice(0, 12).map(h => { const lv = riskLevel(h.sd); return `<li><button type="button" data-open="${esc(h.key)}">${badge(h.it, 'xs')}<span class="k">${esc(h.name)}</span><span class="lv l${lv}">${[1, 2, 3, 4, 5].map(i => `<i${i <= lv ? ' class="on"' : ''}></i>`).join('')}</span><span class="v">±${num(h.sd * 100, 0)} %</span></button></li>`; }).join('')}</ul>
  </div>`;
}
function sugCard(x, kind) {
  const it = x.it;
  const r = x.rat;
  let body = '';
  if (kind === 'rel') body = `<p class="sg-r">${esc(x.head)}</p><p class="sg-w">${esc(x.why)}</p>`;
  else if (kind === 'bal') body = `<p class="sg-r">Mit 5 % ${esc(it.name)} sinkt die geschätzte Schwankung von ${num(currentA.vol * 100, 1)} % auf ${num((currentA.vol + x.d) * 100, 1)} %.</p><p class="sg-w">${esc(x.why.charAt(0).toUpperCase() + x.why.slice(1))}</p>`;
  else body = `<p class="sg-r"><b>${esc(x.head)}</b></p><p class="sg-w">${esc(x.why)}</p>`;
  return `<div class="sg" style="--b:${colorFor(it)}">
    <div class="sg-h">${badge(it, 'sm')}<span class="sg-n"><b>${esc(it.name)}</b><small>${esc(label(it))} · ${esc(it.cls === 'etf' ? (it.art || 'ETF') : it.sub || it.sector || '')}</small></span>${r ? ratChip(r, true) : ''}</div>
    ${body}
    <div class="sg-f">${kind === 'bal' ? `<span class="sg-d up">${num(x.d * 100, 1).replace('-', '−')} Pp. Schwankung</span>` : '<span></span>'}<span class="sg-b"><a class="pbtn sm ghost" href="${it.cls === 'etf' ? 'etfs.html' : 'kurse.html'}#${encodeURIComponent(it.id)}">Ansehen</a><button class="pbtn sm" type="button" data-prefill="${esc(it.id)}">Hinzufügen</button></span></div>
  </div>`;
}
let currentA = null;
function sugHtml(A) {
  const blocks = suggestBlocks(A), bal = suggestBalance(A), rel = suggestRelated(A);
  const cmdPool = ITEMS.filter(it => !it.list && (it.cls === 'cmd' || (it.cls === 'etf' && etfKat(it) === 'rohstoffe')) && it.q && it.q.p != null && !A.H.some(h => h.key === it.id));
  const cmd = suggestBalance(A, 3, cmdPool);
  const etfPool = ITEMS.filter(it => it.cls === 'etf' && !it.list && etfKat(it) !== 'rohstoffe' && it.q && it.q.p != null && !A.H.some(h => h.key === it.id));
  const etf = suggestBalance(A, 3, etfPool);
  const sec = (t, note, list, kind, cls) => list.length ? `<div class="pcard sgc ${cls || ''}"><div class="pc-h"><h2>${t}</h2></div><p class="note">${note}</p><div class="sgs">${list.map(x => sugCard(x, kind)).join('')}</div></div>` : '';
  return sec('Bausteine, die fehlen', 'Grundbausteine eines breit gestreuten Portfolios, die bei dir noch fehlen oder klein sind.', blocks, 'blk', 'c1')
    + sec('Würde ausgleichen', 'Titel, die sich anders bewegen als dein Portfolio. Gerechnet mit 5 % Anteil.', bal, 'bal', 'c2')
    + sec('ETFs, die streuen', 'Fonds mit vielen Titeln auf einmal, ausgewählt nach dem Effekt auf deine Schwankung.', etf, 'bal', 'c3')
    + sec('Rohstoffe als Gegengewicht', 'Gold, Silber, Öl und Rohstoff-ETFs bewegen sich oft anders als Aktien.', cmd, 'bal', 'c4')
    + sec('Passt zu dem, was du hast', 'Ähnliche Titel. Achtung: Sie streuen dein Risiko kaum, sondern verstärken deine Schwerpunkte.', rel, 'rel', 'c5')
    + '<p class="note pad">Vorschläge sind rein rechnerisch aus Kursverlauf, Branche und Analystendaten. Keine Anlageberatung.</p>';
}
function heldItems(R) { return R.rows.filter(r => r.it && !r.it.man).map(r => r.it); }
function eventsHtml(R) {
  const held = heldItems(R);
  const names = new Set(held.map(i => i.name)), ids = new Set(held.map(i => i.id)), news = new Set(held.map(i => i.news || i.name));
  const today = M.keyZ(new Date());
  const ev = ((NEWS && NEWS.events) || []).filter(e => e.k === 'earnings' && e.d >= today && ((e.w && names.has(e.w)) || ids.has(e.tk) || ids.has(e.id))).sort((a, b) => a.d.localeCompare(b.d)).slice(0, 10);
  const nw = ((NEWS && NEWS.news) || []).filter(n => n.w && (news.has(n.w) || names.has(n.w))).sort((a, b) => b.t - a.t).slice(0, 14);
  const byName = {}; for (const i of held) { byName[i.name] = i; byName[i.news || i.name] = i; }
  const dayLbl = iso => { const d = new Date(iso + 'T12:00:00Z'); return `${M.wd(d)} ${M.fmtDay.format(d)}`; };
  const open = it => it ? ` data-open="${esc(it.id)}"` : '';
  return `<div class="pf-two">
    <div class="pcard"><div class="pc-h"><h2>Quartalszahlen deiner Titel</h2></div>
      ${ev.length ? `<ul class="pf-ev">${ev.map(e => { const it = byName[e.w] || BYID[e.tk] || BYID[e.id]; return `<li><button type="button"${open(it)}><span class="ev-d">${esc(dayLbl(e.d))}</span>${it ? badge(it, 'xs') : ''}<span class="ev-t"><b>${esc(e.title)}</b><small>${esc(e.sub || 'Quartalszahlen')}</small></span></button></li>`; }).join('')}</ul>` : '<p class="note">In den nächsten Tagen melden keine deiner Titel Zahlen (das Briefing kennt US-Termine).</p>'}
      <a class="lnk" href="./">Alle Termine im Briefing</a></div>
    <div class="pcard"><div class="pc-h"><h2>Schlagzeilen zu deinen Titeln</h2></div>
      ${nw.length ? `<ul class="news">${nw.map(n => { const u = M.safeUrl(n.url); return `<li><span class="note">${esc(n.w)} · ${M.fmtHM.format(new Date(n.t * 1000))} · ${esc(n.src)}</span>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<span>${esc(n.title)}</span>`}</li>`; }).join('')}</ul>` : '<p class="note">Gerade keine Schlagzeilen zu deinen Titeln.</p>'}</div>
  </div>`;
}
let openGroup = null;
const isFriday = () => { const d = new Intl.DateTimeFormat('en-US', { timeZone: M.ZRH, weekday: 'short' }).format(new Date()); return d === 'Fri' || d === 'Sat' || d === 'Sun'; };
function tabsHtml(A) {
  const nAct = A ? A.H.filter(h => h.rat && h.rat.act !== 'hold').length : 0;
  const cur = groupOf(ui.tab);
  const badgeOf = k => k === 'pos' && nAct ? `<span class="pt-n">${nAct}</span>` : k === 'week' && isFriday() ? '<span class="pt-n new">neu</span>' : '';
  const bar = GROUPS.map(g => {
    const on = g === cur, sub = on ? (g.items.find(x => x[0] === ui.tab) || g.items[0]) : null;
    const n = g.items.reduce((s, x) => s + (badgeOf(x[0]) ? 1 : 0), 0);
    return `<button type="button" role="tab" class="pt t-${g.color} pt-g" data-pgroup="${g.id}" aria-selected="${on}" aria-haspopup="menu" aria-expanded="${openGroup === g.id}">` +
      `<span class="pt-tx"><span>${g.label}</span>${sub && sub[0] !== g.items[0][0] ? `<small>${esc(sub[1])}</small>` : ''}</span>${!on && n ? '<i class="pt-dot" aria-hidden="true"></i>' : ''}` +
      `<svg class="pt-car" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`;
  }).join('');
  const g = GROUPS.find(x => x.id === openGroup);
  const pop = g ? `<div class="pt-pop" role="menu" aria-label="${esc(g.label)}" data-for="${g.id}">${g.items.map(([k, l, c, d]) =>
    `<button type="button" role="menuitem" class="pt-it" style="--t:var(--pc-${c})" data-tab="${k}" aria-current="${k === ui.tab}"><i aria-hidden="true"></i><span><b>${esc(l)}${badgeOf(k)}</b><small>${esc(d)}</small></span></button>`).join('')}</div>` : '';
  return `<div class="ptabs" role="tablist" aria-label="Bereiche">${bar}</div>${pop}`;
}
function placePop() {
  const tb = document.getElementById('tabs'); const pop = tb.querySelector('.pt-pop'); if (!pop) return;
  const b = tb.querySelector(`[data-pgroup="${pop.dataset.for}"]`); if (!b) return;
  const wr = tb.getBoundingClientRect(), br = b.getBoundingClientRect();
  const w = Math.min(320, wr.width);
  pop.style.left = Math.max(0, Math.min(br.left - wr.left, wr.width - w)) + 'px';
  pop.style.width = w + 'px';
}
function setGroupMenu(id) {
  openGroup = id;
  const tb = document.getElementById('tabs');
  tb.innerHTML = tabsHtml(currentA);
  placePop();
  if (id) { const f = tb.querySelector('.pt-pop [aria-current="true"]') || tb.querySelector('.pt-pop .pt-it'); if (f) f.focus({ preventScroll: true }); }
}
let lastR = null;
function render() {
  merge();
  PER = period();
  const R = rows(); lastR = R;
  const tabs = document.getElementById('tabs');
  if (!store.positions.length) {
    tabs.innerHTML = '';
    view.innerHTML = emptyHtml() + (BASIS ? '' : '<div class="stale">Die Kursdaten fehlen gerade. Lade die Seite in ein paar Minuten neu.</div>');
    renderStamp();
    return;
  }
  const A = analyse(R); currentA = A;
  needChunks(R);
  tabs.innerHTML = tabsHtml(A); placePop();
  const stale = BASIS ? '' : '<div class="stale">Die Kursdaten fehlen gerade, Werte sind unvollständig.</div>';
  let h = exampleBanner() + stale;
  if (!A) h += listHtml(R, A);
  else if (ui.tab === 'ov') h += (isFriday() && window.MBPS ? window.MBPS.weekTeaser(R, A) : '') + kpiHtml(R, A) + `<div class="pf-ovg">${breakdownHtml(R)}${todoHtml(A)}</div>` + (window.MBPT ? window.MBPT.ovHtml(A) : '') + (window.MBPIN ? window.MBPIN.ovHtml(A) : '') + hypeHtml(A);
  else if (ui.tab === 'day') h += window.MBPS ? window.MBPS.dayHtml(R, A) : '';
  else if (ui.tab === 'week') h += window.MBPS ? window.MBPS.weekHtml(R, A) : '';
  else if (ui.tab === 'buy') h += window.MBPN ? window.MBPN.html(A) : '';
  else if (ui.tab === 'perf') h += window.MBPV ? window.MBPV.html(R) : '';
  else if (ui.tab === 'pos') h += listHtml(R, A);
  else if (ui.tab === 'risk') h += `<div class="pf-ovg">${divHtml(A, R)}<div class="pf-col">${riskMap(A)}${riskTable(A)}</div></div>`;
  else if (ui.tab === 'look') h += window.MBPX ? window.MBPX.html(R) : '';
  else if (ui.tab === 'ins') h += window.MBPIN ? window.MBPIN.html(A) : '';
  else if (ui.tab === 'add') h += sugHtml(A);
  else if (ui.tab === 'ev') h += eventsHtml(R);
  view.innerHTML = `<div class="pview" data-v="${ui.tab}">${h}</div>`;
  if (ui.tab === 'perf' && window.MBPV) window.MBPV.mount(view);
  renderStamp();
  if (window.MBPD && window.MBPD.isOpen()) window.MBPD.refresh();
  document.dispatchEvent(new CustomEvent('mbpf:render'));
}
function renderStamp() {
  const el = document.getElementById('stamp');
  if (KURSE && KURSE.generated) {
    const g = new Date(KURSE.generated); const mins = Math.round((Date.now() - g) / 60000);
    el.textContent = `Kurse Stand ${M.stampOf(g / 1000)}` + (mins > 90 ? '' : ` · vor ${Math.max(0, mins)} Min.`) + ' · nur auf diesem Gerät gespeichert';
  } else if (BASIS === null && KURSE === null) el.textContent = 'Kurse werden geladen …';
  else el.textContent = 'Keine aktuellen Kurse · nur auf diesem Gerät gespeichert';
}
// Details der Datenbank-Titel nachladen (Analysten, Trend, Kennzahlen)
function needChunks(R) {
  if (!DB) return;
  const ks = new Set();
  for (const r of R.rows) if (r.it && r.it.db && !CHUNK[chunkOf(r.it.id)]) ks.add(chunkOf(r.it.id));
  for (const k of ks) {
    if (CHUNK_LOADING[k]) continue;
    CHUNK_LOADING[k] = M.getJSON(`db/b${k}.json`).then(d => { CHUNK[k] = (d && d.items) || {}; if (!busy()) render(); });
  }
}

// Kreis: beim Zeigen auf ein Stück den Wert in der Mitte zeigen
function hiSlice(bd, i) {
  const li = i == null ? null : bd.querySelector(`.bd-l li[data-i="${i}"]`);
  bd.querySelectorAll('.dn-arc').forEach(a => a.classList.toggle('dim', i != null && a.dataset.i !== String(i)));
  bd.querySelectorAll('.bd-l li').forEach(l => l.classList.toggle('on', l === li));
  const K = bd.querySelector('#dnK'), V = bd.querySelector('#dnV'), S = bd.querySelector('#dnS');
  if (!K) return;
  if (li) { const k = li.dataset.k; K.textContent = k.length > 16 ? k.slice(0, 15) + '…' : k; V.textContent = li.dataset.w; S.textContent = li.dataset.v + ' CHF'; }
  else if (bd.dataset.dim === 'pos') { K.textContent = 'Gesamt'; V.textContent = bd.dataset.total; S.textContent = 'CHF'; }
  else { const f = bd.querySelector('.bd-l li'); if (f) { K.textContent = f.dataset.k.length > 16 ? f.dataset.k.slice(0, 15) + '…' : f.dataset.k; V.textContent = f.dataset.w; S.textContent = f.dataset.v + ' CHF'; } }
}
view.addEventListener('pointerover', e => {
  const bd = e.target.closest('.bd'); if (!bd) return;
  const a = e.target.closest('.dn-arc, .bd-l li');
  hiSlice(bd, a ? a.dataset.i : null);
});
view.addEventListener('pointerleave', () => { const bd = view.querySelector('.bd'); if (bd) hiSlice(bd, null); }, true);

// ---------- Meldungen und Bestätigung
let toastT = null;
function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3400);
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

// ---------- Export / Import (Sicherung als JSON)
function doExport() {
  const data = { app: 'morgenbriefing-portfolio', v: 2, exported: new Date().toISOString(), positions: store.positions, platforms: store.platforms };
  if (window.MBTB) data.tagebuch = window.MBTB.dump();
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `portfolio-${M.keyZ(new Date())}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`${store.positions.length} Positionen gesichert.`);
}
function doImport(file) {
  const rd = new FileReader();
  rd.onload = () => {
    let d = null;
    try { d = JSON.parse(rd.result); } catch (e) { d = null; }
    const list = d && Array.isArray(d.positions) ? d.positions : Array.isArray(d) ? d : null;
    if (!list) { toast('Diese Datei ist keine Portfolio-Sicherung. Für Broker-Dateien nimm «CSV importieren».'); return; }
    const ok = list.filter(validPos).map(p => cleanPos(Object.assign({}, p, { uid: uid() })));
    if (!ok.length) { toast('In der Datei sind keine gültigen Positionen.'); return; }
    const apply = replace => {
      store.positions = replace ? ok : store.positions.concat(ok);
      for (const p of (d.platforms || [])) rememberPlat(p);
      for (const p of ok) rememberPlat(p.plat);
      const nt = d.tagebuch && window.MBTB ? window.MBTB.load(d.tagebuch) : 0;
      save(); render(); toast(`${ok.length} Positionen geladen${nt ? `, ${nt} Tagebuch-Einträge` : ''}.`);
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
const KIND_OPTS = ['stock', 'etf', 'cmd', 'crypto', 'bond', 'other'];
function openForm(opts = {}) {
  const pos = opts.uid ? store.positions.find(p => p.uid === opts.uid) : null;
  fs.uid = pos ? pos.uid : null;
  fs.mode = pos ? (pos.cash ? 'cash' : pos.man ? 'man' : 'sec') : (opts.mode || 'sec');
  fs.id = pos && pos.id ? pos.id : opts.id || null;
  const plat = pos ? pos.plat : (store.platforms[0] || 'Swissquote');
  const knownPlat = store.platforms.concat(PLATFORMS).includes(plat);
  const it = fs.id ? BYID[fs.id] : null;
  const m = pos && pos.man ? pos.man : { n: opts.q || '', k: 'etf', cur: 'CHF' };
  form.innerHTML = `
    <div class="fm-h"><h2 id="dlgTitle">${pos ? 'Position bearbeiten' : 'Position hinzufügen'}</h2><button type="button" class="close" data-x aria-label="Schliessen">✕</button></div>
    ${pos ? '' : `<div class="seg-ctl fm-mode" role="group" aria-label="Art"><button type="button" data-m="sec" aria-pressed="${fs.mode === 'sec'}">Aus der Liste</button><button type="button" data-m="man" aria-pressed="${fs.mode === 'man'}">Eigener Titel</button><button type="button" data-m="cash" aria-pressed="${fs.mode === 'cash'}">Bargeld</button></div>`}
    <div class="fm-sec"${fs.mode === 'sec' ? '' : ' hidden'}>
      <label class="fld"><span>Titel</span>
        <div class="ac">
          <input class="search" id="fQ" type="search" placeholder="Aktie, ETF, Rohstoff, Krypto: Name, Kürzel oder ISIN" role="combobox" aria-expanded="false" aria-controls="acList" aria-autocomplete="list" value="${it ? esc(it.name) : ''}">
          <div class="ac-list" id="acList" role="listbox" hidden></div>
        </div>
      </label>
      <div class="fm-chips" id="fChips">${['ETF', 'Gold', 'Silber', 'Öl', 'S&P 500', 'SMI', 'World', 'Bitcoin'].map(c => `<button type="button" class="chip" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="fm-pick" id="fPick">${pickHtml(it)}</div>
    </div>
    <div class="fm-man"${fs.mode === 'man' ? '' : ' hidden'}>
      <p class="note">Für alles, was nicht in der Liste ist, z. B. ein Fonds oder eine Anleihe. Den Kurs trägst du selbst ein und aktualisierst ihn bei Bedarf.</p>
      <label class="fld"><span>Name</span><input class="search" id="mN" maxlength="80" placeholder="z. B. UBS ETF MSCI World Socially Responsible" value="${esc(m.n)}"></label>
      <div class="fm-row">
        <label class="fld"><span>Art</span><select class="select" id="mK">${KIND_OPTS.map(k => `<option value="${k}"${m.k === k ? ' selected' : ''}>${KIND[k]}</option>`).join('')}</select></label>
        <label class="fld"><span>ISIN <em>optional</em></span><input class="search" id="mI" maxlength="12" placeholder="z. B. CH0012345678" value="${esc(m.isin || '')}"></label>
      </div>
      <div class="fm-row">
        <label class="fld"><span>Aktueller Kurs</span><input class="search" id="mP" inputmode="decimal" placeholder="Kurs pro Stück" value="${pos && pos.price ? esc(String(pos.price)) : ''}"></label>
        <label class="fld"><span>Währung</span><select class="select" id="mC">${['CHF', 'USD', 'EUR', 'GBP', 'JPY', 'HKD', 'CAD', 'AUD', 'SEK', 'NOK', 'DKK'].map(c => `<option${m.cur === c ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
      </div>
    </div>
    <div class="fm-cash"${fs.mode === 'cash' ? '' : ' hidden'}>
      <label class="fld"><span>Währung</span><div class="seg-ctl" id="fCur" role="group" aria-label="Währung">${CASH_CUR.map(c => `<button type="button" data-c="${c}" aria-pressed="${(pos && pos.cash ? pos.cash : 'CHF') === c}">${c}</button>`).join('')}</div></label>
    </div>
    <div class="fm-row">
      <label class="fld"><span id="qtyLbl">${fs.mode === 'cash' ? 'Betrag' : 'Anzahl'}</span><input class="search" id="fQty" inputmode="decimal" placeholder="${fs.mode === 'cash' ? 'z. B. 2500' : 'z. B. 10 oder 0.05'}" value="${pos ? esc(String(pos.qty)) : ''}"></label>
      <label class="fld"><span>Plattform</span><select class="select" id="fPlat">${platOptions(plat)}</select></label>
    </div>
    <label class="fld" id="fOtherWrap"${knownPlat ? ' hidden' : ''}><span>Name der Plattform</span><input class="search" id="fOther" maxlength="40" placeholder="z. B. Cornèrtrader" value="${knownPlat ? '' : esc(plat)}"></label>
    <div class="fm-row fm-opt"${fs.mode === 'cash' ? ' hidden' : ''}>
      <label class="fld"><span>Einstandspreis pro Stück <em>optional</em></span><div class="inp-suf"><input class="search" id="fCost" inputmode="decimal" placeholder="Kaufpreis" value="${pos && pos.cost ? esc(String(pos.cost)) : ''}"><span id="fCostCur">${esc(fs.mode === 'man' ? m.cur : it ? normCur(curOf(it)).cur : '')}</span></div></label>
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
    <p class="note fm-note">Wird nur auf diesem Gerät gespeichert. Kommastellen sind erlaubt, z. B. für Krypto, Gold oder Bruchteile von Aktien.</p>`;
  if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
  wireForm();
  const first = fs.mode === 'sec' && !fs.id ? form.querySelector('#fQ') : fs.mode === 'man' && !m.n ? form.querySelector('#mN') : form.querySelector('#fQty');
  setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) { /* egal */ } }, 60);
}
function kindTxt(it) {
  if (it.cls === 'etf') return [it.art || 'ETF', it.ter != null ? 'Gebühr ' + num(it.ter, 2) + ' %' : ''].filter(Boolean).join(' · ');
  if (it.cls === 'cmd') return 'Rohstoff' + (it.einheit ? ' · ' + it.einheit : '');
  if (it.cls === 'crypto') return 'Krypto';
  return regionOf(it) + ' · ' + (it.sub || it.sector || '');
}
function pickHtml(it) {
  if (!it) return '';
  const fx = toCHF(curOf(it));
  return `${badge(it, 'sm')}<span class="pk-n"><b>${esc(it.name)}</b><small>${esc(label(it))} · ${esc(kindTxt(it))}</small></span><span class="pk-p"><b>${fmtP(it.q.p, it)} ${esc(normCur(curOf(it)).cur)}</b><small class="${dir(it.q.c)}">${fmtPct(it.q.c)}</small></span>${fx.est && fx.cur !== 'CHF' ? '<small class="pk-fx">Wechselkurs geschätzt</small>' : ''}`;
}
const SYN = { 'öl': ['oil', 'brent', 'wti', 'erdöl', 'crude'], 'gold': ['gold'], 'silber': ['silver', 'silber'], 'world': ['world', 'welt', 'acwi', 'all-world'], 'smi': ['smi', 'swiss'], 's&p 500': ['s&p 500', 's&p500'] };
function search(q, n = 8) {
  const f = fold(q).trim();
  if (!f) return [];
  if (/^[a-z]{2}[a-z0-9]{9}\d$/.test(f) && ISIN[f.toUpperCase()]) return [ISIN[f.toUpperCase()]];
  const etfOnly = f === 'etf' || f === 'etfs';
  const terms = SYN[f] ? SYN[f].map(fold) : [f];
  const scored = [];
  for (const it of ITEMS) {
    if (it.man) continue;
    if (etfOnly) { if (it.cls === 'etf') scored.push([-(it.aum || 0) / 1e4, it]); continue; }
    const n = fold(it.name), l = fold(label(it)), id = fold(it.id), s = fold(it.short), ix = fold(it.index);
    let sc = -1;
    for (const t of terms) {
      let x = -1;
      if (l === t || id === t) x = 0;
      else if (l.startsWith(t) || id.startsWith(t)) x = 1;
      else if (n.startsWith(t)) x = 2;
      else if (n.split(/[\s\-&.]+/).some(w => w.startsWith(t))) x = 3;
      else if (n.includes(t) || id.includes(t) || (s && s.includes(t)) || (ix && ix.includes(t))) x = 4;
      if (x >= 0 && (sc < 0 || x < sc)) sc = x;
    }
    if (sc >= 0) scored.push([sc + (it.cls === 'fx' ? 3 : 0) + (it.db || it.list ? 0.5 : 0) - (it.cls === 'etf' || it.cls === 'cmd' ? 0.2 : 0) - (it.aum ? Math.min(0.3, it.aum / 2000) : 0), it]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name, 'de')).slice(0, n).map(x => x[1]);
}
function acRow(it, i, act, owned) {
  const k = it.cls === 'etf' ? 'ETF' : it.cls === 'cmd' ? 'Rohstoff' : it.cls === 'crypto' ? 'Krypto' : it.cls === 'fx' ? 'Devisen' : 'Aktie';
  return `<div class="ac-it" role="option" id="ac${i}" data-id="${esc(it.id)}" aria-selected="${i === act}">${badge(it, 'sm')}<span class="ac-n"><b>${esc(it.name)}</b><small><span class="ctag c-${esc(classOf(it).toLowerCase())}">${k}</span>${esc(label(it))} · ${esc(kindTxt(it))}</small></span><span class="ac-p">${fmtP(it.q.p, it)} <small>${esc(normCur(curOf(it)).cur)}</small>${owned.has(it.id) ? '<small class="ac-own">hast du</small>' : ''}</span></div>`;
}
function wireForm() {
  const $ = s => form.querySelector(s);
  const qI = $('#fQ'), list = $('#acList');
  let hits = [], act = -1;
  const owned = new Set(store.positions.map(p => p.id));
  const draw = () => {
    if (!hits.length) { qI.setAttribute('aria-expanded', 'false'); list.innerHTML = qI.value.trim() ? '<div class="ac-none">Nichts gefunden. <button type="button" class="lnk" data-toman>Als eigenen Titel eintragen</button></div>' : ''; list.hidden = !qI.value.trim(); return; }
    list.innerHTML = hits.map((it, i) => acRow(it, i, act, owned)).join('');
    list.hidden = false; qI.setAttribute('aria-expanded', 'true');
    if (act >= 0) qI.setAttribute('aria-activedescendant', 'ac' + act); else qI.removeAttribute('aria-activedescendant');
  };
  const choose = id => {
    const it = BYID[id]; if (!it) return;
    fs.id = id; qI.value = it.name; hits = []; act = -1; list.hidden = true; qI.setAttribute('aria-expanded', 'false');
    $('#fPick').innerHTML = pickHtml(it);
    $('#fCostCur').textContent = normCur(curOf(it)).cur;
    $('#fErr').textContent = '';
    $('#fQty').focus();
  };
  const setMode = m => {
    fs.mode = m;
    const mode = form.querySelector('.fm-mode');
    if (mode) for (const x of mode.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.m === fs.mode));
    $('.fm-sec').hidden = fs.mode !== 'sec'; $('.fm-cash').hidden = fs.mode !== 'cash'; $('.fm-man').hidden = fs.mode !== 'man'; $('.fm-opt').hidden = fs.mode === 'cash';
    $('#qtyLbl').textContent = fs.mode === 'cash' ? 'Betrag' : 'Anzahl';
    $('#fQty').placeholder = fs.mode === 'cash' ? 'z. B. 2500' : 'z. B. 10 oder 0.05';
    $('#fCostCur').textContent = fs.mode === 'man' ? $('#mC').value : fs.id && BYID[fs.id] ? normCur(curOf(BYID[fs.id])).cur : '';
    $('#fErr').textContent = '';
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
    list.addEventListener('pointerdown', e => {
      const o = e.target.closest('.ac-it'); if (o) { e.preventDefault(); choose(o.dataset.id); return; }
      if (e.target.closest('[data-toman]')) { e.preventDefault(); $('#mN').value = qI.value.trim(); setMode('man'); $('#mP').focus(); }
    });
    $('#fChips').addEventListener('click', e => { const c = e.target.closest('[data-chip]'); if (!c) return; qI.value = c.dataset.chip; fs.id = null; $('#fPick').innerHTML = ''; hits = search(c.dataset.chip, c.dataset.chip === 'ETF' ? 12 : 8); act = hits.length ? 0 : -1; draw(); qI.focus(); });
  }
  const mode = form.querySelector('.fm-mode');
  if (mode) mode.addEventListener('click', e => { const b = e.target.closest('button[data-m]'); if (b) setMode(b.dataset.m); });
  $('#mC').addEventListener('change', () => { if (fs.mode === 'man') $('#fCostCur').textContent = $('#mC').value; });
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
      toast(`${p && p.cash ? 'Bargeld ' + p.cash : p && p.man ? p.man.n : (BYID[p && p.id] || { name: p && p.id }).name} gelöscht.`);
    });
  }
  form.onsubmit = e => {
    e.preventDefault();
    const err = $('#fErr');
    const qty = parseNum($('#fQty').value);
    let plat = $('#fPlat').value;
    if (plat === '__other') plat = $('#fOther').value.trim();
    if (fs.mode === 'sec' && !fs.id) { err.textContent = 'Bitte zuerst einen Titel aus der Liste wählen, oder oben «Eigener Titel».'; qI && qI.focus(); return; }
    let man = null, price = null;
    if (fs.mode === 'man') {
      const n = $('#mN').value.trim();
      price = parseNum($('#mP').value);
      if (!n) { err.textContent = 'Bitte einen Namen eingeben.'; $('#mN').focus(); return; }
      if (price == null || isNaN(price) || price <= 0) { err.textContent = 'Bitte den aktuellen Kurs pro Stück eingeben.'; $('#mP').focus(); return; }
      const isin = $('#mI').value.trim().toUpperCase();
      if (isin && !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) { err.textContent = 'Die ISIN hat 12 Zeichen, z. B. CH0012345678. Oder leer lassen.'; $('#mI').focus(); return; }
      if (isin && ISIN[isin]) { fs.mode = 'sec'; fs.id = ISIN[isin].id; toast(`Gefunden: ${ISIN[isin].name}, mit Live-Kursen.`); }
      else man = { n, k: $('#mK').value, cur: $('#mC').value, isin: isin || undefined };
    }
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
      pos = man ? { man, price, pdate: M.keyZ(new Date()), qty, plat } : { id: fs.id, qty, plat };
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
function setTab(t) {
  if (!TABS.some(x => x[0] === t)) return;
  openGroup = null;
  ui.tab = t; save(); render(); window.scrollTo({ top: 0 });
  const tb = document.getElementById('tabs'); if (tb && tb.getBoundingClientRect().top < 0) tb.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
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
  ui.tab = 'ov';
  save(); render(); window.scrollTo(0, 0); toast('Beispiel-Portfolio geladen. Oben kannst du es wieder entfernen.');
}
function openDetail(key) { if (!window.MBPD) return; const it = BYID[key]; window.MBPD.open(key, it && it.cls === 'etf' ? 'look' : undefined); }
$app.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (a) {
    const act = a.dataset.act;
    if (act !== 'add' && act !== 'example') setMenu(false);
    if (act === 'add') openForm({ mode: 'sec' });
    else if (act === 'bulk') { if (window.MBPI) window.MBPI.open(); }
    else if (act === 'example') loadExample();
    else if (act === 'clear-example') { store.positions = store.positions.filter(p => !p.ex); save(); render(); toast('Beispiel entfernt.'); }
    else if (act === 'export') { if (!store.positions.length) toast('Noch nichts zum Sichern.'); else doExport(); }
    else if (act === 'import') fileIn.click();
    else if (act === 'clear') {
      if (!store.positions.length) { toast('Es sind keine Positionen gespeichert.'); return; }
      confirmBar(`Wirklich alle ${store.positions.length} Positionen auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen. Tipp: vorher sichern.`, [
        { label: 'Sichern', run: () => { doExport(); } },
        { label: 'Ja, alles löschen', danger: true, run: () => { store.positions = []; save(); render(); toast('Alle Positionen gelöscht.'); } }]);
    }
    return;
  }
  const gb = e.target.closest('[data-pgroup]'); if (gb) { setGroupMenu(openGroup === gb.dataset.pgroup ? null : gb.dataset.pgroup); return; }
  const tb = e.target.closest('[data-tab]'); if (tb) { setTab(tb.dataset.tab); return; }
  const ed = e.target.closest('[data-edit]'); if (ed) { openForm({ uid: ed.dataset.edit }); return; }
  const pf = e.target.closest('[data-prefill]'); if (pf) { openForm({ mode: 'sec', id: pf.dataset.prefill }); return; }
  const d = e.target.closest('button[data-d]'); if (d) { ui.dim = d.dataset.d; save(); render(); return; }
  if (e.target.closest('a')) return;
  const lk = e.target.closest('[data-look]');
  if (lk) { const it = BYID[lk.dataset.look]; if (it) location.href = (it.cls === 'etf' ? 'etfs.html' : 'kurse.html') + '#' + encodeURIComponent(it.id); return; }
  const op = e.target.closest('[data-open]');
  if (op) { openDetail(op.dataset.open); return; }
  const row = e.target.closest('.pr');
  if (row) { const p = store.positions.find(x => x.uid === row.dataset.uid); if (p) openForm({ uid: p.uid }); }
});
$app.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const op = e.target.closest('.pr[data-open], g[data-open]');
  if (op && e.target === op) { e.preventDefault(); openDetail(op.dataset.open); }
});
document.getElementById('tabs').addEventListener('keydown', e => {
  if (e.key === 'Escape' && openGroup) { const g = openGroup; setGroupMenu(null); const b = document.querySelector(`#tabs [data-pgroup="${g}"]`); if (b) b.focus(); return; }
  if (openGroup && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const its = [...document.querySelectorAll('#tabs .pt-it')], i = its.indexOf(document.activeElement);
    const n = its[(i + (e.key === 'ArrowDown' ? 1 : its.length - 1) + its.length) % its.length]; if (n) n.focus();
    return;
  }
  if (e.key === 'ArrowDown' && e.target.closest('[data-pgroup]')) { e.preventDefault(); setGroupMenu(e.target.closest('[data-pgroup]').dataset.pgroup); return; }
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const i = GROUPS.indexOf(groupOf(ui.tab)), g = GROUPS[(i + (e.key === 'ArrowRight' ? 1 : GROUPS.length - 1)) % GROUPS.length];
  setTab(g.items[0][0]); const b = document.querySelector(`#tabs [data-pgroup="${g.id}"]`); if (b) b.focus();
});
document.addEventListener('click', e => { if (openGroup && e.target.isConnected && !e.target.closest('#tabs')) setGroupMenu(null); });
window.addEventListener('resize', placePop);
$app.addEventListener('change', e => { if (e.target.id === 'sort') { ui.sort = e.target.value; save(); render(); } });

const busy = () => dlg.open || (window.MBPI && window.MBPI.isOpen());
function loadDb() {
  return M.getJSON('datenbank.json').then(d => { if (!d) return; DB = d; if (!busy()) render(); else merge(); });
}
function load(first) {
  const jobs = [M.getJSON('kurse.json'), M.getJSON('etf.json'), M.getJSON('rohstoffe.json')];
  if (first) jobs.push(M.getJSON('kurse-basis.json'), M.getJSON('korrelation.json'), M.getJSON('data.json'));
  loadDb();
  if (first) Promise.all([M.getJSON('fundamental.json'), M.getJSON('screener.json')]).then(([f, s]) => { FUND = f; SCR = s ? { med: s.med || {} } : null; if (!busy()) render(); });
  if (first) M.getJSON('etf-liste.json').then(d => { if (!d) return; ETFL = d; if (!busy()) render(); else merge(); });
  return Promise.all(jobs).then(([k, e, c, b, kr, d]) => {
    if (k) KURSE = k;
    if (e) ETF = e;
    if (c) CMD = c;
    if (first) { BASIS = b || false; KORR = kr; NEWS = d; }
    if (!KURSE) KURSE = false;
    if (busy()) { merge(); return; }
    render();
  });
}
// Schnittstelle für den CSV-Import (portfolio-import.js) und die Detailansicht (portfolio-detail.js)
window.MBPF = {
  items: () => ITEMS, byId: id => BYID[id], byIsin: i => ISIN[i], search, curOf, normCur, regionOf, classOf, etfKat, toCHF, parseNum, uid, fold, badge, colorFor, kindTxt, acRow,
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
  // für die Detailansicht
  analysis: () => currentA, lastRows: () => lastR, perfOf, upside, suggestFor, rho, sdOf, riskLevel, RISK_TXT, CHANCE_TXT, ACT, ratChip, sectorMed,
  fund: () => FUND, news: () => NEWS, chf, sChf, pct0, sPct, qtyFmt, fmtDate, openForm, ico, KIND,
  toast, render,
  // für Tages-/Wochenübersicht (portfolio-zusammenfassung.js) und Neukäufe (portfolio-neukauf.js)
  candidates, covWith, rate, newsCount, heatOf, label, isFriday, events: () => (NEWS && NEWS.events) || [], allNews: () => (NEWS && NEWS.news) || [],
  vol: () => currentA && currentA.vol, initials,
};
load(true);
setInterval(renderStamp, 30000);
setInterval(() => { if (!document.hidden) load(false); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && KURSE !== null) load(false); });
window.addEventListener('storage', e => { if (e.key === KEY) { try { const s = JSON.parse(e.newValue || 'null'); if (s && Array.isArray(s.positions)) { store.positions = s.positions.filter(validPos).map(cleanPos); render(); } } catch (x) { /* egal */ } } });
})();
