// Portfolio: Depot aus dem CSV-Export eines Brokers importieren (oder eingefügten Text). Läuft nur im Browser.
(function () {
'use strict';
const M = window.MB, P = window.MBPF;
if (!M || !P) return;
const { esc, label, fmtP } = M;
const fold = P.fold;

const dlg = document.getElementById('imp'), body = document.getElementById('impBody');
const S = { stage: 'in', text: '', file: '', table: null, map: null, rows: [], skipped: [], plat: null, other: '', replace: false, err: '' };

// ---------- Zahlen
const NUM_RE = /[+\-−]?\d{1,3}(?:['’  ]\d{3})+(?:[.,]\d+)?|[+\-−]?\d+(?:[.,]\d+)?/g;
function toNum(s) {
  if (s == null) return null;
  let t = String(s).replace(/−/g, '-').replace(/[A-Za-z$€£%\s'’  ]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!t || t === '-' || !/\d/.test(t)) return null;
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (c >= 0) {
    const parts = t.split(',');
    t = parts.length > 2 || (parts[1].length === 3 && !/^[+-]?0$/.test(parts[0])) ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (d >= 0 && t.split('.').length > 2) t = t.replace(/\./g, '');
  const v = parseFloat(t);
  return isFinite(v) ? v : null;
}
function numsIn(line) {
  const out = []; let m; NUM_RE.lastIndex = 0;
  while ((m = NUM_RE.exec(line))) {
    const v = toNum(m[0]); if (v == null) continue;
    const after = line.slice(m.index + m[0].length, m.index + m[0].length + 2);
    out.push({ v: Math.abs(v), pct: /^\s?%/.test(after) });
  }
  return out;
}
const ISIN_RE = /\b([A-Z]{2}[A-Z0-9]{9}\d)\b/;
const CUR_RE = /\b(CHF|USD|EUR|GBP|GBX|GBp|JPY|HKD|CAD|AUD|SEK|NOK|DKK|SGD|CNY)\b/;

// ---------- Titel finden
const STOP = new Set('USD CHF EUR GBP JPY HKD CNY AG SA INC CORP CO LTD PLC NV SE ETF ETC ADR KAUF BUY SELL TOTAL WERT GESAMT DEPOT CASH AKTIEN AKTIE STK PCS ISIN OK THE AND FOR ALL NEW ONE ON OFF PL GV KURS PREIS MARKT HEUTE TAG YTD MAX MIN DE CH US EU IN AM PM NOW HOLD ACC DIST UCITS'.split(' '));
const SUFFIX = /\b(?:inc|incorporated|pbc|llc|lp|gmbh|kgaa|bhd|tbk|pcl|corp|corporation|co|company|ltd|limited|plc|ag|sa|nv|se|spa|asa|ab|oyj|holding|holdings|group|gruppe|the|class [abc]|cl [abc]|reg|namen|inhaber|adr|ord|shs|registered|aktie|aktien|n|ucits|etf|acc|dist|usd|chf|eur)\b/g;
const core = n => fold(n).replace(/[^a-z0-9& ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
let IDX = null, IDX_N = 0;
function index() {
  const items = P.items();
  if (IDX && IDX_N === items.length) return IDX;
  const names = new Map(), ticks = new Map();
  const rank = it => (it.db || it.list ? 1 : 0);
  const put = (map, k, it) => { if (!k) return; const o = map.get(k); if (!o || rank(it) < rank(o)) map.set(k, it); };
  for (const it of items) {
    if (it.cls === 'fx' || it.man) continue;
    const c = core(it.name);
    if (c.length >= 3) put(names, c, it);
    const f = fold(it.name).replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (f.length >= 3 && f !== c) put(names, f, it);
    const ts = [label(it), it.id, String(it.yq || '').split(/[.\-=]/)[0], String(it.id).split(/[.\-=]/)[0], it.short];
    for (const t of ts) { const u = String(t || '').toUpperCase(); if (u.length >= 2 && !STOP.has(u) && !/^\d+$/.test(u)) put(ticks, u, it); }
  }
  IDX = { names: [...names.entries()].sort((a, b) => b[0].length - a[0].length), ticks };
  IDX_N = items.length;
  return IDX;
}
function bySymbol(sym, isin) {
  if (!sym) return null;
  const s = String(sym).trim().toUpperCase();
  const X = index();
  const direct = P.byId(s) || P.byId(s.replace(/\s+/g, '.'));
  if (direct && !direct.man && direct.cls !== 'fx') return direct;
  const cc = isin ? isin.slice(0, 2) : '';
  // Börsenkürzel mit Endung: NESN.SW, NESN SW, NESN:SW, SIX:NESN
  const m = s.match(/^(?:[A-Z]{2,5}:)?([A-Z0-9]{1,8})(?:[.\s:\-]([A-Z]{1,4}))?$/);
  if (m) {
    const base = m[1];
    if (cc === 'CH' || m[2] === 'SW' || m[2] === 'VX' || m[2] === 'SE' && cc === 'CH') { const it = P.byId(base + '.SW'); if (it) return it; }
    const it = X.ticks.get(base);
    if (it && !STOP.has(base)) return it;
  }
  return null;
}
function byName(name) {
  if (!name) return null;
  const X = index();
  const c = core(name);
  if (c.length >= 3) {
    const exact = X.names.find(([k]) => k === c);
    if (exact) return exact[1];
  }
  const L = ' ' + fold(name).replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  let best = null;
  for (const [k, it] of X.names) {
    if (best && k.length < best.k.length) break;
    if (k.length >= 4 && L.includes(' ' + k + ' ')) { if (!best || (it.db || it.list ? 1 : 0) < (best.it.db || best.it.list ? 1 : 0)) best = { k, it }; }
  }
  return best && best.k.length >= Math.min(8, c.length * 0.5) ? best.it : null;
}
// Bester Titel in einer Zeile mit freiem Text (eingefügte Liste)
function matchLine(line) {
  const X = index();
  const L = ' ' + fold(line).replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  let best = null;
  const isin = (line.match(ISIN_RE) || [])[1];
  if (isin && P.byIsin(isin)) return { it: P.byIsin(isin), tok: isin };
  for (const [k, it] of X.names) {
    if (best && k.length * 1.5 + 2 < best.score) break;
    if (L.includes(' ' + k + ' ')) { const sc = k.length * 1.5 + (it.db || it.list ? 0 : 1); if (!best || sc > best.score) best = { it, score: sc, tok: null }; }
  }
  for (const raw of line.match(/[A-Za-z0-9][A-Za-z0-9.\-&]*/g) || []) {
    const t = raw.replace(/[.\-](?:SW|US|HK|T|DE|L|PA|AS|MI|N|O|Q|UN|UW|VX|SE|EB)$/i, '');
    if (t.length < 2 || t.length > 7) continue;
    if (t.length < 3 && t !== t.toUpperCase()) continue;
    const u = t.toUpperCase();
    if (STOP.has(u) || /^\d/.test(u)) continue;
    const it = X.ticks.get(u); if (!it) continue;
    const sc = u.length + 1.5 + (it.db || it.list ? 0 : 1);
    if (!best || sc > best.score) best = { it, score: sc, tok: raw };
  }
  return best;
}
// Kryptowährungen: Kürzel wie ADA oder ATOM sind an der Börse auch Aktien (z. B. Atomera). Erkannt am Namen in der Datei.
const COINS = { BTC: 'bitcoin', ETH: 'ethereum', XRP: 'xrp ripple', BNB: 'bnb binance', SOL: 'solana', DOGE: 'dogecoin', ADA: 'cardano', ATOM: 'cosmos', DOT: 'polkadot', LTC: 'litecoin',
  LINK: 'chainlink', AVAX: 'avalanche', MATIC: 'polygon matic', POL: 'polygon', TRX: 'tron', XLM: 'stellar', BCH: 'bitcoin cash', ETC: 'ethereum classic', SHIB: 'shiba', UNI: 'uniswap',
  ALGO: 'algorand', NEAR: 'near', FIL: 'filecoin', AAVE: 'aave', XTZ: 'tezos', EOS: 'eos', MANA: 'decentraland', SAND: 'sandbox', HBAR: 'hedera', ICP: 'internet computer', APT: 'aptos',
  ARB: 'arbitrum', OP: 'optimism', SUI: 'sui', TON: 'toncoin ton', PEPE: 'pepe', HYPE: 'hyperliquid', XMR: 'monero', ZEC: 'zcash', DASH: 'dash', NEO: 'neo', MIOTA: 'iota', IOTA: 'iota',
  VET: 'vechain', ENJ: 'enjin', GRT: 'graph', CRV: 'curve', COMP: 'compound', MKR: 'maker', SNX: 'synthetix', BAT: 'basic attention', CHZ: 'chiliz', KSM: 'kusama', EGLD: 'multiversx elrond',
  FTM: 'fantom', RNDR: 'render', RENDER: 'render', INJ: 'injective', SEI: 'sei', TIA: 'celestia', WLD: 'worldcoin', BONK: 'bonk', JUP: 'jupiter', USDT: 'tether', USDC: 'usd coin', TRUMP: 'trump',
  ONDO: 'ondo', QNT: 'quant', STX: 'stacks', IMX: 'immutable', LDO: 'lido', FLOW: 'flow', AXS: 'axie', XDC: 'xdc', KAS: 'kaspa', CRO: 'cronos', OKB: 'okb', LEO: 'leo', WIF: 'dogwifhat' };
function coinOf(sym, name, type) {
  const base = String(sym || '').toUpperCase().replace(/[\s/\-]*(USDT|USDC|USD|EUR|CHF)$/, '').replace(/^X:/, '');
  const coin = COINS[base];
  const t = fold(type + ' ' + name);
  const nameHit = coin && coin.split(' ').some(w => w.length >= 3 && new RegExp('\\b' + w + '\\b').test(t));
  if (nameHit || (coin && /krypto|crypto|coin/.test(t))) return { base, coin };
  if (/krypto|crypto/.test(fold(type)) && base) return { base, coin: null };
  return null;
}
function coinItem(c) {
  const it = P.byId(c.base) || P.byId(c.base + '-USD');
  if (it && it.cls === 'crypto') return it;
  if (!c.coin) return null;
  const w = c.coin.split(' ')[0];
  return P.items().find(x => x.cls === 'crypto' && fold(x.name).split(/\s+/)[0] === w) || null;
}
// Passt der Name in der Datei ungefähr zum gefundenen Titel? (gemeinsames Wort mit mindestens 3 Buchstaben)
function nameFits(name, it) {
  const a = core(name).split(' ').filter(w => w.length >= 3), b = new Set(core(it.name).split(' ').filter(w => w.length >= 3));
  if (!a.length || !b.size) return true;
  return a.some(w => b.has(w) || [...b].some(x => x.length >= 4 && w.length >= 4 && (x.startsWith(w) || w.startsWith(x))));
}
function hkId(sym) {
  const m = String(sym || '').toUpperCase().match(/^0*(\d{1,5})[.\s:]?(HK|HKG)?$/);
  if (!m || !/HK/.test(String(sym).toUpperCase())) return null;
  return P.byId(m[1].padStart(4, '0') + '.HK') || P.byId(m[1].padStart(5, '0') + '.HK') || null;
}
const CASH_RE = /\b(?:bargeld|cash|guthaben|kontostand|konto|saldo|liquiditat|liquiditaet|liquidity|verfugbar|verfuegbar|available|buying power|kaufkraft|geldmarktkonto|devisen)\b/;

// ---------- CSV lesen
function splitRow(line, d) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (ch === d && !q) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
function delimOf(lines) {
  let best = null;
  for (const d of [';', '\t', ',', '|']) {
    const counts = lines.slice(0, 40).map(l => splitRow(l, d).length).filter(n => n >= 3);
    if (counts.length < 2) continue;
    const freq = {}; for (const n of counts) freq[n] = (freq[n] || 0) + 1;
    const top = Math.max(...Object.values(freq));
    const sc = top * 10 + counts.length;
    if (!best || sc > best.sc) best = { d, sc };
  }
  return best ? best.d : null;
}
// Spalten-Rollen: Erkennung über die Überschrift (deutsch, englisch, französisch, italienisch)
const ROLES = [
  ['isin', 'ISIN', /^isin$|\bisin\b/],
  ['sym', 'Symbol', /^(symbol|ticker|kurzel|kuerzel|code|ticker symbol|symbole|simbolo|wkn|valor|valorennummer|valoren nr|valorennr|security id|symbol\/isin)$|\bsymbol\b|\bticker\b/],
  ['name', 'Name', /^(name|titel|bezeichnung|instrument|wertpapier|description|produkt|product|security|asset|beschreibung|libelle|titolo|designation|denomination|position|anlage|financial instrument|instrument name|wertschrift|valeur|titre)$|bezeichnung|wertpapier|description|beschreibung|instrument|produkt|security name|asset name|^name|titel$/],
  ['qty', 'Anzahl', /^(anzahl|menge|stuck|stueck|stk|bestand|quantity|qty|shares|units|nominal|quantite|quantita|anteile|bestand stuck|amount|position|einheiten|stucke|stueckzahl|stuckzahl)$|anzahl|menge|quantit|stuck|stueck|nominal|bestand|shares|\bunits\b|\bqty\b|einheiten|\banteile\b/],
  ['costT', 'Einstandswert', /einstandswert|kaufwert|cost basis|investiert|anschaffungswert|total cost|kostenbasis|einstand total|einstandskosten|valeur d.acquisition|book cost/],
  ['cost', 'Einstandspreis', /einstand|kaufkurs|kaufpreis|avg|average|durchschn|\bdurchs\b|eroffnungskurs|eroeffnungskurs|einstiegskurs|open rate|cost price|ø|prix de revient|prix moyen|prezzo medio|purchase price|open price|gak|mittlerer/],
  ['price', 'Kurs', /^(kurs|preis|price|cours|prezzo|last|close|schlusskurs|letzter kurs|aktueller kurs|marktkurs|market price|current price|last price|close price|mark price|quote|kurs aktuell)$|\bkurs\b|schlusskurs|price$|^price|cours/],
  ['value', 'Marktwert', /marktwert|kurswert|market value|position value|lokaler wert|current value|bewertung|totalwert|gesamtwert|^wert$|^value$|wert in|valeur de marche|valore|valeur|montant|wert$|nettowert|net value|positionswert|^wert \(/],
  ['cur', 'Währung', /^(wahrung|waehrung|currency|whg|ccy|devise|valuta|curr|cur)$|wahrung|waehrung|currency|devise/],
  ['type', 'Art', /^(art|typ|type|anlageklasse|asset class|asset category|asset type|kategorie|category|instrumenttyp|product type|security type|gattung|anlageart|wertschriftenart)$|anlageklasse|asset class|asset categ|asset type|security type|instrument type/],
];
const ROLE_NAME = Object.fromEntries(ROLES.map(r => [r[0], r[1]]));
function mapHeader(H) {
  const f = H.map(h => fold(h).replace(/[_*:]+/g, ' ').replace(/\s+/g, ' ').trim());
  const map = {};
  const used = new Set();
  for (const [role, , re] of ROLES) {
    for (let i = 0; i < f.length; i++) {
      if (used.has(i) || !f[i]) continue;
      if (role === 'price' && /einstand|kauf|avg|average|cost|durchschn|prix de revient|purchase/.test(f[i])) continue;
      if (role === 'value' && /einstand|kauf|cost|gewinn|g\/v|p\/l|profit|unrealized|change|veranderung|perf/.test(f[i])) continue;
      if (role === 'qty' && /wert|value|preis|price|kurs/.test(f[i])) continue;
      if (re.test(f[i])) { map[role] = i; used.add(i); break; }
    }
  }
  // Degiro: «Symbol/ISIN» in einer Spalte
  if (map.sym != null && map.isin == null && /isin/.test(f[map.sym])) map.isin = map.sym;
  // Lokaler Wert vor Wert in Basiswährung
  const loc = f.findIndex(h => /lokal|local|in kurswahrung|local value/.test(h));
  if (loc >= 0) map.value = loc;
  return map;
}
function headerScore(row, sec) {
  const map = mapHeader(row);
  let s = Object.keys(map).length;
  if (map.qty == null) s -= 5;
  if (map.name == null && map.sym == null && map.isin == null) s -= 5;
  if (sec && /position|holding|portfolio|bestand|depot|offene/.test(fold(sec))) s += 2;
  return s;
}
// ganze Tabelle lesen, Kopfzeile finden (auch mit Vorspann und Abschnitten wie bei Interactive Brokers)
function readTable(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim());
  if (lines.length < 2) return null;
  const d = delimOf(lines);
  if (!d) return null;
  const R = lines.map(l => splitRow(l, d));
  let best = null;
  for (let i = 0; i < Math.min(R.length - 1, 400); i++) {
    const r = R[i];
    if (r.filter(Boolean).length < 3) continue;
    // Abschnitt + "Header" in den ersten Spalten (z. B. "Open Positions,Header,...")
    let off = 0, sec = '';
    if (r.length > 3 && /^(header|kopf)$/i.test(r[1])) { off = 2; sec = r[0]; }
    const sc = headerScore(r.slice(off), sec);
    if (!best || sc > best.sc) best = { i, sc, off, sec };
  }
  if (!best || best.sc < -3) return null; // auch Tabellen ohne erkannte Anzahl (die Spalte lässt sich dann wählen)
  const head = R[best.i].slice(best.off);
  const data = [];
  for (let j = best.i + 1; j < R.length; j++) {
    const r = R[j];
    if (best.sec) {
      if (r[0] !== best.sec) continue;
      if (/^(header|kopf)$/i.test(r[1])) continue;
      if (!/^data$/i.test(r[1])) continue;
      if (/total|summe/i.test(r[2] || '') && r.length > 3 && /total|summe/i.test(r.slice(2, 5).join(' '))) continue;
      data.push(r.slice(best.off));
    } else {
      if (r.length < Math.max(2, head.length - 3)) continue;
      if (headerScore(r, '') >= best.sc && j > best.i + 1) continue; // wiederholte Kopfzeile
      data.push(r);
    }
  }
  return { d, head, data, sec: best.sec };
}
function kindFrom(type, name, isin, sym) {
  const t = fold(type + ' ' + name);
  if (/\betf\b|\betc\b|\betn\b|fonds|fund|ucits|ishares|vanguard|xtrackers|spdr|amundi|lyxor|wisdomtree|invesco|swisscanto|zkb gold|ubs etf|\bsicav\b/.test(t)) return 'etf';
  if (/anleihe|obligation|bond|note|treasury|kassenobli/.test(t)) return 'bond';
  if (/krypto|crypto|bitcoin|ethereum|coin/.test(t)) return 'crypto';
  if (/rohstoff|commodit|gold|silber|silver|platin|palladium|future/.test(t)) return 'cmd';
  if (/aktie|stock|share|equity|action|azione|titel|common/.test(t)) return 'stock';
  return isin || /^[A-Z][A-Z0-9]{0,5}(?:[.\-][A-Z]{1,3})?$/.test(String(sym || '')) ? 'stock' : 'other';
}
function curGuess(isin, cell) {
  const m = String(cell || '').match(CUR_RE);
  if (m) return m[1] === 'GBX' || m[1] === 'GBp' ? 'GBp' : m[1];
  if (!isin) return null;
  return { CH: 'CHF', US: 'USD', DE: 'EUR', FR: 'EUR', NL: 'EUR', IT: 'EUR', ES: 'EUR', AT: 'EUR', BE: 'EUR', FI: 'EUR', GB: 'GBP', JP: 'JPY', HK: 'HKD', CA: 'CAD', SE: 'SEK', NO: 'NOK', DK: 'DKK' }[isin.slice(0, 2)] || null;
}
// Zeilen der Tabelle in Positionen übersetzen
function fromTable(T, map) {
  const rows = [], skipped = [];
  const g = (r, k) => map[k] != null ? String(r[map[k]] == null ? '' : r[map[k]]).trim() : '';
  for (const r of T.data) {
    // abgeschnittene Namen («Vanguard Morningstar…») ohne die Auslassungspunkte
    const name = g(r, 'name').replace(/\s*(?:…|\.{3})\s*$/, '').trim(), symRaw = g(r, 'sym'), type = g(r, 'type');
    const isin = ((g(r, 'isin') || symRaw || name).toUpperCase().match(ISIN_RE) || [])[1] || null;
    const sym = symRaw && !ISIN_RE.test(symRaw.toUpperCase()) ? symRaw : '';
    const qtyV = toNum(g(r, 'qty'));
    const price = toNum(g(r, 'price'));
    const value = toNum(g(r, 'value'));
    let cost = toNum(g(r, 'cost'));
    const costT = toNum(g(r, 'costT'));
    const cur = curGuess(null, g(r, 'cur')) || curGuess(null, g(r, 'price')) || curGuess(null, g(r, 'value')) || curGuess(null, (name.match(/\(([A-Z]{3})\)/) || [])[1]) || curGuess(isin, '');
    const src = [name, sym, isin].filter(Boolean).join(' · ') || r.filter(Boolean).slice(0, 4).join(' · ');
    const all = fold(r.join(' '));
    if (!name && !sym && !isin) { if (r.some(Boolean)) skipped.push(r.filter(Boolean).join(' · ')); continue; }
    if (/^(total|summe|gesamt|subtotal|zwischensumme)\b/.test(fold(name || sym))) continue;
    // Bargeld-Zeile
    if ((CASH_RE.test(fold(name + ' ' + symRaw + ' ' + type)) || /^(cash|bargeld|liquiditat)/.test(fold(type))) && !isin) {
      const amt = value != null ? value : qtyV;
      if (amt != null && amt > 0) rows.push({ cash: (cur && cur !== 'GBp') ? cur : 'CHF', qty: amt, src, sure: true });
      else skipped.push(src);
      continue;
    }
    const qty = qtyV != null ? Math.abs(qtyV) : null;
    if (cost == null && costT != null && qty > 0) cost = Math.abs(costT) / qty;
    const filePrice = price != null && price > 0 ? price : value != null && qty > 0 ? Math.abs(value) / qty : null;
    const priceOff = it => {
      if (!filePrice || !it || !it.q || !(it.q.p > 0)) return false;
      const ratio = filePrice / it.q.p;
      const sub = P.normCur(P.curOf(it)).div;
      return !(ratio > 0.6 && ratio < 1.6) && !(sub > 1 && ratio * sub > 0.6 && ratio * sub < 1.6) && !(ratio > 0.6 / 1.35 && ratio < 1.6 * 1.35);
    };
    const coin = !isin ? coinOf(sym, name, type) : null;
    let it, kind = null;
    if (coin) { it = coinItem(coin); kind = 'crypto'; }
    else {
      it = (isin && P.byIsin(isin)) || bySymbol(sym, isin) || hkId(sym);
      // Kürzel gefunden, aber Name und Kurs passen beide nicht: anderer Titel mit gleichem Kürzel, also lieber über den Namen suchen
      if (it && !isin && name && !nameFits(name, it) && priceOff(it)) it = null;
      if (!it) { const n = byName(name); if (n && !(sym && priceOff(n))) it = n; }
    }
    if (it && it.man) it = null;
    let warn = '';
    if (priceOff(it)) warn = `Kurs in der Datei ${fmtP(filePrice)} ${cur || ''}, hier ${fmtP(it.q.p, it)} ${P.normCur(P.curOf(it)).cur}. Stimmt der Titel?`;
    const base = { qty, cost: cost > 0 ? cost : null, src, all };
    if (it) rows.push(Object.assign(base, { id: it.id, sure: qty > 0 && !warn, warn }));
    else rows.push(Object.assign(base, { id: null, man: { n: name || sym || isin, k: kind || kindFrom(type, name, isin, sym), cur: cur || (kind === 'crypto' ? 'USD' : 'CHF'), isin: isin || undefined, sym: sym || undefined }, price: filePrice, sure: false }));
  }
  return { rows, skipped };
}

// ---------- eingefügter Text ohne Tabelle: eine Position pro Zeile
function fromLines(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
    .flatMap(l => l.split(/\s*;\s*|,\s+(?=[A-Za-zÀ-ÿ])/)).filter(Boolean);
  const rows = [], skipped = [];
  for (const line of lines) {
    const f = fold(line);
    if (CASH_RE.test(f)) {
      const cur = (line.match(/\b(CHF|USD|EUR|GBP)\b/i) || [])[1];
      const n = numsIn(line).filter(x => !x.pct);
      if (n.length) { rows.push({ cash: cur ? cur.toUpperCase() : 'CHF', qty: n[0].v, src: line, sure: true }); continue; }
    }
    const m = matchLine(line);
    let rest = line.replace(ISIN_RE, ' ');
    if (m && m.tok) rest = rest.replace(m.tok, ' ');
    const nums = numsIn(rest.replace(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, ' ')).filter(n => !n.pct && n.v > 0);
    const at = rest.match(/(?:@|zu|à|a)\s*([\d'’.,]+)/i);
    const cost = at ? toNum(at[1]) : null;
    const qty = nums.length ? nums[0].v : null;
    if (m) { rows.push({ id: m.it.id, qty, cost: cost > 0 && cost !== qty ? cost : null, src: line, sure: qty > 0 }); continue; }
    if (/\d/.test(line) && /[A-Za-z]{3}/.test(line)) {
      const word = line.replace(NUM_RE, ' ').replace(/[@x×]/g, ' ').replace(/\s+/g, ' ').trim();
      rows.push({ id: null, q: word, qty, cost: null, src: line, sure: false });
      continue;
    }
    skipped.push(line);
  }
  return { rows, skipped };
}
function parseAny(text) {
  const T = readTable(text);
  if (T && T.data.length) {
    const map = mapHeader(T.head);
    const who = map.name != null || map.sym != null || map.isin != null;
    if (map.qty != null && who) return { T, map, R: fromTable(T, map) };
    // Tabelle mit Titeln, aber ohne erkannte Anzahl: trotzdem als Tabelle zeigen, die Spalte lässt sich dann wählen
    if (who && T.data.length >= 2) return { T, map, R: fromTable(T, map), miss: ['qty'] };
  }
  return { T: null, map: null, R: fromLines(text) };
}

// ---------- Ansicht
const own = () => P.positions();
let seq = 0;
function show(res) {
  S.table = res.T; S.map = res.map;
  S.rows = res.R.rows.map(r => Object.assign({ k: 'r' + (seq++), on: !!(r.cash || r.id || (r.man && r.price > 0)) && r.qty > 0 }, r));
  S.skipped = res.R.skipped.slice(0, 60);
  S.stage = 'list';
  S.err = res.miss ? `Die Spalte mit der Anzahl habe ich nicht erkannt. Spalten in deiner Datei: ${res.T.head.filter(Boolean).join(', ')}. Wähle sie unter «Erkannte Spalten» aus.` : '';
  S.openMap = !!res.miss;
  draw();
}
const qtyStr = v => v == null ? '' : String(+(+v).toFixed(8));
const ok = r => r.qty > 0 && (r.cash || r.id || (r.man && r.price > 0 && r.man.n));
function rowHtml(r) {
  const it = r.id ? P.byId(r.id) : null;
  const cur = r.cash ? r.cash : it ? P.normCur(P.curOf(it)).cur : r.man ? r.man.cur : '';
  let left;
  if (r.cash) left = `<span class="av cash" aria-hidden="true">${esc(r.cash === 'CHF' ? 'Fr' : r.cash === 'EUR' ? '€' : r.cash === 'GBP' ? '£' : '$')}</span><span class="ir-n"><b>Bargeld ${esc(r.cash)}</b><small>${esc(r.src || '')}</small></span>`;
  else if (it) left = `${P.badge(it, 'sm')}<button type="button" class="ir-n ir-chg" data-chg="${esc(r.k)}" title="Anderen Titel wählen"><b>${esc(it.name)} <span class="ir-t">${esc(label(it))}</span></b><small>${it.q && it.q.p != null ? fmtP(it.q.p, it) + ' ' + esc(cur) + ' live' : ''}${r.src ? ' · Datei: ' + esc(r.src) : ''}</small>${r.warn ? `<small class="ir-warn">${esc(r.warn)}</small>` : ''}</button>`;
  else if (r.man) left = `<span class="av" style="--b:${P.colorFor({ man: true, cls: r.man.k })}" aria-hidden="true">${esc((r.man.n || '?').slice(0, 2).toUpperCase())}</span><div class="ir-n"><b>${esc(r.man.n)} <span class="ctag c-andere">eigener Titel</span></b><small>${esc(P.KIND[r.man.k] || '')}${r.man.isin ? ' · ' + esc(r.man.isin) : ''} · ${r.price > 0 ? 'Kurs ' + fmtP(r.price) + ' ' + esc(r.man.cur) + ' aus der Datei' : 'kein Kurs in der Datei'}</small><button type="button" class="lnk sm" data-find="${esc(r.k)}">Doch in der Liste suchen</button></div>`;
  else left = `<span class="av" style="--b:#94A3B8" aria-hidden="true">?</span><div class="ir-n ac"><input class="search ir-q" data-q="${esc(r.k)}" type="search" placeholder="Titel suchen" value="${esc(r.q || '')}" aria-label="Titel suchen" autocomplete="off"><small>${r.src ? 'Datei: ' + esc(r.src) : 'Titel aus der Liste wählen'}</small><div class="ac-list ir-ac" hidden role="listbox"></div></div>`;
  const miss = r.on && !ok(r);
  return `<div class="ir${r.on ? '' : ' off'}${miss ? ' miss' : ''}${(!r.sure || r.warn) && r.on ? ' unsure' : ''}" data-k="${esc(r.k)}">
    <label class="ir-on"><input type="checkbox" data-on="${esc(r.k)}"${r.on ? ' checked' : ''} aria-label="Übernehmen"></label>
    <div class="ir-l">${left}</div>
    <label class="ir-f ir-qf"><span>${r.cash ? 'Betrag' : 'Anzahl'}</span><input class="search" data-qty="${esc(r.k)}" inputmode="decimal" value="${esc(qtyStr(r.qty))}" placeholder="fehlt"></label>
    ${r.cash ? '<span class="ir-f ir-cf"></span>' : r.man && !(r.price > 0) ? `<label class="ir-f ir-cf"><span>Kurs <em>${esc(cur)}</em></span><input class="search" data-price="${esc(r.k)}" inputmode="decimal" value="" placeholder="fehlt"></label>` : `<label class="ir-f ir-cf"><span>Einstand <em>${esc(cur)}</em></span><input class="search" data-cost="${esc(r.k)}" inputmode="decimal" value="${esc(qtyStr(r.cost))}" placeholder="optional"></label>`}
    <button type="button" class="ir-x" data-rm="${esc(r.k)}" aria-label="Zeile entfernen">✕</button>
  </div>`;
}
function platSel() { return `<select class="select" id="iPlat">${P.platOptions(S.plat || guessPlat() || P.platforms()[0] || 'Swissquote')}</select>`; }
function guessPlat() {
  const t = fold(S.file + ' ' + (S.text || '').slice(0, 3000));
  const known = [['swissquote', 'Swissquote'], ['postfinance', 'PostFinance'], ['yuh', 'Yuh'], ['neon', 'neon'], ['saxo', 'Saxo'], ['interactive brokers', 'Interactive Brokers'], ['ibkr', 'Interactive Brokers'], ['open positions', 'Interactive Brokers'],
    ['degiro', 'DEGIRO'], ['trading 212', 'Trading 212'], ['trading212', 'Trading 212'], ['revolut', 'Revolut'], ['raiffeisen', 'Raiffeisen'], ['zkb', 'ZKB'], ['ubs', 'UBS'], ['coinbase', 'Coinbase'], ['binance', 'Binance']];
  for (const [k, v] of known) if (t.includes(k)) return v;
  return null;
}
function curPlat() {
  const v = S.plat || guessPlat() || P.platforms()[0] || 'Swissquote';
  return v === '__other' ? S.other.trim() : v;
}
function mapHtml() {
  if (!S.table) return '';
  const H = S.table.head;
  const opt = role => `<select class="select sm" data-map="${role}" aria-label="Spalte für ${esc(ROLE_NAME[role])}"><option value="">–</option>${H.map((h, i) => `<option value="${i}"${S.map[role] === i ? ' selected' : ''}>${esc(h || 'Spalte ' + (i + 1))}</option>`).join('')}</select>`;
  const found = ROLES.filter(([k]) => S.map[k] != null).map(([k, l]) => `${l} ← «${esc(H[S.map[k]])}»`).join(', ');
  return `<details class="imp-map"${S.openMap ? ' open' : ''}><summary>Erkannte Spalten: ${found || 'keine'}</summary>
    <p class="note">Falls etwas falsch zugeordnet ist, hier die richtige Spalte wählen. Die Liste wird sofort neu gelesen.</p>
    <div class="imp-mg">${['name', 'sym', 'isin', 'qty', 'cost', 'costT', 'price', 'value', 'cur', 'type'].map(k => `<label class="fld"><span>${esc(ROLE_NAME[k])}</span>${opt(k)}</label>`).join('')}</div></details>`;
}
function draw() {
  let h = `<div class="fm-h"><h2 id="impTitle">Depot importieren</h2><button type="button" class="close" data-ix aria-label="Schliessen">✕</button></div>`;
  if (S.stage === 'in') {
    h += `<label class="imp-drop" id="iDrop">
        <input type="file" id="iFile" accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M12 18v-6M9.5 14.5 12 12l2.5 2.5"/></svg>
        <b>CSV-Datei deines Brokers wählen</b>
        <small>Funktioniert mit den meisten Brokern und Banken, die Spalten werden automatisch erkannt: Name, Symbol oder ISIN, Anzahl, Einstandspreis, Kurs, Währung. Du kannst die Datei auch hierher ziehen.</small>
      </label>
      <details class="imp-how"><summary>Wo finde ich die CSV-Datei?</summary>
        <p>In der Broker-App oder im E-Banking im Depot bzw. in der Positionsübersicht nach <b>Export</b>, <b>Herunterladen</b> oder <b>CSV</b> suchen. Am Computer geht das meist einfacher als auf dem Handy. Bei Interactive Brokers geht auch der Kontoauszug als CSV, der Abschnitt «Open Positions» wird erkannt. Eine Excel-Datei vorher als CSV speichern.</p></details>
      <p class="imp-or"><span>oder Tabelle oder Liste einfügen</span></p>
      <textarea class="search imp-ta" id="iText" rows="5" placeholder="Tabelle aus Excel oder dem E-Banking hierher kopieren, oder eine Position pro Zeile:&#10;NVDA 12&#10;Nestlé 30 @ 86.50&#10;IE00B4L5Y983 15&#10;Gold 0.5&#10;Bargeld CHF 2500">${esc(S.text)}</textarea>
      <p class="fm-err" role="alert">${esc(S.err)}</p>
      <div class="fm-btns"><span class="sp"></span><button type="button" class="pbtn" data-ix>Abbrechen</button><button type="button" class="pbtn primary" id="iGo">Einlesen</button></div>
      <p class="note fm-note"><svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg> Die Datei wird nur in deinem Browser gelesen und nirgends hochgeladen.</p>`;
  } else {
    const on = S.rows.filter(r => r.on);
    const plat = curPlat();
    const onPlat = own().filter(p => p.plat === plat && !p.ex).length;
    const missN = on.filter(r => !ok(r)).length;
    const unsure = on.filter(r => (!r.sure || r.warn) && ok(r)).length;
    const nMan = on.filter(r => r.man && !r.id).length, nLive = on.filter(r => r.id).length;
    const hint = [nLive ? `${nLive} mit Live-Kursen.` : '', nMan ? `${nMan} als eigener Titel mit dem Kurs aus der Datei, weil ich sie nicht in den Kursdaten finde.` : '',
      unsure ? `Bei ${unsure} bitte kurz prüfen (gelb).` : '', missN ? `${missN === 1 ? 'Einer Zeile fehlt' : missN + ' Zeilen fehlt'} der Titel, die Anzahl oder der Kurs (rot).` : ''].filter(Boolean).join(' ');
    h += `<p class="imp-sum">${S.rows.length ? `<b>${S.rows.length} ${S.rows.length === 1 ? 'Position' : 'Positionen'} gefunden${S.file ? ' in ' + esc(S.file) : ''}.</b> ${hint}` : 'Noch keine Zeilen. Füge unten eine hinzu.'}</p>
      ${S.openMap && S.err ? `<p class="fm-err" role="alert">${esc(S.err)}</p>` : ''}
      ${mapHtml()}
      <div class="fm-row imp-plat">
        <label class="fld"><span>Plattform für alle</span>${platSel()}</label>
        <label class="fld" id="iOtherW"${(S.plat === '__other') ? '' : ' hidden'}><span>Name der Plattform</span><input class="search" id="iOther" maxlength="40" placeholder="z. B. Cornèrtrader" value="${esc(S.other)}"></label>
      </div>
      ${onPlat ? `<label class="imp-rep"><input type="checkbox" id="iRep"${S.replace ? ' checked' : ''}> Meine ${onPlat} bisherigen Positionen auf ${esc(plat)} durch diese Liste ersetzen <small>(für ein Update mit einem neuen Export)</small></label>` : ''}
      <div class="ir-list">${S.rows.map(rowHtml).join('')}</div>
      <button type="button" class="pbtn sm imp-add" id="iAdd"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Zeile hinzufügen</button>
      ${S.skipped.length ? `<details class="imp-skip"><summary>${S.skipped.length} Zeilen übersprungen</summary><ul>${S.skipped.map((l, i) => `<li><span>${esc(l)}</span><button type="button" class="pbtn sm" data-sk="${i}">Als Position</button></li>`).join('')}</ul></details>` : ''}
      <p class="fm-err" role="alert">${S.openMap ? '' : esc(S.err)}</p>
      <div class="fm-btns"><button type="button" class="pbtn" id="iBack">Zurück</button><span class="sp"></span><button type="button" class="pbtn primary" id="iSave"${on.length ? '' : ' disabled'}>${on.length} übernehmen</button></div>`;
  }
  body.innerHTML = h;
  wire();
}
const rowOf = k => S.rows.find(r => r.k === k);
function refreshCounts() {
  const on = S.rows.filter(r => r.on);
  const b = document.getElementById('iSave');
  if (b) { b.textContent = on.length + ' übernehmen'; b.disabled = !on.length; }
  for (const el of body.querySelectorAll('.ir')) {
    const r = rowOf(el.dataset.k); if (!r) continue;
    el.classList.toggle('off', !r.on);
    el.classList.toggle('miss', r.on && !ok(r));
  }
}
function readFile(f) {
  S.file = f.name || '';
  const rd = new FileReader();
  rd.onload = () => {
    let t = String(rd.result || '');
    // Viele Schweizer Banken exportieren in Windows-1252: dann noch einmal so lesen
    if ((t.match(/\uFFFD/g) || []).length > 2) {
      const r2 = new FileReader();
      r2.onload = () => go(String(r2.result || ''));
      r2.readAsText(f, 'windows-1252');
      return;
    }
    go(t);
  };
  rd.onerror = () => { S.err = 'Die Datei liess sich nicht lesen.'; draw(); };
  rd.readAsText(f, 'utf-8');
}
function go(text) {
  S.text = text.length > 200000 ? text.slice(0, 200000) : text;
  if (!S.text.trim()) { S.err = 'Wähle eine Datei oder füge eine Tabelle ein.'; draw(); return; }
  const res = parseAny(S.text);
  if (!res.R.rows.length) { S.err = 'Ich habe keine Positionen gefunden. Hat die Datei eine Spalte mit der Anzahl und eine mit Name, Symbol oder ISIN?'; S.stage = 'in'; draw(); return; }
  show(res);
}
function wire() {
  body.querySelectorAll('[data-ix]').forEach(b => b.addEventListener('click', close));
  if (S.stage === 'in') {
    const fi = document.getElementById('iFile'), drop = document.getElementById('iDrop');
    fi.addEventListener('change', () => { const f = fi.files && fi.files[0]; if (f) readFile(f); });
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) readFile(f); });
    const ta = document.getElementById('iText');
    ta.addEventListener('input', () => { S.text = ta.value; });
    document.getElementById('iGo').addEventListener('click', () => { S.file = ''; go(ta.value); });
    return;
  }
  const ps = document.getElementById('iPlat');
  ps.addEventListener('change', () => { S.plat = ps.value; S.replace = false; draw(); if (S.plat === '__other') document.getElementById('iOther').focus(); });
  const oi = document.getElementById('iOther');
  if (oi) oi.addEventListener('change', () => { S.other = oi.value; draw(); });
  const rep = document.getElementById('iRep');
  if (rep) rep.addEventListener('change', () => { S.replace = rep.checked; });
  body.querySelectorAll('[data-map]').forEach(s => s.addEventListener('change', () => {
    const v = s.value === '' ? null : +s.value;
    for (const k in S.map) if (S.map[k] === v && k !== s.dataset.map) delete S.map[k];
    if (v == null) delete S.map[s.dataset.map]; else S.map[s.dataset.map] = v;
    const R = fromTable(S.table, S.map);
    S.rows = R.rows.map(r => Object.assign({ k: 'r' + (seq++), on: !!(r.cash || r.id || (r.man && r.price > 0)) && r.qty > 0 }, r));
    S.skipped = R.skipped.slice(0, 60);
    if (S.map.qty != null) { S.err = ''; S.openMap = false; }
    draw(); const d = body.querySelector('.imp-map'); if (d) d.open = true;
  }));
  document.getElementById('iBack').addEventListener('click', () => { S.stage = 'in'; S.err = ''; draw(); });
  document.getElementById('iAdd').addEventListener('click', () => {
    const k = 'n' + (seq++);
    S.rows.push({ k, id: null, q: '', qty: null, cost: null, on: true, sure: true });
    draw(); const q = body.querySelector(`[data-q="${k}"]`); if (q) q.focus();
  });
  body.querySelectorAll('[data-sk]').forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.sk, line = S.skipped[i];
    const nums = numsIn(line).filter(n => !n.pct);
    const k = 'n' + (seq++);
    S.rows.push({ k, id: null, q: line.replace(NUM_RE, ' ').replace(/[·]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40), qty: nums[0] ? nums[0].v : null, cost: null, src: line, on: true, sure: false });
    S.skipped.splice(i, 1);
    draw(); const q = body.querySelector(`[data-q="${k}"]`); if (q) q.focus();
  }));
  const list = body.querySelector('.ir-list');
  list.addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { S.rows = S.rows.filter(r => r.k !== rm.dataset.rm); draw(); return; }
    const ch = e.target.closest('[data-chg],[data-find]');
    if (ch) {
      const r = rowOf(ch.dataset.chg || ch.dataset.find); if (!r) return;
      const it = r.id ? P.byId(r.id) : null;
      r.keepMan = r.man || r.keepMan; r.q = it ? it.name : r.man ? r.man.n : ''; r.id = null; r.man = null;
      draw(); const q = body.querySelector(`[data-q="${r.k}"]`); if (q) { q.focus(); q.select(); openAc(q); }
    }
  });
  list.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.on) { const r = rowOf(t.dataset.on); if (r) r.on = t.checked; refreshCounts(); }
  });
  list.addEventListener('input', e => {
    const t = e.target;
    const val = () => { const v = P.parseNum(t.value); return v != null && !isNaN(v) && v > 0 ? v : null; };
    if (t.dataset.qty) { const r = rowOf(t.dataset.qty); if (r) { r.qty = val(); r.sure = true; t.closest('.ir').classList.remove('unsure'); } refreshCounts(); }
    else if (t.dataset.cost) { const r = rowOf(t.dataset.cost); if (r) r.cost = val(); }
    else if (t.dataset.price) { const r = rowOf(t.dataset.price); if (r) r.price = val(); refreshCounts(); }
    else if (t.dataset.q) { const r = rowOf(t.dataset.q); if (r) r.q = t.value; openAc(t); }
  });
  body.querySelectorAll('.ir-q').forEach(q => {
    q.addEventListener('focus', () => { if (q.value.trim()) openAc(q); });
    q.addEventListener('blur', () => setTimeout(() => { const l = q.parentElement.querySelector('.ir-ac'); if (l) l.hidden = true; }, 150));
    q.addEventListener('keydown', e => {
      const l = q.parentElement.querySelector('.ir-ac');
      const its = [...l.querySelectorAll('.ac-it')];
      let i = its.findIndex(x => x.getAttribute('aria-selected') === 'true');
      if (e.key === 'ArrowDown' && its.length) { i = (i + 1) % its.length; e.preventDefault(); }
      else if (e.key === 'ArrowUp' && its.length) { i = (i - 1 + its.length) % its.length; e.preventDefault(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (its[Math.max(0, i)]) choose(q.dataset.q, its[Math.max(0, i)].dataset.id); return; }
      else return;
      its.forEach((x, j) => x.setAttribute('aria-selected', String(j === i)));
    });
  });
  body.querySelectorAll('.ir-ac').forEach(l => l.addEventListener('pointerdown', e => {
    const r = rowOf(l.parentElement.querySelector('.ir-q').dataset.q);
    if (e.target.closest('[data-keepman]') && r) { e.preventDefault(); r.man = r.keepMan; r.keepMan = null; draw(); return; }
    const o = e.target.closest('.ac-it'); if (!o) return;
    e.preventDefault();
    choose(l.parentElement.querySelector('.ir-q').dataset.q, o.dataset.id);
  }));
  document.getElementById('iSave').addEventListener('click', save);
}
function openAc(q) {
  const l = q.parentElement.querySelector('.ir-ac');
  const r = rowOf(q.dataset.q);
  const hits = P.search(q.value, 6).filter(it => it.cls !== 'fx');
  const owned = P.owned();
  const back = r && r.keepMan ? '<div class="ac-none"><button type="button" class="lnk" data-keepman>Als eigenen Titel behalten</button></div>' : '';
  l.innerHTML = hits.length ? hits.map((it, i) => P.acRow(it, i, 0, owned)).join('') + back : (q.value.trim() ? '<div class="ac-none">Nichts gefunden.</div>' + back : back);
  l.hidden = !q.value.trim() && !back;
}
function choose(k, id) {
  const r = rowOf(k); if (!r) return;
  r.id = id; r.q = ''; r.man = null; r.warn = ''; r.sure = r.qty > 0;
  draw();
  const qi = body.querySelector(`[data-qty="${k}"]`); if (qi && !(r.qty > 0)) qi.focus();
}
function save() {
  const plat = curPlat();
  if (!plat) { S.err = 'Bitte einen Namen für die Plattform eingeben.'; draw(); return; }
  const on = S.rows.filter(r => r.on);
  const bad = on.filter(r => !ok(r));
  if (bad.length) {
    S.err = bad.length === 1 ? 'Bei einer Zeile fehlt der Titel, die Anzahl oder der Kurs. Ergänze sie oder nimm das Häkchen weg.' : `Bei ${bad.length} Zeilen fehlt der Titel, die Anzahl oder der Kurs. Ergänze sie oder nimm das Häkchen weg.`;
    draw(); const el = body.querySelector('.ir.miss'); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  const today = M.keyZ(new Date());
  const list = on.map(r => {
    if (r.cash) return { cash: r.cash, qty: r.qty, plat };
    const o = r.id ? { id: r.id, qty: r.qty, plat } : { man: r.man, price: r.price, pdate: today, qty: r.qty, plat };
    if (r.cost > 0) o.cost = r.cost;
    return o;
  });
  const n = P.addMany(list, { replacePlat: S.replace ? plat : null });
  dlg.close();
  P.toast(`${n} ${n === 1 ? 'Position' : 'Positionen'} auf ${plat} übernommen.`);
}

function open() {
  Object.assign(S, { stage: 'in', rows: [], skipped: [], table: null, map: null, file: '', err: '', openMap: false, replace: false, plat: S.plat && S.plat !== '__other' ? S.plat : null });
  draw();
  if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
}
function close() { dlg.close(); }
dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
dlg.addEventListener('close', () => { S.stage = 'in'; P.render(); });
window.MBPI = { open, isOpen: () => dlg.open, parseAny, readTable, mapHeader };
})();
