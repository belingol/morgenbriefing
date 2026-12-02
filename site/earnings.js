// Earnings-Details: Dialog mit aktuellem Stand, Erwartung, Wahrscheinlichkeit und den letzten Quartalen.
// Wird vom Briefing (app.js) und von den Kursen (kurse.js) benutzt. Braucht common.js (window.MB).
(function () {
'use strict';
const M = window.MB;
const { esc, num, fmtP, fmtPct, dir } = M;
const WD = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MON_S = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
const BASE_EPS = 0.75, BASE_REV = 0.6, K = 4;

// ---------- Kurse (auf dem Briefing erst beim ersten Öffnen geladen)
let KB = null, KQ = null, loading = null;
function loadKurse() {
  if (!loading) loading = Promise.all([M.getJSON('kurse-basis.json'), M.getJSON('kurse.json')]).then(([b, k]) => { KB = b; KQ = k; });
  return loading;
}
function setKurse(basis, kurse) { KB = basis; KQ = kurse; loading = Promise.resolve(); }
function itemFor(ev) {
  if (!KB || !KB.items) return null;
  const ids = [ev.id, ev.tk].filter(Boolean);
  const b = KB.items.find(i => ids.includes(i.id)) || KB.items.find(i => ids.includes(i.yq));
  return b ? Object.assign({}, b, { q: (KQ && KQ.items && KQ.items[b.id]) || {} }) : null;
}

// ---------- Zahlen und Zeiten
function fmtRev(v) {
  if (v == null || !isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e9) return num(v / 1e9, a >= 1e11 ? 0 : a >= 1e10 ? 1 : 2) + ' Mrd. USD';
  if (a >= 1e6) return num(v / 1e6, a >= 1e8 ? 0 : 1) + ' Mio. USD';
  return num(v, 0) + ' USD';
}
const fmtEps = v => v == null || !isFinite(v) ? '–' : num(v, Math.abs(v) < 0.1 && v !== 0 ? 3 : 2) + ' USD';
// beat / meet / miss, "im Rahmen" heisst: weniger als 0.5 % (bzw. einen halben Cent) daneben
function verdict(a, e, cent) {
  if (a == null || e == null) return null;
  const d = a - e; const pct = e ? d / Math.abs(e) * 100 : (d > 0 ? 100 : d < 0 ? -100 : 0);
  const k = (cent && Math.abs(d) < 0.005) || Math.abs(pct) < 0.5 ? 'meet' : d > 0 ? 'beat' : 'miss';
  return { k, pct, label: { beat: 'Übertroffen', meet: 'Im Rahmen', miss: 'Verfehlt' }[k] };
}
function probOf(ev) {
  if (ev.prob && ev.prob.eps != null) return ev.prob;
  const rows = (ev.hist || []).filter(h => h.a != null && h.e != null);
  const beats = rows.filter(h => h.a >= h.e - 0.005).length;
  const s = rows.filter(h => h.s != null).map(h => Math.max(-100, Math.min(100, h.s)));
  return { eps: (beats + BASE_EPS * K) / (rows.length + K), rev: BASE_REV, rev_base_only: true, n: rows.length, beats,
    avg: s.length ? s.reduce((x, y) => x + y, 0) / s.length : null, base_eps: BASE_EPS, base_rev: BASE_REV, k: K };
}
function offMin(tz, d) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const p = {}; for (const x of f.formatToParts(d)) p[x.type] = x.value;
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute) - Math.floor(d.getTime() / 60000) * 60000) / 60000);
}
// New Yorker Uhrzeit an einem Tag in Schweizer Zeit
function nyInZrh(key, hhmm) {
  const [y, m, d] = key.split('-').map(Number); const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  return M.fmtHM.format(new Date(guess - offMin('America/New_York', new Date(guess)) * 60000));
}
function timing(ev) {
  const h = (ev.est && ev.est.hour) || ({ VOR: 'bmo', NACH: 'amc', TAG: 'dmh' })[ev.t] || '';
  if (h === 'bmo') return { short: 'vor Börsenbeginn', long: `vor Börsenbeginn, also vor ${nyInZrh(ev.d, '09:30')} Schweizer Zeit (meist gegen ${nyInZrh(ev.d, '07:00')})` };
  if (h === 'amc') return { short: 'nach Börsenschluss', long: `nach Börsenschluss, also ab ${nyInZrh(ev.d, '16:00')} Schweizer Zeit` };
  if (h === 'dmh') return { short: 'während des Handels', long: 'während des Handels in New York' };
  return { short: 'Zeitpunkt offen', long: 'Die genaue Uhrzeit hat die Firma noch nicht bekannt gegeben.' };
}
function dayText(key) {
  const [y, m, d] = key.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WD[dt.getUTCDay()]}, ${d}. ${MON[m - 1]}`;
}
function rel(key) {
  const today = M.keyZ(new Date());
  const diff = Math.round((Date.parse(key) - Date.parse(today)) / 86400000);
  return diff === 0 ? 'heute' : diff === 1 ? 'morgen' : diff > 1 ? `in ${diff} Tagen` : diff === -1 ? 'gestern' : `vor ${-diff} Tagen`;
}
const pctTxt = p => Math.round(p * 100) + '\u00a0%';
const pcls = p => p >= 0.7 ? 'up' : p >= 0.5 ? 'pre' : 'down';
function periodLbl(p) { const [y, m] = String(p).split('-').map(Number); return `${MON_S[m - 1]} ${String(y).slice(2)}`; }

// ---------- Bausteine
function chip(ev) {
  const a = ev.act || {}; const e = ev.est || {};
  const v = verdict(a.eps, e.eps, true) || verdict(a.rev, e.rev);
  return v ? `<span class="ed-v ${v.k}">${v.label}</span>` : '';
}
function resultTile(title, a, e, fmt, cent) {
  const v = verdict(a, e, cent);
  if (a == null) return `<div class="ed-tile"><span>${title}</span><b>noch offen</b><small>erwartet ${fmt(e)}</small></div>`;
  return `<div class="ed-tile ${v ? v.k : ''}"><span>${title}</span><b>${fmt(a)}</b>
    <small>erwartet ${fmt(e)}</small>${v ? `<em class="ed-v ${v.k}">${v.label} · ${fmtPct(v.pct, 1)}</em>` : ''}</div>`;
}
function stand(ev, it, loaded) {
  const a = ev.act;
  const res = a ? `<div class="ed-tiles">${resultTile('Gewinn pro Aktie', a.eps, ev.est && ev.est.eps, fmtEps, true)}${resultTile('Umsatz', a.rev, ev.est && ev.est.rev, fmtRev)}</div>
    <p class="note">Ist-Zahlen gegen die Schätzung der Analysten. Die Prozentzahl ist die Überraschung.</p>` : '';
  let px;
  if (it && it.q && it.q.p != null) {
    px = `<div class="dprice-row"><span class="dprice">${fmtP(it.q.p, it)}</span><span class="ccy">${esc(M.cur(it))}</span><span class="chg ${dir(it.q.c)}">${fmtPct(it.q.c)}</span><span class="note">heute${it.q.t ? ' · Stand ' + M.stampOf(it.q.t) : ''}</span></div>
      <div class="chartcard ed-chart"><div class="chart-top"><span class="note">Kursverlauf 3 Monate</span><div class="tip"></div></div><div class="chart"><svg role="img" aria-label="Kursverlauf ${esc(it.name)} über 3 Monate"></svg></div></div>`;
  } else if (!loaded) px = '<p class="note">Kurs wird geladen …</p>';
  else px = '<p class="note">Für diesen Titel gibt es hier keinen Kurs, weil er nicht in deiner Watchlist auf der Seite Kurse steht.</p>';
  return `<section class="box ed-sec"><h3>Stand jetzt</h3>${px}${res}</section>`;
}
function expect(ev) {
  const e = ev.est || {}; const hist = ev.hist || [];
  let cmp = '';
  const last = hist[hist.length - 1];
  if (last && e.eps != null) {
    const next = Date.parse(last.p) + 91 * 86400000;
    const ya = hist.find(h => Math.abs((next - Date.parse(h.p)) / 86400000 - 365) < 25);
    cmp = `<dl class="kv"><dt>Letztes Quartal (bis ${periodLbl(last.p)})</dt><dd>${fmtEps(last.a)}</dd>`
      + (ya && ya.a ? `<dt>Vor einem Jahr (bis ${periodLbl(ya.p)})</dt><dd>${fmtEps(ya.a)}</dd><dt>Erwartetes Wachstum zum Vorjahr</dt><dd class="${dir(e.eps - ya.a)}">${fmtPct((e.eps - ya.a) / Math.abs(ya.a) * 100, 0)}</dd>` : '') + '</dl>';
  }
  return `<section class="box ed-sec"><h3>Erwartung der Analysten</h3>
    <div class="ed-tiles"><div class="ed-tile"><span>Gewinn pro Aktie</span><b>${fmtEps(e.eps)}</b><small>EPS, Konsens</small></div>
    <div class="ed-tile"><span>Umsatz</span><b>${fmtRev(e.rev)}</b><small>im Quartal</small></div></div>
    ${cmp}
    <p class="note">Durchschnitt der Schätzungen vieler Analysten (Konsens). Gewinn pro Aktie heisst: Quartalsgewinn geteilt durch die Anzahl Aktien.</p></section>`;
}
function meter(label, p, base) {
  return `<div class="ed-m"><div class="ed-m-top"><span>${label}</span><b class="${pcls(p)}">${pctTxt(p)}</b></div>
    <div class="ed-bar" role="img" aria-label="${label}: etwa ${pctTxt(p)}"><i class="${pcls(p)}" style="width:${(p * 100).toFixed(1)}%"></i><s style="left:${base * 100}%" title="Marktdurchschnitt ${pctTxt(base)}"></s></div></div>`;
}
function chance(ev) {
  const pr = probOf(ev); const done = !!(ev.act && ev.act.eps != null);
  let eTxt;
  if (pr.n) {
    const avg = pr.avg != null ? (pr.avg >= 0 ? `, im Schnitt lag der Gewinn ${num(pr.avg, 1)}\u00a0% über der Schätzung` : `, im Schnitt lag der Gewinn ${num(-pr.avg, 1)}\u00a0% darunter`) : '';
    eTxt = `Hat die Gewinnerwartung in <b>${pr.beats} der letzten ${pr.n}</b> Quartale erreicht oder übertroffen${avg}. Zusammen mit dem Marktdurchschnitt (rund ${pctTxt(pr.base_eps || BASE_EPS)}) ergibt das etwa <b>${pctTxt(pr.eps)}</b>.`;
  } else {
    eTxt = `Für diese Firma liegen hier keine früheren Quartale vor. Darum gilt nur der Marktdurchschnitt: rund 3 von 4 grossen US-Firmen erreichen oder übertreffen die Gewinnerwartung, also etwa <b>${pctTxt(pr.eps)}</b>.`;
  }
  const rTxt = `Beim Umsatz gibt es in der Gratis-Datenquelle keine Firmengeschichte, darum nur der Marktdurchschnitt: rund 6 von 10 Firmen erreichen oder übertreffen die Umsatzerwartung.`;
  return `<section class="box ed-sec"><h3>${done ? 'Wie wahrscheinlich war es?' : 'Wie wahrscheinlich?'}</h3>
    <p class="ed-lead">Chance, dass die Erwartung erreicht oder übertroffen wird:</p>
    ${meter('Gewinn pro Aktie', pr.eps, pr.base_eps || BASE_EPS)}
    <p class="ed-txt">${eTxt}</p>
    ${meter('Umsatz', pr.rev, pr.base_rev || BASE_REV)}
    <p class="ed-txt">${rTxt}</p>
    <p class="note">Gut zu wissen: Firmen und Analysten setzen die Erwartung oft leicht tief an, darum ist «übertroffen» eher die Regel. Der Kurs reagiert danach oft stärker auf den Ausblick als auf die Zahlen selbst. Die Striche auf den Balken zeigen den Marktdurchschnitt. Statistische Schätzung, keine Anlageberatung.</p></section>`;
}
function history(ev) {
  const h = (ev.hist || []).filter(x => x.s != null);
  if (!h.length) return '';
  const max = Math.max(5, ...h.map(x => Math.abs(x.s)));
  const hasNeg = h.some(x => x.s < 0), hasPos = h.some(x => x.s >= 0);
  const col = x => {
    const v = verdict(x.a, x.e, true); const ht = Math.max(3, Math.min(100, Math.abs(x.s)) / max * 100);
    const bar = `<i style="height:${ht.toFixed(0)}%"></i><b>${fmtPct(x.s, 1)}</b>`;
    return `<div class="ed-hc ${v ? v.k : ''}" title="Quartal bis ${esc(x.p)}: ${fmtEps(x.a)} statt erwartet ${fmtEps(x.e)}">
      ${hasPos ? `<div class="ed-pos">${x.s >= 0 ? bar : ''}</div>` : ''}${hasNeg ? `<div class="ed-neg">${x.s < 0 ? bar : ''}</div>` : ''}
      <span class="ed-hl">${periodLbl(x.p)}</span><span class="ed-hn">Ist ${num(x.a, 2)}<br>Erw. ${num(x.e, 2)}</span></div>`;
  };
  return `<section class="box ed-sec"><h3>Die letzten Quartale</h3>
    <div class="ed-hist${hasPos && hasNeg ? ' both' : ''}">${h.map(col).join('')}</div>
    <p class="note"><i class="lgd" style="background:var(--up)"></i>übertroffen <i class="lgd" style="background:var(--pre)"></i>im Rahmen <i class="lgd" style="background:var(--down)"></i>verfehlt · Überraschung beim Gewinn pro Aktie, Monat = Quartalsende</p></section>`;
}
function html(ev, it, loaded, opts) {
  const e = ev.est || {}; const tm = timing(ev);
  const q = e.q && e.y ? `Q${e.q} ${e.y}` : '';
  const head = it ? M.badge(it, 'lg') : M.badge({ name: ev.title, sector: 'Sonstige' }, 'lg');
  const done = ev.act && (ev.act.eps != null || ev.act.rev != null);
  const status = done ? '<span class="ed-st done">Zahlen sind draussen</span>' : `<span class="ed-st">Zahlen kommen ${rel(ev.d)}</span>`;
  const link = it && !(opts && opts.noLink) ? `<a class="btn ed-go" href="kurse.html#${encodeURIComponent(it.id)}">Zum Kurs →</a>` : '';
  return `<div class="dh">${head}
      <div class="dh-t"><h2 id="edTitle">${esc(ev.title)}</h2><div class="dsub"><b>${esc(ev.tk || '')}</b>${q ? ` · ${q}` : ''} · Quartalszahlen</div></div>
      <button class="close" data-ed-close aria-label="Schliessen">✕</button></div>
    <div class="ed-when">${status}<span><b>${dayText(ev.d)}</b> · ${esc(tm.short)}</span></div>
    <p class="note ed-tm">${esc(tm.long)}${q ? `. ${q} ist das Geschäftsquartal der Firma, es kann vom Kalender abweichen` : ''}.</p>
    ${stand(ev, it, loaded)}${expect(ev)}${chance(ev)}${history(ev)}
    <div class="ed-foot">${link}<p class="note">Schätzungen und Ist-Zahlen von Finnhub (US-Firmen), einmal am Morgen und am Mittag aktualisiert. Kurs von Yahoo Finance, bis 15 Min. verzögert. Keine Anlageberatung.</p></div>`;
}

// ---------- Dialog
let dlg = null, body = null, curEv = null, curOpts = null;
function ensure() {
  if (dlg) return;
  dlg = document.createElement('dialog');
  dlg.className = 'sheet ed-dlg'; dlg.setAttribute('aria-labelledby', 'edTitle');
  dlg.innerHTML = '<div class="sheet-in"></div>';
  document.body.appendChild(dlg); body = dlg.firstChild;
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  body.addEventListener('click', e => { if (e.target.closest('[data-ed-close]')) dlg.close(); });
  let rt = null;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (dlg.open && body._draw) body._draw(); }, 150); });
}
function render(ev) {
  const loaded = !!KB; const it = itemFor(ev);
  body.innerHTML = html(ev, it, loaded, curOpts);
  const cc = body.querySelector('.ed-chart');
  body._draw = cc && it ? () => M.chart(cc, it, '3M', window.innerWidth < 640 ? 140 : 170) : null;
  if (body._draw) requestAnimationFrame(body._draw);
}
function open(ev, opts) {
  if (!ev) return;
  ensure(); curEv = ev; curOpts = opts || null; render(ev);
  if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
  body.scrollTop = 0;
  if (!KB) loadKurse().then(() => { if (dlg.open && curEv === ev) { const top = body.scrollTop; render(ev); body.scrollTop = top; } });
}

// Kleine Box für die Kurse-Seite
function nextBox(ev) {
  const pr = probOf(ev); const e = ev.est || {}; const tm = timing(ev);
  return `<div class="box ed-next"><h3>Nächste Zahlen</h3>
    <div class="ed-when"><span class="ed-st${ev.act ? ' done' : ''}">${ev.act ? 'Zahlen sind draussen' : 'Zahlen ' + rel(ev.d)}</span><span><b>${dayText(ev.d)}</b> · ${esc(tm.short)}</span></div>
    <dl class="kv"><dt>Gewinn pro Aktie erwartet</dt><dd>${fmtEps(e.eps)}</dd><dt>Umsatz erwartet</dt><dd>${fmtRev(e.rev)}</dd></dl>
    ${meter('Chance, die Gewinnerwartung zu erreichen', pr.eps, pr.base_eps || BASE_EPS)}
    <button class="more ed-open" data-earn>Details zu den Zahlen</button></div>`;
}

window.MBE = { open, setKurse, chip, nextBox, probOf, fmtRev, fmtEps };
})();
