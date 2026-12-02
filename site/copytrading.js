// Copytrading: 13F-Meldungen grosser Häuser (Daten aus scripts/build_13f.py)
(function () {
'use strict';
const M = window.MB;
const { esc, num } = M;
const wide = window.matchMedia('(min-width: 1000px)');
const ST = { N: 'Neu', A: 'Aufgestockt', R: 'Reduziert', V: 'Verkauft', '=': 'Unverändert' };
const TYPE_CLS = { Bank: 'bank', 'Vermögensverwalter': 'am', Hedgefonds: 'hf', Investor: 'inv' };

let D = null, F = [], byId = {};
const state = { view: 'haeuser', sel: null, type: '', q: '', all: false, wlAll: false };
try {
  const s = JSON.parse(localStorage.getItem('mb-copy') || 'null');
  if (s) Object.assign(state, { view: ['haeuser', 'gemeinsam', 'wer'].includes(s.view) ? s.view : 'haeuser', sel: s.sel || null, type: s.type || '' });
} catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-copy', JSON.stringify({ view: state.view, sel: state.sel, type: state.type })); } catch (e) { /* egal */ } }

// ---------- Formate
function usd(v) {
  if (v == null || !isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e12) return num(v / 1e12, 2) + ' Bio. $';
  if (a >= 1e9) return num(v / 1e9, a >= 1e11 ? 0 : 1) + ' Mrd. $';
  if (a >= 1e6) return num(v / 1e6, a >= 1e8 ? 0 : 1) + ' Mio. $';
  return num(v / 1e3, 0) + ' Tsd. $';
}
const int = v => v == null ? '–' : num(v, 0);
const pct = (v, d = 1) => v == null || !isFinite(v) ? '–' : num(v, d) + ' %';
function dt(iso) { if (!iso) return '–'; const [y, m, d] = iso.split('-'); return `${+d}.${+m}.${y}`; }
function qLabel(iso) { if (!iso) return '–'; const [y, m] = iso.split('-'); return `Q${Math.ceil(+m / 3)} ${y}`; }
const daysAgo = iso => iso ? Math.round((Date.now() - new Date(iso + 'T00:00:00Z')) / 86400000) : null;
function initials(name) { return M.initials(String(name).replace(/\(.*?\)/g, '')); }
const av = (f, cls = '') => `<span class="av ${cls}" style="--b:${f.color}" aria-hidden="true">${esc(initials(f.name))}</span>`;
const stBadge = (s, d) => s && ST[s] ? `<span class="st st-${s === '=' ? 'U' : s}">${ST[s]}${d != null && (s === 'A' || s === 'R') ? ' ' + (d > 0 ? '+' : '−') + num(Math.abs(d), d && Math.abs(d) < 10 ? 1 : 0) + ' %' : ''}</span>` : '';

// Titel: Name aus der Watchlist bevorzugen, sonst der SEC-Name (bei ETF-Trusts mit Klasse)
const FUNDY = /\b(TR|TRUST|FD|FDS|FUND|FUNDS|ETF|INDEX|SER|SERIES|PORTFOLIO|SELECT)\b/i;
function sec(c) { return (D.sec && D.sec[c]) || { n: c }; }
function tname(c) {
  const s = sec(c);
  if (s.w && D.wlNames && D.wlNames[s.w]) return D.wlNames[s.w];
  if (FUNDY.test(s.n || '') && s.k && !/^(COM|CL [A-C])$/i.test(s.k)) return `${s.n} · ${s.k.charAt(0) + s.k.slice(1).toLowerCase()}`;
  return s.n || c;
}
function ttick(c) { const s = sec(c); return s.t || (s.w ? String(s.w).split(/[.]/)[0] : ''); }
function tlink(c, opt) {
  const s = sec(c); const nm = esc(tname(c)); const tk = ttick(c);
  const inner = `${tk ? `<b class="tk">${esc(tk)}</b>` : ''}<span class="tn">${nm}</span>${opt ? `<span class="opt opt-${opt === 'Put' ? 'p' : 'c'}">${opt}</span>` : ''}`;
  return s.w ? `<a class="tt" href="kurse.html#${encodeURIComponent(s.w)}" title="In Kurse öffnen">${inner}</a>` : `<span class="tt">${inner}</span>`;
}

// ---------- Karten
function actBar(cnt) {
  const t = (cnt.N || 0) + (cnt.A || 0) + (cnt.R || 0) + (cnt.V || 0);
  if (!t) return '<span class="act-bar empty"></span>';
  return `<span class="act-bar" aria-hidden="true">${['N', 'A', 'R', 'V'].map(k => cnt[k] ? `<i class="b-${k}" style="flex:${cnt[k]}"></i>` : '').join('')}</span>`;
}
function actText(f) {
  const c = f.cnt || {};
  if (f.qPrev == null) return 'Kein Vorquartal zum Vergleich';
  return `${int(c.N)} neu · ${int(c.A)} aufgestockt · ${int(c.R)} reduziert · ${int(c.V)} verkauft`;
}
function stale(f) { const d = daysAgo(f.q); return d != null && d > 200; }
function cardHtml(f) {
  const top3 = (f.h || []).slice(0, 3);
  return `<button class="fc" data-id="${esc(f.id)}" style="--b:${f.color}"${f.id === state.sel ? ' aria-current="true"' : ''}>
    <span class="fc-top">${av(f)}<span class="fc-n"><b>${esc(f.name)}</b><small>${esc(f.hq || '')}</small></span><span class="tp tp-${TYPE_CLS[f.type] || 'inv'}">${esc(f.type)}</span></span>
    <span class="fc-v"><b>${usd(f.total)}</b><small>${int(f.n)} Positionen · ${qLabel(f.q)}${stale(f) ? ' <em class="old">alt</em>' : ''}</small></span>
    <span class="fc-h">${top3.map(r => `<span><b>${esc(ttick(r.c) || tname(r.c).slice(0, 10))}${r.o ? ' ' + r.o : ''}</b>${pct(r.w)}</span>`).join('')}</span>
    <span class="fc-s">${esc(f.style)}</span>
    <span class="fc-a">${actBar(f.cnt || {})}<small>${esc(actText(f))}</small></span>
  </button>`;
}
function renderCards() {
  const el = document.getElementById('cards');
  const list = F.filter(f => !state.type || f.type === state.type);
  el.innerHTML = list.map(cardHtml).join('') || '<div class="empty">Keine Häuser in dieser Gruppe.</div>';
}

// ---------- Detail
function kpiHtml(f) {
  const dn = f.nPrev != null ? f.n - f.nPrev : null;
  const conc = f.top10 >= 60 ? 'sehr konzentriert' : f.top10 >= 35 ? 'konzentriert' : 'breit gestreut';
  const turn = f.turn == null ? '' : f.turn >= 25 ? 'viel umgeschichtet' : f.turn >= 10 ? 'mittel' : 'wenig umgeschichtet';
  return `<div class="kpis">
    <div class="kpi" style="${M.heat(f.top10, M.HEAT_TOP)}"><span>Konzentration</span><b>${pct(f.top10, 0)}</b><small>Top 10 · ${conc}</small></div>
    <div class="kpi" style="${M.heat(f.turn == null ? null : Math.min(100, f.turn * 2.5), M.HEAT_VOL)}"><span>Umschichtung</span><b>${pct(f.turn, 0)}</b><small>${turn || 'kein Vergleich'}</small></div>
    <div class="kpi k-none cp-k"><span>Positionen</span><b>${int(f.n)}</b><small>${dn == null ? '–' : (dn > 0 ? '+' : dn < 0 ? '−' : '±') + int(Math.abs(dn)) + ' zum Vorquartal'}</small></div>
    <div class="kpi" style="${M.heat(Math.min(100, (f.opt || 0) * 2.5), '47 107 255')}"><span>Optionen</span><b>${pct(f.opt, 0)}</b><small>davon Puts ${pct(f.put, 0)}</small></div>
  </div>`;
}
function holdRows(list, maxW, kind) {
  return list.map((r, i) => {
    const w = kind === 'h' ? r.w : null;
    const barW = kind === 'h' ? (r.w / maxW * 100) : (r.x / maxW * 100);
    const right = kind === 'h' ? `<b class="hw">${pct(r.w, r.w < 10 ? 2 : 1)}</b><span class="hv">${usd(r.v)}</span>` : `<b class="hw">${usd(r.x)}</b><span class="hv">${r.s === 'V' ? 'ganz verkauft' : 'jetzt ' + usd(r.v)}</span>`;
    return `<li class="hr">
      <span class="hn">${kind === 'h' ? `<i class="rk">${i + 1}</i>` : ''}${tlink(r.c, r.o)}</span>
      <span class="hb"><i class="${kind === 'h' ? '' : kind === 'b' ? 'buy' : 'sell'}" style="width:${Math.max(1.5, barW).toFixed(1)}%"></i></span>
      <span class="hx">${right}</span>
      <span class="hs">${stBadge(r.s, r.d)}</span>
    </li>`;
  }).join('');
}
function watchChips(f) {
  const wl = Object.entries(f.wl || {}).sort((a, b) => b[1][0] - a[1][0]);
  if (!wl.length) return '<p>Keine Titel aus deiner Watchlist in dieser Meldung gefunden.</p>';
  return `<div class="wchips">${wl.slice(0, 40).map(([id, [v, w, s]]) => `<a class="wchip" href="kurse.html#${encodeURIComponent(id)}"><b>${esc((D.wlNames || {})[id] || id)}</b><span>${v > 0 ? pct(w, w < 1 ? 2 : 1) : '0 %'}</span>${stBadge(s)}</a>`).join('')}</div>${wl.length > 40 ? `<p class="note">und ${wl.length - 40} weitere</p>` : ''}`;
}
function detailHtml(f, inSheet) {
  const ch = f.totalPrev ? (f.total / f.totalPrev - 1) * 100 : null;
  const h = (f.h || []).slice(0, state.all ? 60 : 25);
  const maxW = Math.max(...(f.h || []).map(r => r.w), 1);
  const bmax = Math.max(...(f.buys || []).map(r => r.x), ...(f.sells || []).map(r => r.x), 1);
  const accUrl = f.acc && f.acc[0] ? `https://www.sec.gov/Archives/edgar/data/${f.cik}/${f.acc[0].replace(/-/g, '')}/` : '';
  const c = f.cnt || {};
  return `
    <div class="dh">${av(f, 'lg')}
      <div class="dh-t"><h2>${esc(f.name)}</h2><div class="dsub"><span class="tp tp-${TYPE_CLS[f.type] || 'inv'}">${esc(f.type)}</span> Sitz ${esc(f.hq || '–')}</div></div>
      ${inSheet ? '<button class="close" data-close aria-label="Schliessen">✕</button>' : ''}
    </div>
    <div class="dprice-row"><span class="dprice">${usd(f.total)}</span>${ch != null ? `<span class="chg ${ch > 0 ? 'up' : ch < 0 ? 'down' : ''}">${M.fmtPct(ch, 1)} zum Vorquartal</span>` : ''}</div>
    <div class="dstamp${stale(f) ? ' old' : ''}">Stand ${qLabel(f.q)} (${dt(f.q)}) · gemeldet am ${dt(f.filed)}${f.form && f.form !== '13F-HR' ? ' als Nachtrag' : ''}${f.qPrev ? ` · verglichen mit ${qLabel(f.qPrev)}` : ''}${stale(f) ? ' · ältere Meldung, kein neueres Quartal vorhanden' : ''}</div>
    <div class="about"><p><b>${esc(f.style)}</b> ${esc(f.about)}</p></div>
    ${kpiHtml(f)}
    <div class="box"><h3>Aktivität im Quartal</h3>
      ${actBar(c)}
      <div class="act-l"><span><i class="b-N"></i>Neu <b>${int(c.N)}</b></span><span><i class="b-A"></i>Aufgestockt <b>${int(c.A)}</b></span><span><i class="b-R"></i>Reduziert <b>${int(c.R)}</b></span><span><i class="b-V"></i>Verkauft <b>${int(c.V)}</b></span></div>
      ${f.qPrev ? `<p>Gekauft für etwa <b class="up">${usd(f.buyV)}</b>, verkauft für etwa <b class="down">${usd(f.sellV)}</b> (geschätzt aus Stückzahlen und Quartalskursen).</p>` : '<p>Kein Vorquartal vorhanden, darum keine Käufe und Verkäufe.</p>'}
    </div>
    <div class="box"><h3>Grösste Positionen</h3>
      <ul class="hl">${holdRows(h, maxW, 'h')}</ul>
      ${(f.h || []).length > 25 ? `<button class="more-btn" data-all>${state.all ? 'Nur die Top 25 zeigen' : `Alle ${(f.h || []).length} grössten zeigen`}</button>` : ''}
      <p class="note">Anteil am gemeldeten 13F-Wert. Put und Call sind Optionen, bewertet zum Wert der Aktien dahinter.</p>
    </div>
    <div class="dgrid">
      <div class="box"><h3>Grösste Käufe</h3>${(f.buys || []).length ? `<ul class="hl mv">${holdRows(f.buys.slice(0, 10), bmax, 'b')}</ul>` : '<p>Keine Käufe gemeldet.</p>'}</div>
      <div class="box"><h3>Grösste Verkäufe</h3>${(f.sells || []).length ? `<ul class="hl mv">${holdRows(f.sells.slice(0, 10), bmax, 's')}</ul>` : '<p>Keine Verkäufe gemeldet.</p>'}</div>
    </div>
    <div class="box"><h3>Deine Watchlist bei ${esc(f.name.replace(/\s*\(.*\)/, ''))}</h3>${watchChips(f)}</div>
    <p class="note">Quelle: ${accUrl ? `<a href="${esc(accUrl)}" target="_blank" rel="noopener noreferrer">13F-Meldung bei der SEC</a>` : 'SEC EDGAR'} von «${esc(f.sec || f.name)}». Keine Anlageberatung.</p>`;
}
const detailEl = document.getElementById('detail');
const sheet = document.getElementById('sheet'), sheetBody = document.getElementById('sheetBody');
function wire(root, f, inSheet) {
  const b = root.querySelector('[data-all]');
  if (b) b.addEventListener('click', () => { state.all = !state.all; const top = (inSheet ? sheetBody : document.scrollingElement).scrollTop; show(f, inSheet); if (inSheet) sheetBody.scrollTop = top; });
  const c = root.querySelector('[data-close]'); if (c) c.addEventListener('click', () => sheet.close());
}
function show(f, inSheet) {
  if (inSheet) {
    sheetBody.innerHTML = detailHtml(f, true); wire(sheetBody, f, true);
    if (!sheet.open) { try { sheet.showModal(); } catch (e) { sheet.setAttribute('open', ''); } sheetBody.scrollTop = 0; }
  } else {
    detailEl.innerHTML = detailHtml(f, false); wire(detailEl, f, false);
    detailEl.classList.remove('in'); void detailEl.offsetWidth; detailEl.classList.add('in');
  }
}
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
function select(id, user) {
  const f = byId[id]; if (!f) return;
  if (state.sel !== id) state.all = false;
  state.sel = id; save();
  for (const b of document.querySelectorAll('.fc')) b.toggleAttribute('aria-current', b.dataset.id === id);
  if (wide.matches) { show(f, false); if (user) detailEl.scrollTop = 0; }
  else if (user) show(f, true);
  try { history.replaceState(null, '', '#' + encodeURIComponent(id)); } catch (e) { /* egal */ }
}

// ---------- Gemeinsam
function facePile(ids, max = 7) {
  const list = ids.map(x => byId[x[0]]).filter(Boolean);
  return `<span class="pile">${list.slice(0, max).map(f => `<span class="av xs" style="--b:${f.color}" title="${esc(f.name)}">${esc(initials(f.name))}</span>`).join('')}${list.length > max ? `<span class="pile-more">+${list.length - max}</span>` : ''}</span>`;
}
function consList(list, side) {
  if (!list || !list.length) return '<p>Noch zu wenig Meldungen für dieses Quartal.</p>';
  const max = Math.max(...list.map(x => x.n));
  return `<ul class="cons">${list.slice(0, 15).map(x => `<li>
      <span class="cn">${tlink(x.c)}</span>
      <span class="cc ${side}"><b>${x.n}</b><small>Häuser</small></span>
      <span class="cbar"><i class="${side}" style="width:${(x.n / max * 100).toFixed(0)}%"></i></span>
      ${facePile(x.f)}
      <span class="cv">${usd(x.x)}</span>
    </li>`).join('')}</ul>`;
}
function renderTogether() {
  const el = document.getElementById('v-gemeinsam');
  const t = D.together || {};
  const nq = F.filter(f => f.q === D.q).length;
  const w = (D.watch || []).filter(x => x.held > 0 || x.V > 0);
  el.innerHTML = `
    <div class="dgrid cons-grid">
      <div class="box"><h3>Was die Grossen gemeinsam kaufen</h3><p>Titel, die im ${qLabel(D.q)} die meisten der ${nq} Häuser neu gekauft oder aufgestockt haben.</p>${consList(t.b, 'buy')}</div>
      <div class="box"><h3>Was die Grossen gemeinsam verkaufen</h3><p>Titel, die die meisten Häuser reduziert oder ganz verkauft haben.</p>${consList(t.s, 'sell')}</div>
    </div>
    <div class="box wtab"><h3>Deine Watchlist bei den Grossen</h3>
      <p>Wie viele der ${F.length} Häuser einen Titel deiner Watchlist halten und was sie im letzten Quartal damit gemacht haben.</p>
      ${w.length ? `<div class="wt-head" aria-hidden="true"><span>Titel</span><span>Gehalten von</span><span title="Aufgestockt oder neu gekauft">Mehr</span><span title="Reduziert oder verkauft">Weniger</span><span>Häuser</span></div>
      <ul class="wt">${w.slice(0, state.wlAll ? w.length : 25).map(x => {
        const more = x.A + x.N, less = x.R + x.V;
        const tilt = more + less ? (more - less) / (more + less) : 0;
        return `<li>
          <a class="wt-n" href="kurse.html#${encodeURIComponent(x.id)}"><b>${esc(x.name)}</b><small>${esc(x.id)}</small></a>
          <span class="wt-h"><span class="cbar"><i style="width:${(x.held / F.length * 100).toFixed(0)}%"></i></span><b>${x.held}</b><small>von ${F.length}</small></span>
          <span class="wt-m up" title="${x.N} neu, ${x.A} aufgestockt">▲ ${more}</span>
          <span class="wt-l down" title="${x.R} reduziert, ${x.V} ganz verkauft">▼ ${less}</span>
          <span class="wt-f">${facePile(x.f.filter(y => y[1] > 0), 6)}<span class="tilt ${tilt > 0.2 ? 'buy' : tilt < -0.2 ? 'sell' : 'hold'}">${tilt > 0.2 ? 'eher gekauft' : tilt < -0.2 ? 'eher verkauft' : 'gemischt'}</span></span>
        </li>`;
      }).join('')}</ul>${w.length > 25 ? `<button class="more-btn" data-wlall>${state.wlAll ? 'Weniger zeigen' : `Alle ${w.length} Titel zeigen`}</button>` : ''}` : '<p>Noch keine Titel deiner Watchlist in den Meldungen gefunden.</p>'}
      <p class="note">Gezählt werden je Haus die bis zu 150 grössten Käufe und Verkäufe (ohne Optionen), nur Häuser mit Meldung für ${qLabel(D.q)}. Keine Anlageberatung.</p>
    </div>`;
}

// ---------- Wer hält …?
let IDX = null;
function buildIndex() {
  const idx = {};
  const add = (key, name, tick, link, f, v, w, s) => {
    const e = idx[key] || (idx[key] = { key, name, tick, link, f: {} });
    const o = e.f[f.id] || (e.f[f.id] = { f, v: 0, w: 0, s });
    o.v += v; o.w += w; if (!o.s) o.s = s;
  };
  for (const f of F) {
    const seen = new Set();
    for (const [id, [v, w, s]] of Object.entries(f.wl || {})) { if (v > 0) { add('w:' + id, (D.wlNames || {})[id] || id, id.split('.')[0], id, f, v, w, s); seen.add('w:' + id); } }
    for (const r of f.h || []) {
      if (r.o) continue;
      const s = sec(r.c); const key = s.w ? 'w:' + s.w : s.t ? 't:' + s.t : 'c:' + r.c;
      if (seen.has(key)) continue;
      add(key, tname(r.c), ttick(r.c), s.w || '', f, r.v, r.w, r.s);
    }
  }
  IDX = Object.values(idx).map(e => Object.assign(e, { list: Object.values(e.f).sort((a, b) => b.v - a.v) }));
}
function whoCard(e) {
  const maxW = Math.max(...e.list.map(x => x.w), 0.01);
  return `<div class="box who">
    <div class="who-h">${e.link ? `<a class="tt" href="kurse.html#${encodeURIComponent(e.link)}">` : '<span class="tt">'}${e.tick ? `<b class="tk">${esc(e.tick)}</b>` : ''}<span class="tn">${esc(e.name)}</span>${e.link ? '</a>' : '</span>'}<span class="who-c"><b>${e.list.length}</b> von ${F.length} Häusern</span></div>
    <ul class="hl">${e.list.map(x => `<li class="hr">
      <span class="hn"><button class="lnk" data-f="${esc(x.f.id)}">${av(x.f, 'xs')}${esc(x.f.name)}</button></span>
      <span class="hb"><i style="width:${Math.max(1.5, x.w / maxW * 100).toFixed(1)}%;background:${x.f.color}"></i></span>
      <span class="hx"><b class="hw">${pct(x.w, x.w < 1 ? 2 : 1)}</b><span class="hv">${usd(x.v)}</span></span>
      <span class="hs">${stBadge(x.s)}</span></li>`).join('')}</ul>
  </div>`;
}
function renderWho() {
  if (!IDX) buildIndex();
  const q = state.q.trim().toLowerCase();
  const el = document.getElementById('who'), note = document.getElementById('whoNote');
  let list;
  if (!q) { list = IDX.slice().sort((a, b) => b.list.length - a.list.length || b.list.reduce((s, x) => s + x.v, 0) - a.list.reduce((s, x) => s + x.v, 0)).slice(0, 8); note.textContent = 'Am häufigsten gehalten. Gesucht wird in den 60 grössten Positionen je Haus und in allen Titeln deiner Watchlist.'; }
  else {
    list = IDX.filter(e => e.name.toLowerCase().includes(q) || (e.tick || '').toLowerCase() === q || (e.tick || '').toLowerCase().startsWith(q) && q.length >= 2)
      .sort((a, b) => ((b.tick || '').toLowerCase() === q) - ((a.tick || '').toLowerCase() === q) || b.list.length - a.list.length).slice(0, 12);
    note.textContent = list.length ? `${list.length} Treffer` : '';
  }
  el.innerHTML = list.length ? `<div class="who-grid">${list.map(whoCard).join('')}</div>` : '<div class="empty">Kein Haus hält diesen Titel unter seinen grössten Positionen.</div>';
}

// ---------- Ansicht
const viewEl = document.getElementById('view');
function setView(v, user) {
  state.view = v; save();
  for (const b of viewEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === v));
  for (const s of document.querySelectorAll('.cp-view')) s.hidden = s.id !== 'v-' + v;
  if (!D || !F.length) return;
  if (v === 'gemeinsam') renderTogether();
  if (v === 'wer') renderWho();
  if (v === 'haeuser' && wide.matches) { const f = byId[state.sel] || F[0]; if (f) select(f.id, false); }
  if (user) { const top = document.querySelector('.cp-bar'); if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start' }); }
}
viewEl.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setView(b.dataset.v, true); });
const typeEl = document.getElementById('type');
function syncType() { for (const b of typeEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.t === state.type)); }
typeEl.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.type = b.dataset.t; save(); syncType(); renderCards(); });
document.getElementById('cards').addEventListener('click', e => { const b = e.target.closest('.fc'); if (b) select(b.dataset.id, true); });
document.getElementById('q').addEventListener('input', e => { state.q = e.target.value; renderWho(); });
document.getElementById('who').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) { setView('haeuser', true); select(b.dataset.f, true); } });
document.getElementById('v-gemeinsam').addEventListener('click', e => { if (e.target.closest('[data-wlall]')) { state.wlAll = !state.wlAll; renderTogether(); return; } const b = e.target.closest('[data-f]'); if (b) { setView('haeuser', true); select(b.dataset.f, true); } });
wide.addEventListener('change', () => {
  if (wide.matches) { if (sheet.open) sheet.close(); const f = byId[state.sel] || F[0]; if (f && state.view === 'haeuser') select(f.id, false); }
  else detailEl.innerHTML = '';
});

