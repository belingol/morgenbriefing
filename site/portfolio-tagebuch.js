// Portfolio: Anlage-Tagebuch. Reiter «Tagebuch» in der Positionsansicht, Kaufgrund neben der Empfehlung,
// Karte «Prüfen» in der Übersicht und Markierung in der Positionsliste. Speicher: tagebuch.js (window.MBTB).
(function () {
'use strict';
const M = window.MB, P = window.MBPF, T = window.MBTB;
if (!M || !P || !T) return;
const { esc, fmtP } = M;
const body = document.getElementById('detBody');
const PRESETS = [[1, '1 Monat'], [3, '3 Monate'], [6, '6 Monate'], [12, '1 Jahr']];
const DRAFT = {};   // angefangene Eingaben pro Position, überleben das automatische Neuzeichnen
let editKey = null; // Position, deren Eintrag gerade bearbeitet wird

const fmtD = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return `${d}.${m}.${String(y).slice(2)}`; };
const when = d => d < -1 ? `seit ${-d} Tagen fällig` : d === -1 ? 'seit gestern fällig' : d === 0 ? 'heute fällig' : d === 1 ? 'morgen' : `in ${d} Tagen`;
const dueTxt = iso => { const d = T.daysUntil(iso); return d < 45 && d > 1 ? `in ${d} Tagen (${fmtD(iso)})` : d <= 1 ? `${when(d)} (${fmtD(iso)})` : `am ${fmtD(iso)}`; };
const ratName = a => P.ACT[a] ? P.ACT[a][0] : '';
const curTxt = it => P.normCur(P.curOf(it)).cur;
const nl = s => esc(s).replace(/\n/g, '<br>');

// ---------- Eingabe (neu oder bearbeiten)
function formHtml(h, e) {
  const d = DRAFT[h.key] || {};
  const g = d.grund != null ? d.grund : e ? e.grund : '';
  const r = d.regel != null ? d.regel : e ? e.regel : '';
  const pr = d.pruef != null ? d.pruef : e && e.pruef ? e.pruef : T.addMonths(T.today(), 3);
  return `<div class="tb-form" data-tbkey="${esc(h.key)}">
    <label class="tb-f"><span>Warum hast du ${esc(h.name)} gekauft?</span>
      <textarea name="grund" rows="4" maxlength="2000" placeholder="Zum Beispiel: KI-Nachfrage nach Rechenzentren wächst, Marge über 50 %, Kursrücksetzer nach den Zahlen als Einstieg genutzt.">${esc(g)}</textarea></label>
    <label class="tb-f"><span>Wann würdest du verkaufen? <small>freiwillig</small></span>
      <textarea name="regel" rows="2" maxlength="1000" placeholder="Zum Beispiel: wenn das Umsatzwachstum unter 20 % fällt oder der Kurs 25 % unter meinen Einstieg sinkt.">${esc(r)}</textarea></label>
    <div class="tb-f"><span>Wann willst du den Kaufgrund wieder prüfen?</span>
      <div class="tb-pre">${PRESETS.map(([n, l]) => { const v = T.addMonths(T.today(), n); return `<button type="button" class="tb-chip" data-tbpre="${v}" aria-pressed="${v === pr}">${l}</button>`; }).join('')}
        <input type="date" name="pruef" value="${esc(pr)}" min="${T.today()}" aria-label="Prüfdatum"></div></div>
    <div class="tb-act"><button type="button" class="pbtn primary" data-tbsave>Speichern</button>${e ? '<button type="button" class="pbtn ghost" data-tbcancel>Abbrechen</button>' : ''}</div>
  </div>`;
}

// ---------- Reiter «Tagebuch»
function tabHtml(h) {
  const e = T.get(h.key);
  if (!e || editKey === h.key) {
    return `${e ? '' : `<div class="tb-intro"><b>Notier dir, warum du ${esc(h.name)} hältst.</b><p>In ein paar Monaten erinnert dich die Seite und das Briefing daran, den Grund zu prüfen. So siehst du, ob die Geschichte noch stimmt, und nicht nur, ob der Kurs gestiegen ist.</p></div>`}${formHtml(h, e)}
      <p class="note disc">Das Tagebuch bleibt nur auf diesem Gerät. «Daten › Sichern» nimmt es mit.</p>`;
  }
  const it = h.it, days = e.pruef ? T.daysUntil(e.pruef) : null;
  const since = e.px && h.price ? (h.price / e.px - 1) * 100 : null;
  let out = `<div class="tb-card">
    <div class="tb-ch"><h3>Dein Kaufgrund</h3><button type="button" class="pbtn sm ghost" data-tbedit>Bearbeiten</button></div>
    ${e.grund ? `<p class="tb-g">${nl(e.grund)}</p>` : '<p class="note">Noch kein Kaufgrund notiert.</p>'}
    ${e.regel ? `<div class="tb-rg"><span>Verkaufen, wenn</span><p>${nl(e.regel)}</p></div>` : ''}
    <div class="tb-meta">${e.at ? `<span>Notiert am <b>${fmtD(e.at)}</b>${e.px ? ` bei ${fmtP(e.px, it)} ${esc(e.cur || curTxt(it))}` : ''}</span>` : ''}
      ${since != null ? `<span>Seither <b class="${M.dir(since)}">${P.sPct(since, 1)}</b></span>` : ''}
      ${e.rat0 ? `<span>Empfehlung damals <b>${esc(ratName(e.rat0))}</b>${h.rat ? `, heute <b>${esc(ratName(h.rat.act))}</b>` : ''}</span>` : ''}</div>
  </div>`;
  // Prüfen
  const isDue = days != null && days <= 0;
  out += `<div class="tb-chk${isDue ? ' due' : ''}">
    <div class="tb-ch"><h3>${isDue ? 'Jetzt prüfen' : 'Prüfen'}</h3>${e.pruef ? `<span class="tb-when${isDue ? ' due' : ''}">Prüfdatum ${esc(dueTxt(e.pruef))}</span>` : '<span class="tb-when">kein Prüfdatum</span>'}</div>
    ${h.rat ? `<p class="note">Die Rechnung sagt heute <span class="rat sm ${P.ACT[h.rat.act][1]}">${esc(ratName(h.rat.act))}</span>. Gilt dein Kaufgrund noch?</p>` : '<p class="note">Gilt dein Kaufgrund noch?</p>'}
    <div class="tb-v" role="group" aria-label="Gilt der Kaufgrund noch?">${Object.entries(T.VERDICT).map(([k, l]) => `<button type="button" class="tb-vb v-${k}" data-tbv="${k}" aria-pressed="${(DRAFT[h.key] || {}).v === k}">${l}</button>`).join('')}</div>
    <label class="tb-f"><span>Notiz zur Prüfung <small>freiwillig</small></span><textarea name="note" rows="2" maxlength="600" placeholder="Was hat sich geändert?">${esc((DRAFT[h.key] || {}).note || '')}</textarea></label>
    <div class="tb-f"><span>Nächste Prüfung</span><div class="tb-pre">${PRESETS.map(([n, l]) => { const v = T.addMonths(T.today(), n); const sel = ((DRAFT[h.key] || {}).next || T.addMonths(T.today(), 3)) === v; return `<button type="button" class="tb-chip" data-tbnext="${v}" aria-pressed="${sel}">${l}</button>`; }).join('')}</div></div>
    <div class="tb-act"><button type="button" class="pbtn primary" data-tbcheck>Prüfung speichern</button></div>
  </div>`;
  if (e.log.length) {
    out += `<h3>Verlauf</h3><ol class="tb-log">${e.log.slice().reverse().map(l => `<li class="v-${l.v}"><span class="tb-ld">${fmtD(l.d)}</span><span class="tb-lv">${esc(T.VERDICT[l.v])}${l.rat ? ` · Rechnung: ${esc(ratName(l.rat))}` : ''}${l.px ? ` · Kurs ${fmtP(l.px, it)}` : ''}</span>${l.t ? `<p>${nl(l.t)}</p>` : ''}</li>`).join('')}</ol>`;
  }
  out += `<div class="tb-act end"><button type="button" class="pbtn sm danger" data-tbdel>Eintrag löschen</button></div>`;
  return out;
}

// ---------- Kaufgrund neben der Empfehlung (Reiter «Empfehlung»)
function ratBox(h) {
  const e = T.get(h.key), r = h.rat;
  if (!e || !e.grund) return `<div class="tb-side empty"><div><b>Dein Kaufgrund fehlt</b><p>Notier, warum du ${esc(h.name)} hältst. Dann steht er hier neben der Empfehlung, und du wirst ans Prüfen erinnert.</p></div><button type="button" class="pbtn sm" data-dt="tb">Kaufgrund notieren</button></div>`;
  const last = e.log.length ? e.log[e.log.length - 1] : null;
  let hint = '';
  if (r) {
    if ((r.act === 'sell' || r.act === 'trim') && (!last || last.v === 'ja')) hint = `Die Rechnung rät zu «${ratName(r.act)}». Prüf, ob dein Grund trotzdem noch trägt.`;
    else if (r.act === 'buy' && last && last.v === 'nein') hint = 'Die Rechnung sagt «Nachkaufen», aber du hast notiert, dass dein Grund nicht mehr gilt. Dein Urteil zählt mehr als die Rechnung.';
    else if ((r.act === 'sell' || r.act === 'trim') && last && last.v !== 'ja') hint = 'Rechnung und deine letzte Prüfung zeigen beide nach unten.';
    else if ((r.act === 'buy' || r.act === 'hold') && last && last.v === 'ja') hint = 'Rechnung und deine letzte Prüfung passen zusammen.';
  }
  const days = e.pruef ? T.daysUntil(e.pruef) : null;
  return `<div class="tb-side${days != null && days <= 0 ? ' due' : ''}">
    <div class="tb-ch"><h3>Dein Kaufgrund${e.at ? ` <small>vom ${fmtD(e.at)}</small>` : ''}</h3><button type="button" class="lnk" data-dt="tb">Tagebuch</button></div>
    <p class="tb-g">${nl(e.grund.length > 400 ? e.grund.slice(0, 398) + ' …' : e.grund)}</p>
    ${e.regel ? `<div class="tb-rg"><span>Verkaufen, wenn</span><p>${nl(e.regel)}</p></div>` : ''}
    <div class="tb-meta">${last ? `<span>Zuletzt geprüft ${fmtD(last.d)}: <b class="lv v-${last.v}">${esc(T.VERDICT[last.v])}</b></span>` : ''}${e.pruef ? `<span class="tb-when${days <= 0 ? ' due' : ''}">Prüfen ${esc(dueTxt(e.pruef))}</span>` : ''}</div>
    ${hint ? `<p class="tb-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

// ---------- Übersicht: Karte «Anlage-Tagebuch»
function ovHtml(A) {
  if (!A) return '';
  const H = A.H.filter(h => !h.cash && h.it);
  if (!H.length) return '';
  const byKey = {}; for (const h of H) byKey[h.key] = h;
  const due = T.due(14).filter(x => byKey[x.key]);
  const missing = H.filter(h => { const e = T.get(h.key); return !e || !e.grund; });
  if (!due.length && !missing.length) return '';
  const row = (h, sub, cls) => `<li><button type="button" data-tbopen="${esc(h.key)}">${P.badge(h.it, 'xs')}<span class="tl-n"><b>${esc(h.name)}</b><small>${sub}</small></span>${cls || ''}</button></li>`;
  return `<div class="pcard tbo">
    <div class="pc-h"><h2>Anlage-Tagebuch</h2><span class="note">Gilt dein Kaufgrund noch?</span></div>
    ${due.length ? `<ul class="todo-l">${due.slice(0, 6).map(x => {
      const h = byKey[x.key];
      return row(h, `<span class="tb-when${x.days <= 0 ? ' due' : ''}">${esc(dueTxt(x.e.pruef))}</span>${x.e.grund ? ' · ' + esc(x.e.grund.length > 90 ? x.e.grund.slice(0, 88) + ' …' : x.e.grund) : ''}`, h.rat ? P.ratChip(h.rat, true) : '');
    }).join('')}</ul>` : '<p class="note">In den nächsten 14 Tagen ist keine Prüfung fällig.</p>'}
    ${missing.length ? `<div class="tbo-miss"><span>${missing.length === 1 ? '1 Position' : missing.length + ' Positionen'} ohne Kaufgrund:</span>${missing.slice(0, 10).map(h => `<button type="button" class="tb-chip" data-tbopen="${esc(h.key)}">${esc(h.lbl || h.name)}</button>`).join('')}${missing.length > 10 ? `<span class="note">und ${missing.length - 10} weitere</span>` : ''}</div>` : ''}
  </div>`;
}

// ---------- Markierung in der Positionsliste
function rowTag(key) {
  const e = T.get(key);
  if (!e) return '';
  const d = e.pruef ? T.daysUntil(e.pruef) : null;
  if (d != null && d <= 0) return '<span class="tb-tag due" title="Kaufgrund prüfen">prüfen</span>';
  return e.grund ? '<span class="tb-tag" title="Kaufgrund notiert">Tagebuch</span>' : '';
}

// ---------- Aktionen
function holding(key) { const A = P.analysis(); return A ? A.H.find(h => h.key === key) : null; }
const STATE = { key: null };
function redraw() { if (window.MBPD) window.MBPD.refresh(); }
body.addEventListener('input', ev => {
  const k = STATE.key; if (!k) return;
  const n = ev.target.name; if (!['grund', 'regel', 'pruef', 'note'].includes(n)) return;
  (DRAFT[k] = DRAFT[k] || {})[n] = ev.target.value;
  if (n === 'pruef') body.querySelectorAll('[data-tbpre]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tbpre === ev.target.value)));
});
body.addEventListener('click', ev => {
  const k = STATE.key; if (!k) return;
  const h = holding(k);
  const t = ev.target.closest('[data-tbpre],[data-tbnext],[data-tbv],[data-tbsave],[data-tbcancel],[data-tbedit],[data-tbcheck],[data-tbdel]');
  if (!t || !h) return;
  const d = DRAFT[k] = DRAFT[k] || {};
  if (t.dataset.tbpre) {
    d.pruef = t.dataset.tbpre;
    const inp = body.querySelector('input[name="pruef"]'); if (inp) inp.value = d.pruef;
    body.querySelectorAll('[data-tbpre]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
  } else if (t.dataset.tbnext) {
    d.next = t.dataset.tbnext;
    body.querySelectorAll('[data-tbnext]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
  } else if (t.dataset.tbv) {
    d.v = t.dataset.tbv;
    body.querySelectorAll('[data-tbv]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
  } else if ('tbedit' in t.dataset) { editKey = k; redraw(); }
  else if ('tbcancel' in t.dataset) { editKey = null; delete DRAFT[k]; redraw(); }
  else if ('tbsave' in t.dataset) {
    const f = body.querySelector('.tb-form'); if (!f) return;
    const grund = f.querySelector('[name="grund"]').value.trim(), regel = f.querySelector('[name="regel"]').value.trim();
    const pruef = f.querySelector('[name="pruef"]').value;
    if (!grund) { P.toast('Schreib kurz auf, warum du die Position hältst.'); f.querySelector('[name="grund"]').focus(); return; }
    const old = T.get(k);
    const e = Object.assign({}, old || { log: [], at: T.today(), px: h.price, cur: curTxt(h.it), rat0: h.rat ? h.rat.act : undefined }, { grund, regel, name: h.name, pruef: T.isoDay(pruef) ? pruef : undefined });
    if (h.rat) e.rat = h.rat.act;
    if (!T.set(k, e)) { P.toast('Speichern ist in diesem Browser gerade nicht möglich (privates Fenster?).'); return; }
    editKey = null; delete DRAFT[k];
    P.toast(e.pruef ? `Gespeichert. Erinnerung am ${fmtD(e.pruef)}.` : 'Gespeichert.');
    P.render();
  } else if ('tbcheck' in t.dataset) {
    if (!d.v) { P.toast('Wähl zuerst, ob dein Kaufgrund noch gilt.'); return; }
    const e = T.get(k); if (!e) return;
    const note = (body.querySelector('.tb-chk [name="note"]') || {}).value || '';
    e.log = e.log.concat([{ d: T.today(), v: d.v, t: note.trim(), px: h.price, rat: h.rat ? h.rat.act : undefined }]);
    e.pruef = d.next || T.addMonths(T.today(), 3);
    if (!T.set(k, e)) { P.toast('Speichern ist in diesem Browser gerade nicht möglich (privates Fenster?).'); return; }
    delete DRAFT[k];
    P.toast(d.v === 'nein' ? `Notiert. Überleg dir, ob du ${h.name} noch halten willst. Nächste Prüfung ${fmtD(e.pruef)}.` : `Prüfung gespeichert. Nächste am ${fmtD(e.pruef)}.`);
    P.render();
  } else if ('tbdel' in t.dataset) {
    if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'Wirklich löschen?'; return; }
    T.remove(k); delete DRAFT[k]; editKey = null; P.toast('Tagebuch-Eintrag gelöscht.'); P.render();
  }
});
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-tbopen]'); if (!b || !window.MBPD) return;
  window.MBPD.open(b.dataset.tbopen, 'tb');
});

// Nach jedem Zeichnen: Namen, Empfehlung und «noch im Portfolio» fürs Briefing merken, Link aus dem Briefing öffnen
let hashDone = false;
document.addEventListener('mbpf:render', () => {
  const R = P.lastRows(), A = P.analysis();
  if (R && R.rows.length && (A || !R.rows.some(r => r.it))) {
    const info = {};
    for (const r of R.rows) if (!r.cash) info[r.key] = { name: r.name };
    if (A) for (const h of A.H) if (info[h.key] && h.rat) info[h.key].rat = h.rat.act;
    T.sync(info);
  }
  if (!hashDone && A && /^#tagebuch=/.test(location.hash)) {
    const k = decodeURIComponent(location.hash.slice(10));
    if (A.H.some(h => h.key === k)) {
      hashDone = true;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* egal */ }
      window.MBPD.open(k, 'tb');
    }
  }
});

window.MBPT = {
  tabHtml(h) { STATE.key = h.key; return tabHtml(h); },
  ratBox(h) { STATE.key = h.key; return ratBox(h); },
  ovHtml, rowTag,
  setKey(k) { STATE.key = k; if (editKey && editKey !== k) editKey = null; },
};
})();
