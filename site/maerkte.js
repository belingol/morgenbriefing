(function () {
'use strict';
const M = window.MB;
const { esc, fmtP, fmtPct, dir, num, spark } = M;
const REGION_COLOR = { USA: '#2563EB', Schweiz: '#DC2626', Europa: '#7C3AED', Asien: '#EA580C', Krypto: '#B45309' };
const ORDER = ['spx', 'ndx', 'dji', 'rut', 'vix', 'smi', 'sx5e', 'dax', 'n225', 'hsi', 'sse', 'kospi', 'twii', 'nifty', 'btc'];
const RANGES = ['1T', '5T', '1M', '3M', '6M', '1J'];
const PERF = [['1T', 'Heute'], ['1W', '1 Woche'], ['1M', '1 Monat'], ['YTD', 'Seit 1.1.'], ['1J', '1 Jahr']];
const BREADTH_NAME = { us: 'US-Titel', ch: 'Schweizer Titel', T: 'japanischen Titel', HK: 'Hongkong-Titel', CN: 'chinesischen Titel',
  KS: 'koreanischen Titel', TW: 'taiwanischen Titel', NS: 'indischen Titel', crypto: 'Kryptowährungen' };
const ZRH = M.ZRH;
const fmtHM = M.fmtHM;
const fmtD = new Intl.DateTimeFormat('de-CH', { timeZone: ZRH, weekday: 'short', day: 'numeric', month: 'numeric' });
const fmtDL = new Intl.DateTimeFormat('de-CH', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'long' });
const fmtDM = new Intl.DateTimeFormat('de-CH', { timeZone: 'UTC', day: 'numeric', month: 'numeric' });
const phone = window.matchMedia('(max-width: 759px)');

let D = null;
const state = { sel: 'spx', range: '1J' };
try {
  const s = JSON.parse(localStorage.getItem('mb-maerkte') || 'null');
  if (s) Object.assign(state, { sel: s.sel || 'spx', range: RANGES.includes(s.range) ? s.range : '1J' });
} catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-maerkte', JSON.stringify(state)); } catch (e) { /* egal */ } }

const colorOf = m => m.kind === 'vix' ? '#475569' : (REGION_COLOR[m.region] || '#64748B');
const markets = () => !D ? [] : ORDER.map(id => D.markets.find(m => m.id === id)).filter(Boolean)
  .concat(D.markets.filter(m => !ORDER.includes(m.id)));
const byId = id => markets().find(m => m.id === id);
const wdShort = d => fmtD.format(d).replace('.,', ',');
function fmtVol(v, unit) {
  if (v == null || !isFinite(v)) return '–';
  const a = Math.abs(v);
  const [x, u] = a >= 1e12 ? [v / 1e12, ' Bio.'] : a >= 1e9 ? [v / 1e9, ' Mrd.'] : a >= 1e6 ? [v / 1e6, ' Mio.'] : a >= 1e3 ? [v / 1e3, ' Tsd.'] : [v, ''];
  return num(x, Math.abs(x) >= 100 ? 0 : 1) + u + (unit === 'USD' ? ' $' : '');
}
const fmtX = x => x == null || !isFinite(x) ? '–' : num(x, x >= 10 ? 0 : 1) + 'x';
const zrhMin = (d = new Date()) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: ZRH, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  return +p.find(x => x.type === 'hour').value * 60 + +p.find(x => x.type === 'minute').value;
};
const isoDay = s => new Date(s + 'T00:00:00Z');

