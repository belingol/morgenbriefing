(function () {
'use strict';
const PALETTE = ['--c0', '--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8', '--c9'];
const SECTOR_ORDER = ['Technologie', 'Gesundheit', 'Finanzen', 'Konsum', 'Kommunikation', 'Industrie', 'Energie & Material', 'Krypto', 'Forex', 'Rohstoffe'];
const PERIOD_TXT = { '1j': '1 Jahr', '3j': '3 Jahre', '10j': '10 Jahre', max: 'alle verfügbaren Jahre' };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 2) => new Intl.NumberFormat('de-CH', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);

let KORR = null, BASIS = null;
const st = { period: 'max', group: 'corr', neg: false, thr: 0.5, cnt: 12, sel: null };
try { const s = JSON.parse(localStorage.getItem('mb-netz') || 'null'); if (s) Object.assign(st, { period: s.period || 'max', group: s.group || 'corr', cnt: s.cnt || 12 }); } catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-netz', JSON.stringify({ period: st.period, group: st.group, cnt: st.cnt })); } catch (e) { /* egal */ } }

const svg = d3.select('#net');
const root = svg.append('g');
const gClusters = root.append('g');
const gArrows = root.append('g');
const gNodes = root.append('g');
const zoom = d3.zoom().scaleExtent([0.4, 5]).on('zoom', e => root.attr('transform', e.transform));
svg.call(zoom).on('dblclick.zoom', null);

let nodes = [], byId = {}, per = null, idx = {}, nodeR = 8;
const cssVar = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#888';

function period() {
  const p = KORR.periods[st.period];
  if (p) return p;
  const k = ['max', '10j', '3j', '1j'].find(x => KORR.periods[x]); st.period = k; return KORR.periods[k];
}
function groupsFor() {
  // liefert für jeden Knoten eine Gruppe {key, label, color}
  if (st.group === 'corr') {
    const names = per.clusterNames || [];
    return per.ids.map((id, i) => {
      const c = per.cluster[i];
      return c >= 0 ? { key: 'c' + c, label: names[c] || 'Gruppe ' + (c + 1), color: PALETTE[c % PALETTE.length] } : { key: 'x', label: 'Einzelgänger', color: '--cx' };
    });
  }
  const secs = [];
  return per.ids.map(id => {
    const b = byId[id] || {}; const s = b.cls === 'stock' ? (b.sector || 'Sonstige') : (b.sector || b.cls);
    if (!secs.includes(s)) secs.push(s);
    const k = SECTOR_ORDER.indexOf(s);
    return { key: 's' + s, label: s, color: PALETTE[(k >= 0 ? k : secs.indexOf(s)) % PALETTE.length] };
  });
}
function size() { const r = svg.node().getBoundingClientRect(); return [Math.max(320, r.width), Math.max(320, r.height)]; }

function layout() {
  per = period();
  idx = {}; per.ids.forEach((id, i) => { idx[id] = i; });
  const groups = groupsFor();
  const [W, H] = size();
  const keys = [];
  groups.forEach(g => { if (!keys.find(k => k.key === g.key)) keys.push(g); });
  // Gruppenzentren auf einer Ellipse, große Gruppen zuerst
  const counts = {}; groups.forEach(g => { counts[g.key] = (counts[g.key] || 0) + 1; });
  keys.sort((a, b) => (a.key === 'x') - (b.key === 'x') || counts[b.key] - counts[a.key]);
  // Kreis-Packung: jede Gruppe ein Kreis, darin die Titel. Breite Bildschirme werden waagrecht gestreckt.
  const hier = d3.hierarchy({ children: keys.map(k => ({ key: k.key, label: k.label, color: k.color, children: per.ids.map((id, i) => ({ id, i })).filter(x => groups[x.i].key === k.key) })) })
    .sum(d => d.children ? 0 : 1);
  d3.pack().size([H, H]).padding(d => d.depth === 0 ? 18 : 2.5)(hier);
  const sx = Math.min(W / H, 1.7) * 0.97;
  const mapX = x => W / 2 + (x - H / 2) * sx;
  const pos = {}; let leafR = 9;
  hier.leaves().forEach(l => { pos[l.data.id] = { x: mapX(l.x), y: l.y }; leafR = l.r; });
  nodes = per.ids.map((id, i) => {
    const b = byId[id] || { name: id };
    return { id, i, name: b.name || id, b, g: groups[i], x: pos[id].x, y: pos[id].y };
  });
  const rNode = Math.max(4, Math.min(10, leafR * 0.82));
  const cl = hier.children.map(c => ({ key: c.data.key, label: c.data.label, color: c.data.color, n: c.value, x: mapX(c.x), y: c.y, rx: c.r * sx, ry: c.r }));
  const gc = gClusters.selectAll('g.cl').data(cl, d => d.key).join(enter => {
    const g = enter.append('g').attr('class', 'cl');
    g.append('ellipse'); g.append('text').attr('class', 'clabel').attr('text-anchor', 'middle');
    return g;
  });
  gc.select('ellipse').attr('cx', d => d.x).attr('cy', d => d.y).attr('rx', d => d.rx).attr('ry', d => d.ry)
    .attr('fill', d => `var(${d.color})`).attr('fill-opacity', 0.07).attr('stroke', d => `var(${d.color})`).attr('stroke-opacity', 0.35);
  gc.select('text').attr('x', d => d.x).attr('y', d => d.y - d.ry - 5).text(d => `${d.label} · ${d.n}`);
  const sel = gNodes.selectAll('g.node').data(nodes, d => d.id).join(enter => {
    const g = enter.append('g').attr('class', 'node').attr('tabindex', 0).attr('role', 'button');
    g.append('circle');
    g.append('text').attr('text-anchor', 'middle');
    return g;
  });
  sel.attr('transform', d => `translate(${d.x},${d.y})`).attr('aria-label', d => d.name)
    .on('click', (e, d) => { e.stopPropagation(); select(d.id); })
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(d.id); } });
  sel.select('circle').attr('r', d => d.b.cls === 'stock' ? rNode : rNode * 1.2).attr('fill', d => `var(${d.g.color})`);
  sel.select('text').attr('dy', -(rNode + 4)).text(d => short(d.name));
  nodeR = rNode;
  svg.call(zoom.transform, d3.zoomIdentity);
  renderLegend(keys, counts);
  draw();
}
function short(n) { return n.length > 14 ? n.slice(0, 13) + '…' : n; }
function renderLegend(keys, counts) {
  document.getElementById('legend').innerHTML = keys.map(k => `<span><i style="background:var(${k.color})"></i>${esc(k.label)} (${counts[k.key]})</span>`).join('');
}

