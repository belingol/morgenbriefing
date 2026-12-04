// Anlage-Tagebuch: pro Position Kaufgrund, Verkaufsregel und Prüfdatum, nur im Browser (localStorage "mb-tagebuch").
// Wird von der Portfolio-Seite (portfolio-tagebuch.js) und vom Briefing (Erinnerung oben) benutzt. Braucht common.js (window.MB).
(function () {
'use strict';
const KEY = 'mb-tagebuch';
const VERDICT = { ja: 'Gilt noch', teils: 'Wackelt', nein: 'Gilt nicht mehr' };
const isoDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (s, n) => typeof s === 'string' ? s.trim().slice(0, n) : '';
const num = v => typeof v === 'number' && isFinite(v) ? v : null;
// Datum in Zürcher Zeit, wie im Rest der Seite
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date());

function cleanLog(l) {
  if (!l || typeof l !== 'object' || !isoDay(l.d)) return null;
  const o = { d: l.d, v: VERDICT[l.v] ? l.v : 'ja' };
  const t = str(l.t, 600); if (t) o.t = t;
  if (num(l.px) != null) o.px = l.px;
  if (typeof l.rat === 'string' && /^(buy|hold|trim|sell)$/.test(l.rat)) o.rat = l.rat;
  return o;
}
function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const o = { grund: str(e.grund, 2000), regel: str(e.regel, 1000), name: str(e.name, 80) };
  if (isoDay(e.pruef)) o.pruef = e.pruef;
  if (isoDay(e.at)) o.at = e.at;
  if (num(e.px) != null) o.px = e.px;
  if (typeof e.cur === 'string' && /^[A-Za-z]{3}$/.test(e.cur)) o.cur = e.cur;
  if (typeof e.rat0 === 'string' && /^(buy|hold|trim|sell)$/.test(e.rat0)) o.rat0 = e.rat0;
  if (typeof e.rat === 'string' && /^(buy|hold|trim|sell)$/.test(e.rat)) o.rat = e.rat;
  if (e.off) o.off = true;
  o.log = (Array.isArray(e.log) ? e.log : []).map(cleanLog).filter(Boolean).slice(-40);
  if (!o.grund && !o.regel && !o.pruef && !o.log.length) return null;
  return o;
}
function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    const out = {};
    if (s && s.e && typeof s.e === 'object') for (const k of Object.keys(s.e).slice(0, 500)) { const e = cleanEntry(s.e[k]); if (e && k.length < 120) out[k] = e; }
    return out;
  } catch (e) { return {}; }
}
let E = read();
function write() {
  try { localStorage.setItem(KEY, JSON.stringify({ v: 1, e: E })); return true; } catch (e) { return false; }
}
function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
const daysUntil = iso => Math.round((Date.parse(iso + 'T12:00:00Z') - Date.parse(today() + 'T12:00:00Z')) / 86400000);
// fällige und bald fällige Prüfungen (nur Positionen, die noch im Portfolio sind)
function due(within = 0) {
  return Object.entries(E).filter(([, e]) => e.pruef && !e.off && daysUntil(e.pruef) <= within)
    .map(([k, e]) => ({ key: k, e, days: daysUntil(e.pruef) })).sort((a, b) => a.days - b.days);
}

window.MBTB = {
  VERDICT, today, addMonths, daysUntil, due, isoDay,
  get: k => E[k] || null,
  all: () => E,
  set(k, e) { const c = cleanEntry(e); if (c) E[k] = c; else delete E[k]; return write(); },
  remove(k) { delete E[k]; return write(); },
  // Zustand aus der Portfolio-Seite: Name, letzte Empfehlung, ob die Position noch gehalten wird
  sync(info) {
    let ch = false;
    for (const k of Object.keys(E)) {
      const e = E[k], i = info[k];
      const off = !i;
      if (!!e.off !== off) { if (off) e.off = true; else delete e.off; ch = true; }
      if (i && i.name && e.name !== i.name) { e.name = i.name.slice(0, 80); ch = true; }
      if (i && i.rat && e.rat !== i.rat) { e.rat = i.rat; ch = true; }
    }
    if (ch) write();
  },
  dump: () => JSON.parse(JSON.stringify(E)),
  // Sicherung laden: vorhandene Einträge bleiben, neue kommen dazu, bei gleicher Position gewinnt der neuere Eintrag
  load(obj) {
    let n = 0;
    if (!obj || typeof obj !== 'object') return 0;
    for (const k of Object.keys(obj).slice(0, 500)) {
      const e = cleanEntry(obj[k]); if (!e || k.length >= 120) continue;
      const cur = E[k];
      const stamp = x => (x.log.length ? x.log[x.log.length - 1].d : '') + (x.at || '');
      if (!cur || stamp(e) >= stamp(cur)) { E[k] = e; n++; }
    }
    write(); return n;
  },
  reload() { E = read(); },
};
window.addEventListener('storage', ev => { if (ev.key === KEY) E = read(); });

// ---------- Briefing: Erinnerung an fällige Prüfungen ganz oben
function briefing() {
  const M = window.MB, top = document.querySelector('.wrap > header.top');
  if (!M || !top || document.getElementById('tbDue')) return;
  const list = due(3);
  if (!list.length) return;
  const esc = M.esc;
  const RAT = { buy: ['Nachkaufen', 'buy'], hold: ['Halten', 'hold'], trim: ['Teilweise verkaufen', 'trim'], sell: ['Abstossen', 'sell'] };
  const when = d => d < -1 ? `seit ${-d} Tagen fällig` : d === -1 ? 'seit gestern fällig' : d === 0 ? 'heute fällig' : d === 1 ? 'morgen' : `in ${d} Tagen`;
  const nDue = list.filter(x => x.days <= 0).length;
  const box = document.createElement('section');
  box.id = 'tbDue'; box.className = 'card tbd'; box.setAttribute('aria-labelledby', 'tbdH');
  box.innerHTML = `<div class="card-head"><h2 id="tbdH">Anlage-Tagebuch: ${nDue ? (nDue === 1 ? '1 Position prüfen' : nDue + ' Positionen prüfen') : 'bald prüfen'}</h2><span class="legend">Gilt dein Kaufgrund noch?</span></div>
    <ul class="tbd-l">${list.slice(0, 6).map(({ key, e, days }) => {
      const r = e.rat && RAT[e.rat];
      return `<li><a href="portfolio.html#tagebuch=${encodeURIComponent(key)}"><span class="tbd-d${days <= 0 ? ' due' : ''}">${esc(when(days))}</span><span class="tbd-n"><b>${esc(e.name || key)}</b><small>${esc(e.grund ? (e.grund.length > 120 ? e.grund.slice(0, 118) + ' …' : e.grund) : 'Noch kein Kaufgrund notiert')}</small></span>${r ? `<span class="tbd-r ${r[1]}">${r[0]}</span>` : ''}</a></li>`;
    }).join('')}</ul>${list.length > 6 ? `<p class="tbd-more">und ${list.length - 6} weitere im Portfolio</p>` : ''}`;
  top.insertAdjacentElement('afterend', box);
}
if (!document.body || !document.body.classList.contains('pg-pf')) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', briefing); else briefing();
}
})();