// ---------- Börse offen?
function status(m) {
  if (m.h24) return { cls: 'open', txt: 'offen', sub: 'rund um die Uhr' };
  const now = Date.now() / 1000;
  const S = m.sess || [];
  for (const r of S) {
    if (now >= r[0] && now < r[1]) {
      if (r.length === 4 && now >= r[2] && now < r[3]) return { cls: 'break', txt: 'Mittagspause', sub: 'weiter um ' + fmtHM.format(new Date(r[3] * 1000)) };
      return { cls: 'open', txt: 'offen', sub: 'bis ' + fmtHM.format(new Date(r[1] * 1000)) };
    }
  }
  const nx = S.find(r => r[0] > now);
  if (!nx) return { cls: 'closed', txt: 'geschlossen', sub: '' };
  const d = new Date(nx[0] * 1000);
  const same = M.keyZ(d) === M.keyZ(new Date());
  return { cls: 'closed', txt: 'geschlossen', sub: 'öffnet ' + (same ? 'um ' : M.wd(d) + ' ') + fmtHM.format(d) };
}
function hoursTxt(m) {
  if (m.h24) return 'rund um die Uhr, auch am Wochenende';
  const now = Date.now() / 1000;
  const r = (m.sess || []).find(x => x[1] > now) || (m.sess || [])[0];
  if (!r) return '';
  const f = t => fmtHM.format(new Date(t * 1000));
  return `${f(r[0])}–${f(r[1])}` + (r.length === 4 ? ` (Pause ${f(r[2])}–${f(r[3])})` : '');
}
function vixMood(p) {
  if (p == null) return { t: '–', c: 'flat' };
  return p < 15 ? { t: 'ruhig', c: 'up' } : p < 20 ? { t: 'normal', c: 'flat' } : p < 30 ? { t: 'nervös', c: 'warn' } : { t: 'Angst', c: 'down' };
}
const ratioOf = v => v ? (v.partial && v.pace != null ? v.pace : v.ratio) : null;

// ---------- Karten oben
function card(m) {
  const st = status(m), v = m.vol;
  let meter;
  if (m.kind === 'vix') {
    const mood = vixMood(m.p);
    meter = `<span class="mc-vol"><span class="mood ${mood.c}">${mood.t}</span><small>Angstbarometer</small></span>`;
  } else if (v && v.ratio != null) {
    const r = ratioOf(v);
    const w = Math.min(100, r / 2 * 100);
    meter = `<span class="mc-vol" title="${v.partial && v.pace != null ? 'Volumen hochgerechnet auf den ganzen Tag' : 'Volumen im Vergleich zum Durchschnitt der letzten 20 Tage'}"><span class="vm"><i style="width:${w.toFixed(0)}%" class="${r >= 1.3 ? 'hot' : r < 0.7 ? 'cold' : ''}"></i><em></em></span><small><b>${fmtX(r)}</b> Ø-Volumen${v.partial ? ' · läuft' : ''}</small></span>`;
  } else meter = '<span class="mc-vol"><small>kein Volumen</small></span>';
  return `<button class="mc" data-id="${esc(m.id)}" style="--b:${colorOf(m)}"${m.id === state.sel ? ' aria-current="true"' : ''}>
    <span class="mc-top"><b>${esc(m.name)}</b><span class="dot ${st.cls}" title="${esc(st.txt)}"></span></span>
    <span class="mc-reg">${esc(m.kind === 'vix' ? 'USA · Volatilität' : m.region)}</span>
    <span class="mc-p"><span>${fmtP(m.p)}</span><b class="${dir(m.c)}">${fmtPct(m.c, 1)}</b></span>
    ${spark(m.spark, m.prev, 160, 30)}
    ${meter}
  </button>`;
}
function renderCards() {
  document.getElementById('cards').innerHTML = markets().map(card).join('') || '<div class="empty">Noch keine Marktdaten vorhanden.</div>';
}

