// Leiste oben auf allen Seiten und Unter-Tabs. Die Einträge stehen nur hier in NAV.
// In den Seiten steht nur ein leerer Platzhalter <nav class="appnav" id="appnav">, gleich danach wird diese Datei geladen.
(function () {
'use strict';
// merken, dass die Website in diesem Tab schon offen ist (index.html leitet nur beim ersten Öffnen aufs Portfolio)
try { sessionStorage.setItem('mb-sitzung', '1'); } catch (e) { /* egal */ }

// Farben: violet, blue, teal, amber, pink, green, orange, cyan (Tokens --c-… in style.css)
const NAV = [
  { id: 'portfolio', label: 'Portfolio', href: 'portfolio.html', color: 'violet', icon: 'pie' },
  { id: 'analyse', label: 'Analyse', color: 'blue', icon: 'chart', items: [
    { label: 'Kurse', icon: 'chart', color: 'blue', desc: 'Kurse, Charts und Analysten', sub: [
      { label: 'Aktien', href: 'kurse.html', color: 'blue', icon: 'chart' },
      { label: 'ETFs', href: 'etfs.html', color: 'teal', icon: 'layers' },
      { label: 'Rohstoffe', href: 'rohstoffe.html', color: 'amber', icon: 'drop' }
    ] },
    { label: 'Screener', href: 'screener.html', color: 'pink', icon: 'filter', desc: 'Titel nach Kennzahlen filtern' },
    { label: 'Zusammenhänge', href: 'netz.html', color: 'cyan', icon: 'net', desc: 'Was zusammen steigt und fällt' },
    { label: 'Märkte', href: 'maerkte.html', color: 'green', icon: 'bars', desc: 'Börsen, Volumen und Handelszeiten' }
  ] },
  { id: 'news', label: 'News', color: 'orange', icon: 'paper', items: [
    { label: 'Briefing', href: './', alias: ['index.html'], color: 'orange', icon: 'paper', desc: 'Termine, Earnings und Schlagzeilen' },
    { label: 'Copytrading', href: 'copytrading.html', color: 'pink', icon: 'copy', desc: 'Was grosse Häuser kaufen und verkaufen' }
  ] }
];

const ICON = {
  pie: '<path d="M12 3a9 9 0 1 0 9 9h-9Z"/><path d="M15 3.4A9 9 0 0 1 20.6 9H15Z"/>',
  chart: '<path d="M3 20h18"/><path d="m4 15 5-5 4 4 7-8"/><path d="M15 6h5v5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  drop: '<path d="M12 3c3.5 4.2 6 7.6 6 10.8A6 6 0 0 1 6 13.8C6 10.6 8.5 7.2 12 3Z"/><path d="M9.5 14.5a2.6 2.6 0 0 0 2.5 2.5"/>',
  filter: '<path d="M3 5h18l-7 8.5V19l-4 2v-7.5Z"/>',
  net: '<circle cx="6" cy="7" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.4 7.6 15.6 6.4M7.3 9.2l3.5 6.6M16.8 8.2l-3.6 7.6"/>',
  bars: '<path d="M3 20h18"/><path d="M6 16V11M10 16V6M14 16v-4M18 16V8"/>',
  paper: '<path d="M5 4h11a2 2 0 0 1 2 2v12a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1Z"/><path d="M18 9h2v9a2 2 0 0 1-2 2"/><path d="M8 8h6M8 12h6M8 16h4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
  caret: '<path d="m6 9 6 6 6-6"/>'
};
const svg = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n] || ''}</svg>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Welche Seite ist offen?
const file = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
const fileOf = href => (href === './' ? 'index.html' : href.split('#')[0].toLowerCase());
const hash = decodeURIComponent(location.hash.slice(1));
function isCur(l) {
  if (!l.href) return false;
  const f = fileOf(l.href), h = l.href.includes('#') ? l.href.split('#')[1] : '';
  if (f !== file && !(l.alias || []).includes(file)) return false;
  return h ? h === hash : true;
}
let cur = null, curGroup = null;
function walk(list, group) {
  for (const l of list) {
    if (l.sub) walk(l.sub, group);
    else if (l.items) walk(l.items, l);
    else if (isCur(l)) { if (!cur || (l.href.includes('#') && !cur.href.includes('#'))) { cur = l; curGroup = group || l; } }
  }
}
walk(NAV, null);