function connections(id) {
  const i = idx[id]; if (i == null) return [];
  const row = per.m[i]; const sdi = per.wsd[i];
  const out = [];
  row.forEach((v, j) => {
    if (j === i || v == null) return;
    const r = v / 100;
    if (st.neg ? r <= -st.thr : r >= st.thr) out.push({ j, id: per.ids[j], r, beta: sdi && per.wsd[j] ? r * per.wsd[j] / sdi : null });
  });
  out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  return out.slice(0, st.cnt);
}
function draw() {
  const conns = st.sel ? connections(st.sel) : [];
  const src = nodes.find(n => n.id === st.sel);
  const hit = new Set(conns.map(c => c.id));
  gNodes.selectAll('g.node').classed('sel', d => d.id === st.sel).classed('hit', d => hit.has(d.id))
    .classed('dim', d => !!st.sel && d.id !== st.sel && !hit.has(d.id));
  const col = st.neg ? 'var(--down)' : 'var(--up)';
  const data = src ? conns.map(c => {
    const t = nodes[c.j]; const dx = t.x - src.x, dy = t.y - src.y; const L = Math.hypot(dx, dy) || 1;
    const ux = dx / L, uy = dy / L; const w = 1 + 8 * Math.pow(Math.abs(c.r), 1.5); const head = 5 + w * 1.4;
    const x1 = src.x + ux * (nodeR + 2), y1 = src.y + uy * (nodeR + 2); const tipx = t.x - ux * (nodeR + 2), tipy = t.y - uy * (nodeR + 2);
    const bx = tipx - ux * head, by = tipy - uy * head; const px = -uy * head * 0.6, py = ux * head * 0.6;
    return Object.assign({}, c, { line: `M${x1},${y1}L${bx},${by}`, tri: `M${tipx},${tipy}L${bx + px},${by + py}L${bx - px},${by - py}Z`, w });
  }) : [];
  const a = gArrows.selectAll('g.arrow').data(data, d => d.id).join(enter => {
    const g = enter.append('g').attr('class', 'arrow');
    g.append('path').attr('class', 'ln').attr('fill', 'none').attr('stroke-linecap', 'round');
    g.append('path').attr('class', 'hd');
    g.append('title');
    return g;
  });
  a.select('.ln').attr('d', d => d.line).attr('stroke', col).attr('stroke-width', d => d.w).attr('stroke-opacity', 0.8);
  a.select('.hd').attr('d', d => d.tri).attr('fill', col).attr('fill-opacity', 0.9);
  a.select('title').text(d => sentence(src, d));
  gArrows.raise(); gNodes.raise();
  renderPanel(src, conns);
}
function effect(src, c) {
  const t = byId[c.id] || { name: c.id };
  if (c.beta == null) return '';
  const b = c.beta;
  return `Steigt ${src.name} in einer Woche um 1 %, bewegt sich ${t.name} im Schnitt um ${b >= 0 ? '+' : '−'}${num(Math.abs(b), 1)} %.`;
}
function sentence(src, c) {
  const t = byId[c.id] || { name: c.id };
  return `${t.name}: Korrelation ${(c.r > 0 ? '+' : '') + num(c.r)}. ${effect(src, c)}`;
}
function renderPanel(src, conns) {
  const el = document.getElementById('panel');
  if (!src) {
    el.innerHTML = '<h2 style="font-size:16px">Kein Titel gewählt</h2><p class="note">Wähle einen Titel im Netz oder oben im Suchfeld. Die Pfeile zeigen dann, welche Titel sich am stärksten mit ihm bewegen. Je dicker der Pfeil, desto enger der Zusammenhang.</p>';
    return;
  }
  const n = per.n ? per.n[idx[src.id]] : null;
  const col = st.neg ? 'var(--down)' : 'var(--up)';
  el.innerHTML = `<h2 style="font-size:17px">${esc(src.name)} <span class="note" style="font-family:var(--f-mono)">${esc(src.id)}</span></h2>
    <p class="note">${esc(src.g.label)} · ${n ? n + ' Wochen Daten' : ''} · <a href="kurse.html#${encodeURIComponent(src.id)}">Kurs ansehen</a></p>
    <h3 class="kind" style="margin-top:8px;color:${col}">${st.neg ? 'Bewegt sich entgegengesetzt' : 'Bewegt sich mit'} (${conns.length})</h3>
    ${conns.length ? `<ul class="evs conn">${conns.map(c => `<li data-id="${esc(c.id)}"><span>${esc((byId[c.id] || {}).name || c.id)}</span><span class="r" style="color:${col}">${c.r > 0 ? '+' : ''}${num(c.r)}</span>
      <span class="rb"><i style="width:${Math.abs(c.r) * 100}%;background:${col}"></i></span><span class="s">${esc(effect(src, c))}</span></li>`).join('')}</ul>`
      : `<p class="note">Kein Titel erreicht die Mindeststärke ${num(st.thr)}. Schieb den Regler nach links.</p>`}`;
}
function select(id) {
  st.sel = id && idx[id] != null ? id : null;
  const n = nodes.find(x => x.id === st.sel);
  document.getElementById('q').value = n ? n.name : '';
  document.getElementById('hint').hidden = !!st.sel;
  try { history.replaceState(null, '', st.sel ? '#' + encodeURIComponent(st.sel) : location.pathname); } catch (e) { /* egal */ }
  draw();
}
svg.on('click', () => select(null));
document.getElementById('panel').addEventListener('click', e => { const li = e.target.closest('li[data-id]'); if (li) select(li.dataset.id); });