// ---------- kleine SVG-Diagramme
function weekBars(v, W) {
  const H = phone.matches ? 140 : 160, L = 4, R = 4, T = 22, B = 24;
  const wk = v.weeks || [];
  if (!wk.length) return '';
  const max = Math.max(...wk.map(w => w.v || 0)) || 1;
  const done = wk.filter(w => !w.cur && w.n >= 4);
  const avg = done.length ? done.reduce((s, w) => s + w.v, 0) / done.length : null;
  const bw = (W - L - R) / wk.length;
  const y = x => T + (1 - x / max) * (H - T - B);
  const every = Math.max(1, Math.ceil(44 / bw));
  let g = '';
  wk.forEach((w, k) => {
    const x = L + k * bw + bw * 0.14, h = H - B - y(w.v);
    const d = isoDay(w.w);
    g += `<g><title>Woche ab ${fmtDM.format(d)}: ${fmtVol(w.v, v.unit)} an ${w.n} Handelstagen${w.cur ? ' (läuft noch)' : ''}</title>
      <rect x="${x.toFixed(1)}" y="${y(w.v).toFixed(1)}" width="${(bw * 0.72).toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" rx="4" class="${w.cur ? 'wb cur' : 'wb'}"/></g>`;
    if ((wk.length - 1 - k) % every === 0 && !(k === wk.length - 1 - 1 && every > 1))
      g += `<text x="${(x + bw * 0.36).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="ax">${w.cur ? 'jetzt' : fmtDM.format(d)}</text>`;
  });
  if (avg) g += `<line x1="${L}" x2="${W - R}" y1="${y(avg)}" y2="${y(avg)}" class="avgl"/><text x="${W - R - 2}" y="${Math.max(12, y(avg) - 6)}" text-anchor="end" class="ax strong halo">Ø ${fmtVol(avg, v.unit)}</text>`;
  return `<svg class="mchart" viewBox="0 0 ${W} ${H}" style="height:${H}px" role="img" aria-label="Volumen der letzten 12 Wochen">${g}</svg>`;
}
function wdBars(wd, crypto) {
  if (!wd || !wd.length) return '';
  const names = crypto ? ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] : ['Mo', 'Di', 'Mi', 'Do', 'Fr'];
  const max = Math.max(...wd.filter(x => x != null), 1.2);
  return `<div class="wdb">${wd.map((x, k) => `<div class="wdc" title="${names[k]}: ${fmtX(x)} des Durchschnitts"><span class="wdv">${x == null ? '–' : num(x, 2) + 'x'}</span><span class="wdbar"><i style="height:${x == null ? 0 : (x / max * 100).toFixed(0)}%" class="${x >= 1.05 ? 'hi' : x <= 0.95 ? 'lo' : ''}"></i></span><span class="wdn">${names[k]}</span></div>`).join('')}</div>`;
}
function profileSvg(m, W) {
  const p = m.profil;
  const S = p.slots || [];
  if (S.length < 3) return '';
  const H = phone.matches ? 200 : 240, L = 2, R = 2, T = 30, B = 26;
  const max = Math.max(...S.map(s => s.s)) || 1;
  const bw = (W - L - R) / S.length;
  const y = x => T + (1 - x / max) * (H - T - B);
  const crypto = m.cls === 'crypto';
  const top = S.reduce((a, s, k) => s.s > S[a].s ? k : a, 0);
  const nowM = zrhMin();
  let nowK = -1;
  S.forEach((s, k) => { if (nowM >= s.zm && nowM < s.zm + 30) nowK = k; });
  const st = status(m);
  const live = st.cls === 'open' || crypto;
  const step = Math.max(1, Math.ceil(46 / bw));
  let g = '';
  S.forEach((s, k) => {
    const x = L + k * bw + bw * 0.1, h = H - B - y(s.s);
    const edge = !crypto && (k === 0 || k === S.length - 1);
    const cls = edge ? 'pb edge' : (crypto && k === top) ? 'pb edge' : 'pb';
    g += `<g><title>${s.z}–${addMin(s.zm, 30)} Uhr: ${num(s.s, 1)} % des Tagesvolumens</title><rect x="${x.toFixed(1)}" y="${y(s.s).toFixed(1)}" width="${(bw * 0.8).toFixed(1)}" height="${Math.max(1, h).toFixed(1)}" rx="${Math.min(4, bw * 0.2).toFixed(1)}" class="${cls}${k === nowK && live ? ' isnow' : ''}"/></g>`;
    if (edge || (crypto && k === top)) g += `<text x="${Math.min(W - 22, Math.max(22, x + bw * 0.4)).toFixed(1)}" y="${(y(s.s) - 7).toFixed(1)}" text-anchor="middle" class="ax strong">${num(s.s, 1)} %</text>`;
    if (k % step === 0 && (k + step <= S.length - 1 || k === S.length - 1 || step === 1)) g += `<text x="${Math.min(W - 18, Math.max(18, x + bw * 0.4)).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="ax">${s.z}</text>`;
  });
  if (nowK >= 0 && live) {
    const s = S[nowK];
    const x = L + nowK * bw + bw * 0.1 + bw * 0.8 * Math.min(1, (nowM - s.zm) / 30);
    g += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T - 14}" y2="${H - B}" class="nowl"/><text x="${x.toFixed(1)}" y="${T - 17}" text-anchor="${nowK > S.length * 0.8 ? 'end' : nowK < S.length * 0.15 ? 'start' : 'middle'}" class="ax nowt">Jetzt</text>`;
  }
  if (!crypto) g += `<line x1="${L}" x2="${W - R}" y1="${y(p.even)}" y2="${y(p.even)}" class="avgl"/>`;
  return `<svg class="mchart prof" viewBox="0 0 ${W} ${H}" style="height:${H}px" role="img" aria-label="Anteil am Tagesvolumen nach Uhrzeit">${g}</svg>`;
}
function addMin(zm, d) { const t = (zm + d) % 1440; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); }