const color = c => `var(--c-${c})`;
const aCur = l => (cur === l ? ' aria-current="page"' : '');
function leaf(l, cls) {
  return `<a class="${cls}" href="${esc(l.href)}"${aCur(l)} style="--ic:${color(l.color)}"><span class="nv-ic">${svg(l.icon)}</span>` +
    `<span class="nv-tx"><b>${esc(l.label)}</b>${l.desc ? `<small>${esc(l.desc)}</small>` : ''}</span></a>`;
}
function panel(g) {
  return `<div class="nv-pop" id="nv-${g.id}" role="menu" aria-label="${esc(g.label)}"><div class="nv-pop-in">` + g.items.map(it => {
    if (!it.sub) return leaf(it, 'nv-item');
    const on = it.sub.includes(cur);
    return `<div class="nv-item nv-has-sub${on ? ' on' : ''}" style="--ic:${color(it.color)}"><span class="nv-ic">${svg(it.icon)}</span>` +
      `<span class="nv-tx"><b>${esc(it.label)}</b><small>${esc(it.desc || '')}</small>` +
      `<span class="nv-sub">${it.sub.map(s => `<a href="${esc(s.href)}"${aCur(s)} style="--ic:${color(s.color)}">${svg(s.icon)}${esc(s.label)}</a>`).join('')}</span></span></div>`;
  }).join('') + '</div></div>';
}
function curLabel(g) {
  if (!cur || curGroup !== g) return '';
  const parent = (g.items || []).find(i => i.sub && i.sub.includes(cur));
  return parent ? parent.label + ' · ' + cur.label : cur.label;
}
function build() {
  const nav = document.getElementById('appnav');
  if (!nav) return;
  const sec = (cur && cur.color) || (curGroup && curGroup.color) || 'blue';
  document.documentElement.style.setProperty('--sec', color(sec));
  document.documentElement.dataset.sec = sec;
  if (curGroup) document.documentElement.dataset.group = curGroup.id;
  const brand = document.querySelector('.appbar .brand');
  if (brand) brand.setAttribute('href', 'portfolio.html');
  nav.innerHTML = NAV.map(g => {
    const on = curGroup === g;
    const cl = curLabel(g);
    if (!g.items) {
      return `<a class="nv-top${on ? ' on' : ''}" href="${esc(g.href)}"${aCur(g)} style="--gc:${color(g.color)}">${svg(g.icon, 'nv-gi')}<span class="nv-l">${esc(g.label)}</span></a>`;
    }
    return `<div class="nv-grp${on ? ' on' : ''}" style="--gc:${color(g.color)}">` +
      `<button class="nv-top" type="button" aria-expanded="false" aria-controls="nv-${g.id}" aria-haspopup="true">${svg(g.icon, 'nv-gi')}` +
      `<span class="nv-l">${esc(g.label)}${cl ? `<small class="nv-cur">${esc(cl)}</small>` : ''}</span>${svg('caret', 'nv-caret')}</button>${panel(g)}</div>`;
  }).join('');
  nav.classList.add('nv');

  const groups = [...nav.querySelectorAll('.nv-grp')];
  const hoverable = matchMedia('(hover:hover) and (pointer:fine)');
  let timer = 0;
  function setOpen(grp, open) {
    for (const g of groups) {
      const o = g === grp && open;
      g.classList.toggle('open', o);
      g.querySelector('.nv-top').setAttribute('aria-expanded', String(o));
    }
    document.documentElement.classList.toggle('nv-menu-open', groups.some(g => g.classList.contains('open')));
  }
  for (const g of groups) {
    const btn = g.querySelector('.nv-top');
    btn.addEventListener('click', e => { e.stopPropagation(); setOpen(g, !g.classList.contains('open')); });
    g.addEventListener('mouseenter', () => { if (!hoverable.matches) return; clearTimeout(timer); setOpen(g, true); });
    g.addEventListener('mouseleave', () => { if (!hoverable.matches) return; clearTimeout(timer); timer = setTimeout(() => setOpen(g, false), 220); });
    g.addEventListener('keydown', e => { if (e.key === 'Escape') { setOpen(g, false); btn.focus(); } });
    g.addEventListener('focusout', e => { if (!g.contains(e.relatedTarget)) setTimeout(() => { if (!g.contains(document.activeElement)) setOpen(g, false); }, 0); });
    // Ein Klick auf einen Link derselben Seite (z. B. Aktien ↔ Rohstoffe) schliesst das Menü
    g.addEventListener('click', e => { if (e.target.closest('a')) setOpen(g, false); });
  }
  document.addEventListener('click', e => { if (!nav.contains(e.target)) setOpen(null, false); });
  window.addEventListener('hashchange', () => setOpen(null, false));
}

