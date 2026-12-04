// Portfolio › News › Neukäufe: Titel mit starkem Kaufurteil der Analysten
// und auf Knopfdruck die Prüfung, ob ein Titel zu deinem Portfolio passt oder etwas doppelt (z. B. schon Öl → nicht noch ein Öltitel).
(function () {
'use strict';
const M = window.MB;
const { esc, num, fmtP, spark } = M;
const P = () => window.MBPF;
let fit = false;
try { fit = sessionStorage.getItem('mb-pf-fit') === '1'; } catch (e) { /* egal */ }

// Themen, bei denen ein zweiter Titel oft dasselbe Risiko bringt
const THEMES = [
  ['Öl und Gas', /\boil\b|erdol|erdgas|rohol|\bol\b|petrol|brent|\bwti\b|crude|exploration|refin|pipeline|midstream/],
  ['Gold und Edelmetalle', /gold|silber|silver|platin|edelmetall|precious|mining|bergbau|minen/],
  ['Halbleiter', /semicond|halbleiter|chip/],
  ['Krypto', /krypto|crypto|bitcoin|ether|blockchain/],
  ['Banken', /\bbank|banken|kreditinst/],
  ['Pharma', /pharma|biotech|drug/],
  ['Versicherungen', /versicher|insurance|reinsur/],
  ['Autos', /\bauto|automobil|fahrzeug|vehicle|\bev\b/],
  ['Rüstung', /defen[cs]e|rustung|aerospace|luftfahrt/],
];
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const themeOf = it => { const t = fold([it.sector, it.sub, it.name, it.kat, it.index].filter(Boolean).join(' ')); const m = THEMES.find(([, r]) => r.test(t)); return m ? m[0] : null; };

function strongList(A) {
  const owned = new Set(A.H.map(h => h.key));
  const out = [];
  for (const c of P().candidates(owned)) {
    if (c.cls !== 'stock' || !c.an || !(c.an.n >= 4) || c.an.mean == null) continue;
    const up = P().upside(c);
    const strong = c.an.mean <= 1.8;
    const high = c.an.mean <= 2.2 && up != null && up >= 20;
    if (!strong && !high) continue;
    if (up != null && up < 0) continue;
    const sc = (2.3 - c.an.mean) * 3 + (up != null ? Math.min(up, 60) / 15 : 0) + Math.min(c.an.n, 40) / 40 + (c.trend && c.trend.label === 'Aufwärts' ? 0.4 : c.trend && c.trend.label === 'Abwärts' ? -0.6 : 0);
    out.push({ it: c, up, strong, sc });
  }
  return out.sort((a, b) => b.sc - a.sc).slice(0, 15);
}

// Passt der Titel zu dem, was du schon hast?
function check(x, A) {
  const c = x.it, why = [];
  let s = 0;
  const H = A.H.filter(h => !h.cash && h.it);
  // gleiche Unterbranche
  const sameSub = c.sub && c.sub !== 'Sonstige' ? H.filter(h => h.it.cls === 'stock' && h.it.sub === c.sub) : [];
  if (sameSub.length) { s -= 2; why.push(['dup', `Du hast schon ${names(sameSub)} aus derselben Branche (${c.sub}).`]); }
  // gleiches Thema, auch über Rohstoffe und ETFs (schon Öl → nicht noch ein Öltitel)
  const th = themeOf(c);
  if (th) {
    const same = H.filter(h => !sameSub.includes(h) && themeOf(h.it) === th);
    if (same.length) { s -= 1.6; why.push(['dup', `Thema ${th}: das deckst du schon mit ${names(same)} ab.`]); }
  }
  // Korrelation mit bestehenden Positionen
  let best = null;
  for (const h of H) { if (h.it.cls !== 'stock') continue; const r = P().rho(h.rid, c.id, h.it, c); if (r != null && (!best || r > best.r)) best = { r, h }; }
  if (best && best.r >= 0.7 && !sameSub.includes(best.h)) { s -= 1.2; why.push(['dup', `Bewegt sich fast wie ${P().label(best.h.it)} (Korrelation ${num(best.r, 2)}).`]); }
  else if (best && best.r < 0.3) { s += 0.6; why.push(['ok', `Bewegt sich anders als deine Titel (höchste Korrelation ${num(best.r, 2)}).`]); }
  // steckt schon in deinen ETFs
  const ex = window.MBPX && window.MBPX.exposure ? window.MBPX.exposure(A, c) : null;
  if (ex && ex.w >= 0.01) { s -= ex.w >= 0.03 ? 1.2 : 0.6; why.push(['dup', `Steckt schon mit ${P().pct0(ex.w, 1)} deines Portfolios in ${ex.via.join(', ')}.`]); }
  else if (ex && ex.w > 0) why.push(['info', `Kleiner Anteil schon in ${ex.via.join(', ')} (${P().pct0(ex.w, 2)}).`]);
  // Branche und Region
  const secW = Object.fromEntries(A.sec.map(z => [z.k, z.w]));
  const regW = Object.fromEntries(A.reg.map(z => [z.k, z.w]));
  const sw = secW[c.sector] || 0;
  if (sw >= 0.3) { s -= 1; why.push(['dup', `Verstärkt deinen Schwerpunkt ${c.sector} (schon ${P().pct0(sw, 0)}).`]); }
  else if (!sw && c.sector) { s += 1; why.push(['ok', `${c.sector} fehlt dir bisher: bringt eine neue Branche.`]); }
  const reg = P().regionOf(c), rw = regW[reg] || 0;
  if (rw < 0.1 && !['Andere'].includes(reg)) { s += 0.5; why.push(['ok', `Mehr ${reg} (bisher ${P().pct0(rw, 0)}).`]); }
  // Wirkung auf die Schwankung mit 5 % Anteil
  const v0 = A.vol, sdc = P().sdOf(c.id, c, false), cov = P().covWith(A.H, c.id, c, sdc), a = 0.05;
  const v1 = Math.sqrt(Math.max(0, (1 - a) * (1 - a) * v0 * v0 + 2 * (1 - a) * a * cov + a * a * sdc * sdc));
  if (v1 < v0 - 0.001) { s += 0.5; why.push(['ok', `Mit 5 % Anteil sinkt die Schwankung von ${num(v0 * 100, 1)} % auf ${num(v1 * 100, 1)} %.`]); }
  else if (v1 > v0 + 0.004) { s -= 0.4; why.push(['info', `Mit 5 % Anteil steigt die Schwankung von ${num(v0 * 100, 1)} % auf ${num(v1 * 100, 1)} %.`]); }
  const v = s >= 0.5 ? 'good' : s >= -1 ? 'ok' : 'dup';
  return { v, s, why: why.sort((p, q) => ({ dup: 0, ok: 1, info: 2 })[p[0]] - ({ dup: 0, ok: 1, info: 2 })[q[0]]).slice(0, 4) };
}
function names(L) { const n = L.slice(0, 2).map(h => P().label(h.it)); return n.join(' und ') + (L.length > 2 ? ` (+${L.length - 2})` : ''); }
const VERD = { good: ['Passt gut', 'buy'], ok: ['Passt bedingt', 'hold'], dup: ['Eher doppelt', 'sell'] };

function card(x, A) {
  const it = x.it, an = it.an, f = x.fit;
  const rec = x.strong ? 'Sehr stark kaufen' : 'Kaufen, hohes Kursziel';
  const T = it.trend || {};
  return `<div class="nk${f ? ' f-' + f.v : ''}" style="--b:${P().colorFor(it)}">
    <div class="sg-h">${P().badge(it, 'sm')}<span class="sg-n"><b>${esc(it.name)}</b><small>${esc(P().label(it))} · ${esc(it.sub || it.sector || '')}</small></span>${f ? `<span class="rat ${VERD[f.v][1]} sm">${VERD[f.v][0]}</span>` : `<span class="nk-rec${x.strong ? ' st' : ''}">${P().ico('star')}${rec}</span>`}</div>
    <div class="nk-k">
      <span><small>Analysten</small><b>${num(an.mean, 1)}</b><small>${an.n} Urteile · 1 = kaufen</small></span>
      <span><small>Kursziel</small><b class="${x.up != null ? 'up' : ''}">${x.up != null ? P().sPct(x.up, 0) : '–'}</b><small>${an.tMean ? fmtP(an.tMean, it) + ' ' + esc(P().normCur(P().curOf(it)).cur) : ''}</small></span>
      <span><small>Trend</small><b>${esc(T.label || '–')}</b><small>${it.q && it.q.c != null ? M.fmtPct(it.q.c) + ' heute' : ''}</small></span>
      ${spark(it.q && it.q.spark, it.q && it.q.prev, 64, 26)}
    </div>
    ${f ? `<ul class="nk-why">${f.why.map(([k, t]) => `<li class="${k}"><i aria-hidden="true">${k === 'dup' ? '!' : k === 'ok' ? '✓' : 'i'}</i><span>${esc(t)}</span></li>`).join('')}</ul>` : ''}
    <div class="sg-f"><span></span><span class="sg-b"><a class="pbtn sm ghost" href="kurse.html#${encodeURIComponent(it.id)}">Ansehen</a><button class="pbtn sm" type="button" data-prefill="${esc(it.id)}">Hinzufügen</button></span></div>
  </div>`;
}

function html(A) {
  if (!A) return '';
  let L = strongList(A);
  if (!L.length) return '<div class="pcard"><div class="pc-h"><h2>Neukäufe</h2></div><p class="note">Gerade keine Titel mit starkem Kaufurteil der Analysten, die du noch nicht hast. Die Analystendaten kommen mit dem nächsten Datenlauf.</p></div>';
  let sum = '';
  if (fit) {
    for (const x of L) x.fit = check(x, A);
    L = L.slice().sort((a, b) => ({ good: 0, ok: 1, dup: 2 })[a.fit.v] - ({ good: 0, ok: 1, dup: 2 })[b.fit.v] || b.fit.s - a.fit.s);
    const n = k => L.filter(x => x.fit.v === k).length;
    sum = `<div class="nk-sum"><span class="tc buy"><b>${n('good')}</b>passen gut</span><span class="tc hold"><b>${n('ok')}</b>passen bedingt</span><span class="tc sell"><b>${n('dup')}</b>eher doppelt</span></div>`;
  } else for (const x of L) x.fit = null;
  return `<div class="pcard nk-head">
      <div class="pc-h"><h2>${P().ico('star')}Neukäufe</h2><span class="note">${L.length} Titel, die du noch nicht hast</span></div>
      <p class="note">Aktien, bei denen die Analysten im Schnitt zu «stark kaufen» raten (1.8 oder besser auf der Skala 1 bis 5) oder zu «kaufen» mit mindestens 20 % Kursziel-Luft. Quelle: Yahoo Finance.</p>
      <button type="button" class="pbtn ${fit ? '' : 'primary'} nk-fit" data-fit aria-pressed="${fit}">${P().ico(fit ? 'check' : 'copy')}${fit ? 'Prüfung ausblenden' : 'Passt das zu meinem Portfolio?'}</button>
      ${fit ? '<p class="note">Geprüft wird: gleiche Branche oder gleiches Thema (zum Beispiel schon Öl im Depot), Gleichlauf mit deinen Titeln, Anteil in deinen ETFs, Schwerpunkt-Branchen, Regionen und die Wirkung auf die Schwankung.</p>' : ''}
      ${sum}
    </div>
    <div class="nks">${L.map(x => card(x, A)).join('')}</div>
    <p class="note pad">Analystenurteile sind Meinungen und liegen oft daneben. Rein rechnerische Auswahl, keine Anlageberatung.</p>`;
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-fit]'); if (!b) return;
  fit = !fit;
  try { sessionStorage.setItem('mb-pf-fit', fit ? '1' : '0'); } catch (x) { /* egal */ }
  P().render();
});

window.MBPN = { html, check, strongList };
})();