// ---------- Detail
function rangeBar(m) {
  const r = m.r52; if (!r || r.hi == null || r.lo == null || r.hi === r.lo) return '';
  const pos = Math.max(0, Math.min(100, (m.p - r.lo) / (r.hi - r.lo) * 100));
  return `<div class="r52"><div class="r52-bar"><i style="left:${pos.toFixed(1)}%"></i></div>
    <div class="r52-l"><span>Tief ${fmtP(r.lo)}<small class="up">${fmtPct(r.dLo, 1)}</small></span><span>Hoch ${fmtP(r.hi)}<small class="down">${fmtPct(r.dHi, 1)}</small></span></div></div>`;
}
function trendBox(m, span) {
  const t = m.trend;
  if (!t) return '';
  const cls = t.label === 'Aufwärts' ? 'up' : t.label === 'Abwärts' ? 'down' : 'flat';
  const line = (d, n) => d == null ? '' : `<li><span>${n}-Tage-Schnitt</span><b class="${dir(d)}">${d >= 0 ? 'darüber' : 'darunter'} ${fmtPct(d, 1)}</b></li>`;
  const expl = t.label === 'Aufwärts' ? 'Kurs über dem 50-Tage-Schnitt und dieser über dem 200-Tage-Schnitt: ein intakter Aufwärtstrend.'
    : t.label === 'Abwärts' ? 'Kurs unter dem 50-Tage-Schnitt und dieser unter dem 200-Tage-Schnitt: ein Abwärtstrend.'
      : 'Die Durchschnitte zeigen in verschiedene Richtungen: kein klarer Trend.';
  return `<div class="box${span ? ' span2' : ''}"><h3>Trend</h3><div class="trendh"><span class="pill ${cls === 'up' ? 'buy' : cls === 'down' ? 'sell' : 'hold'}">${esc(t.label)}</span></div>
    <ul class="kvl">${line(t.d50, 50)}${line(t.d200, 200)}</ul><p>${expl}</p>
    <h3>52 Wochen</h3>${rangeBar(m)}</div>`;
}
function volBox(m) {
  const v = m.vol;
  if (m.kind === 'vix') {
    const mood = vixMood(m.p);
    return `<div class="box"><h3>Angstbarometer</h3><div class="big ${mood.c}">${fmtP(m.p)} <small>${mood.t}</small></div>
      <p>Der VIX hat kein Handelsvolumen. Er misst, wie stark Optionshändler den S&amp;P 500 in den nächsten 30 Tagen schwanken sehen. Steigt er schnell, sichern sich die Grossen gegen Verluste ab.</p>
      <div class="vixscale"><span class="up">unter 15 ruhig</span><span>15–20 normal</span><span class="warn">20–30 nervös</span><span class="down">über 30 Angst</span></div></div>`;
  }
  if (!v) return `<div class="box"><h3>Volumen</h3><p>Für diesen Markt liefert Yahoo gerade kein Volumen.</p></div>`;
  const r = ratioOf(v);
  const srcNote = v.proxy ? `<span class="src">Volumen über ETF ${esc(v.src)}${v.usHours ? ' (an der US-Börse gehandelt)' : ''}</span>` : '';
  const day = isoDay(v.day);
  let lead;
  if (v.partial) {
    lead = `Bis jetzt ${fmtVol(v.today, v.unit)} gehandelt, das sind ${fmtX(v.ratio)} eines normalen ganzen Tages.`;
    if (v.pace != null) lead += ` Nach ${v.done} % der üblichen Tagesmenge hochgerechnet: <b>${fmtX(v.pace)}</b> des Durchschnitts.`;
  } else lead = `Am ${fmtDL.format(day)} wurden ${fmtVol(v.today, v.unit)} gehandelt: <b>${fmtX(v.ratio)}</b> des Durchschnitts der 20 Tage davor (${fmtVol(v.avg20, v.unit)}).`;
  const mood = r == null ? '' : r >= 1.5 ? 'Deutlich mehr Betrieb als sonst: oft wegen Nachrichten, Zahlen oder einem Verfallstag.' : r >= 1.15 ? 'Etwas mehr Betrieb als üblich.' : r <= 0.7 ? 'Ruhiger Handel, viele warten ab (oder es ist ein Feiertag in der Nähe).' : 'Ein ganz normaler Umsatz.';
  const witch = v.witch && m.cls !== 'crypto' ? `<p>Am letzten Hexensabbat (${fmtDM.format(isoDay(v.witch.d))}) lag das Volumen bei <b>${fmtX(v.witch.x)}</b> der 20 Tage davor.</p>` : '';
  return `<div class="box vbox"><h3>Volumen</h3>
    <div class="big ${r >= 1.15 ? 'hot' : r <= 0.8 ? 'cold' : ''}">${fmtX(r)} <small>Ø${v.partial ? (v.pace != null ? ' (hochgerechnet)' : ' (bis jetzt)') : ''}</small></div>
    <p>${lead} ${mood}</p>${srcNote}
    <h3>Letzte 12 Wochen</h3><div class="svgslot" data-svg="week"></div>
    <p class="mini">Summe je Woche. Die laufende Woche ist hell und noch nicht fertig.</p>
    ${v.wd ? `<h3>Nach Wochentag</h3>${wdBars(v.wd, m.cls === 'crypto')}<p class="mini">Ø-Volumen je Wochentag im letzten Jahr, 1.0x = durchschnittlicher Tag.</p>` : ''}
    ${witch}${v.stale ? '<p class="mini">Ältere Werte, Yahoo hat gerade nichts geliefert.</p>' : ''}</div>`;
}
function profBox(m) {
  const p = m.profil;
  if (!p || !p.slots) {
    if (m.kind === 'vix') return '';
    return `<div class="box wide"><h3>Wann wird am meisten gehandelt?</h3><p>Für diesen Markt gibt es noch kein Profil nach Uhrzeit.</p></div>`;
  }
  const st = status(m);
  const crypto = m.cls === 'crypto';
  const top = p.slots.reduce((a, s) => s.s > a.s ? s : a, p.slots[0]);
  const low = p.slots.reduce((a, s) => s.s < a.s ? s : a, p.slots[0]);
  const txt = crypto
    ? `Bitcoin wird rund um die Uhr gehandelt. Am meisten läuft zwischen ${top.z} und ${addMin(top.zm, 30)} Uhr (${num(top.s, 1)} % des Tages), am wenigsten um ${low.z} Uhr. Der Handel folgt den Bürozeiten in Europa und den USA.`
    : `Die erste halbe Stunde bringt <b>${num(p.first, 1)} %</b> des Tagesvolumens, die letzte <b>${num(p.last, 1)} %</b>. Wäre der Handel gleichmässig verteilt, wären es je ${num(p.even, 1)} % (gestrichelte Linie). Am ruhigsten ist es um ${low.z} Uhr.`;
  return `<div class="box wide pbox"><div class="pb-head"><h3>Wann wird am meisten gehandelt?</h3>
      <span class="chip ${st.cls}">${esc(st.txt)}</span><span class="note">${esc(st.sub)}</span></div>
    <div class="pb-meta"><span>${m.h24 ? 'Handel: <b>rund um die Uhr</b>' : `Handelszeit: <b>${esc(hoursTxt(m))}</b> Schweizer Zeit`}</span><span>Jetzt: <b>${fmtHM.format(new Date())}</b></span></div>
    <div class="svgslot" data-svg="prof"></div>
    <div class="lgd-row"><span><i class="lg edge"></i>${crypto ? 'stärkste halbe Stunde' : 'Eröffnung und Schluss'}</span><span><i class="lg"></i>übrige halbe Stunden</span><span><i class="lg nowl"></i>jetzt</span></div>
    <p>${txt}</p>
    <p class="mini">Ø-Anteil am Tagesvolumen je halbe Stunde, ${p.days} Handelstage (${fmtDM.format(isoDay(p.from))}–${fmtDM.format(isoDay(p.to))}), Quelle ${p.proxy ? 'ETF ' : ''}${esc(p.src)}.${p.cov && p.cov > 0.5 && p.cov < 0.97 ? ` Etwa ${Math.round((1 - p.cov) * 100)} % des Tagesvolumens fehlen in diesen Balken: meist Schlussauktion und Blockhandel, die Yahoo separat meldet.` : ''}</p></div>`;
}
function bigBox(m) {
  if (m.kind === 'vix') return '';
  const p = m.profil || {};
  const crypto = m.cls === 'crypto';
  const ev = !crypto && p.first != null
    ? `<div class="evid"><div><b>${num(p.first, 1)} %</b><span>in den ersten 30 Min.</span></div><div><b>${num(p.last, 1)} %</b><span>in den letzten 30 Min.</span></div><div><b>${num(p.even, 1)} %</b><span>bei gleichmässigem Handel</span></div></div>` : '';
  const items = crypto ? [
    ['Rund um die Uhr', 'Bitcoin kennt keine Eröffnung und keinen Schluss. Grosse Käufer wie ETF-Anbieter (BlackRock, Fidelity) kaufen meist zu US-Bürozeiten, wenn Geld in ihre Bitcoin-ETFs fliesst.'],
    ['Ausserbörslich (OTC)', 'Grosse Pakete laufen oft über OTC-Händler statt über die Börse, damit der Kurs nicht springt.'],
  ] : [
    ['Eröffnung', 'Zur Eröffnung verarbeiten Banken und Fonds die Nachrichten der Nacht. Viele Aufträge treffen gleichzeitig ein.'],
    ['Schlussauktion', 'Der wichtigste Moment für die Grossen: Indexfonds, Pensionskassen und ETF-Anbieter bewerten zum Schlusskurs und handeln deshalb bevorzugt in der Schlussauktion. In den USA geht inzwischen rund ein Zehntel des Tagesvolumens allein in diese Auktion.'],
    ['VWAP-Algorithmen', 'Wer Millionen kaufen will, zerteilt den Auftrag in tausende kleine Stücke und verteilt sie im Takt des üblichen Volumens über den Tag. So verrät er sich nicht und drückt den Kurs nicht hoch.'],
    ['Dark Pools und Blockhandel', 'Ein grosser Teil der Pakete wird ausserhalb der Börse gehandelt, in den USA rund die Hälfte des Aktienvolumens. Wer genau kauft, sieht man erst Wochen später in den Pflichtmeldungen.'],
  ];
  return `<div class="box wide bbox"><h3>Wer handelt wann gross?</h3>${ev}
    <ul class="blist">${items.map(([t, x]) => `<li><b>${t}</b><span>${x}</span></li>`).join('')}</ul>
    <p><a class="lnk2" href="copytrading.html">Was die Grossen halten (JPMorgan, Goldman Sachs &amp; Co.) →</a></p></div>`;
}
function breadthBox(m) {
  const b = m.breadth;
  if (!b || b.n < 3) return '';
  const share = b.up / b.n * 100;
  const best = (b.best || []).filter(x => x.c > 0), worst = (b.worst || []).filter(x => x.c < 0);
  const li = x => `<li><span>${esc(x.name)}</span><b class="${dir(x.c)}">${fmtPct(x.c, 1)}</b></li>`;
  return `<div class="box"><h3>Deine Watchlist heute</h3>
    <div class="big">${b.up} <small>von ${b.n} ${BREADTH_NAME[m.breadthKey] || 'Titeln'} im Plus</small></div>
    <div class="brd"><i class="u" style="width:${share.toFixed(0)}%"></i><i class="d" style="width:${(b.down / b.n * 100).toFixed(0)}%"></i></div>
    ${best.length ? `<h3>Am besten</h3><ul class="tl3">${best.map(li).join('')}</ul>` : ''}
    ${worst.length ? `<h3>Am schwächsten</h3><ul class="tl3">${worst.map(li).join('')}</ul>` : ''}</div>`;
}
const BKEY = { spx: 'us', ndx: 'us', dji: 'us', rut: 'us', smi: 'ch', n225: 'T', hsi: 'HK', sse: 'CN', kospi: 'KS', twii: 'TW', nifty: 'NS', btc: 'crypto' };