// ---------- Unter-Tabs: <div class="subtabs" data-subtabs [data-hash]> <button data-tab="x">…</button> </div> und <section data-panel="x">
// Die Panels liegen im selben Elternelement wie die Tab-Leiste oder in dem Element, dessen id in data-for steht.
function subtabs(bar) {
  if (bar.dataset.ready) return;
  bar.dataset.ready = '1';
  bar.setAttribute('role', 'tablist');
  const scope = (bar.dataset.for && document.getElementById(bar.dataset.for)) || bar.parentElement;
  const tabs = [...bar.querySelectorAll('[data-tab]')];
  const panels = () => [...scope.querySelectorAll('[data-panel]')].filter(p => tabs.some(t => t.dataset.tab === p.dataset.panel));
  const key = 'mb-tab-' + file + '-' + (bar.dataset.subtabs || '');
  function show(id, remember) {
    if (!tabs.some(t => t.dataset.tab === id)) id = tabs[0] && tabs[0].dataset.tab;
    for (const t of tabs) { const on = t.dataset.tab === id; t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; }
    for (const p of panels()) { p.hidden = p.dataset.panel !== id; p.setAttribute('role', 'tabpanel'); }
    if (remember) {
      try { localStorage.setItem(key, id); } catch (e) { /* egal */ }
      if (bar.hasAttribute('data-hash')) { try { history.replaceState(null, '', '#' + id); } catch (e) { /* egal */ } }
    }
    bar.dispatchEvent(new CustomEvent('subtab', { bubbles: true, detail: { tab: id } }));
    // Diagramme in vorher versteckten Panels neu messen lassen
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
  bar.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) show(t.dataset.tab, true); });
  bar.addEventListener('keydown', e => {
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null; if (n == null) return;
    const t = tabs[(n + tabs.length) % tabs.length]; t.focus(); show(t.dataset.tab, true); e.preventDefault();
  });
  let start = bar.hasAttribute('data-hash') ? hash : '';
  if (!tabs.some(t => t.dataset.tab === start)) { try { start = localStorage.getItem(key) || ''; } catch (e) { start = ''; } }
  if (!tabs.some(t => t.dataset.tab === start)) { const pre = tabs.find(t => t.getAttribute('aria-selected') === 'true'); start = pre ? pre.dataset.tab : ''; }
  show(start, false);
  bar.mbShow = id => show(id, true);
}
function initSubtabs() { for (const b of document.querySelectorAll('[data-subtabs]')) subtabs(b); }

window.MBNav = { NAV, subtabs, initSubtabs };
build();
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSubtabs); else initSubtabs();
})();