function renderStamp() {
  const el = document.getElementById('stamp');
  if (!D || !F.length) { el.textContent = ''; return; }
  const latest = F.map(f => f.filed).filter(Boolean).sort().pop();
  el.textContent = `Neustes Quartal ${qLabel(D.q)} · letzte Meldung ${dt(latest)} · geprüft ${M.stampOf(new Date(D.generated) / 1000)}`;
}

M.getJSON('copytrading.json').then(d => {
  syncType();
  if (!d || !d.filers || !d.filers.length) {
    document.getElementById('cards').innerHTML = '<div class="stale">Die 13F-Daten fehlen noch. Sie werden beim nächsten Update von der SEC geladen, schau später wieder vorbei.</div>';
    document.getElementById('stamp').textContent = '';
    setView(state.view === 'haeuser' ? 'haeuser' : 'haeuser');
    return;
  }
  D = d; F = d.filers; byId = {}; for (const f of F) byId[f.id] = f;
  renderStamp(); renderCards();
  const h = decodeURIComponent(location.hash.slice(1));
  if (h && byId[h]) { state.view = 'haeuser'; state.sel = h; }
  setView(state.view);
  if (state.view === 'haeuser') {
    if (h && byId[h]) select(h, !wide.matches);
    else if (wide.matches) select((byId[state.sel] || F[0]).id, false);
  }
});
})();