function renderDetail() {
  const el = document.getElementById('det');
  const m = byId(state.sel) || markets()[0];
  if (!m) { el.innerHTML = ''; return; }
  m.breadthKey = BKEY[m.id];
  const st = status(m);
  const kp = PERF.map(([k, n]) => {
    const v = (m.perf || {})[k];
    return `<div class="kpi ${v > 0 ? 'k-buy' : v < 0 ? 'k-sell' : 'k-none'}"><span>${n}</span><b>${fmtPct(v, 1)}</b></div>`;
  }).join('');
  el.innerHTML = `<div class="md-head" style="--b:${colorOf(m)}">
      <div class="md-t"><div class="md-name"><span class="rtag">${esc(m.kind === 'vix' ? 'Volatilität' : m.region)}</span><h2>${esc(m.name)}</h2></div>
        <p class="dsub">${esc(m.info || '')}</p></div>
      <div class="md-p"><div class="dprice-row"><span class="dprice">${fmtP(m.p)}</span><span class="ccy">${esc(m.cur || '')}</span><span class="chg ${dir(m.c)}">${fmtPct(m.c)}</span></div>
        <div class="md-st"><span class="chip ${st.cls}">${esc(st.txt)}</span><span class="note">${esc(st.sub)}${m.h24 ? '' : ' · Handel ' + esc(hoursTxt(m)) + ' Schweizer Zeit'}</span></div></div>
    </div>
    ${m.stale ? '<div class="stale">Yahoo hat diesen Markt gerade nicht geliefert, die Werte sind von der letzten erfolgreichen Abfrage.</div>' : ''}
    <div class="kpis five">${kp}</div>
    <div class="md-grid">
      <div class="chartcard chart wide" id="chart">
        <div class="chart-top"><div class="seg-ctl ranges" role="group" aria-label="Zeitraum">${RANGES.map(r => `<button data-r="${r}" aria-pressed="${r === state.range}">${r}</button>`).join('')}</div><span class="tip"></span></div>
        <svg></svg>
      </div>
      ${volBox(m)}
      ${trendBox(m, !(m.breadth && m.breadth.n >= 3))}
      ${breadthBox(m)}
      ${profBox(m)}
      ${bigBox(m)}
    </div>`;
  drawChart(m);
}
function drawSvgs(m) {
  document.querySelectorAll('#det .svgslot').forEach(el => {
    const W = Math.max(200, el.clientWidth);
    el.innerHTML = el.dataset.svg === 'week' ? weekBars(m.vol || {}, W) : profileSvg(m, W);
  });
}
function drawChart(m) {
  drawSvgs(m);
  const box = document.getElementById('chart'); if (!box) return;
  const it = { cls: m.cls === 'crypto' ? 'crypto' : 'stock', cur: m.cur, daily: m.daily, q: { p: m.p, t: m.t, prev: m.prev, i: m.i } };
  M.chart(box, it, state.range, phone.matches ? 240 : 300);
}

