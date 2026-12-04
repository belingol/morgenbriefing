// Portfolio: Tageszusammenfassung (mit Heatmap) und Wochenübersicht (erscheint jeden Freitag)
// Alles wird im Browser aus den Kursdaten, dem Tagesverlauf und den Schlagzeilen gerechnet.
(function () {
'use strict';
const M = window.MB;
const { esc, num, fmtPct, dir, spark } = M;
const P = () => window.MBPF;
const DAY = 86400000;

// ---------- Datum in Zürich
const zParts = d => { const o = {}; for (const p of new Intl.DateTimeFormat('en-US', { timeZone: M.ZRH, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)) o[p.type] = p.value; return o; };
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 0 };
const epochDay = iso => Math.floor(Date.parse(iso + 'T00:00:00Z') / DAY);
const isoOf = ed => new Date(ed * DAY).toISOString().slice(0, 10);
const dm = ed => { const d = new Date(ed * DAY); return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`; };
const WDN = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
function today() { const o = zParts(new Date()); const iso = `${o.year}-${o.month}-${o.day}`; return { iso, ed: epochDay(iso), wd: WD[o.weekday] }; }
// Woche: ab Freitag (und am Wochenende) die laufende Woche, sonst die letzte ganze Woche
function weekWin() {
  const t = today();
  const back = t.wd >= 5 ? t.wd - 5 : t.wd === 0 ? 2 : t.wd + 2;
  const end = t.ed - back, start = end - 7;
  return { start, end, current: back === 0 || t.wd === 6 || t.wd === 0, isToday: back === 0, t };
}

// Schlusskurs am oder vor einem Tag aus dem Tagesverlauf {d0, t, c}
function closeAt(d, ed) {
  if (!d || !d.t || !d.c) return null;
  let v = null;
  for (let i = 0; i < d.t.length; i++) { if (d.d0 + d.t[i] <= ed) { if (d.c[i] > 0) v = d.c[i]; } else break; }
  return v;
}
function weekMove(h, W) {
  const it = h.it; if (!it || h.cash) return null;
  const d = it.daily;
  const a = closeAt(d, W.start);
  let b = W.isToday && it.q && it.q.p > 0 ? it.q.p : closeAt(d, W.end);
  if (!(a > 0) || !(b > 0)) return null;
  const r = (b / a - 1) * 100;
  if (!isFinite(r) || Math.abs(r) > 80) return null;
  const now = it.q && it.q.p > 0 ? it.q.p : b;
  const vEnd = h.value * b / now;
  return { pct: r, chf: vEnd - vEnd / (1 + r / 100) };
}

// ---------- Heatmap (squarified treemap)
function worst(row, w) {
  const s = row.reduce((a, x) => a + x.a, 0); let mx = 0, mn = Infinity;
  for (const x of row) { mx = Math.max(mx, x.a); mn = Math.min(mn, x.a); }
  return Math.max(w * w * mx / (s * s), (s * s) / (w * w * mn));
}
function squarify(items, x, y, w, h, out) {
  let rest = items.slice();
  while (rest.length) {
    const side = Math.min(w, h);
    const row = [rest[0]]; let i = 1;
    while (i < rest.length && worst(row.concat([rest[i]]), side) <= worst(row, side)) { row.push(rest[i]); i++; }
    rest = rest.slice(i);
    const s = row.reduce((a, r) => a + r.a, 0);
    if (w >= h) { const rw = s / h; let yy = y; for (const r of row) { const rh = r.a / rw; out.push(Object.assign({ x, y: yy, w: rw, h: rh }, r)); yy += rh; } x += rw; w -= rw; }
    else { const rh = s / w; let xx = x; for (const r of row) { const rw = r.a / rh; out.push(Object.assign({ x: xx, y, w: rw, h: rh }, r)); xx += rw; } y += rh; h -= rh; }
  }
  return out;
}
function heatCol(p, span) {
  if (p == null) return '#94A3B8';
  const t = Math.max(-1, Math.min(1, p / span));
  const g = [22, 163, 74], r = [220, 38, 38], n = [100, 116, 139];
  const to = t >= 0 ? g : r, k = Math.pow(Math.abs(t), 0.7);
  return `rgb(${n.map((v, i) => Math.round(v + (to[i] - v) * k)).join(',')})`;
}
function heatmap(list, span, note) {
  const L = list.filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  if (!L.length) return '';
  const mob = window.innerWidth < 640, W = mob ? 100 : 210, H = 100, tot = L.reduce((s, x) => s + x.v, 0);
  const tiles = squarify(L.map(x => Object.assign({ a: x.v / tot * W * H }, x)), 0, 0, W, H, []);
  const cells = tiles.map(t => {
    const big = t.w * t.h > 700, mid = t.w * t.h > 160 && t.w > 14 && t.h > 9;
    return `<button type="button" class="hm-t${big ? ' big' : mid ? '' : ' sm'}" data-open="${esc(t.key)}" style="left:${(t.x / W * 100).toFixed(3)}%;top:${(t.y / H * 100).toFixed(3)}%;width:${(t.w / W * 100).toFixed(3)}%;height:${(t.h / H * 100).toFixed(3)}%;background:${heatCol(t.p, span)}" title="${esc(t.name)}: ${t.p == null ? 'keine Daten' : fmtPct(t.p)} · ${P().pct0(t.w0, 1)} Anteil">` +
      (mid || big ? `<b>${esc(t.lbl)}</b><span>${t.p == null ? '–' : fmtPct(t.p)}</span>${big ? `<small>${P().pct0(t.w0, 1)}</small>` : ''}` : '') + '</button>';
  }).join('');
  const steps = [-1, -0.5, 0, 0.5, 1].map(f => `<span><i style="background:${heatCol(f * span, span)}"></i>${f === 0 ? '0' : (f > 0 ? '+' : '−') + num(Math.abs(f * span), 0)} %</span>`).join('');
  return `<div class="hm" role="group" aria-label="Heatmap" style="aspect-ratio:${W}/${H}">${cells}</div><div class="hm-leg">${steps}<small>${esc(note)}</small></div>`;
}

// ---------- Hilfen
const held = A => A.H.filter(h => !h.cash && h.it && h.value > 0);
function newsFor(A, since, until) {
  const keys = new Map();
  for (const h of held(A)) for (const k of [h.it.name, h.it.news]) if (k) keys.set(k, h);
  return P().allNews().filter(n => n.w && keys.has(n.w) && n.t >= since && n.t <= until).sort((a, b) => b.t - a.t).map(n => Object.assign({ h: keys.get(n.w) }, n));
}
function newsList(L, max) {
  return `<ul class="news">${L.slice(0, max).map(n => { const u = M.safeUrl(n.url); return `<li><span class="note">${esc(P().label(n.h.it))} · ${M.fmtDay.format(new Date(n.t * 1000))} ${M.fmtHM.format(new Date(n.t * 1000))} · ${esc(n.src)}</span>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<span>${esc(n.title)}</span>`}</li>`; }).join('')}</ul>`;
}
// Termine eigener Titel zwischen zwei Tagen (Quartalszahlen und Ex-Dividende)
function dates(A, from, to) {
  const out = [], seen = new Set();
  const names = new Map(); for (const h of held(A)) { names.set(h.it.name, h); names.set(h.it.id, h); }
  for (const e of P().events()) {
    if (e.k !== 'earnings' || !e.d) continue;
    const h = names.get(e.w) || names.get(e.tk) || names.get(e.id); if (!h) continue;
    const ed = epochDay(e.d); if (ed < from || ed > to || seen.has(h.key + 'e')) continue;
    seen.add(h.key + 'e'); out.push({ ed, h, t: 'Quartalszahlen', sub: e.sub || '' });
  }
  for (const h of held(A)) {
    const kz = h.it.kz || {};
    if (kz.ed && !seen.has(h.key + 'e')) { const ed = epochDay(kz.ed); if (ed >= from && ed <= to) { seen.add(h.key + 'e'); out.push({ ed, h, t: 'Quartalszahlen', sub: kz.edx ? 'Datum geschätzt' : '' }); } }
    if (kz.exd) { const ed = epochDay(kz.exd); if (ed >= from && ed <= to) out.push({ ed, h, t: 'Ex-Dividende', sub: kz.ldv ? `${num(kz.ldv, 2)} ${P().normCur(P().curOf(h.it)).cur} pro Stück` : '' }); }
  }
  return out.sort((a, b) => a.ed - b.ed);
}
function datesList(L, t) {
  if (!L.length) return '';
  return `<ul class="pf-ev">${L.map(e => `<li><button type="button" data-open="${esc(e.h.key)}"><span class="ev-d">${e.ed === t.ed ? 'heute' : e.ed === t.ed + 1 ? 'morgen' : WDN[new Date(e.ed * DAY).getUTCDay()] + ' ' + dm(e.ed)}</span>${P().badge(e.h.it, 'xs')}<span class="ev-t"><b>${esc(e.h.name)}</b><small>${esc(e.t)}${e.sub ? ' · ' + esc(e.sub) : ''}</small></span></button></li>`).join('')}</ul>`;
}
function moverLine(x, val) {
  const h = x.h;
  return `<li><button type="button" data-open="${esc(h.key)}">${P().badge(h.it, 'xs')}<span class="sm-n"><b>${esc(P().label(h.it))}</b><small>${esc(h.name)}</small></span>` +
    `<span class="sm-v ${dir(x.p)}"><b>${fmtPct(x.p)}</b><small>${P().sChf(val(x), 0)} CHF</small></span></button></li>`;
}
const joinNames = L => L.length > 1 ? L.slice(0, -1).join(', ') + ' und ' + L[L.length - 1] : L[0] || '';

// ---------- Tageszusammenfassung
function dayHtml(R, A) {
  const t = today();
  const H = held(A);
  const L = H.map(h => ({ h, p: h.it.q && h.it.q.c != null ? h.it.q.c : null, chg: R.rows.filter(r => r.key === h.key).reduce((s, r) => s + (r.chg || 0), 0) }));
  const withP = L.filter(x => x.p != null);
  const chg = R.rows.reduce((s, r) => s + (r.value != null ? r.chg || 0 : 0), 0);
  const prev = R.rows.reduce((s, r) => s + (r.value != null ? r.prevValue || 0 : 0), 0);
  const pct = prev > 0 ? chg / prev * 100 : null;
  const up = withP.filter(x => x.p > 0.05).length, dn = withP.filter(x => x.p < -0.05).length;
  const byChf = withP.slice().sort((a, b) => b.chg - a.chg);
  const best = byChf.filter(x => x.chg > 0).slice(0, 3), worst = byChf.filter(x => x.chg < 0).reverse().slice(0, 3);
  const byP = withP.slice().sort((a, b) => b.p - a.p);
  const big = withP.filter(x => Math.abs(x.p) >= 3).sort((a, b) => Math.abs(b.p) - Math.abs(a.p));
  // Satz
  const s = [];
  s.push(`Dein Portfolio ${chg >= 0 ? 'liegt heute' : 'liegt heute'} <b class="${dir(chg)}">${P().sChf(chg, 0)} CHF</b> (${fmtPct(pct)}) ${chg > 0 ? 'im Plus' : chg < 0 ? 'im Minus' : 'unverändert'}.`);
  if (withP.length) s.push(`${up} von ${withP.length} Positionen steigen, ${dn} fallen.`);
  if (byP.length && byP[0].p > 0) s.push(`Am stärksten: <b>${esc(P().label(byP[0].h.it))}</b> ${fmtPct(byP[0].p)}.`);
  if (byP.length && byP[byP.length - 1].p < 0) s.push(`Am schwächsten: <b>${esc(P().label(byP[byP.length - 1].h.it))}</b> ${fmtPct(byP[byP.length - 1].p)}.`);
  if (big.length) s.push(`Grosse Bewegung (3 % und mehr) bei ${esc(joinNames(big.slice(0, 3).map(x => P().label(x.h.it))))}.`);
  const nowS = Date.now() / 1000;
  const news = newsFor(A, nowS - 86400, nowS + 3600);
  if (news.length) s.push(`${news.length} Schlagzeile${news.length === 1 ? '' : 'n'} zu deinen Titeln in den letzten 24 Stunden.`);
  const D = dates(A, t.ed, t.ed + 2);
  if (D.length) s.push(`${D.filter(e => e.ed <= t.ed + 1).length ? 'Heute oder morgen' : 'Bald'}: ${esc(joinNames(D.slice(0, 3).map(e => P().label(e.h.it) + ' (' + e.t + ')')))}.`);
  const acts = A.H.filter(h => h.rat && h.rat.act !== 'hold');
  const heat = heatmap(L.map(x => ({ key: x.h.key, v: x.h.value, p: x.p, w0: x.h.w, name: x.h.name, lbl: P().label(x.h.it) })), 3, 'Grösse = Anteil, Farbe = Bewegung heute');
  const dateTxt = `${WDN[new Date(t.ed * DAY).getUTCDay()]} ${dm(t.ed)}`;
  return `<div class="sm-hero t-${dir(chg)}"><span class="sm-k">${ico('cal')}Tageszusammenfassung · ${esc(dateTxt)}</span><p>${s.join(' ')}</p>
      ${acts.length ? `<button type="button" class="lnk" data-tab="pos">${acts.length} Position${acts.length === 1 ? '' : 'en'} mit Handlungsbedarf ansehen</button>` : ''}</div>
    <div class="pcard"><div class="pc-h"><h2>Heatmap heute</h2><span class="note">antippen für Details</span></div>${heat}</div>
    <div class="pf-two">
      <div class="pcard"><div class="pc-h"><h2>Haben heute am meisten bewegt</h2><span class="note">in Franken</span></div>
        ${best.length ? `<h3 class="sm-h up">Beste Beiträge</h3><ul class="sm-l">${best.map(x => moverLine(x, y => y.chg)).join('')}</ul>` : ''}
        ${worst.length ? `<h3 class="sm-h down">Grösste Verluste</h3><ul class="sm-l">${worst.map(x => moverLine(x, y => y.chg)).join('')}</ul>` : ''}
        ${!best.length && !worst.length ? '<p class="note">Noch keine Bewegung heute (Börsen noch zu?).</p>' : ''}</div>
      <div class="pcard"><div class="pc-h"><h2>Heute in den News</h2></div>
        ${news.length ? newsList(news, 8) : '<p class="note">In den letzten 24 Stunden keine Schlagzeilen zu deinen Titeln.</p>'}
        ${D.length ? `<h3 class="sm-h">Termine bis übermorgen</h3>${datesList(D, t)}` : ''}</div>
    </div>`;
}

// ---------- Wochenübersicht
function weekCalc(R, A) {
  const W = weekWin();
  const L = held(A).map(h => Object.assign({ h }, weekMove(h, W)));
  const ok = L.filter(x => x.pct != null);
  const cover = ok.reduce((s, x) => s + x.h.value, 0) / Math.max(1, held(A).reduce((s, h) => s + h.value, 0));
  const chf = ok.reduce((s, x) => s + x.chf, 0);
  const base = ok.reduce((s, x) => s + (x.h.value - x.chf), 0);
  return { W, L, ok, cover, chf, pct: base > 0 ? chf / base * 100 : null };
}
function weekTitle(W) { return `${dm(W.start + 3)}–${dm(W.end)}`; }
function weekHtml(R, A) {
  const C = weekCalc(R, A), W = C.W;
  if (!C.ok.length) return `<div class="pcard"><div class="pc-h"><h2>Wochenübersicht</h2></div><p class="note">Für die Wochenrechnung fehlen gerade die Tageskurse deiner Titel. Sie kommen mit dem nächsten Datenlauf.</p></div>`;
  const by = C.ok.slice().sort((a, b) => b.pct - a.pct);
  const best = by.filter(x => x.pct > 0).slice(0, 3), worst = by.filter(x => x.pct < 0).reverse().slice(0, 3);
  const news = newsFor(A, (W.start + 1) * 86400, (W.end + 1) * 86400 + 6 * 3600);
  // welche Titel waren am meisten in den News
  const cnt = {}; for (const n of news) cnt[n.h.key] = (cnt[n.h.key] || 0) + 1;
  const loud = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => { const h = A.H.find(x => x.key === k); return h ? `${P().label(h.it)} (${n})` : null; }).filter(Boolean);
  const next = dates(A, W.end + 1, W.end + 9);
  const s = [];
  s.push(`Diese Woche ${C.chf >= 0 ? 'hat dein Portfolio' : 'hat dein Portfolio'} <b class="${dir(C.chf)}">${P().sChf(C.chf, 0)} CHF</b> (${fmtPct(C.pct)}) ${C.chf >= 0 ? 'gewonnen' : 'verloren'}.`);
  if (best[0]) s.push(`Gewinner der Woche: <b>${esc(P().label(best[0].h.it))}</b> ${fmtPct(best[0].pct)}.`);
  if (worst[0]) s.push(`Verlierer: <b>${esc(P().label(worst[0].h.it))}</b> ${fmtPct(worst[0].pct)}.`);
  if (loud.length) s.push(`Am meisten in den News: ${esc(joinNames(loud))}.`);
  if (next.length) s.push(`Nächste Woche: ${esc(joinNames(next.slice(0, 3).map(e => P().label(e.h.it) + ' ' + (e.t === 'Ex-Dividende' ? 'Ex-Dividende' : 'Zahlen') + ' ' + WDN[new Date(e.ed * DAY).getUTCDay()])))}.`);
  const heat = heatmap(C.L.map(x => ({ key: x.h.key, v: x.h.value, p: x.pct != null ? x.pct : null, w0: x.h.w, name: x.h.name, lbl: P().label(x.h.it) })), 6, 'Grösse = Anteil, Farbe = Bewegung in der Woche');
  const pending = !W.current ? `<p class="note">Das ist die Übersicht der letzten Woche. Die nächste erscheint am Freitag, ${esc(dm(W.end + 7))}, mit den Kursen bis Börsenschluss.</p>` : W.isToday ? '<p class="note">Heute ist Freitag: die Übersicht zählt mit den aktuellen Kursen, nach Börsenschluss steht sie fest.</p>' : '';
  return `<div class="sm-hero sm-week t-${dir(C.chf)}"><span class="sm-k">${ico('cal')}Wochenübersicht · ${esc(weekTitle(W))}</span><p>${s.join(' ')}</p>${pending}</div>
    <div class="pcard"><div class="pc-h"><h2>Heatmap der Woche</h2><span class="note">${C.cover < 0.95 ? `${P().pct0(C.cover, 0)} des Werts mit Tageskursen` : 'antippen für Details'}</span></div>${heat}</div>
    <div class="pf-two">
      <div class="pcard"><div class="pc-h"><h2>Gewinner und Verlierer</h2><span class="note">Kursbewegung, ohne Währungseffekt</span></div>
        ${best.length ? `<h3 class="sm-h up">Gewinner</h3><ul class="sm-l">${best.map(x => moverLine({ h: x.h, p: x.pct }, () => x.chf)).join('')}</ul>` : ''}
        ${worst.length ? `<h3 class="sm-h down">Verlierer</h3><ul class="sm-l">${worst.map(x => moverLine({ h: x.h, p: x.pct }, () => x.chf)).join('')}</ul>` : ''}
        <h3 class="sm-h">Alle Positionen</h3>
        <ul class="wk-all">${by.map(x => `<li><button type="button" data-open="${esc(x.h.key)}"><span>${esc(P().label(x.h.it))}</span><span class="wk-bar"><i class="${dir(x.pct)}" style="width:${Math.min(50, Math.abs(x.pct) / Math.max(1, Math.abs(by[0].pct), Math.abs(by[by.length - 1].pct)) * 50).toFixed(1)}%"></i></span><b class="${dir(x.pct)}">${fmtPct(x.pct)}</b></button></li>`).join('')}</ul></div>
      <div class="pcard"><div class="pc-h"><h2>News der Woche</h2><span class="note">${news.length} Schlagzeilen</span></div>
        ${news.length ? newsList(news, 10) : '<p class="note">Diese Woche keine Schlagzeilen zu deinen Titeln.</p>'}
        ${next.length ? `<h3 class="sm-h">Termine nächste Woche</h3>${datesList(next, W.t)}` : ''}</div>
    </div>`;
}
// Hinweis oben in der Übersicht am Freitag
function weekTeaser(R, A) {
  const C = weekCalc(R, A);
  if (!C.ok.length || !C.W.current) return '';
  return `<button type="button" class="wk-teaser" data-tab="week">${ico('cal')}<span><b>Deine Wochenübersicht ist da</b><small>Woche ${esc(weekTitle(C.W))}: ${P().sChf(C.chf, 0)} CHF (${fmtPct(C.pct)})</small></span><span class="lnk">Ansehen</span></button>`;
}
const ico = (k, c) => P().ico(k, c);

window.MBPS = { dayHtml, weekHtml, weekTeaser, heatmap, weekWin };
})();
