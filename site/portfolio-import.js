// Portfolio: mehrere Positionen auf einmal eintragen, aus einem Screenshot (Texterkennung im Browser) oder eingefügtem Text / CSV
(function () {
'use strict';
const M = window.MB, P = window.MBPF;
if (!M || !P) return;
const { esc, badge, label, fmtP } = M;
// Texterkennung: Tesseract.js, wird erst beim ersten Bild geladen. Das Bild bleibt auf dem Gerät.
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';

const dlg = document.getElementById('imp'), body = document.getElementById('impBody');
const S = { stage: 'in', text: '', rows: [], skipped: [], src: '', plat: null, other: '', replace: false, err: '', busy: '', pct: 0, run: 0 };

// ---------- Zahlen
const NUM_RE = /[+\-−]?\d{1,3}(?:['’  ]\d{3})+(?:[.,]\d+)?|[+\-−]?\d+(?:[.,]\d+)?/g;
function toNum(s) {
  let t = String(s).replace(/−/g, '-').replace(/['’  \s]/g, '');
  const c = t.lastIndexOf(','), d = t.lastIndexOf('.');
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (c >= 0) {
    const parts = t.split(',');
    t = parts.length > 2 || (parts[1].length === 3 && !/^[+-]?0$/.test(parts[0])) ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (d >= 0 && t.split('.').length > 2) t = t.replace(/\./g, '');
  const v = parseFloat(t);
  return isFinite(v) ? v : null;
}
const QTY_BEFORE = /(?:stk|stück|stueck|anzahl|menge|qty|quantity|shares|units|bestand|nominal|pcs)\.?\s*:?\s*$/i;
const QTY_AFTER = /^\s*(?:x\b|×|stk|stück|stueck|st\.|shares|units|pcs|aktien|anteile|titel)/i;
const COST_BEFORE = /(?:@|einstand\w*|kaufkurs|kaufpreis|ø|avg\.?|average|durchschn\w*|cost|gekauft zu|kauf)\s*:?\s*$/i;
const MONEY_BEFORE = /(?:chf|usd|eur|gbp|\$|€|£|fr\.?)\s*$/i;
const MONEY_AFTER = /^\s*(?:chf|usd|eur|gbp|hkd|jpy|\$|€|£|fr\b)/i;
// Datum, Uhrzeit, ISIN und Börsenkürzel mit Ziffern (0700.HK, 7203.T) zuerst entfernen
function scrub(line) {
  return line
    .replace(/\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
    .replace(/\b[A-Z]{2}[A-Z0-9]{9}\d\b/g, ' ')
    .replace(/\b\d{3,6}\.(?:HK|T|KS|KQ|SS|SZ|TW|TWO|NS|BO|SI|AX)\b/gi, ' ');
}
function numsIn(line) {
  const out = [], re = new RegExp(NUM_RE.source, 'g');
  let m;
  while ((m = re.exec(line))) {
    const raw = m[0], i = m.index, before = line.slice(Math.max(0, i - 16), i), after = line.slice(i + raw.length, i + raw.length + 8);
    if (/[A-Za-zÄÖÜäöü]$/.test(before)) continue;             // Teil eines Wortes, z. B. B2
    if (/^[A-WYZa-wyz]/.test(after)) continue;                // 3M, 5G … (x für «12x» bleibt)
    const v = toNum(raw);
    if (v == null) continue;
    out.push({ v: Math.abs(v), raw, pct: /^\s*%/.test(after), signed: /^[+\-−]/.test(raw),
      qtyL: QTY_BEFORE.test(before) || QTY_AFTER.test(after), costL: COST_BEFORE.test(before),
      money: MONEY_BEFORE.test(before) || MONEY_AFTER.test(after) });
  }
  return out;
}

// ---------- Titel erkennen
const fold = P.fold;
const STOP = new Set('USD CHF EUR GBP JPY HKD CNY AG SA INC CORP CO LTD PLC NV SE ETF ADR KAUF BUY SELL TOTAL WERT GESAMT DEPOT CASH AKTIEN AKTIE STK PCS ISIN OK THE AND FOR ALL NEW ONE ON OFF PL GV KURS PREIS MARKT HEUTE TAG YTD MAX MIN DE CH US EU IN AM PM NOW BUY HOLD'.split(' '));
const SUFFIX = /\b(?:inc|incorporated|pbc|llc|lp|gmbh|kgaa|bhd|tbk|pcl|corp|corporation|co|company|ltd|limited|plc|ag|sa|nv|se|spa|asa|ab|oyj|holding|holdings|group|gruppe|the|class [abc]|cl [abc]|reg|namen|inhaber|adr|ord|shs|registered|aktie|aktien|n)\b/g;
const core = n => fold(n).replace(/[^a-z0-9& ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
let IDX = null, IDX_N = 0;
function index() {
  const items = P.items();
  if (IDX && IDX_N === items.length) return IDX;
  const names = new Map(), ticks = new Map();
  const put = (map, k, it) => { if (!k) return; const o = map.get(k); if (!o || (o.db && !it.db)) map.set(k, it); };
  for (const it of items) {
    if (it.cls === 'fx') continue;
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
// Bester Titel in einer Zeile; loose = auch kleingeschriebene Kürzel (getippter Text)
function matchLine(line, loose) {
  const X = index();
  const L = ' ' + fold(line).replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  let best = null;
  for (const [k, it] of X.names) {
    if (best && k.length * 1.5 + 2 < best.score) break;
    if (L.includes(' ' + k + ' ')) {
      const sc = k.length * 1.5 + (it.db ? 0 : 1);
      if (!best || sc > best.score) best = { it, score: sc, tok: null };
    }
  }
  const toks = line.match(/[A-Za-z0-9][A-Za-z0-9.\-&]*/g) || [];
  for (const raw of toks) {
    const t = raw.replace(/[.\-](?:SW|US|HK|T|DE|L|PA|AS|MI|N|O|Q|UN|UW|VX|SE|EB)$/i, '');
    if (t.length < 2 || t.length > 7) continue;
    if (!loose && t !== t.toUpperCase()) continue;
    if (loose && t.length < 3 && t !== t.toUpperCase()) continue;
    const u = t.toUpperCase();
    if (STOP.has(u) || /^\d/.test(u)) continue;
    const it = X.ticks.get(u);
    if (!it) continue;
    const sc = u.length + 1.5 + (it.db ? 0 : 1);
    if (!best || sc > best.score) best = { it, score: sc, tok: raw };
  }
  return best;
}
const CASH_RE = /\b(?:bargeld|cash|guthaben|kontostand|konto|saldo|liquiditat|liquiditaet|verfugbar|verfuegbar|available|buying power|kaufkraft)\b/;
function cashOf(line) {
  const f = fold(line);
  if (!CASH_RE.test(f)) return null;
  const cur = (line.match(/\b(CHF|USD|EUR)\b/i) || [])[1];
  const n = numsIn(scrub(line)).filter(x => !x.pct);
  if (!n.length) return null;
  return { cash: cur ? cur.toUpperCase() : 'CHF', qty: n[0].v };
}

// Anzahl in einem Block wählen: beschriftet, sonst Anzahl × Kurs ≈ ein anderer Betrag im Block, sonst erste Zahl
function pickQty(it, nums, typed) {
  const c = nums.filter(n => !n.pct && n.v > 0);
  const lab = c.find(n => n.qtyL);
  const costN = c.find(n => n.costL);
  const res = { qty: null, cost: costN ? costN.v : null, sure: false };
  if (lab) { res.qty = lab.v; res.sure = true; return res; }
  const price = it && it.q && it.q.p > 0 ? it.q.p : null;
  if (price) {
    const r = P.toCHF(P.curOf(it));
    const prices = [price]; if (r && r.rate) prices.push(price * r.rate);
    let bestPair = null;
    for (const a of c) {
      if (a.signed || a === costN) continue;
      for (const b of c) {
        if (a === b || b.v <= 0) continue;
        for (const pr of prices) {
          const e = Math.abs(a.v * pr - b.v) / b.v;
          if (e < 0.07 && a.v * pr > 0 && (!bestPair || e < bestPair.e)) bestPair = { a, e };
        }
      }
    }
    if (bestPair) { res.qty = bestPair.a.v; res.sure = true; return res; }
  }
  const free = c.filter(n => !n.signed && !n.money && n !== costN);
  if (typed) {
    if (free[0]) res.qty = free[0].v;
    if (res.cost == null && free[1] && price && free[1].v > price * 0.1 && free[1].v < price * 10) res.cost = free[1].v;
    res.sure = !!free[0];
    return res;
  }
  const notPrice = free.filter(n => !price || Math.abs(n.v - price) / price > 0.04);
  if (notPrice[0]) res.qty = notPrice[0].v;
  return res;
}

// ---------- CSV / Tabelle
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
function parseTable(lines) {
  const head = lines[0];
  let d = null;
  for (const c of ['\t', ';', ',', '|']) if (splitRow(head, c).length >= 3) { d = c; break; }
  if (!d) return null;
  const H = splitRow(head, d).map(h => fold(h));
  const find = re => H.findIndex(h => re.test(h));
  const iQty = find(/anzahl|menge|quantit|qty|stuck|stueck|bestand|shares|units|nominal|position$/);
  if (iQty < 0) return null;
  const iSym = find(/symbol|ticker|kurzel|kuerzel|code|valor/);
  const iName = find(/name|titel|bezeichnung|instrument|wertpapier|description|produkt|security|asset|beschreibung/);
  const iCost = find(/einstand|kaufkurs|kaufpreis|avg|average|durchschn|cost/);
  const iIsin = find(/isin/);
  const rows = [], skipped = [];
  for (const line of lines.slice(1)) {
    const f = splitRow(line, d);
    if (f.length < 2 || !f.some(Boolean)) continue;
    const sym = iSym >= 0 ? f[iSym] : '', name = iName >= 0 ? f[iName] : '';
    let m = sym ? matchLine(sym, true) : null;
    if (!m && name) m = matchLine(name, true);
    if (!m) m = matchLine(f.filter((_, i) => i !== iQty && i !== iCost && i !== iIsin).join(' '), false);
    const qty = toNum(f[iQty]);
    const cost = iCost >= 0 ? toNum(f[iCost]) : null;
    const src = [sym, name].filter(Boolean).join(' · ') || line;
    if (!m) { const c = cashOf(line); if (c) { rows.push(Object.assign(c, { src })); continue; } }
    if (!m && !(qty > 0)) { skipped.push(line); continue; }
    rows.push({ id: m ? m.it.id : null, q: m ? '' : (name || sym), qty: qty != null ? Math.abs(qty) : null, cost: cost > 0 ? cost : null, src, sure: !!m && qty > 0 });
  }
  return { rows, skipped };
}

// ---------- Zeilen (Screenshot-Text oder getippt)
function parseText(text, fromImage) {
  let lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (!lines.length) return { rows: [], skipped: [] };
  if (!fromImage && lines.length >= 2) { const t = parseTable(lines); if (t) return t; }
  if (!fromImage) lines = lines.flatMap(l => l.split(/\s*;\s*|,\s+(?=[A-Za-zÀ-ÿ])/)).filter(Boolean);
  const rows = [], skipped = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const r = pickQty(cur.it, cur.nums, !fromImage);
    rows.push({ id: cur.it.id, qty: r.qty, cost: r.cost, src: cur.lines.join(' · '), sure: r.sure });
    cur = null;
  };
  for (const line of lines) {
    const c = cashOf(line);
    const m = c ? null : matchLine(line, !fromImage);
    if (c) { flush(); rows.push(Object.assign(c, { src: line, sure: true })); continue; }
    if (m) {
      let rest = scrub(line);
      if (m.tok) rest = rest.replace(m.tok, ' ');
      const nums = numsIn(rest);
      if (cur && cur.it === m.it && fromImage) { cur.lines.push(line); cur.nums.push(...nums); continue; }
      flush();
      cur = { it: m.it, lines: [line], nums };
      if (!fromImage) flush();
      continue;
    }
    // Zeile ohne Titel: im Screenshot gehören Zahlen darunter oft noch zur Position darüber
    if (fromImage && cur && cur.lines.length < 4 && /\d/.test(line)) { cur.lines.push(line); cur.nums.push(...numsIn(scrub(line))); continue; }
    flush();
    if (!fromImage && /\d/.test(line)) {
      const nums = numsIn(scrub(line)).filter(n => !n.pct);
      const word = line.replace(NUM_RE, ' ').replace(/[@x×]/g, ' ').replace(/\s+/g, ' ').trim();
      rows.push({ id: null, q: word, qty: nums[0] ? nums[0].v : null, cost: nums[1] && nums[1].costL ? nums[1].v : null, src: line, sure: false });
      continue;
    }
    if (/[A-Za-z]{2}/.test(line) && line.length > 2) skipped.push(line);
  }
  flush();
  return { rows, skipped };
}

// ---------- Texterkennung
let tessP = null, worker = null;
function loadTess() {
  if (window.Tesseract) return Promise.resolve();
  if (!tessP) tessP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = TESS_URL; s.async = true;
    s.onload = res; s.onerror = () => { tessP = null; rej(new Error('load')); };
    document.head.appendChild(s);
  });
  return tessP;
}
// Bild vorbereiten: Graustufen, dunkler Modus wird invertiert, kleine Bilder vergrössert
async function prep(file) {
  const img = await (window.createImageBitmap ? createImageBitmap(file) : new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file);
  }));
  const w0 = img.width, h0 = img.height;
  const sc = w0 < 900 ? 2 : w0 > 2400 ? 2400 / w0 : 1;
  const w = Math.round(w0 * sc), h = Math.round(h0 * sc);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, w, h);
  const d = cx.getImageData(0, 0, w, h), px = d.data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) { const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; px[i] = g; sum += g; }
  const dark = sum / (px.length / 4) < 110;
  for (let i = 0; i < px.length; i += 4) { let g = px[i]; if (dark) g = 255 - g; px[i] = px[i + 1] = px[i + 2] = g; }
  cx.putImageData(d, 0, 0);
  return cv;
}
async function ocr(files) {
  const run = ++S.run;
  const gone = () => S.run !== run || S.stage !== 'busy';
  S.stage = 'busy'; S.busy = 'Texterkennung wird geladen …'; S.pct = 0.03; draw();
  try { await loadTess(); } catch (e) { if (gone()) return; return fail('Die Texterkennung liess sich nicht laden. Prüf die Internetverbindung, oder füge den Text unten ein.'); }
  let n = 0;
  const total = files.length;
  try {
    if (!worker) {
      worker = await window.Tesseract.createWorker('eng', 1, { logger: m => {
        if (gone()) return;
        if (m.status === 'recognizing text') { S.busy = total > 1 ? `Bild ${n + 1} von ${total} wird gelesen …` : 'Bild wird gelesen …'; S.pct = 0.25 + 0.75 * ((n + (m.progress || 0)) / total); }
        else { S.busy = 'Texterkennung wird geladen (nur beim ersten Mal) …'; S.pct = Math.max(S.pct, 0.03 + 0.2 * (m.progress || 0)); }
        drawBusy();
      } });
      await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    }
    let text = '';
    for (const f of files) {
      if (gone()) return;
      const cv = await prep(f);
      const { data } = await worker.recognize(cv);
      text += (data && data.text ? data.text : '') + '\n';
      n++;
    }
    if (gone()) return;
    S.src = text;
    const R = parseText(text, true);
    if (!R.rows.length) { S.text = text.trim(); return fail('Im Bild habe ich keine bekannten Titel gefunden. Unten steht der gelesene Text: korrigiere ihn und tippe auf «Erkennen», oder versuch einen schärferen Screenshot der Positionsliste.'); }
    show(R);
  } catch (e) {
    if (gone()) return;
    fail('Das Bild liess sich nicht lesen. Versuch einen anderen Screenshot oder füge den Text ein.');
  }
}
function fail(msg) { S.stage = 'in'; S.err = msg; draw(); }

// ---------- Ansicht
const own = () => P.positions();
function show(R) {
  S.rows = R.rows.map((r, i) => Object.assign({ k: 'r' + i + Date.now().toString(36), on: true }, r));
  S.skipped = R.skipped.slice(0, 40);
  S.stage = 'list'; S.err = '';
  draw();
}
const qtyStr = v => v == null ? '' : String(+v.toFixed(8));
function rowHtml(r) {
  const it = r.id ? P.byId(r.id) : null;
  const cur = r.cash ? r.cash : it ? P.curOf(it) : '';
  const left = r.cash
    ? `<span class="av cash" aria-hidden="true">${esc(r.cash === 'CHF' ? 'Fr' : r.cash === 'EUR' ? '€' : '$')}</span><span class="ir-n"><b>Bargeld ${esc(r.cash)}</b><small>${esc(r.src || '')}</small></span>`
    : it ? `${badge(it, 'sm')}<button type="button" class="ir-n ir-chg" data-chg="${esc(r.k)}" title="Anderen Titel wählen"><b>${esc(it.name)} <span class="ir-t">${esc(label(it))}</span></b><small>${it.q && it.q.p != null ? fmtP(it.q.p, it) + ' ' + esc(cur) : ''}${r.src ? ' · gelesen: ' + esc(r.src) : ''}</small></button>`
    : `<span class="av" style="--b:#94A3B8" aria-hidden="true">?</span><div class="ir-n ac"><input class="search ir-q" data-q="${esc(r.k)}" type="search" placeholder="Titel suchen" value="${esc(r.q || '')}" aria-label="Titel suchen" autocomplete="off"><small>${r.src ? 'gelesen: ' + esc(r.src) : 'Titel aus der Liste wählen'}</small><div class="ac-list ir-ac" hidden role="listbox"></div></div>`;
  const miss = r.on && (!(r.qty > 0) || (!r.cash && !r.id));
  return `<div class="ir${r.on ? '' : ' off'}${miss ? ' miss' : ''}${!r.sure && r.on ? ' unsure' : ''}" data-k="${esc(r.k)}">
    <label class="ir-on"><input type="checkbox" data-on="${esc(r.k)}"${r.on ? ' checked' : ''} aria-label="Übernehmen"></label>
    <div class="ir-l">${left}</div>
    <label class="ir-f ir-qf"><span>${r.cash ? 'Betrag' : 'Anzahl'}</span><input class="search" data-qty="${esc(r.k)}" inputmode="decimal" value="${esc(qtyStr(r.qty))}" placeholder="fehlt"></label>
    ${r.cash ? '<span class="ir-f ir-cf"></span>' : `<label class="ir-f ir-cf"><span>Einstand <em>${esc(cur)}</em></span><input class="search" data-cost="${esc(r.k)}" inputmode="decimal" value="${esc(qtyStr(r.cost))}" placeholder="optional"></label>`}
    <button type="button" class="ir-x" data-rm="${esc(r.k)}" aria-label="Zeile entfernen">✕</button>
  </div>`;
}
function platSel() {
  const plat = S.plat || P.platforms()[0] || 'Swissquote';
  return `<select class="select" id="iPlat">${P.platOptions(plat)}</select>`;
}
function curPlat() {
  const v = S.plat || P.platforms()[0] || 'Swissquote';
  return v === '__other' ? S.other.trim() : v;
}
function draw() {
  const mob = window.matchMedia('(max-width: 760px)').matches;
  let h = `<div class="fm-h"><h2 id="impTitle">Mehrere auf einmal</h2><button type="button" class="close" data-ix aria-label="Schliessen">✕</button></div>`;
  if (S.stage === 'in') {
    h += `<label class="imp-drop" id="iDrop">
        <input type="file" id="iFile" accept="image/*" multiple hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m21 15-5-5-8 9"/></svg>
        <b>Screenshot wählen</b>
        <small>Mach in deiner Broker-App einen Screenshot der Positionsliste (Titel und Stückzahl sichtbar). Mehrere Bilder gehen auch.${mob ? '' : ' Du kannst ein Bild auch hierher ziehen oder mit Ctrl+V einfügen.'}</small>
      </label>
      <p class="imp-or"><span>oder Text einfügen</span></p>
      <textarea class="search imp-ta" id="iText" rows="6" placeholder="Eine Position pro Zeile, z. B.&#10;NVDA 12&#10;Nestlé 30 @ 86.50&#10;Bitcoin 0.05&#10;Bargeld CHF 2500&#10;&#10;Oder die Tabelle aus dem Broker-Export (CSV, Excel) hierher kopieren.">${esc(S.text)}</textarea>
      <p class="fm-err" role="alert">${esc(S.err)}</p>
      <div class="fm-btns"><span class="sp"></span><button type="button" class="pbtn" data-ix>Abbrechen</button><button type="button" class="pbtn primary" id="iGo">Erkennen</button></div>
      <p class="note fm-note"><svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg> Die Texterkennung läuft in deinem Browser. Bilder und Text verlassen dein Gerät nicht.</p>`;
  } else if (S.stage === 'busy') {
    h += `<div class="imp-busy"><div class="imp-spin" aria-hidden="true"></div><b id="iBusy">${esc(S.busy)}</b><div class="imp-bar"><i id="iBar" style="width:${(S.pct * 100).toFixed(0)}%"></i></div><button type="button" class="pbtn" id="iStop">Abbrechen</button></div>`;
  } else {
    const on = S.rows.filter(r => r.on);
    const plat = curPlat();
    const onPlat = own().filter(p => p.plat === plat && !p.ex).length;
    const missN = on.filter(r => !(r.qty > 0) || (!r.cash && !r.id)).length;
    const unsure = on.filter(r => !r.sure && r.qty > 0 && (r.cash || r.id)).length;
    const hint = [unsure ? `Bei ${unsure} bin ich unsicher (gelb), bitte die Anzahl prüfen.` : '', missN ? `${missN === 1 ? 'Einer Zeile fehlt' : missN + ' Zeilen fehlt'} der Titel oder die Anzahl (rot).` : ''].filter(Boolean).join(' ') || 'Kurz prüfen, dann übernehmen.';
    h += `<p class="imp-sum">${S.rows.length ? `<b>${S.rows.length} ${S.rows.length === 1 ? 'Position' : 'Positionen'} erkannt.</b> ${hint}` : 'Noch keine Zeilen. Füge unten eine hinzu.'}</p>
      <div class="fm-row imp-plat">
        <label class="fld"><span>Plattform für alle</span>${platSel()}</label>
        <label class="fld" id="iOtherW"${(S.plat === '__other') ? '' : ' hidden'}><span>Name der Plattform</span><input class="search" id="iOther" maxlength="40" placeholder="z. B. Cornèrtrader" value="${esc(S.other)}"></label>
      </div>
      ${onPlat ? `<label class="imp-rep"><input type="checkbox" id="iRep"${S.replace ? ' checked' : ''}> Meine ${onPlat} bisherigen Positionen auf ${esc(plat)} durch diese Liste ersetzen <small>(für ein Update mit einem neuen Screenshot)</small></label>` : ''}
      <div class="ir-list">${S.rows.map(rowHtml).join('')}</div>
      <button type="button" class="pbtn sm imp-add" id="iAdd"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Zeile hinzufügen</button>
      ${S.skipped.length ? `<details class="imp-skip"><summary>${S.skipped.length} Zeilen ohne erkannten Titel</summary><ul>${S.skipped.map((l, i) => `<li><span>${esc(l)}</span><button type="button" class="pbtn sm" data-sk="${i}">Als Position</button></li>`).join('')}</ul></details>` : ''}
      ${S.src ? `<details class="imp-skip"><summary>Gelesenen Text anzeigen</summary><pre>${esc(S.src.trim())}</pre></details>` : ''}
      <p class="fm-err" role="alert">${esc(S.err)}</p>
      <div class="fm-btns"><button type="button" class="pbtn" id="iBack">Zurück</button><span class="sp"></span><button type="button" class="pbtn primary" id="iSave"${on.length ? '' : ' disabled'}>${on.length} übernehmen</button></div>`;
  }
  body.innerHTML = h;
  wire();
}
function drawBusy() {
  const b = document.getElementById('iBusy'), bar = document.getElementById('iBar');
  if (b) b.textContent = S.busy;
  if (bar) bar.style.width = (S.pct * 100).toFixed(0) + '%';
}
const rowOf = k => S.rows.find(r => r.k === k);
function refreshCounts() {
  const on = S.rows.filter(r => r.on);
  const b = document.getElementById('iSave');
  if (b) { b.textContent = on.length + ' übernehmen'; b.disabled = !on.length; }
  for (const el of body.querySelectorAll('.ir')) {
    const r = rowOf(el.dataset.k); if (!r) continue;
    el.classList.toggle('off', !r.on);
    el.classList.toggle('miss', r.on && (!(r.qty > 0) || (!r.cash && !r.id)));
  }
}
function wire() {
  body.querySelectorAll('[data-ix]').forEach(b => b.addEventListener('click', close));
  if (S.stage === 'in') {
    const fi = document.getElementById('iFile'), drop = document.getElementById('iDrop');
    fi.addEventListener('change', () => { const f = [...(fi.files || [])].filter(x => /^image\//.test(x.type)); if (f.length) ocr(f); });
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => {
      e.preventDefault(); drop.classList.remove('over');
      const f = [...(e.dataTransfer.files || [])].filter(x => /^image\//.test(x.type));
      if (f.length) ocr(f);
    });
    const ta = document.getElementById('iText');
    ta.addEventListener('input', () => { S.text = ta.value; });
    document.getElementById('iGo').addEventListener('click', () => {
      S.text = ta.value;
      if (!S.text.trim()) { S.err = 'Wähle einen Screenshot oder füge Text ein.'; draw(); return; }
      S.src = '';
      const R = parseText(S.text, false);
      if (!R.rows.length) { S.err = 'Ich habe keine Positionen erkannt. Schreib pro Zeile einen Titel und eine Zahl, z. B. «AAPL 10».'; draw(); return; }
      show(R);
    });
    return;
  }
  if (S.stage === 'busy') {
    document.getElementById('iStop').addEventListener('click', () => { S.run++; S.stage = 'in'; draw(); });
    return;
  }
  const ps = document.getElementById('iPlat');
  ps.addEventListener('change', () => { S.plat = ps.value; S.replace = false; draw(); if (S.plat === '__other') document.getElementById('iOther').focus(); });
  const oi = document.getElementById('iOther');
  if (oi) oi.addEventListener('change', () => { S.other = oi.value; draw(); });
  const rep = document.getElementById('iRep');
  if (rep) rep.addEventListener('change', () => { S.replace = rep.checked; });
  document.getElementById('iBack').addEventListener('click', () => { S.stage = 'in'; S.err = ''; draw(); });
  document.getElementById('iAdd').addEventListener('click', () => {
    const k = 'n' + Date.now().toString(36);
    S.rows.push({ k, id: null, q: '', qty: null, cost: null, on: true, sure: true });
    draw(); const q = body.querySelector(`[data-q="${k}"]`); if (q) q.focus();
  });
  body.querySelectorAll('[data-sk]').forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.sk, line = S.skipped[i];
    const nums = numsIn(scrub(line)).filter(n => !n.pct);
    const k = 'n' + Date.now().toString(36);
    S.rows.push({ k, id: null, q: line.replace(NUM_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, 40), qty: nums[0] ? nums[0].v : null, cost: null, src: line, on: true, sure: false });
    S.skipped.splice(i, 1);
    draw(); const q = body.querySelector(`[data-q="${k}"]`); if (q) q.focus();
  }));
  body.querySelector('.ir-list').addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { S.rows = S.rows.filter(r => r.k !== rm.dataset.rm); draw(); return; }
    const ch = e.target.closest('[data-chg]');
    if (ch) { const r = rowOf(ch.dataset.chg); if (r) { const it = P.byId(r.id); r.q = it ? it.name : ''; r.id = null; draw(); const q = body.querySelector(`[data-q="${r.k}"]`); if (q) { q.focus(); q.select(); openAc(q); } } }
  });
  body.querySelector('.ir-list').addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.on) { const r = rowOf(t.dataset.on); if (r) r.on = t.checked; refreshCounts(); }
  });
  body.querySelector('.ir-list').addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.qty) { const r = rowOf(t.dataset.qty); if (r) { const v = P.parseNum(t.value); r.qty = v != null && !isNaN(v) && v > 0 ? v : null; r.sure = true; t.closest('.ir').classList.remove('unsure'); } refreshCounts(); }
    else if (t.dataset.cost) { const r = rowOf(t.dataset.cost); if (r) { const v = P.parseNum(t.value); r.cost = v != null && !isNaN(v) && v > 0 ? v : null; } }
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
    const o = e.target.closest('.ac-it'); if (!o) return;
    e.preventDefault();
    choose(l.parentElement.querySelector('.ir-q').dataset.q, o.dataset.id);
  }));
  document.getElementById('iSave').addEventListener('click', save);
}
function openAc(q) {
  const l = q.parentElement.querySelector('.ir-ac');
  const hits = P.search(q.value).filter(it => it.cls !== 'fx');
  const owned = P.owned();
  l.innerHTML = hits.length ? hits.map((it, i) => `<div class="ac-it" role="option" data-id="${esc(it.id)}" aria-selected="${i === 0}">${badge(it, 'sm')}<span class="ac-n"><b>${esc(it.name)}</b><small>${esc(label(it))} · ${esc(P.regionOf(it))}</small></span><span class="ac-p">${fmtP(it.q.p, it)} <small>${esc(P.curOf(it))}</small>${owned.has(it.id) ? '<small class="ac-own">hast du</small>' : ''}</span></div>`).join('')
    : (q.value.trim() ? '<div class="ac-none">Nichts gefunden.</div>' : '');
  l.hidden = !q.value.trim();
}
function choose(k, id) {
  const r = rowOf(k); if (!r) return;
  r.id = id; r.q = '';
  draw();
  const qi = body.querySelector(`[data-qty="${k}"]`); if (qi && !(r.qty > 0)) qi.focus();
}
function save() {
  const plat = curPlat();
  if (!plat) { S.err = 'Bitte einen Namen für die Plattform eingeben.'; draw(); return; }
  const on = S.rows.filter(r => r.on);
  const bad = on.filter(r => !(r.qty > 0) || (!r.cash && !r.id));
  if (bad.length) {
    S.err = bad.length === 1 ? 'Bei einer Zeile fehlt der Titel oder die Anzahl. Ergänze sie oder nimm das Häkchen weg.' : `Bei ${bad.length} Zeilen fehlt der Titel oder die Anzahl. Ergänze sie oder nimm das Häkchen weg.`;
    draw(); const el = body.querySelector('.ir.miss'); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }
  const list = on.map(r => r.cash ? { cash: r.cash, qty: r.qty, plat } : Object.assign({ id: r.id, qty: r.qty, plat }, r.cost > 0 ? { cost: r.cost } : {}));
  const n = P.addMany(list, { replacePlat: S.replace ? plat : null });
  dlg.close();
  P.toast(`${n} ${n === 1 ? 'Position' : 'Positionen'} auf ${plat} übernommen.`);
}

function open() {
  Object.assign(S, { stage: 'in', rows: [], skipped: [], src: '', err: '', replace: false, plat: S.plat && S.plat !== '__other' ? S.plat : null });
  draw();
  if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
}
function close() { dlg.close(); }
dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
dlg.addEventListener('close', () => { S.run++; S.stage = 'in'; P.render(); });
document.addEventListener('paste', e => {
  if (!dlg.open || S.stage !== 'in') return;
  const f = [...((e.clipboardData && e.clipboardData.files) || [])].filter(x => /^image\//.test(x.type));
  if (f.length) { e.preventDefault(); ocr(f); }
});
window.MBPI = { open, isOpen: () => dlg.open, parseText };
})();