// ---------- Termine
const KIND = { witch: ['Hexensabbat', 'k-witch'], opex: ['Verfall', 'k-opex'], qend: ['Quartal', 'k-q'], mend: ['Monatsende', 'k-m'], '13f': ['13F', 'k-13f'], fed: ['Fed', 'k-fed'] };
function renderTermine() {
  const el = document.getElementById('termine');
  const T = (D && D.termine) || [];
  if (!T.length) { el.innerHTML = ''; return; }
  const today = new Date(M.keyZ(new Date()) + 'T00:00:00Z');
  el.innerHTML = `<div class="tm-head"><h3>Termine der Grossen</h3><span class="note">nächste 3 Monate · an diesen Tagen handeln Fonds und Banken besonders viel</span></div>
    <ul class="tml">${T.map(e => {
      const d = isoDay(e.d); const days = Math.round((d - today) / 86400000);
      const [kn, kc] = KIND[e.k] || ['Termin', ''];
      const when = days === 0 ? 'heute' : days === 1 ? 'morgen' : `in ${days} Tagen`;
      return `<li><div class="tm-d"><b>${fmtDM.format(d)}</b><span>${fmtDL.format(d).split(',')[0]}</span></div>
        <div class="tm-x"><div class="tm-t"><span class="ktag ${kc}">${kn}</span><b>${esc(e.t)}</b><span class="note">${when}</span></div>
        <p>${esc(e.x)}${e.link ? ` <a class="lnk2" href="${esc(e.link)}">Was die Grossen halten →</a>` : ''}</p></div></li>`;
    }).join('')}</ul>`;
}

