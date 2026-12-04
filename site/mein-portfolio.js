// Briefing: zuoberst die eigenen Portfolio-Titel. Bewegungen seit dem letzten Schluss, Quartalszahlen der nächsten 7 Tage
// und Ex-Dividenden der nächsten 14 Tage. Das Portfolio liegt nur im Browser (localStorage "mb-portfolio" der Portfolio-Seite).
// Braucht common.js (window.MB); app.js ruft MBP.render(DATA) auf, sobald data.json da ist.
(function () {
'use strict';
const M = window.MB;
const { esc, num, fmtPct, dir, label, badge } = M;
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const EARN_DAYS = 7, DIV_DAYS = 14, MOVE_MAX = 6, NEWS_MAX = 8;

// ---------- Portfolio aus dem Browser lesen, gleiche Titel über mehrere Plattformen zusammenzählen
function readPortfolio() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem('mb-portfolio') || 'null'); } catch (e) { return null; }
  if (!s || !Array.isArray(s.positions)) return null;
  const by = {};
  let example = 0, real = 0;
  for (const p of s.positions) {
    if (!p || p.cash || p.man || typeof p.id !== 'string' || !p.id || !(typeof p.qty === 'number' && p.qty > 0)) continue;
    if (p.ex) example++; else real++;
    (by[p.id] = by[p.id] || { id: p.id, qty: 0 }).qty += p.qty;
  }
  return { held: Object.values(by), exampleOnly: example > 0 && real === 0 };
}
const PF = readPortfolio();
const HELD = new Set(PF ? PF.held.map(h => h.id) : []);

// ---------- Daten zu den Titeln: Watchlist (termine.json + kurse.json), sonst ETFs, Rohstoffe, SIX-ETFs und Datenbank
const chunkOf = id => { let h = 0; for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0; return h % 32; };
function load() {
  const ids = PF.held.map(h => h.id), it = {};
  return Promise.all([M.getJSON('termine.json'), M.getJSON('kurse.json')]).then(([t, k]) => {
    const T = (t && t.items) || {}, Q = (k && k.items) || {};
    for (const id of ids) if (T[id]) {
      const r = T[id];
      it[id] = { id, name: r.n || id, short: r.s, cls: r.c, cur: r.k, sector: r.sec, dv: r.dv, q: Q[id] || {}, kz: r };
    }
    const rest = ids.filter(id => !it[id]);
    if (!rest.length) return it;
    return Promise.all([M.getJSON('etf.json'), M.getJSON('rohstoffe.json'), M.getJSON('etf-liste.json'), M.getJSON('datenbank.json')]).then(([e, c, l, d]) => {
      const pick = (src, cls, sector) => { for (const v of Object.values((src && src.items) || {})) if (v && rest.includes(v.id) && !it[v.id]) it[v.id] = { id: v.id, name: v.name || v.id, short: v.short, cls, cur: v.cur, sector, q: v.q || {} }; };
      pick(e, 'etf', 'Breite ETFs'); pick(c, 'cmd', 'Rohstoffe');
      for (const r of ((l && l.items) || [])) if (r && rest.includes(r.i) && !it[r.i]) it[r.i] = { id: r.i, name: r.n || r.i, cls: 'etf', cur: r.k, sector: 'Breite ETFs', q: { p: r.p, prev: r.pv, c: r.c, t: r.t } };
      const dbIds = [];
      for (const r of ((d && d.items) || [])) if (r && rest.includes(r.i) && !it[r.i]) {
        it[r.i] = { id: r.i, name: r.n || r.i, cls: 'stock', cur: r.k, sector: r.s || 'Sonstige', q: { p: r.p, prev: r.pv, c: r.c, t: r.t } };
        dbIds.push(r.i);
      }
      // Termine der Datenbank-Titel stehen in den Kennzahlen der Teildateien
      const parts = [...new Set(dbIds.map(chunkOf))];
      return Promise.all(parts.map(n => M.getJSON(`db/b${n}.json`))).then(res => {
        res.forEach(x => { for (const id of dbIds) { const b = x && x.items && x.items[id]; if (b) { it[id].kz = b.kz || {}; if (b.vol30) it[id].dv = b.vol30 / 100 / Math.sqrt(252); } } });
        return it;
      });
    });
  });
}

