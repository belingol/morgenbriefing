// Portfolio: Detailansicht einer Position mit Unter-Tabs (Empfehlung, Kennzahlen, Ergänzen, Berichte & News, Reddit)
(function () {
'use strict';
const M = window.MB, P = window.MBPF;
if (!M || !P) return;
const { esc, num, fmtP, fmtPct, dir, label, spark } = M;
const dlg = document.getElementById('det'), body = document.getElementById('detBody');
const ST = { key: null, tab: 'rat' };
const TABS = [['look', 'Durchleuchtung'], ['rat', 'Empfehlung'], ['kz', 'Kennzahlen'], ['add', 'Ergänzen'], ['news', 'Berichte & News'], ['rd', 'Reddit'], ['ins', 'Insider'], ['tb', 'Tagebuch']];
// Durchleuchtung nur bei ETFs
const tabsFor = h => TABS.filter(t => (t[0] !== 'look' || (h && h.it && h.it.cls === 'etf' && window.MBPX)) && (t[0] !== 'ins' || (h && window.MBPIN && window.MBPIN.has(h.it))));
try { const t = sessionStorage.getItem('mb-pd-tab'); if (TABS.some(x => x[0] === t)) ST.tab = t; } catch (e) { /* egal */ }

function holding() {
  const A = P.analysis();
  return A ? A.H.find(h => h.key === ST.key) : null;
}
const curTxt = it => P.normCur(P.curOf(it)).cur;
const dots = (n, cls) => `<span class="dots ${cls}">${[1, 2, 3, 4, 5].map(i => `<i${i <= n ? ' class="on"' : ''}></i>`).join('')}</span>`;
function verdict(r) {
  const hi = r.risk >= 4, lo = r.risk <= 2, ch = r.chance >= 4, cl = r.chance <= 2;
  if (ch && hi) return 'Lukrativ, aber riskant: nur mit Geld, auf das du länger verzichten kannst.';
  if (ch && !hi) return 'Gutes Verhältnis: viel Chance bei überschaubarem Risiko.';
  if (cl && hi) return 'Ungünstiges Verhältnis: hohes Risiko bei wenig erkennbarer Chance.';
  if (lo && cl) return 'Ruhiger Baustein: schwankt wenig, bringt aber auch wenig Rendite.';
  if (lo) return 'Solider Baustein mit eher ruhigem Verlauf.';
  return 'Ausgeglichen: mittleres Risiko, mittlere Chance.';
}

// ---------- Kopf
function headHtml(h) {
  const it = h.it;
  const c = it.q && it.q.c;
  const r = h.rat;
  const tag = it.cls === 'etf' ? 'ETF' : it.man ? 'Eigener Titel' : P.classOf(it) === 'Aktien' ? 'Aktie' : P.classOf(it);
  return `<div class="pd-h">
    ${P.badge(it)}
    <div class="pd-t"><h2 id="detTitle">${esc(it.name)}</h2><small><span class="ctag c-${esc(P.classOf(it).toLowerCase())}">${esc(tag)}</span>${esc(label(it))} · ${esc(P.kindTxt(it))}</small></div>
    <button type="button" class="close" data-dx aria-label="Schliessen">✕</button>
  </div>
  <div class="pd-sum">
    <div><span>Kurs</span><b>${fmtP(h.price, it)} <small>${esc(curTxt(it))}</small></b><small class="${dir(c)}">${it.man ? 'Stand ' + esc(P.fmtDate(it.pdate)) : fmtPct(c) + ' heute'}</small></div>
    <div><span>Dein Wert</span><b>${P.chf(h.value, 0)} <small>CHF</small></b><small>${P.qtyFmt(h.qty)} Stück · ${P.pct0(h.w, 1)}</small></div>
    <div><span>Gewinn / Verlust</span><b class="${dir(h.pl)}">${h.pl != null ? P.sChf(h.pl, 0) + ' <small>CHF</small>' : '–'}</b><small class="${dir(h.plPct)}">${h.plPct != null ? P.sPct(h.plPct, 1) + ' seit Kauf' : 'kein Einstandspreis'}</small></div>
    <div><span>Empfehlung</span><b>${r ? P.ratChip(r) : '–'}</b><small>${esc(h.plats.join(', '))}</small></div>
  </div>
  <div class="pd-tabs" role="tablist" aria-label="Details">${tabsFor(h).map(([k, l]) => `<button type="button" role="tab" data-dt="${k}" aria-selected="${k === ST.tab}">${l}</button>`).join('')}</div>`;
}

// ---------- Empfehlung
function ratHtml(h) {
  const r = h.rat, it = h.it;
  if (!r) return '<p class="note">Keine Empfehlung möglich.</p>';
  const cls = P.ACT[r.act][1];
  let move = '';
  if (r.move && r.move.qty > 0) {
    const q = r.move.qty >= 10 ? Math.round(r.move.qty) : +r.move.qty.toPrecision(2);
    move = r.move.dir > 0
      ? `<p class="pd-move">Vorschlag: etwa <b>${P.qtyFmt(q)} Stück</b> für rund <b>${P.chf(r.move.chf, 0)} CHF</b> dazukaufen. Dann macht ${esc(it.name)} etwa ${P.pct0(r.move.tgt, 0)} deines Portfolios aus.</p>`
      : r.act === 'sell'
        ? `<p class="pd-move">Vorschlag: die ganze Position verkaufen, rund <b>${P.chf(r.move.chf, 0)} CHF</b>. Das Geld lässt sich in einen der Vorschläge unter «Ergänzen» umschichten.</p>`
        : `<p class="pd-move">Vorschlag: etwa <b>${P.qtyFmt(q)} Stück</b> für rund <b>${P.chf(r.move.chf, 0)} CHF</b> verkaufen. Dann bleiben etwa ${P.pct0(r.move.tgt, 0)} Anteil.</p>`;
  }
  const li = (arr, k) => arr.map(t => `<li class="${k}"><i aria-hidden="true">${k === 'pro' ? '+' : k === 'con' ? '−' : 'i'}</i><span>${esc(t)}</span></li>`).join('');
  return `<div class="pd-verd ${cls}">
      <span class="rat ${cls} lg">${P.ACT[r.act][0]}</span>
      <p>${esc(r.head)}</p>
      ${move}
      <small>Sicherheit der Einschätzung: ${['gering, wenig Daten', 'eher gering', 'mittel', 'gut'][r.conf]}</small>
    </div>
    ${window.MBPT ? window.MBPT.ratBox(h) : ''}
    <div class="pd-rc">
      <div class="rc risk"><span>Risiko</span><b>${esc(P.RISK_TXT[r.risk])}</b>${dots(r.risk, 'r')}<small>schwankt ca. ±${num(h.sd * 100, 0)} % pro Jahr</small></div>
      <div class="rc chance"><span>Chance</span><b>${esc(P.CHANCE_TXT[r.chance])}</b>${dots(r.chance, 'c')}<small>${r.up != null ? 'Kursziel ' + P.sPct(r.up, 0) : 'aus Trend und Momentum'}</small></div>
      <p class="rc-v">${esc(verdict(r))}</p>
    </div>
    <div class="pd-why">
      ${r.pros.length ? `<div><h3 class="g">Dafür spricht</h3><ul class="pc-l">${li(r.pros, 'pro')}</ul></div>` : ''}
      ${r.cons.length ? `<div><h3 class="b">Dagegen spricht</h3><ul class="pc-l">${li(r.cons, 'con')}</ul></div>` : ''}
      ${r.notes.length ? `<div><h3>Ausserdem</h3><ul class="pc-l">${li(r.notes, 'note')}</ul></div>` : ''}
    </div>
    <p class="note disc">So entsteht die Empfehlung: Analystenurteil und Kursziel, Trend (50- und 200-Tage-Schnitt, RSI), Bewertung gegenüber der Branche, Wachstum, dein Anteil und wie stark sich der Titel mit dem Rest deines Portfolios bewegt. Rein rechnerisch, keine Anlageberatung.</p>`;
}

// ---------- Kennzahlen
function chartSvg(it) {
  const d = it.daily;
  if (!d || !d.c || d.c.length < 10) return it.q && it.q.spark ? `<div class="pd-ch sm">${spark(it.q.spark, it.q.prev, 600, 120)}<small class="note">Verlauf der letzten Handelstage</small></div>` : '';
  const c = d.c, t = d.t, W = 640, H = 180, pl = 4, pr = 50, pt = 10, pb = 22;
  let lo = Math.min(...c), hi = Math.max(...c); if (hi === lo) { hi += 1; lo -= 1; }
  const x = i => pl + (t[i] - t[0]) / Math.max(1, t[t.length - 1] - t[0]) * (W - pl - pr);
  const y = v => pt + (hi - v) / (hi - lo) * (H - pt - pb);
  const pts = c.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const up = c[c.length - 1] >= c[0];
  const col = up ? 'var(--up)' : 'var(--down)';
  const mon = [];
  for (let i = 1; i < t.length; i++) {
    const a = new Date((d.d0 + t[i - 1]) * 86400000), b = new Date((d.d0 + t[i]) * 86400000);
    if (a.getUTCMonth() !== b.getUTCMonth() && b.getUTCMonth() % 3 === 0) mon.push([x(i), b.toLocaleDateString('de-CH', { month: 'short', timeZone: 'UTC' }).replace('.', '')]);
  }
  const ma = (n) => { const out = []; for (let i = n - 1; i < c.length; i++) { let s = 0; for (let j = i - n + 1; j <= i; j++) s += c[j]; out.push(`${x(i).toFixed(1)},${y(s / n).toFixed(1)}`); } return out.join(' '); };
  const T = it.trend;
  return `<div class="pd-ch"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kursverlauf 1 Jahr">
    <defs><linearGradient id="pdg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    ${[0, 0.5, 1].map(f => { const v = lo + (hi - lo) * f; return `<line x1="${pl}" x2="${W - pr}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="gl"/><text x="${W - pr + 6}" y="${(y(v) + 4).toFixed(1)}" class="gt">${fmtP(v, it)}</text>`; }).join('')}
    ${mon.map(([mx, l]) => `<text x="${mx.toFixed(1)}" y="${H - 6}" class="gt" text-anchor="middle">${esc(l)}</text>`).join('')}
    <polygon points="${x(0).toFixed(1)},${H - pb} ${pts} ${x(c.length - 1).toFixed(1)},${H - pb}" fill="url(#pdg)"/>
    ${c.length > 60 ? `<polyline points="${ma(50)}" fill="none" stroke="#D97706" stroke-width="1.4" stroke-dasharray="4 3"/>` : ''}
    <polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round"/>
  </svg><div class="pd-leg"><span><i style="background:${col}"></i>Kurs 1 Jahr</span>${c.length > 60 ? '<span><i class="dash"></i>50-Tage-Schnitt</span>' : ''}${T ? `<span>Trend <b>${esc(T.label)}</b></span>${T.rsi != null ? `<span>RSI <b>${T.rsi}</b></span>` : ''}` : ''}</div></div>`;
}
function tile(k, v, sub, cls) { return `<div class="kt${cls ? ' ' + cls : ''}"><span>${k}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`; }
function kzHtml(h) {
  const it = h.it, p = P.perfOf(it), kz = it.kz || {}, an = it.an, med = P.sectorMed(it) || {};
  const pf = (v) => v == null ? '–' : `<span class="${dir(v)}">${P.sPct(v, 1)}</span>`;
  let out = chartSvg(it);
  out += `<h3>Entwicklung</h3><div class="kts">${tile('Heute', pf(it.q && it.q.c))}${tile('1 Monat', pf(p.m1))}${tile('3 Monate', pf(p.m3))}${tile('Seit Januar', pf(p.ytd))}${tile('1 Jahr', pf(p.j1))}${tile('Vom Jahreshoch', pf(p.fromHi))}</div>`;
  if (an && (an.n || an.tMean)) {
    const lo = an.tLow, hi = an.tHigh, m = an.tMean, pr = h.price;
    let bar = '';
    if (lo && hi && hi > lo && pr) {
      const a = Math.min(lo, pr), b = Math.max(hi, pr), pos = v => ((v - a) / (b - a) * 100).toFixed(1);
      bar = `<div class="tg"><span class="tg-r" style="left:${pos(lo)}%;right:${(100 - pos(hi))}%"></span><span class="tg-m" style="left:${pos(m)}%" title="Kursziel Mittel"></span><span class="tg-p" style="left:${pos(pr)}%" title="Kurs heute"></span></div><div class="tg-l"><span>Tief ${fmtP(lo, it)}</span><span>Mittel ${fmtP(m, it)}</span><span>Hoch ${fmtP(hi, it)}</span></div>`;
    }
    out += `<h3>Analysten</h3><div class="kts">${tile('Urteil', esc(an.rec || '–'), an.n ? an.n + ' Analysten' : '')}${tile('Kursziel', an.tMean ? fmtP(an.tMean, it) + ' <small>' + esc(an.tCur || curTxt(it)) + '</small>' : '–', P.upside(it) != null ? P.sPct(P.upside(it), 0) + ' zum Kurs' : '')}</div>${bar}`;
  }
  if (Object.keys(kz).length) {
    const cmp = (v, m, lowGood, fmt) => {
      if (v == null) return '–';
      const s = fmt(v);
      if (m == null) return s;
      const good = lowGood ? v < m * 0.85 : v > m * 1.15, bad = lowGood ? v > m * 1.3 : v < m * 0.7;
      return `<span class="${good ? 'up' : bad ? 'down' : ''}">${s}</span>`;
    };
    const f1 = v => num(v, 1), fp = v => num(v, 1) + ' %';
    const ms = m => m != null ? 'Branche ' + num(m, 1) : '';
    out += `<h3>Bewertung und Qualität <small class="note">farbig = besser oder schlechter als der Branchenschnitt</small></h3><div class="kts">
      ${tile('KGV', cmp(kz.pe, med.pe, true, f1), ms(med.pe))}${tile('KGV erwartet', cmp(kz.fpe, med.fpe, true, f1), ms(med.fpe))}${tile('Kurs/Buchwert', cmp(kz.pb, med.pb, true, f1), ms(med.pb))}
      ${tile('Dividende', kz.dy != null ? fp(kz.dy) : '–', kz.pay != null ? 'Ausschüttung ' + num(kz.pay, 0) + ' %' : '')}${tile('Umsatz Quartal ggü. Vorjahr', cmp(kz.rg, med.rg, false, fp), ms(med.rg))}${tile('Gewinn Quartal ggü. Vorjahr', cmp(kz.eg, med.eg, false, fp), ms(med.eg))}
      ${tile('Gewinnmarge', cmp(kz.pm, med.pm, false, fp), ms(med.pm))}${tile('Eigenkapitalrendite', cmp(kz.roe, med.roe, false, fp), ms(med.roe))}${tile('Verschuldung', kz.de != null ? num(kz.de, 2) : '–', 'Schulden / Eigenkapital')}
      ${tile('Beta', kz.beta != null ? num(kz.beta, 2) : '–', 'Schwankung zum Markt')}${tile('Börsenwert', kz.mc != null ? num(kz.mc, kz.mc >= 100 ? 0 : 1) + ' Mrd.' : '–', kz.fcur || '')}</div>`;
  }
  if (it.cls === 'etf') {
    out += `<h3>Fonds</h3><div class="kts">${tile('Index', esc(it.index || '–'))}${tile('Art', esc(it.art || '–'))}${tile('Gebühr pro Jahr', it.ter != null ? num(it.ter, 2) + ' %' : '–', it.terSrc === 'schaetzung' ? 'ca.' : '')}${tile('Fondsvermögen', it.aum != null ? num(it.aum, 0) + ' Mrd. USD' : '–', it.aumSrc === 'schaetzung' ? 'ca.' : '')}${it.yld != null ? tile('Ausschüttung', num(it.yld, 2) + ' %') : ''}${tile('Schwankung', it.vol30 != null ? num(it.vol30, 0) + ' %' : '–', '30 Tage, aufs Jahr')}</div>`;
    if (it.hold && it.hold.length) out += `<h3>Grösste Positionen im Fonds</h3><ul class="fhold">${it.hold.slice(0, 10).map(([n, w]) => `<li><span>${esc(n)}</span><span class="bar"><i style="width:${Math.min(100, w * 4).toFixed(1)}%"></i></span><b>${num(w, 1)} %</b></li>`).join('')}</ul>`;
  }
  if (it.cls === 'cmd') out += `<h3>Rohstoff</h3><div class="kts">${tile('Einheit', esc(it.einheit || 'USD'))}${tile('Schwankung', it.vol30 != null ? num(it.vol30, 0) + ' %' : '–', '30 Tage, aufs Jahr')}</div>`;
  const rows = h.rows.filter(r => !r.cash);
  out += `<h3>Deine Position</h3><ul class="pd-rows">${rows.map(r => `<li><span class="chip-pl">${esc(r.p.plat)}</span><span>${P.qtyFmt(r.p.qty)} Stück${r.p.cost ? ' zu ' + fmtP(r.p.cost, it) + ' ' + esc(curTxt(it)) : ''}${r.p.date ? ' · seit ' + esc(P.fmtDate(r.p.date)) : ''}</span><b>${P.chf(r.value, 0)} CHF</b><button type="button" class="pbtn sm" data-dedit="${esc(r.p.uid)}">Bearbeiten</button></li>`).join('')}</ul>`;
  return out;
}

// ---------- Ergänzen
function sugRow(it, why, r) {
  return `<li class="sx" style="--b:${P.colorFor(it)}">${P.badge(it, 'sm')}<span class="sx-n"><b>${esc(it.name)}</b><small>${esc(why)}</small></span>${r ? P.ratChip(r, true) : ''}<button type="button" class="pbtn sm" data-dadd="${esc(it.id)}">Hinzufügen</button></li>`;
}
function addHtml(h) {
  const A = P.analysis();
  const { rel, div } = P.suggestFor(h, A);
  return `<div class="pd-add">
    <div class="pd-ac g"><h3>Streut dazu</h3><p class="note">Bewegt sich anders als ${esc(h.name)}. Senkt das Risiko, wenn ${esc(h.name)} fällt.</p>
      ${div.length ? `<ul class="sxs">${div.map(x => sugRow(x.it, `${P.kindTxt(x.it)} · Korrelation ${num(x.r, 2)}`, x.rat)).join('')}</ul>` : '<p class="note">Keine passenden Titel gefunden.</p>'}</div>
    <div class="pd-ac v"><h3>Harmoniert damit</h3><p class="note">Ähnliche Titel, die oft zusammen gehalten werden. Verstärken deinen Schwerpunkt, streuen aber kaum.</p>
      ${rel.length ? `<ul class="sxs">${rel.map(x => sugRow(x.it, x.why, null)).join('')}</ul>` : '<p class="note">Keine ähnlichen Titel in den Daten.</p>'}</div>
  </div><p class="note disc">Rechnerisch aus Korrelationen der Wochenkurse und Branchen. Keine Anlageberatung.</p>`;
}

// ---------- Berichte & News
const fmtM = (v, cur) => v == null ? '–' : Math.abs(v) >= 1000 ? num(v / 1000, 1) + ' Mrd.' : num(v, 0) + ' Mio.';
function links(it) {
  const yq = it.yq || it.id, nm = it.name;
  const L = [];
  if (!it.man) {
    L.push(['Yahoo Finance: Kurs und Profil', `https://finance.yahoo.com/quote/${encodeURIComponent(yq)}`]);
    if (it.cls === 'stock') {
      L.push(['Quartals- und Jahreszahlen', `https://finance.yahoo.com/quote/${encodeURIComponent(yq)}/financials`]);
      L.push(['Analysten und Schätzungen', `https://finance.yahoo.com/quote/${encodeURIComponent(yq)}/analysis`]);
      if (it.region === 'us') L.push(['Offizielle Berichte bei der SEC (10-Q, 10-K)', `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(String(yq).replace('-', '.'))}&type=10-&dateb=&owner=include&count=40`]);
    }
    if (it.cls === 'etf') L.push(['Fondsdetails und Bestände', `https://finance.yahoo.com/quote/${encodeURIComponent(yq)}/holdings`]);
  }
  L.push(['Investor Relations: Quartalsbericht suchen', `https://duckduckgo.com/?q=${encodeURIComponent(nm + (it.cls === 'etf' ? ' factsheet' : ' investor relations quarterly results'))}`]);
  L.push(['Aktuelle News (Google News)', `https://news.google.com/search?q=${encodeURIComponent(nm)}&hl=de&gl=CH&ceid=CH:de`]);
  if (it.isin) L.push(['Suche nach ISIN ' + it.isin, `https://duckduckgo.com/?q=${encodeURIComponent(it.isin)}`]);
  return L;
}
function newsHtml(h) {
  const it = h.it, N = P.news() || {}, F = (P.fund() || { items: {} }).items || {};
  const today = M.keyZ(new Date());
  const ev = (N.events || []).filter(e => e.k === 'earnings' && (e.w === it.name || e.tk === it.id || e.id === it.id)).sort((a, b) => a.d.localeCompare(b.d));
  const next = ev.find(e => e.d >= today), last = ev.filter(e => e.act).pop();
  const nw = (N.news || []).filter(n => n.w && (n.w === it.name || n.w === it.news)).sort((a, b) => b.t - a.t).slice(0, 10);
  const f = F[it.id];
  let out = '';
  if (next || last) {
    const dl = iso => { const d = new Date(iso + 'T12:00:00Z'); return `${M.wd(d)} ${M.fmtDayY.format(d)}`; };
    out += `<h3>Quartalszahlen</h3><div class="kts">`;
    if (next) out += tile('Nächster Termin', esc(dl(next.d)), esc((next.sub || '').split(' · ')[0]), 'hl');
    if (next && next.est && next.est.eps != null) out += tile('Gewinn/Aktie erwartet', num(next.est.eps, 2) + ' $', next.est.rev ? 'Umsatz ' + num(next.est.rev / 1e9, 1) + ' Mrd. $' : '');
    if (last && last.act) out += tile('Zuletzt gemeldet', last.act.eps != null ? num(last.act.eps, 2) + ' $' : '–', last.est && last.est.eps != null ? 'erwartet ' + num(last.est.eps, 2) + ' $' : '');
    out += '</div>';
  }
  if (f && f.q && f.q.length) {
    const q = f.q.slice(-5);
    const mx = Math.max(...q.map(r => Math.abs(r[1] || 0)), 1);
    out += `<h3>Letzte Quartale <small class="note">in Mio. ${esc((it.kz && it.kz.fcur) || '')}</small></h3><div class="qs">${q.map(r => `<div class="qb"><span class="qv" style="height:${Math.max(4, Math.abs(r[1] || 0) / mx * 90).toFixed(0)}px" title="Umsatz ${esc(fmtM(r[1]))}"></span><span class="qn ${dir(r[2])}">${r[2] != null ? (r[2] < 0 ? '−' : '') + fmtM(Math.abs(r[2])) : '–'}</span><small>${esc(r[0].replace(/^(\d{4})-(\d{2})$/, (m, y, mo) => 'Q' + Math.ceil(+mo / 3) + ' ' + y.slice(2)))}</small></div>`).join('')}</div><p class="note">Balken = Umsatz, Zahl = Gewinn (rot bei Verlust).</p>`;
  } else if (f && f.y && f.y.length) {
    out += `<h3>Jahreszahlen</h3><ul class="pd-rows">${f.y.slice(-4).map(r => `<li><span>${r[0]}</span><span>Umsatz ${esc(fmtM(r[1]))}</span><b class="${dir(r[2])}">Gewinn ${esc(fmtM(r[2]))}</b></li>`).join('')}</ul>`;
  }
  out += `<h3>Schlagzeilen</h3>${nw.length ? `<ul class="news">${nw.map(n => { const u = M.safeUrl(n.url); return `<li><span class="note">${M.fmtDayY.format(new Date(n.t * 1000))} ${M.fmtHM.format(new Date(n.t * 1000))} · ${esc(n.src)}</span>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n.title)}</a>` : `<span>${esc(n.title)}</span>`}</li>`; }).join('')}</ul>` : '<p class="note">Im Briefing gerade keine Schlagzeilen zu diesem Titel. Die Links unten führen zu weiteren Quellen.</p>'}`;
  out += `<h3>Weiterlesen</h3><ul class="lnks">${links(it).map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}<span aria-hidden="true">↗</span></a></li>`).join('')}</ul>`;
  return out;
}

// ---------- Reddit
function subsFor(it) {
  if (it.cls === 'crypto') return ['CryptoCurrency', 'CryptoMarkets', it.id === 'BTC' ? 'Bitcoin' : it.id === 'ETH' ? 'ethereum' : 'altcoin'];
  if (it.cls === 'cmd' || (it.cls === 'etf' && P.etfKat(it) === 'rohstoffe')) return ['commodities', 'Gold', 'Silverbugs', 'investing'];
  if (it.cls === 'etf') return ['ETFs', 'Bogleheads', 'eupersonalfinance', 'SwissPersonalFinance', 'investing'];
  const s = ['stocks', 'investing', 'StockMarket', 'wallstreetbets', 'ValueInvesting'];
  if (it.region === 'ch') s.push('SwissPersonalFinance');
  if (it.region === 'asia') s.push('JapanFinance', 'ChinaStocks');
  return s;
}
function rdQuery(it) {
  if (it.cls === 'stock' && it.region === 'us' && !it.man) return `${label(it)} OR "${it.name}"`;
  if (it.cls === 'etf' && !it.man) return `${label(it)}`;
  if (it.cls === 'cmd') return it.name.split(/[ (]/)[0];
  return `"${it.name}"`;
}
function rdLinks(it) {
  const q = rdQuery(it), subs = subsFor(it);
  return `<ul class="lnks">${[
    [`Reddit-Suche: ${q}`, `https://www.reddit.com/search/?q=${encodeURIComponent(q)}&sort=top&t=month`],
    ...subs.slice(0, 4).map(s => [`r/${s}`, `https://www.reddit.com/r/${s}/search/?q=${encodeURIComponent(q)}&restrict_sr=1&sort=new`]),
  ].map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}<span aria-hidden="true">↗</span></a></li>`).join('')}</ul>`;
}
const RD = {};
function rdLoad(it) {
  const k = it.id;
  if (RD[k]) return RD[k];
  try { const c = JSON.parse(sessionStorage.getItem('mb-rd-' + k) || 'null'); if (c && Date.now() - c.t < 30 * 60000) return (RD[k] = Promise.resolve(c.d)); } catch (e) { /* egal */ }
  const subs = subsFor(it).join('+');
  const u = `https://www.reddit.com/r/${subs}/search.json?q=${encodeURIComponent(rdQuery(it))}&restrict_sr=1&sort=top&t=month&limit=10&raw_json=1`;
  const ctl = 'AbortController' in window ? new AbortController() : null;
  const tm = setTimeout(() => ctl && ctl.abort(), 8000);
  RD[k] = fetch(u, ctl ? { signal: ctl.signal } : {}).then(r => r.ok ? r.json() : null).then(j => {
    clearTimeout(tm);
    const d = ((j && j.data && j.data.children) || []).map(c => c.data).filter(p => p && p.title && !p.over_18)
      .map(p => ({ t: p.title, s: p.subreddit, sc: p.score, n: p.num_comments, c: p.created_utc, u: 'https://www.reddit.com' + p.permalink, fl: p.link_flair_text }));
    try { sessionStorage.setItem('mb-rd-' + k, JSON.stringify({ t: Date.now(), d })); } catch (e) { /* egal */ }
    return d;
  }).catch(() => { clearTimeout(tm); delete RD[k]; return null; });
  return RD[k];
}
function rdHtml(h) {
  return `<p class="note">Die meistdiskutierten Beiträge des letzten Monats in passenden Foren. Reddit ist Meinung, keine Information: gut, um die Stimmung zu sehen, aber oft übertrieben.</p>
    <div id="rdBox" class="rd-box"><div class="rd-load"><span class="imp-spin" aria-hidden="true"></span>Reddit wird geladen …</div></div>
    <h3>Selbst suchen</h3>${rdLinks(h.it)}`;
}
function rdFill(h) {
  const it = h.it;
  rdLoad(it).then(d => {
    const box = body.querySelector('#rdBox'); if (!box || ST.key !== h.key || ST.tab !== 'rd') return;
    if (d == null) { box.innerHTML = '<p class="note">Reddit lässt sich von dieser Seite aus gerade nicht direkt abfragen (Reddit sperrt das manchmal). Die Links unten öffnen die Suche direkt bei Reddit.</p>'; return; }
    if (!d.length) { box.innerHTML = '<p class="note">Im letzten Monat keine passenden Beiträge in diesen Foren.</p>'; return; }
    box.innerHTML = `<ul class="rd">${d.map(p => `<li><a href="${esc(p.u)}" target="_blank" rel="noopener noreferrer"><b>${esc(p.t)}</b><small>r/${esc(p.s)} · ▲ ${num(p.sc, 0)} · ${num(p.n, 0)} Kommentare · ${M.fmtDayY.format(new Date(p.c * 1000))}${p.fl ? ' · ' + esc(p.fl) : ''}</small></a></li>`).join('')}</ul>`;
  });
}

// ---------- Ablauf
function draw() {
  const h = holding();
  if (!h || !h.it) { body.innerHTML = '<div class="pd-h"><h2 id="detTitle">Position</h2><button type="button" class="close" data-dx aria-label="Schliessen">✕</button></div><p class="note">Diese Position gibt es nicht mehr.</p>'; return; }
  const sc = body.querySelector('.pd-body'); const top = sc ? sc.scrollTop : 0;
  if (!tabsFor(h).some(t => t[0] === ST.tab)) ST.tab = 'rat';
  const panel = ST.tab === 'look' ? window.MBPX.etfDetail(h) : ST.tab === 'rat' ? ratHtml(h) : ST.tab === 'kz' ? kzHtml(h) : ST.tab === 'add' ? addHtml(h) : ST.tab === 'news' ? newsHtml(h) : ST.tab === 'tb' && window.MBPT ? window.MBPT.tabHtml(h) : ST.tab === 'ins' && window.MBPIN ? window.MBPIN.detailHtml(h) : rdHtml(h);
  body.innerHTML = headHtml(h) + `<div class="pd-body" role="tabpanel">${panel}</div>
    <div class="pd-f"><a class="pbtn ghost" href="${h.it.cls === 'etf' ? 'etfs.html' : 'kurse.html'}#${encodeURIComponent(h.it.id)}"${h.it.man ? ' hidden' : ''}>In ${h.it.cls === 'etf' ? 'ETFs' : 'Kursen'} öffnen</a><span class="sp"></span><button type="button" class="pbtn" data-dedit="${esc(h.rows[0].p.uid)}">Bearbeiten</button></div>`;
  const nb = body.querySelector('.pd-body'); if (nb && sc) nb.scrollTop = top;
  showTab();
  if (ST.tab === 'rd') rdFill(h);
}
// gewählten Reiter sichtbar machen (auf dem Handy scrollt die Reiterleiste)
function showTab() {
  const tl = body.querySelector('.pd-tabs'), st = tl && tl.querySelector('[aria-selected="true"]');
  if (!st) return;
  const a = tl.getBoundingClientRect(), b = st.getBoundingClientRect();
  if (b.right > a.right || b.left < a.left) tl.scrollLeft += b.left - a.left - 20;
}
function open(key, tab) {
  ST.key = key;
  if (tab && TABS.some(x => x[0] === tab)) ST.tab = tab;
  if (window.MBPT) window.MBPT.setKey(key);
  draw();
  if (!dlg.open) { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } }
  showTab();
  const t = body.querySelector('[data-dt][aria-selected="true"]'); if (t) setTimeout(() => { try { t.focus({ preventScroll: true }); } catch (e) { /* egal */ } }, 50);
}
function setTab(t) { ST.tab = t; try { sessionStorage.setItem('mb-pd-tab', t); } catch (e) { /* egal */ } draw(); const b = body.querySelector('.pd-body'); if (b) b.scrollTop = 0; }
body.addEventListener('click', e => {
  if (e.target.closest('[data-dx]')) { dlg.close(); return; }
  const t = e.target.closest('[data-dt]'); if (t) { setTab(t.dataset.dt); return; }
  const po = e.target.closest('[data-pdopen]'); if (po) { open(po.dataset.pdopen, 'rat'); return; }
  const ed = e.target.closest('[data-dedit]'); if (ed) { dlg.close(); P.openForm({ uid: ed.dataset.dedit }); return; }
  const ad = e.target.closest('[data-dadd]'); if (ad) { dlg.close(); P.openForm({ mode: 'sec', id: ad.dataset.dadd }); }
});
body.addEventListener('keydown', e => {
  const t = e.target.closest('[data-dt]'); if (!t || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
  const T = tabsFor(holding()), i = T.findIndex(x => x[0] === ST.tab), n = T[(i + (e.key === 'ArrowRight' ? 1 : T.length - 1)) % T.length][0];
  setTab(n); const b = body.querySelector(`[data-dt="${n}"]`); if (b) b.focus();
});
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
window.MBPD = { open, isOpen: () => dlg.open, refresh: () => { if (dlg.open) draw(); } };
})();