// ---------- Bedienelemente
const sign = document.getElementById('sign');
function setSign(neg) {
  st.neg = neg; sign.setAttribute('aria-checked', String(neg));
  document.getElementById('lblPos').classList.toggle('on', !neg); document.getElementById('lblNeg').classList.toggle('on', neg);
  // negative Korrelationen sind meist schwächer, daher tiefere Standardschwelle
  st.thr = neg ? 0.15 : 0.5; thr.value = st.thr; thrV.textContent = num(st.thr); draw();
}
sign.addEventListener('click', () => setSign(!st.neg));
for (const el of [document.getElementById('lblPos'), document.getElementById('lblNeg')]) el.addEventListener('click', () => setSign(el.id === 'lblNeg'));
const thr = document.getElementById('thr'), thrV = document.getElementById('thrV');
thr.addEventListener('input', () => { st.thr = +thr.value; thrV.textContent = num(st.thr); draw(); });
const cnt = document.getElementById('cnt'), cntV = document.getElementById('cntV');
cnt.value = st.cnt; cntV.textContent = st.cnt;
cnt.addEventListener('input', () => { st.cnt = +cnt.value; cntV.textContent = st.cnt; save(); draw(); });
function segment(id, attr, key) {
  const el = document.getElementById(id);
  const sync = () => { for (const b of el.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset[attr] === st[key])); };
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st[key] = b.dataset[attr]; save(); sync(); layout(); stamp(); if (st.sel && idx[st.sel] == null) select(null); });
  return sync;
}
const syncGroup = segment('grouping', 'g', 'group');
const syncPeriod = segment('period', 'p', 'period');
document.getElementById('q').addEventListener('change', e => {
  const v = e.target.value.trim().toLowerCase(); if (!v) { select(null); return; }
  const n = nodes.find(x => x.name.toLowerCase() === v) || nodes.find(x => x.id.toLowerCase() === v) || nodes.find(x => x.name.toLowerCase().includes(v));
  if (n) select(n.id);
});
let rt = null;
window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(layout, 200); });

function stamp() {
  if (!per) return;
  const maxN = per.n ? Math.max(...per.n) : null;
  document.getElementById('stamp').textContent = `${per.ids.length} Titel · Wochenkurse ab ${per.from || '?'} (${PERIOD_TXT[st.period]}${maxN ? ', bis zu ' + maxN + ' Wochen' : ''})`;
}
function getJSON(u) { return fetch(u + '?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null); }
Promise.all([getJSON('korrelation.json'), getJSON('kurse-basis.json')]).then(([k, b]) => {
  if (!k || !k.periods || !Object.keys(k.periods).length) { document.getElementById('stamp').textContent = 'Die Korrelationsdaten fehlen gerade. Lade die Seite später neu.'; return; }
  KORR = k; BASIS = b;
  byId = {}; for (const it of (b && b.items) || []) byId[it.id] = it;
  syncGroup(); layout(); syncPeriod(); stamp();
  document.getElementById('names').innerHTML = nodes.map(n => `<option value="${esc(n.name)}"></option>`).join('');
  const h = decodeURIComponent(location.hash.slice(1));
  if (h) select(h);
});
})();
