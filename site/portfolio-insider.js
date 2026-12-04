// Portfolio: Insider-Käufe und -Verkäufe (Chefs, Verwaltungsräte, Grossaktionäre) bei deinen Aktien.
// Daten: insider.json (scripts/build_insider.py, SEC Form 4 über Finnhub/Yahoo, nur US-Titel, letzte 90 Tage).
// Zeigt: Markierung in der Positionsliste, Reiter «Insider» unter Positionen, Reiter in der Positionsansicht, Karte in der Übersicht.
(function () {
'use strict';
const M = window.MB, P = window.MBPF;
if (!M || !P) return;
const { esc, num } = M;
let D = null;          // insider.json
let loading = false;

function load() {
  if (D || loading) return;
  loading = true;
  M.getJSON('insider.json').then(d => { D = d && d.t ? d : { t: {} }; P.render(); });
}
load();

const isStock = it => it && it.cls === 'stock';
const entry = key => (D && D.t[key]) || null;
const usd = v => v >= 1e9 ? `${num(v / 1e9, 1)} Mrd. $` : v >= 1e6 ? `${num(v / 1e6, 1)} Mio. $` : v >= 1e3 ? `${num(v / 1e3, 0)} Tsd. $` : `${num(v, 0)} $`;
const fmtD = iso => { const [y, m, d] = iso.split('-').map(Number); return `${d}.${m}.${String(y).slice(2)}`; };
const daysAgo = iso => Math.round((Date.now() - new Date(iso + 'T12:00:00Z')) / 864e5);
const shares = n => new Intl.NumberFormat('de-CH').format(n);
const pers = n => n === 1 ? '1 Person' : `${n} Personen`;

// Signal pro Titel: Käufe sind selten und aussagekräftig; Verkäufe sind oft geplant (Steuern, Lohn in Aktien),
// darum erst ab mindestens drei verkaufenden Personen ohne einen einzigen Kauf als «verkaufen» markiert.
function signal(e) {
  if (!e) return null;
  if (e.b > 0) return e.bv >= e.sv || e.bp >= e.sp ? 'buy' : 'mix';
  if (e.s > 0 && e.sp >= 3) return 'sell';
  if (e.s > 0) return 'some';
  return 'none';
}
const SIG = {
  buy: ['Insider kaufen', 'Chefs oder Verwaltungsräte haben in den letzten 90 Tagen Aktien an der Börse gekauft.'],
  mix: ['Insider kaufen und verkaufen', 'Es gab Käufe, aber für mehr Geld wurde verkauft.'],
  sell: ['Insider verkaufen', 'Mehrere Insider haben verkauft und niemand hat gekauft.'],
  some: ['Einzelne Verkäufe', 'Einzelne Verkäufe, oft geplant (Steuern, Lohn in Aktien). Für sich allein kein Warnsignal.'],
  none: ['Ruhig', 'Keine Käufe oder Verkäufe an der Börse in den letzten 90 Tagen.'],
};

function rowTag(key, it) {
  if (!isStock(it)) return '';
  const s = signal(entry(key));
  if (s === 'buy' || s === 'mix') return `<span class="in-tag buy" title="${esc(SIG[s][1])}">Insider kaufen</span>`;
  if (s === 'sell') return `<span class="in-tag sell" title="${esc(SIG.sell[1])}">Insider verkaufen</span>`;
  return '';
}

function sums(e) {
  const p = [];
  if (e.b) p.push(`<span class="in-sum buy"><b>${usd(e.bv)}</b> gekauft<small>${pers(e.bp)}, ${e.b === 1 ? '1 Kauf' : e.b + ' Käufe'}</small></span>`);
  if (e.s) p.push(`<span class="in-sum sell"><b>${usd(e.sv)}</b> verkauft<small>${pers(e.sp)}, ${e.s === 1 ? '1 Verkauf' : e.s + ' Verkäufe'}</small></span>`);
  return p.length ? `<div class="in-sums">${p.join('')}</div>` : '';
}

function txList(e) {
  if (!e.x || !e.x.length) return '';
  return `<ul class="in-tx">${e.x.map(([d, n, r, c, sh, px]) => `<li class="${c === 'P' ? 'buy' : 'sell'}">
      <span class="in-c">${c === 'P' ? 'Kauf' : 'Verkauf'}</span>
      <span class="in-who"><b>${esc(n || 'unbekannt')}</b><small>${r ? esc(r) + ' · ' : ''}${fmtD(d)}</small></span>
      <span class="in-amt"><b>${shares(sh)} Stück</b><small>${px ? `zu ${num(px, 2)} $ = ${usd(sh * px)}` : 'Preis nicht gemeldet'}</small></span>
    </li>`).join('')}</ul>`;
}

const EXPLAIN = `<p class="note disc">Insider sind Chefs, Verwaltungsräte und Grossaktionäre. In den USA müssen sie jeden Kauf und Verkauf innert zwei Tagen der Börsenaufsicht SEC melden (Form 4).
  Ein Kauf mit eigenem Geld ist ein starkes Zeichen von Vertrauen. Verkäufe sind häufig und oft lange geplant, zum Beispiel für Steuern oder weil der Lohn in Aktien bezahlt wird.
  Gezählt sind nur Käufe und Verkäufe an der Börse, keine Optionen und Zuteilungen. <b>Keine Anlageberatung.</b></p>`;

function noData(h) {
  const it = h.it;
  if (!D) return '<p class="note">Insiderdaten werden geladen …</p>';
  if (it && it.region === 'us') return `<p class="note">Für ${esc(h.name)} sind die Insiderdaten noch nicht abgerufen. Die Seite prüft alle US-Titel reihum, spätestens in zwei bis drei Tagen sind sie da.</p>`;
  return `<p class="note">Für ${esc(h.name)} gibt es keine Insiderdaten. Gratis verfügbar sind sie nur für US-Aktien, weil dort jede Meldung öffentlich bei der SEC liegt.</p>`;
}

// ---------- Reiter in der Positionsansicht
function detailHtml(h) {
  const e = entry(h.key);
  if (!e) return noData(h) + EXPLAIN;
  const s = signal(e);
  return `<div class="in-head s-${s}"><span class="in-sig">${esc(SIG[s][0])}</span><p>${esc(SIG[s][1])}</p></div>
    ${sums(e)}${txList(e)}
    <p class="note">Letzte 90 Tage, geprüft am ${fmtD(e.at)}.${e.x && e.x.length < e.b + e.s ? ' Gezeigt sind alle Käufe und die grössten Verkäufe.' : ''}</p>${EXPLAIN}`;
}

// ---------- Reiter «Insider» unter Positionen
function html(A) {
  if (!A) return '';
  const H = A.H.filter(h => !h.cash && isStock(h.it));
  if (!D) return '<div class="pcard"><p class="note">Insiderdaten werden geladen …</p></div>';
  if (!H.length) return `<div class="pcard"><div class="pc-h"><h2>Insider</h2></div><p class="note">Du hast keine Einzelaktien im Portfolio. Insiderdaten gibt es nur für Aktien, nicht für ETFs oder Rohstoffe.</p></div>`;
  const G = { buy: [], mix: [], sell: [], some: [], none: [], nd: [] };
  for (const h of H) { const s = signal(entry(h.key)); G[s || 'nd'].push(h); }
  const sortBy = f => (a, b) => f(entry(b.key)) - f(entry(a.key));
  G.buy.sort(sortBy(e => e.bv)); G.mix.sort(sortBy(e => e.bv)); G.sell.sort(sortBy(e => e.sv)); G.some.sort(sortBy(e => e.sv));
  const row = h => {
    const e = entry(h.key), s = signal(e);
    const sub = !e ? (h.it.region === 'us' ? 'noch nicht abgerufen' : 'keine Daten (nur US-Aktien)')
      : s === 'none' ? 'keine Käufe oder Verkäufe'
      : [e.b ? `${usd(e.bv)} gekauft (${pers(e.bp)})` : '', e.s ? `${usd(e.sv)} verkauft (${pers(e.sp)})` : ''].filter(Boolean).join(' · ') + (e.last ? ` · zuletzt vor ${daysAgo(e.last)} Tagen` : '');
    const chip = s && s !== 'none' ? `<span class="in-chip s-${s}">${esc(SIG[s][0])}</span>` : '';
    return `<li><button type="button" data-inopen="${esc(h.key)}">${P.badge(h.it, 'xs')}<span class="tl-n"><b>${esc(h.lbl || h.name)}</b><small>${esc(sub)}</small></span>${chip}</button></li>`;
  };
  const sect = (title, list, note) => list.length ? `<div class="pc-h mt"><h2>${title}<span class="cnt">${list.length}</span></h2>${note ? `<span class="note">${note}</span>` : ''}</div><ul class="todo-l">${list.map(row).join('')}</ul>` : '';
  const buys = G.buy.length + G.mix.length;
  const lead = buys ? `Bei <b>${buys === 1 ? '1 deiner Aktien' : buys + ' deiner Aktien'}</b> haben Insider in den letzten 90 Tagen mit eigenem Geld gekauft.`
    : G.sell.length ? 'Keine Insider-Käufe bei deinen Aktien. Bei einigen haben mehrere Insider verkauft.'
    : 'Keine Insider-Käufe bei deinen Aktien in den letzten 90 Tagen.';
  return `<div class="pcard in-card">
    <div class="pc-h"><h2>Insider bei deinen Aktien</h2><span class="note">Letzte 90 Tage, ${D.stand ? 'Stand ' + esc(fmtD(D.stand.slice(0, 10))) : ''}</span></div>
    <p>${lead}</p>
    ${sect('Insider kaufen', G.buy.concat(G.mix), 'Stärkstes Signal')}
    ${sect('Insider verkaufen', G.sell, 'Mehrere Personen, kein Kauf')}
    ${sect('Einzelne Verkäufe', G.some, 'Meist geplant, kein Warnsignal')}
    ${sect('Ruhig', G.none)}
    ${sect('Keine Daten', G.nd, 'Nur US-Aktien')}
    ${EXPLAIN}
  </div>`;
}

// ---------- Karte in der Übersicht: nur wenn Insider kürzlich gekauft haben
function ovHtml(A) {
  if (!A || !D) return '';
  const H = A.H.filter(h => !h.cash && isStock(h.it)).filter(h => { const e = entry(h.key); return e && e.b && e.x && e.x.some(x => x[3] === 'P' && daysAgo(x[0]) <= 30); });
  if (!H.length) return '';
  return `<div class="pcard in-ov">
    <div class="pc-h"><h2>Insider kaufen</h2><button type="button" class="lnk" data-tab="ins">Alle ansehen</button></div>
    <ul class="todo-l">${H.slice(0, 5).map(h => { const e = entry(h.key); const p = e.x.find(x => x[3] === 'P');
      return `<li><button type="button" data-inopen="${esc(h.key)}">${P.badge(h.it, 'xs')}<span class="tl-n"><b>${esc(h.lbl || h.name)}</b><small>${esc(`${usd(e.bv)} gekauft von ${pers(e.bp)}, zuletzt ${p[1]}${p[2] ? ' (' + p[2] + ')' : ''} am ${fmtD(p[0])}`)}</small></span><span class="in-chip s-buy">Kauf</span></button></li>`; }).join('')}</ul>
  </div>`;
}

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-inopen]'); if (!b || !window.MBPD) return;
  window.MBPD.open(b.dataset.inopen, 'ins');
});

window.MBPIN = { rowTag, detailHtml, html, ovHtml, has: it => isStock(it), ready: () => !!D };
})();