function renderStamp() {
  if (!D || !D.generated) return;
  const g = new Date(D.generated);
  const mins = Math.round((Date.now() - g) / 60000);
  document.getElementById('stamp').textContent = `Stand ${M.stampOf(g / 1000)}` + (mins > 60 ? ' · Aktualisierung hängt gerade' : ` · vor ${Math.max(0, mins)} Min.`) +
    (D.profilGenerated ? ` · Profil vom ${fmtD.format(new Date(D.profilGenerated))}` : '');
}
function renderAll() { renderStamp(); renderCards(); renderDetail(); renderTermine(); }

document.getElementById('cards').addEventListener('click', e => {
  const b = e.target.closest('.mc'); if (!b) return;
  state.sel = b.dataset.id; save();
  document.querySelectorAll('.mc').forEach(x => x.toggleAttribute('aria-current', x === b));
  if (b.getAttribute('aria-current') === '') b.setAttribute('aria-current', 'true');
  renderDetail();
  const det = document.getElementById('det');
  det.classList.remove('in'); void det.offsetWidth; det.classList.add('in');
  if (phone.matches) det.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
document.getElementById('det').addEventListener('click', e => {
  const b = e.target.closest('.ranges button'); if (!b) return;
  state.range = b.dataset.r; save();
  document.querySelectorAll('.ranges button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  const m = byId(state.sel); if (m) drawChart(m);
});
let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { const m = byId(state.sel); if (m) drawChart(m); }, 150); });

async function load() {
  const d = await M.getJSON('maerkte.json');
  if (d && d.markets) { D = d; if (!byId(state.sel)) state.sel = (markets()[0] || {}).id; renderAll(); }
  else if (!D) document.getElementById('cards').innerHTML = '<div class="empty">Die Marktdaten sind noch nicht da. Sie entstehen beim nächsten automatischen Lauf.</div>';
}
load();
setInterval(load, 5 * 60 * 1000);
setInterval(() => { if (D) { renderStamp(); } }, 60 * 1000);
})();
