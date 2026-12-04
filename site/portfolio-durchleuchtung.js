// ETF-Durchleuchtung: zerlegt deine Aktien-ETFs in ihre Titel, rechnet sie mit deinen Einzelaktien zusammen
// und zeigt die echte Gewichtung pro Firma, versteckte Klumpen und Doppelungen.
// Bestandslisten: durchleuchtung.json (Referenz-ETFs von iShares/Invesco, einmal pro Woche, siehe scripts/build_durchleuchtung.py)
(function () {
'use strict';
const M = window.MB;
const { esc, num } = M;
const P = () => window.MBPF;
let D = null, loading = false, RX = null;

function load() {
  if (D || loading) return;
  loading = true;
  M.getJSON('durchleuchtung.json').then(d => {
    D = d && Array.isArray(d.koerbe) ? d : false;
    RX = D ? { ohne: D.ohne.map(s => new RegExp(s)), k: D.koerbe.map(k => [k, new RegExp(k.muster)]) } : null;
    P().render();
  });
}

// ---------- Firmen über Namen und Kürzel zusammenführen
const STOP = new Set(('inc corp corporation co company ltd limited plc ag sa s a nv se spa asa ab oyj as holding holdings group class cl reg registered ' +
  'the of and com adr ads shs ord par npv new namen inhaber n i ii pref preferred cie compagnie financiere de sab cv bhd tbk kgaa ' +
  'participation certificate cert units unit gdr sponsored').split(' '));
// erstes Wort zu allgemein, dann zählen zwei
const TWO = new Set(('deutsche banco bank swiss taiwan novo general american united royal british china london sk hong new south first ' +
  'national international siemens samsung eli johnson texas applied home sun bajaj tata hdfc icici mitsubishi sumitomo mizuho tokyo ' +
  'nippon hyundai lg kb shin ping east west north air credit banca intesa china hang great canadian').split(' '));
const ALIAS = { 'tsmc': 'taiwan semiconductor', 'alphabet': 'alphabet', 'google': 'alphabet', 'facebook': 'meta', 'lvmh moet': 'lvmh', 'moet hennessy': 'lvmh',
  'lvmh': 'lvmh', 'nestle': 'nestle', 'muenchener': 'munchener', 'munich': 'munchener', 'meta platforms': 'meta' };
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function nameKey(n) {
  const t = fold(n).replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => w && !STOP.has(w));
  if (!t.length) return fold(n);
  let k = TWO.has(t[0]) && t[1] ? t[0] + ' ' + t[1] : t[0];
  return ALIAS[k] || ALIAS[t[0]] || k;
}
const tickBase = s => String(s || '').toUpperCase().replace(/\.[A-Z]{1,3}$/, '').replace(/[^A-Z0-9]/g, '');
const pretty = n => /[a-z]/.test(n) ? n : String(n).split(/\s+/).filter(w => !/^(PS|PAR|N|REG|NPV|ORD|SHS|ADR|NON|VTG|PREF|PRF)$/.test(w)).map(w => w.length <= 3 && !/^(COM|INC|THE|AND|DE|OF)$/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase()).join(' ')
  .replace(/\b(Inc|Corp|Corporation|Com|Ltd|PLC|AG|SA|NV|SE|Class [A-C]|CL [A-C]|Holdings?)\b\.?/g, '').replace(/\s{2,}/g, ' ').trim();

// ---------- Welcher Korb passt zu einem ETF
function basketFor(it) {
  if (!it || it.cls !== 'etf' || !RX) return null;
  const kat = P().etfKat(it);
  if (kat !== 'aktien' && kat !== 'themen') return { skip: kat === 'rohstoffe' ? 'Rohstoffe' : kat === 'anleihen' || kat === 'geldmarkt' ? 'Anleihen' : kat === 'krypto' ? 'Krypto' : kat === 'immobilien' ? 'Immobilien' : 'keine Aktien' };
  const t = fold([it.index, it.name, it.art].filter(Boolean).join(' '));
  if (RX.ohne.some(r => r.test(t))) return { skip: /equal|gleich/.test(t) ? 'gleich gewichtet, keine Klumpen' : /ex[- ]?us/.test(t) ? 'Index ohne passende Liste' : 'keine Aktien' };
  for (const [k, r] of RX.k) if (r.test(t)) return k.h && k.h.length ? { k } : { skip: 'Bestandsliste fehlt noch' };
  return { skip: 'Index nicht erkannt' };
}

const SECT = { 'information technology': 'Technologie', 'financials': 'Finanzen', 'health care': 'Gesundheit', 'consumer discretionary': 'Konsum',
  'consumer staples': 'Konsum', 'communication': 'Kommunikation', 'industrials': 'Industrie', 'energy': 'Energie & Material', 'materials': 'Energie & Material',
  'real estate': 'Immobilien', 'utilities': 'Versorger' };
const LAND = { 'united states': 'USA', 'switzerland': 'Schweiz', 'japan': 'Japan', 'united kingdom': 'Grossbritannien', 'canada': 'Kanada', 'france': 'Frankreich',
  'germany': 'Deutschland', 'taiwan': 'Taiwan', 'china': 'China', 'netherlands': 'Niederlande', 'india': 'Indien', 'korea (south)': 'Südkorea', 'korea': 'Südkorea',
  'australia': 'Australien', 'denmark': 'Dänemark', 'sweden': 'Schweden', 'spain': 'Spanien', 'italy': 'Italien', 'hong kong': 'Hongkong', 'brazil': 'Brasilien',
  'ireland': 'Irland', 'saudi arabia': 'Saudi-Arabien', 'south africa': 'Südafrika', 'finland': 'Finnland', 'belgium': 'Belgien', 'singapore': 'Singapur' };
const REG_LAND = { us: 'USA', ch: 'Schweiz' };
const COL = ['#7C3AED', '#EA580C', '#0D9488', '#D97706', '#DB2777', '#16A34A', '#0284C7', '#C026D3', '#B45309', '#475569'];

// ---------- Rechnung
const scaleOf = k => k.src === 'schaetzung' ? 1 : (k.sum && k.sum > 50 ? 100 / k.sum : 1); // Cash und Derivate herausrechnen
let memoA = null, memoX = null;
function compute(A) {
  if (!A || !D) return null;
  if (A === memoA && memoX) return memoX;
  memoA = A; memoX = compute0(A);
  return memoX;
}
function compute0(A) {
  const H = A.H.filter(h => !h.cash && h.value > 0);
  const total = A.H.reduce((s, h) => s + (h.value || 0), 0);
  if (!(total > 0)) return null;
  const firms = {}, byTick = {};
  const firm = (key, name) => firms[key] || (firms[key] = { key, name, direct: 0, via: [], v: 0, open: null, sec: null });
  const etfs = [], skipped = [];
  const sect = {}, land = {};
  let etfV = 0, seenV = 0, restV = 0, stockV = 0;
  // Einzelaktien zuerst, damit ihr Name und ihre Detailansicht gelten
  for (const h of H) {
    if (!h.it || h.it.cls !== 'stock') continue;
    const k = nameKey(h.it.name || h.name);
    const f = firm(k, h.it.name || h.name);
    f.direct += h.value; f.v += h.value; f.open = h.key; f.lbl = M.label ? M.label(h.it) : h.lbl;
    byTick[tickBase(h.it.id)] = k;
    stockV += h.value;
    const s = h.sector || 'Sonstige'; sect[s] = (sect[s] || 0) + h.value;
    const l = REG_LAND[h.it.region] || (h.region === 'Europa' ? 'Europa (Einzelaktien)' : h.region || 'Andere'); land[l] = (land[l] || 0) + h.value;
  }
  let ci = 0;
  for (const h of H) {
    if (!h.it || h.it.cls !== 'etf') continue;
    const b = basketFor(h.it);
    etfV += h.value;
    if (!b || b.skip) { skipped.push({ h, why: b ? b.skip : 'unbekannt' }); continue; }
    const k = b.k, col = COL[ci++ % COL.length];
    const sum = k.h.reduce((s, r) => s + r[2], 0);
    const scale = scaleOf(k);
    const top = [];
    for (const r of k.h) {
      const [n, t, w, sec, loc] = r;
      const v = h.value * w * scale / 100;
      let key = nameKey(n);
      const tb = tickBase(t);
      if (!firms[key] && byTick[tb] && fold(firms[byTick[tb]].name).slice(0, 3) === fold(n).slice(0, 3)) key = byTick[tb];
      const f = firm(key, pretty(n));
      if (!f.t && tb) f.t = tb;
      const ex = f.via.find(x => x.h === h);
      if (ex) ex.v += v; else f.via.push({ h, v, col });
      f.v += v;
      if (sec && !f.sec) f.sec = SECT[fold(sec)] || sec;
      if (sec) { const s = SECT[fold(sec)] || sec; sect[s] = (sect[s] || 0) + v; }
      if (loc) { const l = LAND[fold(loc)] || loc; land[l] = (land[l] || 0) + v; }
      top.push([key, v]);
    }
    const seen = h.value * sum * scale / 100;
    seenV += seen; restV += h.value - seen;
    if (!k.h[0][3]) { sect['nicht aufgeschlüsselt'] = (sect['nicht aufgeschlüsselt'] || 0) + seen; land['nicht aufgeschlüsselt'] = (land['nicht aufgeschlüsselt'] || 0) + seen; }
    etfs.push({ h, k, col, seen, n: k.n, top: top.sort((a, b) => b[1] - a[1]).slice(0, 3) });
  }
  if (restV > 0) { sect['übrige ETF-Titel'] = (sect['übrige ETF-Titel'] || 0) + restV; land['übrige ETF-Titel'] = (land['übrige ETF-Titel'] || 0) + restV; }
  const list = Object.values(firms).filter(f => f.v > 0).sort((a, b) => b.v - a.v);
  for (const f of list) { f.w = f.v / total; f.nSrc = f.via.length + (f.direct > 0 ? 1 : 0); }
  const hidden = list.filter(f => f.nSrc >= 2 && f.w >= 0.003);
  const klumpen = list.filter(f => f.w >= 0.05);
  const arr = o => Object.entries(o).map(([k, v]) => ({ k, v, w: v / total })).sort((a, b) => (/^(übrige|nicht)/.test(a.k) - /^(übrige|nicht)/.test(b.k)) || b.v - a.v);
  return { total, list, hidden, klumpen, etfs, skipped, etfV, seenV, restV, stockV, sect: arr(sect), land: arr(land),
    nFirms: etfs.reduce((m, e) => Math.max(m, e.n || 0), 0), est: etfs.some(e => e.k.src === 'schaetzung') };
}

// ---------- Darstellung
const pct = (w, d) => num(w * 100, d != null ? d : w >= 0.1 ? 1 : w >= 0.01 ? 1 : 2) + '&nbsp;%';
const chf = v => P().chf(v, 0);
const DIRECT = 'var(--pc-blue)';
function short(h) { const it = h.it; return it && (it.short || (M.label ? M.label(it) : it.id)) || h.name; }

function heroHtml(X) {
  const top = X.list[0];
  const big = X.hidden[0];
  let s;
  if (!X.etfs.length) s = 'Keiner deiner ETFs lässt sich gerade durchleuchten.';
  else if (big) {
    const parts = [];
    if (big.direct > 0) parts.push(`direkt ${pct(big.direct / X.total)}`);
    parts.push(`über ${big.via.length === 1 ? 'einen ETF' : big.via.length + ' ETFs'} ${pct(big.via.reduce((a, x) => a + x.v, 0) / X.total)}`);
    s = `<b>${esc(big.name)}</b> steckt ${big.direct > 0 ? 'als Einzelaktie und ' : ''}in ${big.via.length === 1 ? 'einem deiner ETFs' : big.via.length + ' deiner ETFs'}. Zusammen sind das <b>${pct(big.w)}</b> deines Portfolios (${parts.join(' + ')}).`;
  } else s = `Dein grösster echter Einzeltitel ist <b>${esc(top.name)}</b> mit <b>${pct(top.w)}</b> deines Portfolios.`;
  const tone = X.klumpen.some(f => f.w >= 0.1) ? 'bad' : X.klumpen.length ? 'mixed' : 'good';
  const cover = X.etfV > 0 ? (X.etfV - X.skipped.reduce((a, x) => a + x.h.value, 0)) / X.etfV : 0;
  const top10 = X.list.slice(0, 10).reduce((a, f) => a + f.w, 0);
  return `<div class="px-hero t-${tone}">
    <div class="px-ht"><span class="px-kick">Echte Gewichtung</span><p>${s}</p></div>
    <div class="px-kpis">
      <div><b>${X.klumpen.length}</b><span>Klumpen über 5&nbsp;%</span></div>
      <div><b>${pct(top10, 0)}</b><span>stecken in den 10 grössten Firmen</span></div>
      <div><b>${X.nFirms ? '~' + num(X.nFirms, 0) : X.list.length}</b><span>Firmen in deinen ETFs</span></div>
      <div><b>${pct(cover, 0)}</b><span>deiner ETFs durchleuchtet</span></div>
    </div></div>`;
}

function firmRow(f, X, maxW) {
  const segs = [];
  if (f.direct > 0) segs.push([f.direct, DIRECT, 'direkt']);
  for (const x of f.via) segs.push([x.v, x.col, short(x.h)]);
  const bar = segs.map(([v, c, l]) => `<i style="width:${(v / X.total / maxW * 100).toFixed(2)}%;background:${c}" title="${esc(l)}: ${esc(chf(v))} CHF"></i>`).join('');
  const chips = segs.map(([v, c, l]) => `<span class="px-src" style="--c:${c}">${esc(l)}</span>`).join('');
  const flag = f.w >= 0.1 ? '<span class="px-flag hi">Klumpen</span>' : f.w >= 0.05 ? '<span class="px-flag">Klumpen</span>' : f.nSrc >= 2 ? '<span class="px-flag dup">mehrfach</span>' : '';
  const tag = f.open ? 'button' : 'div';
  return `<li><${tag} class="px-r"${f.open ? ` type="button" data-open="${esc(f.open)}"` : ''}>
    <span class="px-n"><b>${esc(f.name)}</b>${flag}<span class="px-srcs">${chips}</span></span>
    <span class="px-bar">${bar}</span>
    <span class="px-w">${pct(f.w)}</span><span class="px-v">${esc(chf(f.v))}</span></${tag}></li>`;
}

function topHtml(X) {
  const L = X.list.slice(0, 20);
  if (!L.length) return '';
  const maxW = Math.max(L[0].w, 0.0001);
  const legend = [`<span class="px-src" style="--c:${DIRECT}">direkt gehalten</span>`].concat(X.etfs.map(e => `<span class="px-src" style="--c:${e.col}">${esc(short(e.h))}</span>`)).join('');
  return `<div class="pcard px-top"><div class="pc-h"><h2>Deine echte Gewichtung</h2><span class="note">Einzelaktien und ETF-Anteile zusammengerechnet</span></div>
    <div class="px-leg">${legend}</div>
    <ul class="px-l">${L.map(f => firmRow(f, X, maxW)).join('')}</ul>
    <p class="note">Anteil am ganzen Portfolio inklusive Bargeld. Ab 5&nbsp;% gilt eine Firma hier als Klumpen, ab 10&nbsp;% als grosser Klumpen.${X.restV > 0 ? ` ${esc(chf(X.restV))} CHF deiner ETFs liegen in kleineren Titeln, die nicht einzeln aufgeführt sind.` : ''}</p>
  </div>`;
}

function hiddenHtml(X) {
  if (!X.hidden.length) return `<div class="pcard"><div class="pc-h"><h2>Versteckte Doppelungen</h2></div><p class="note">Keine Firma steckt in mehreren deiner Positionen. Deine ETFs und Einzelaktien überschneiden sich kaum.</p></div>`;
  return `<div class="pcard"><div class="pc-h"><h2>Versteckte Doppelungen</h2><span class="note">${X.hidden.length} ${X.hidden.length === 1 ? 'Firma' : 'Firmen'} in mehreren Positionen</span></div>
    <ul class="px-dup">${X.hidden.slice(0, 8).map(f => {
      const src = (f.direct > 0 ? ['als Einzelaktie'] : []).concat(f.via.map(x => esc(short(x.h))));
      const last = src.length > 1 ? src.slice(0, -1).join(', ') + ' und ' + src[src.length - 1] : src[0];
      return `<li><b>${esc(f.name)}</b> <span>${pct(f.w)}</span><small>steckt ${f.direct > 0 ? '' : 'in '}${last}</small></li>`;
    }).join('')}</ul>
    ${X.hidden.length > 8 ? `<p class="note">und ${X.hidden.length - 8} weitere</p>` : ''}
  </div>`;
}

function mixHtml(title, arr, X, colors) {
  const L = arr.filter(x => x.w >= 0.003).slice(0, 9);
  if (!L.length) return '';
  const maxW = Math.max(...L.map(x => x.w));
  return `<div class="pcard"><div class="pc-h"><h2>${title}</h2><span class="note">nach Durchleuchtung</span></div>
    <ul class="px-mix">${L.map((x, i) => `<li><span class="k">${esc(x.k)}</span><span class="bar"><i style="width:${(x.w / maxW * 100).toFixed(1)}%;background:${/^(übrige|nicht)/.test(x.k) ? 'var(--line)' : colors[x.k] || COL[i % COL.length]}"></i></span><b>${pct(x.w, 1)}</b></li>`).join('')}</ul></div>`;
}

function etfHtml(X) {
  const fmtD = d => { try { const [y, m, dd] = d.split('-').map(Number); return `${dd}.${m}.${y}`; } catch (e) { return d || ''; } };
  const rows = X.etfs.map(e => {
    const k = e.k;
    const src = k.src === 'schaetzung' ? 'grösste Titel geschätzt (Stand Ende 2025)' : `${k.n ? num(k.n, 0) + ' Titel, ' : ''}Liste von ${k.src === 'invesco' ? 'Invesco' : 'iShares'} (${esc(k.ref)}) vom ${fmtD(k.d)}`;
    return `<li><button type="button" data-open="${esc(e.h.key)}" class="px-e"><i class="px-dot" style="background:${e.col}"></i>
      <span class="px-en"><b>${esc(e.h.name)}</b><small>${esc(k.name)}${k.nah ? ' · ähnlicher Index' : ''} · ${src}</small>
      <small class="px-et">Grösste Anteile: ${e.top.map(([key, v]) => `${esc(X.list.find(f => f.key === key).name)} ${esc(chf(v))}&nbsp;CHF`).join(' · ')}</small></span>
      <span class="px-v">${esc(chf(e.h.value))}</span></button></li>`;
  });
  const skip = X.skipped.map(s => `<li><button type="button" data-open="${esc(s.h.key)}" class="px-e off"><i class="px-dot"></i><span class="px-en"><b>${esc(s.h.name)}</b><small>nicht durchleuchtet: ${esc(s.why)}</small></span><span class="px-v">${esc(chf(s.h.value))}</span></button></li>`);
  return `<div class="pcard"><div class="pc-h"><h2>Deine ETFs</h2><span class="note">so wurden sie zerlegt</span></div>
    <ul class="px-el">${rows.concat(skip).join('')}</ul>
    <details class="px-how"><summary>So gerechnet</summary><p>Für jeden Aktien-ETF sucht die Seite seinen Index (zum Beispiel S&amp;P 500 oder MSCI World) und nimmt die vollständige Bestandsliste eines grossen ETFs auf denselben Index, gratis von iShares oder Invesco, einmal pro Woche. Dein ETF-Wert wird mit den Gewichten verteilt und mit deinen Einzelaktien über den Firmennamen zusammengerechnet. «Ähnlicher Index» heisst: es gibt keine Liste für genau deinen Index, deshalb dient ein naher Verwandter (etwa MSCI Switzerland für SMI und SPI). Anleihen-, Rohstoff- und Krypto-ETFs enthalten keine Aktien und bleiben aussen vor.</p></details>
  </div>`;
}

function html(R) {
  if (D === null) { load(); return '<div class="pcard"><p class="note">Bestandslisten der ETFs werden geladen …</p></div>'; }
  if (D === false) return '<div class="pcard"><div class="pc-h"><h2>ETF-Durchleuchtung</h2></div><p class="note">Die Bestandslisten der ETFs fehlen gerade. Sie werden beim nächsten Datenlauf erstellt, schau später nochmals vorbei.</p></div>';
  const A = P().analysis();
  const X = compute(A);
  if (!X) return '';
  if (!X.etfs.length && !X.skipped.length) return `<div class="pcard px-empty"><div class="pc-h"><h2>ETF-Durchleuchtung</h2></div><p>Du hältst noch keine ETFs. Sobald du einen Aktien-ETF erfasst, zeigt dieser Reiter, welche Firmen wirklich drinstecken und wo sie sich mit deinen Einzelaktien überschneiden.</p></div>`;
  const secCol = Object.assign({}, M.SECTOR_COLOR || {});
  return heroHtml(X) + `<div class="pf-ovg">${topHtml(X)}<div class="pf-col">${hiddenHtml(X)}${etfHtml(X)}</div></div>` +
    `<div class="px-2">${mixHtml('Echte Branchen', X.sect, X, secCol)}${mixHtml('Echte Länder', X.land, X, { 'USA': '#2563EB', 'Schweiz': '#DC2626' })}</div>` +
    (X.est ? '<p class="note pad">Bei Körben mit dem Hinweis «geschätzt» war die echte Liste noch nicht abrufbar; dort gelten gerundete Gewichte der grössten Titel.</p>' : '');
}

// kurzer Hinweis für die Übersicht: grösster versteckter Klumpen
function warn(A) {
  if (!D) { if (D === null) load(); return null; }
  const X = compute(A);
  if (!X) return null;
  const f = X.hidden.find(x => x.w >= 0.05) || X.hidden.find(x => x.direct > 0);
  if (!f) return null;
  return f.w >= 0.05 ? `Versteckter Klumpen: ${f.name} macht über ETFs und Einzelaktien zusammen ${num(f.w * 100, 1)} % deines Portfolios aus (Positionen › Durchleuchtung).`
    : `${f.name} hältst du direkt und zusätzlich über ${f.via.length === 1 ? 'einen ETF' : f.via.length + ' ETFs'}, zusammen ${num(f.w * 100, 1)} % (Positionen › Durchleuchtung).`;
}

// ---------- Für die Positionsliste: was zusätzlich über ETFs gehalten wird
let stockMap = null, stockN = -1;
function stockFor(f) {
  const items = P().items();
  if (!stockMap || stockN !== items.length) {
    stockMap = { n: {}, t: {} }; stockN = items.length;
    for (const it of items) {
      if (it.cls !== 'stock' || it.list || it.man) continue;
      const k = nameKey(it.name); if (!stockMap.n[k]) stockMap.n[k] = it;
      const t = tickBase(it.id); if (!stockMap.t[t]) stockMap.t[t] = it;
    }
  }
  const a = stockMap.n[f.key]; if (a) return a;
  const b = f.t && stockMap.t[f.t];
  return b && fold(b.name).slice(0, 3) === fold(f.name).slice(0, 3) ? b : null;
}
function indirect(A) {
  if (!D) { if (D === null) load(); return null; }
  const X = compute(A);
  if (!X) return null;
  const byKey = {}, etf = {};
  for (const e of X.etfs) etf[e.h.key] = { n: e.n };
  for (const f of X.list) {
    if (!f.open || !f.via.length) continue;
    byKey[f.open] = { v: f.via.reduce((s, x) => s + x.v, 0), via: f.via.map(x => ({ name: short(x.h), v: x.v })) };
  }
  const only = X.list.filter(f => !(f.direct > 0) && f.w >= 0.004).slice(0, 12)
    .map(f => ({ name: f.name, v: f.v, w: f.w, it: stockFor(f), via: f.via.map(x => ({ name: short(x.h), v: x.v })) }));
  return { byKey, etf, only, total: X.total };
}
// Firmen-Gewicht (über ETFs) für einen Titel, z. B. für die Neukauf-Prüfung
function exposure(A, it) {
  if (!D || !it) return null;
  const X = compute(A); if (!X) return null;
  const k = nameKey(it.name), t = tickBase(it.id);
  const f = X.list.find(x => x.key === k) || X.list.find(x => x.t && x.t === t && fold(x.name).slice(0, 3) === fold(it.name).slice(0, 3));
  return f ? { w: f.w, v: f.v, via: f.via.map(x => short(x.h)), direct: f.direct } : null;
}

// ---------- Detailansicht eines ETFs: was steckt drin, was hast du auch direkt
function etfDetail(h) {
  if (D === null) { load(); return '<p class="note">Bestandsliste wird geladen …</p>'; }
  if (D === false) return '<p class="note">Die Bestandslisten der ETFs fehlen gerade. Sie werden beim nächsten Datenlauf erstellt.</p>';
  const A = P().analysis(); const X = compute(A);
  if (!X) return '';
  const sk = X.skipped.find(s => s.h.key === h.key);
  if (sk) return `<p class="note">Dieser ETF lässt sich nicht durchleuchten: ${esc(sk.why)}.</p>`;
  const e = X.etfs.find(x => x.h.key === h.key);
  if (!e) return '<p class="note">Keine Bestandsliste für diesen ETF.</p>';
  const k = e.k, sc = scaleOf(k);
  const rows = k.h.slice(0, 20).map(r => {
    const [n, t, w] = r;
    const v = h.value * w * sc / 100;
    let key = nameKey(n);
    let f = X.list.find(x => x.key === key);
    if (!f) { const tb = tickBase(t); f = X.list.find(x => x.t === tb); }
    const it = f ? (f.open ? P().byId(f.open) : stockFor(f)) : stockFor({ key, t: tickBase(t), name: pretty(n) });
    const rate = it ? P().toCHF(P().curOf(it)).rate : null;
    const q = it && it.q && it.q.p > 0 && rate ? v / (it.q.p * rate) : null;
    const own = f && f.direct > 0 ? (A.H.find(x => x.key === f.open) || null) : null;
    const other = f ? f.via.filter(x => x.h !== h).map(x => short(x.h)) : [];
    return { name: f ? f.name : pretty(n), w: w * sc, v, q, own, other, total: f ? f.w : null, open: f && f.open };
  });
  const ownV = rows.filter(r => r.own).reduce((s, r) => s + r.v, 0);
  const fmtQ = q => P().qtyFmt(+q.toPrecision(q >= 10 ? 3 : 2));
  const src = k.src === 'schaetzung' ? 'grösste Titel geschätzt' : `${k.n ? num(k.n, 0) + ' Titel, ' : ''}Liste von ${k.src === 'invesco' ? 'Invesco' : 'iShares'} (${esc(k.ref)})`;
  return `<div class="pdx">
    <p class="pdx-s">Deine <b>${esc(chf(h.value))}&nbsp;CHF</b> in diesem ETF stecken in ${k.n ? '<b>~' + num(k.n, 0) + ' Firmen</b>' : 'vielen Firmen'} (${esc(k.name)}${k.nah ? ', ähnlicher Index' : ''}). Die zehn grössten machen ${pct(k.h.slice(0, 10).reduce((s, r) => s + r[2] * sc, 0) / 100, 0)} aus.${ownV > 0 ? ` Davon liegen <b>${esc(chf(ownV))}&nbsp;CHF</b> in Firmen, die du zusätzlich direkt hältst.` : ''}</p>
    <div class="pdx-l">${rows.map(r => `<${r.open ? 'button type="button" data-pdopen="' + esc(r.open) + '"' : 'div'} class="pdx-r${r.own ? ' own' : ''}">
      <span class="pdx-n"><b>${esc(r.name)}</b><small>${r.own ? `<span class="pdx-own">du hast direkt ${P().qtyFmt(r.own.qty)} Stk.</span>` : ''}${r.other.length ? `<span class="pdx-oth">auch in ${r.other.map(esc).join(', ')}</span>` : ''}${r.total != null && (r.own || r.other.length) ? `<span>zusammen ${pct(r.total)} deines Portfolios</span>` : ''}</small></span>
      <span class="pdx-w"><i style="width:${Math.min(100, r.w / Math.max(rows[0].w, 0.01) * 100).toFixed(1)}%"></i><b>${pct(r.w / 100)}</b></span>
      <span class="pdx-v"><b>${esc(chf(r.v))}</b><small>${r.q != null ? '≈ ' + fmtQ(r.q) + ' Stk.' : 'CHF'}</small></span></${r.open ? 'button' : 'div'}>`).join('')}</div>
    <p class="note">${src}${k.d ? ', Stand ' + esc(k.d) : ''}. Blau = hast du auch direkt. «≈ Stk.» rechnet deinen ETF-Anteil in Aktien um. Alle Firmen und Doppelungen im Reiter Positionen › Durchleuchtung.</p>
  </div>`;
}

window.MBPX = { html, compute, warn, nameKey, basketFor, load, indirect, exposure, etfDetail };
})();