// ---------- Tage
const todayKey = () => M.keyZ(new Date());
function addDays(key, n) { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function dayLbl(key) {
  const t = todayKey();
  if (key === t) return 'Heute';
  if (key === addDays(t, 1)) return 'Morgen';
  if (key === addDays(t, -1)) return 'Gestern';
  const d = new Date(key + 'T12:00:00Z');
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()}.${d.getUTCMonth() + 1}.`;
}

// ---------- Inhalte
// Grosse Bewegung: mindestens 3 % oder mehr als das Doppelte der üblichen Tagesschwankung (aber mindestens 1.5 %)
function isBig(c, dv) { const a = Math.abs(c); return a >= 3 || (dv && a >= Math.max(1.5, 2 * dv * 100)); }
function moves(items) {
  const cut = Date.now() / 1000 - 5 * 86400;
  const list = PF.held.map(h => items[h.id]).filter(it => it && it.q && it.q.c != null && isFinite(it.q.c) && (!it.q.t || it.q.t > cut));
  const up = list.filter(it => it.q.c > 0).length, down = list.filter(it => it.q.c < 0).length;
  list.forEach(it => { it.big = isBig(it.q.c, it.dv); });
  const show = list.sort((a, b) => (b.big - a.big) || Math.abs(b.q.c) - Math.abs(a.q.c)).slice(0, MOVE_MAX);
  return { list: show, up, down, big: list.filter(it => it.big).length, n: list.length };
}
function earnings(items, DATA) {
  const t = todayKey(), end = addDays(t, EARN_DAYS), out = [], seen = new Set();
  const names = {}; for (const h of PF.held) if (items[h.id]) names[items[h.id].name] = h.id;
  const first = (DATA && DATA.days || [])[0] === t;
  for (const e of ((DATA && DATA.events) || [])) {
    if (e.k !== 'earnings') continue;
    const id = HELD.has(e.tk) ? e.tk : HELD.has(e.id) ? e.id : (e.w && names[e.w]) || null;
    if (!id || seen.has(id)) continue;
    const late = !!e.late && first;
    if (!late && (e.d < t || e.d > end)) continue;
    seen.add(id);
    out.push({ id, d: late ? addDays(t, -1) : e.d, late, sub: e.sub, ev: e });
  }
  // Termine aus Yahoo, vor allem für Schweizer, europäische und asiatische Titel
  for (const h of PF.held) {
    const it = items[h.id], kz = it && it.kz;
    if (!kz || !kz.ed || seen.has(h.id) || kz.ed < t || kz.ed > end) continue;
    seen.add(h.id);
    out.push({ id: h.id, d: kz.ed, est: !!kz.edx });
  }
  return out.sort((a, b) => a.d.localeCompare(b.d));
}
function dividends(items) {
  const t = todayKey(), end = addDays(t, DIV_DAYS), out = [];
  for (const h of PF.held) {
    const it = items[h.id], kz = it && it.kz;
    if (!kz || !kz.exd || kz.exd < t || kz.exd > end) continue;
    const per = kz.ldv || null;
    out.push({ id: h.id, d: kz.exd, pay: kz.dvd && kz.dvd >= kz.exd ? kz.dvd : null, per, sum: per ? per * h.qty : null, cur: it.cur || '' });
  }
  return out.sort((a, b) => a.d.localeCompare(b.d));
}

// Schlagzeilen zu den eigenen Titeln: Watchlist-Treffer über die Kennung (wid), andere Titel über den Namen in der Schlagzeile
function rxEsc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
let NAME_RX = null;
function nameRx(items) {
  const out = [];
  for (const h of PF.held) {
    const it = items[h.id], n = it && it.name && it.name.replace(/\s+(Inc|Corp|AG|SA|Ltd|plc|N\.?V\.?|Holdings?|Group)\.?$/i, '').trim();
    if (n && n.length >= 4 && !/^[A-Z0-9.\-]+$/.test(n)) out.push([h.id, new RegExp(`(^|[^\\p{L}])${rxEsc(n)}($|[^\\p{L}])`, 'u')]);
  }
  return out;
}
// Zu welcher eigenen Position gehört eine Schlagzeile? (null = keiner)
function mineOf(n) {
  if (!n) return null;
  if (n.wid && HELD.has(n.wid)) return n.wid;
  for (const [hid, rx] of (NAME_RX || [])) if (rx.test(n.title || '')) return hid;
  return null;
}
function pfNews(DATA) {
  const out = [];
  for (const n of ((DATA && DATA.news) || [])) { const id = mineOf(n); if (id) out.push({ id, n }); }
  return out;
}

// ---------- Darstellung
const nm = it => `<span class="mp-n"><b>${esc(it.name)}</b><span class="tk">${esc(label(it))}</span></span>`;
function moveHtml(m) {
  if (!m.n) return '<p class="empty">Für deine Titel gibt es gerade keine Kurse.</p>';
  const head = `<p class="mp-sum"><span class="up">${m.up} im Plus</span> · <span class="down">${m.down} im Minus</span>${m.big ? ` · <b>${m.big} stark bewegt</b>` : ''}</p>`;
  return head + `<ul class="mp-l">${m.list.map(it => `<li${it.big ? ' class="big"' : ''}>${badge(it, 'xs')}${nm(it)}<span class="mp-c ${dir(it.q.c)}">${fmtPct(it.q.c, 1)}</span>${it.q.t ? `<small>${esc(M.stampOf(it.q.t))}</small>` : ''}</li>`).join('')}</ul>`;
}
function earnHtml(list, items) {
  if (!list.length) return `<p class="empty">Keiner deiner Titel meldet in den nächsten ${EARN_DAYS} Tagen Zahlen.</p>`;
  return `<ul class="mp-l">${list.map(x => {
    const it = items[x.id], open = x.ev && x.ev._i != null && window.MBE;
    const sub = x.late ? 'gestern gemeldet' : x.est ? 'Datum geschätzt' : (x.sub || 'Quartalszahlen');
    return `<li${open ? ` class="ev-earn" tabindex="0" role="button" data-ei="${x.ev._i}"` : ''}><span class="mp-d${x.d === todayKey() ? ' today' : ''}">${esc(dayLbl(x.d))}</span>${badge(it, 'xs')}${nm(it)}<small>${esc(sub)}</small>${open ? window.MBE.chip(x.ev) : ''}</li>`;
  }).join('')}</ul>`;
}
function newsHtml(list, items) {
  if (!list.length) return '<p class="empty">Keine Schlagzeilen zu deinen Titeln in den letzten 30 Stunden.</p>';
  return `<ul class="mp-l mp-news">${list.slice(0, NEWS_MAX).map(({ id, n }) => {
    const it = items[id] || { id, name: n.w || id }, url = M.safeUrl(n.url);
    const title = url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : esc(n.title);
    return `<li><span class="mp-d">${esc(M.stampOf(n.t))}</span>${badge(it, 'xs')}<span class="mp-t">${title}</span><small>${esc(it.name)} · ${esc(n.src || '')}</small></li>`;
  }).join('')}</ul>${list.length > NEWS_MAX ? `<p class="note">${list.length - NEWS_MAX} weitere im Reiter Schlagzeilen unter „Nur mein Portfolio“.</p>` : ''}`;
}
function divHtml(list, items) {
  if (!list.length) return `<p class="empty">Keine Ex-Dividenden in den nächsten ${DIV_DAYS} Tagen.</p>`;
  return `<ul class="mp-l">${list.map(x => {
    const it = items[x.id];
    const amt = x.sum ? `≈ ${num(x.sum, x.sum >= 100 ? 0 : 2)} ${esc(x.cur)} für dich` : '';
    const sub = [x.per ? `${num(x.per, x.per < 1 ? 3 : 2)} ${esc(x.cur)} pro Stück` : '', x.pay ? `Zahltag ${dayLbl(x.pay)}` : ''].filter(Boolean).join(' · ');
    return `<li><span class="mp-d${x.d === todayKey() ? ' today' : ''}">${esc(dayLbl(x.d))}</span>${badge(it, 'xs')}${nm(it)}<small>${amt ? `<b class="mp-amt">${amt}</b>` : ''}${amt && sub ? ' · ' : ''}${sub}</small></li>`;
  }).join('')}</ul><p class="note">Ex-Tag: Wer am Vortag hält, bekommt die Dividende. Betrag nach der letzten Ausschüttung, vor Steuern.</p>`;
}

let ITEMS = null, LOADING = null, LAST = null;
function render(D) {
  if (D !== undefined) LAST = D;
  const DATA = LAST;
  const el = document.getElementById('myPf');
  if (!el) return;
  if (!PF || !PF.held.length) {
    el.innerHTML = `<div class="card mp mp-empty"><div><h2>Dein Portfolio</h2><p>Trag deine Titel auf der Portfolio-Seite ein. Dann siehst du hier jeden Morgen zuerst ihre Zahlen, Dividenden und Kursbewegungen.</p></div><a class="mp-btn" href="portfolio.html">Portfolio anlegen</a></div>`;
    return;
  }
  if (!ITEMS) {
    if (!el.innerHTML) el.innerHTML = '<div class="card mp"><div class="loading">Lade dein Portfolio …</div></div>';
    if (!LOADING) LOADING = load().then(it => { ITEMS = it; NAME_RX = nameRx(it); render(); if (window.MBNews) window.MBNews(); }).catch(() => { el.innerHTML = ''; });
    return;
  }
  const m = moves(ITEMS), e = earnings(ITEMS, DATA), d = dividends(ITEMS), nw = pfNews(DATA);
  const flags = [m.big ? `${m.big} stark bewegt` : '', e.length ? `${e.length}× Zahlen` : '', d.length ? `${d.length}× Dividende` : '', nw.length ? `${nw.length} Schlagzeilen` : ''].filter(Boolean);
  el.innerHTML = `<section class="card mp" aria-labelledby="mph">
    <div class="card-head"><h2 id="mph">Dein Portfolio</h2><span class="legend">${PF.exampleOnly ? '<span class="mp-ex">Beispiel-Portfolio</span>' : ''}${PF.held.length} Titel${flags.length ? ' · ' + flags.join(' · ') : ' · nichts Besonderes'} · <a href="portfolio.html">Zum Portfolio</a></span></div>
    <div class="mp-grid">
      <div class="mp-col c-move"><h3>Seit dem letzten Schluss</h3>${moveHtml(m)}</div>
      <div class="mp-col c-earn"><h3>Quartalszahlen · ${EARN_DAYS} Tage</h3>${earnHtml(e, ITEMS)}</div>
      <div class="mp-col c-div"><h3>Dividenden · ${DIV_DAYS} Tage</h3>${divHtml(d, ITEMS)}</div>
      <div class="mp-col c-news"><h3>Schlagzeilen zu deinen Titeln</h3>${newsHtml(nw, ITEMS)}</div>
    </div></section>`;
}
window.MBP = { render, held: id => HELD.has(id), any: () => HELD.size > 0, mine: mineOf };
})();
