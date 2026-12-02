(function () {
'use strict';
const M = window.MB;
const { esc, num, fmtP, fmtPct, dir, label, heat, HEAT_TOP, HEAT_VOL } = M;
const SECTOR_ORDER = ['Technologie', 'Gesundheit', 'Finanzen', 'Konsum', 'Kommunikation', 'Industrie', 'Energie & Material', 'Krypto', 'Forex', 'Rohstoffe', 'Sonstige'];
const PERIOD_TXT = { '1j': '1 Jahr', '3j': '3 Jahre', '10j': '10 Jahre', max: 'alle Jahre' };
const RANGES = ['5T', '1M', '6M', '1J'];
const LONE = '#64748B';
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = window.matchMedia('(max-width: 760px)');
const T = reduce ? 0 : 1;   // Faktor für Animationsdauern

let KORR = null, BASIS = null, KURSE = null;
const st = { period: 'max', group: 'corr', neg: false, thr: 0.5, cnt: 12, sel: null, range: '1J' };
try { const s = JSON.parse(localStorage.getItem('mb-netz') || 'null'); if (s) Object.assign(st, { period: s.period || 'max', group: s.group || 'corr', cnt: s.cnt || 12, range: RANGES.includes(s.range) ? s.range : '1J' }); } catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-netz', JSON.stringify({ period: st.period, group: st.group, cnt: st.cnt, range: st.range })); } catch (e) { /* egal */ } }

const nx = document.getElementById('nx');
const svg = d3.select('#net');
const view = svg.append('g');
const gClusters = view.append('g');
const gArrows = view.append('g');
const gNodes = view.append('g');
const zoom = d3.zoom().scaleExtent([0.5, 6]).on('zoom', e => { view.attr('transform', e.transform); });
svg.call(zoom).on('dblclick.zoom', null);

let nodes = [], byId = {}, per = null, idx = {}, R = 16, SS = 1.6, HS = 1.2, first = true;

function period() {
  const p = KORR.periods[st.period];
  if (p) return p;
  const k = ['max', '10j', '3j', '1j'].find(x => KORR.periods[x]); st.period = k; return KORR.periods[k];
}
function item(id) {
  const b = byId[id] || { id, name: id, cls: 'stock', sector: 'Sonstige' };
  return Object.assign({}, b, { q: (KURSE && KURSE.items && KURSE.items[id]) || {} });
}
function groupsFor() {
  if (st.group === 'corr') {
    const names = per.clusterNames || [];
    return per.ids.map((id, i) => {
      const c = per.cluster[i];
      if (c >= 0) return { key: 'c' + c, label: names[c] || 'Gruppe ' + (c + 1), color: M.PALETTE[c % M.PALETTE.length] };
      // Titel ohne eigene Gruppe nach Branche sammeln, damit die Fläche gefüllt bleibt
      const s = (byId[id] || {}).sector || 'Sonstige';
      return { key: 'x' + s, label: `Eigene Wege · ${s}`, color: LONE, lone: true };
    });
  }
  return per.ids.map(id => {
    const s = (byId[id] || {}).sector || 'Sonstige';
    return { key: 's' + s, label: s, color: M.SECTOR_COLOR[s] || LONE };
  });
}
function area() {
  const box = svg.node().getBoundingClientRect();
  const row = document.querySelector('.nx-row').getBoundingClientRect();
  return { W: Math.max(300, box.width), H: Math.max(300, box.height), top: Math.max(12, row.bottom - box.top + 24), bottom: 30, side: 10 };
}

// ---------- Anordnung: jede Gruppe ein Kreis voller Punkte, die Kreise füllen die ganze Fläche
function layout() {
  per = period();
  idx = {}; per.ids.forEach((id, i) => { idx[id] = i; });
  const groups = groupsFor();
  const keys = [];
  groups.forEach((g, i) => { let k = keys.find(x => x.key === g.key); if (!k) keys.push(k = Object.assign({ ids: [] }, g)); k.ids.push(per.ids[i]); });
  keys.sort((a, b) => (!!a.lone - !!b.lone) || b.ids.length - a.ids.length || SECTOR_ORDER.indexOf(a.label) - SECTOR_ORDER.indexOf(b.label));
  // Punkte in Einheiten (Radius 1) dicht packen
  const clusters = keys.map(k => {
    const leaves = k.ids.map(id => ({ id, r: 1.14 }));
    d3.packSiblings(leaves);
    const enc = d3.packEnclose(leaves);
    leaves.forEach(l => { l.x -= enc.x; l.y -= enc.y; });
    return { key: k.key, label: k.label, color: k.color, lone: k.lone, leaves, r: enc.r + 0.35, n: leaves.length };
  });
  const { W, H, top, bottom, side } = area();
  const aw = W - 2 * side, ah = H - top - bottom, A = aw / ah;
  // Gruppenkreise per Kraftsimulation zusammenschieben, passend zum Seitenverhältnis der Fläche.
  // Zweimal: der zweite Lauf lässt genug Platz für die Gruppennamen bei der dann bekannten Punktgrösse.
  let gap = 1.25, s = 1, x0, x1, y0, y1, lab = 1.4;
  for (let pass = 0; pass < 2; pass++) {
    const sim = d3.forceSimulation(clusters)
      .force('x', d3.forceX(0).strength(0.05 * Math.max(1, 1 / A)))
      .force('y', d3.forceY(0).strength(0.05 * Math.max(1, A)))
      .force('c', d3.forceCollide(d => d.r + gap).strength(1).iterations(4))
      .stop();
    clusters.forEach((c, i) => { const a = i * 2.4; c.x = Math.cos(a) * 2 * i * Math.min(1.6, A); c.y = Math.sin(a) * 2 * i / Math.min(1.6, A); c.vx = c.vy = 0; });
    for (let i = 0; i < 500; i++) sim.tick();
    x0 = Infinity; x1 = -Infinity; y0 = Infinity; y1 = -Infinity;
    clusters.forEach(c => { x0 = Math.min(x0, c.x - c.r); x1 = Math.max(x1, c.x + c.r); y0 = Math.min(y0, c.y - c.r - lab); y1 = Math.max(y1, c.y + c.r); });
    s = Math.min(aw / (x1 - x0), ah / (y1 - y0));
    const fs = Math.max(10.5, Math.min(15, s * 0.7));
    gap = Math.max(1.25, (fs + 8) / s); lab = Math.max(1.4, (fs + 6) / s);
  }
  const ox = side + (aw - (x1 - x0) * s) / 2 - x0 * s, oy = top + (ah - (y1 - y0) * s) / 2 - y0 * s;
  R = s;
  // gewählter Punkt und Treffer sollen auch bei kleinen Punkten gut lesbar sein
  SS = Math.max(1.55, Math.min(2.6, 25 / R)); HS = Math.max(1.15, Math.min(1.9, 16 / R));
  nx.style.setProperty('--ss', SS.toFixed(2)); nx.style.setProperty('--hs', HS.toFixed(2));
  const pos = {};
  clusters.forEach(c => {
    c.px = ox + c.x * s; c.py = oy + c.y * s; c.pr = c.r * s;
    c.leaves.forEach(l => { pos[l.id] = { x: c.px + l.x * s, y: c.py + l.y * s }; });
  });
  const old = {}; nodes.forEach(n => { old[n.id] = n; });
  nodes = per.ids.map((id, i) => {
    const o = old[id];
    return { id, i, it: byId[id] || { id, name: id }, g: groups[i], hx: pos[id].x, hy: pos[id].y, x: o ? o.x : pos[id].x, y: o ? o.y : pos[id].y };
  });
  render(clusters);
}

function lines(it) {
  const l = label(it);
  if (it.cls === 'fx' && /^[A-Z]{6}$/.test(l)) return [l.slice(0, 3), l.slice(3)];
  return [l];
}
const shortName = n => n.length > 16 ? n.slice(0, 15) + '…' : n;
function render(clusters) {
  const gc = gClusters.selectAll('g.cl').data(clusters, d => d.key).join(enter => {
    const g = enter.append('g').attr('class', 'cl').attr('opacity', 0);
    g.append('circle'); g.append('text').attr('class', 'clabel').attr('text-anchor', 'middle');
    return g;
  }, update => update, exit => exit.transition().duration(300 * T).attr('opacity', 0).remove());
  gc.style('--cc', d => d.color).classed('lone', d => !!d.lone);
  const dur = first ? 0 : 700 * T;
  gc.transition().duration(first ? 600 * T : dur).attr('opacity', 1);
  gc.select('circle').transition().duration(dur).attr('cx', d => d.px).attr('cy', d => d.py).attr('r', d => d.pr);
  const fsC = Math.max(10.5, Math.min(15, R * 0.7));
  const { W } = area();
  // Namen nicht über den Rand hinaus laufen lassen
  // Auf dem Handy kürzere Namen, damit sie sich weniger überdecken
  const ctext = d => narrow.matches ? (d.lone ? d.label.replace('Eigene Wege · ', '') : d.label) : `${d.label} · ${d.n}`;
  const lx = d => { const w = ctext(d).length * fsC * 0.56; return Math.max(8 + w / 2, Math.min(W - 8 - w / 2, d.px)); };
  gc.select('text').text(ctext).style('font-size', fsC + 'px')
    .transition().duration(dur).attr('x', lx).attr('y', d => d.py - d.pr - 5);

  const sel = gNodes.selectAll('g.node').data(nodes, d => d.id).join(enter => {
    const g = enter.append('g').attr('class', 'node').attr('tabindex', 0).attr('role', 'button')
      .attr('transform', d => `translate(${d.x},${d.y})`);
    g.append('circle').attr('class', 'halo');
    const dot = g.append('g').attr('class', 'dot');
    dot.append('circle').attr('class', 'body');
    dot.append('text').attr('class', 'tk').attr('text-anchor', 'middle');
    g.append('text').attr('class', 'nm');
    g.append('title');
    return g;
  });
  sel.attr('aria-label', d => d.it.name).style('--nc', d => d.g.color);
  sel.select('title').text(d => `${d.it.name} (${label(d.it)}) · ${d.g.label}`);
  sel.select('circle.body').attr('r', R).attr('fill', d => d.g.color);
  sel.select('circle.halo').attr('r', R * SS + 4);
  sel.select('text.nm').text(d => shortName(d.it.name)).style('font-size', Math.max(11, Math.min(13, R * 0.6)) + 'px');
  sel.select('text.tk').each(function (d) {
    const ls = lines(d.it); const len = Math.max(...ls.map(x => x.length));
    const fs = Math.min(R * (ls.length > 1 ? 0.5 : 0.64), 2.75 * R / Math.max(2, len));
    const t = d3.select(this).style('font-size', fs.toFixed(1) + 'px');
    t.selectAll('tspan').data(ls).join('tspan').attr('x', 0)
      .attr('dy', (x, k) => ls.length === 1 ? '0.35em' : (k === 0 ? '-0.2em' : '1.05em')).text(x => x);
  });
  sel.on('click', (e, d) => { e.stopPropagation(); select(d.id); })
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(d.id); } });
  if (first) {
    sel.select('.dot').attr('transform', 'scale(0.01)')
      .transition().delay(d => (reduce ? 0 : 100 + d.i * 4)).duration(520 * T).ease(d3.easeBackOut.overshoot(1.7)).attr('transform', 'scale(1)')
      .on('end', function () { d3.select(this).attr('transform', null); });
  }
  first = false;
  svg.call(zoom.transform, d3.zoomIdentity);
  draw(true);
}

// ---------- Verbindungen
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
// Sichtbare Fläche neben bzw. über dem Menü
function freeArea() {
  const { W, H, top } = area();
  if (narrow.matches) {
    const ph = panelEl.getBoundingClientRect().height || H * 0.56;
    return { x0: 0, x1: W, y0: top - 10, y1: H - ph };
  }
  return { x0: 0, x1: W - 424, y0: top - 10, y1: H - 24 };
}
// Fokus: gewählter Punkt in die Mitte, verbundene Punkte im Kreis darum, die stärksten zuerst
function focusLayout(src, conns) {
  const f = freeArea();
  const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2;
  const n = conns.length;
  const room = Math.min(f.x1 - f.x0, f.y1 - f.y0) / 2;
  const rr = R * HS, need = n * rr * 2.5 / (2 * Math.PI);
  let base = Math.max(R * SS + rr + 3 * R, Math.min(room - rr - 22, Math.max(need, room * 0.78)));
  const two = need > base * 1.02;
  const pos = { [src.id]: { x: cx, y: cy } };
  conns.forEach((c, k) => {
    const a = -Math.PI / 2 + k * 2 * Math.PI / Math.max(1, n);
    const strong = Math.abs(c.r);
    let rad = base * (0.86 + 0.14 * (1 - strong));
    if (two) rad = base * (k % 2 ? 1.02 : 0.7);
    pos[c.id] = { x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad, a };
  });
  return pos;
}
function arrowGeom(s, t, c) {
  const rs = R * SS + 4, rt = R * HS + 5;
  const dx = t.x - s.x, dy = t.y - s.y; const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  const bend = Math.min(40, L * 0.1);
  const mx = (s.x + t.x) / 2 - uy * bend, my = (s.y + t.y) / 2 + ux * bend;
  const a1 = Math.atan2(my - s.y, mx - s.x), a2 = Math.atan2(my - t.y, mx - t.x);
  const x1 = s.x + Math.cos(a1) * rs, y1 = s.y + Math.sin(a1) * rs;
  const tipx = t.x + Math.cos(a2) * rt, tipy = t.y + Math.sin(a2) * rt;
  const w = 1.8 + 8 * Math.pow(Math.abs(c.r), 1.6);
  const head = 6 + w * 1.4;
  const hx = Math.cos(a2), hy = Math.sin(a2);   // zeigt vom Ziel weg
  const bx = tipx + hx * head, by = tipy + hy * head; const px = -hy * head * 0.6, py = hx * head * 0.6;
  return { line: `M${x1.toFixed(1)},${y1.toFixed(1)}Q${mx.toFixed(1)},${my.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`,
    tri: `M${tipx.toFixed(1)},${tipy.toFixed(1)}L${(bx + px).toFixed(1)},${(by + py).toFixed(1)}L${(bx - px).toFixed(1)},${(by - py).toFixed(1)}Z`, w };
}
function draw(animate) {
  const conns = st.sel ? connections(st.sel) : [];
  const src = nodes.find(n => n.id === st.sel);
  const hit = new Set(conns.map(c => c.id));
  const col = st.neg ? 'var(--down)' : 'var(--up)';
  nx.classList.toggle('has-sel', !!src);
  nx.classList.toggle('neg', st.neg);
  const fp = src ? focusLayout(src, conns) : {};
  nodes.forEach(n => { const p = fp[n.id]; n.x = p ? p.x : n.hx; n.y = p ? p.y : n.hy; n.a = p ? p.a : null; });
  const ns = gNodes.selectAll('g.node');
  ns.classed('sel', d => d.id === st.sel).classed('hit', d => hit.has(d.id)).classed('dim', d => !!src && d.id !== st.sel && !hit.has(d.id));
  if (src) { ns.filter(d => hit.has(d.id)).raise(); ns.filter(d => d.id === st.sel).raise(); }
  const move = animate ? 650 * T : 260 * T;
  ns.interrupt('move').transition('move').duration(move).ease(d3.easeCubicInOut).attr('transform', d => `translate(${d.x},${d.y})`);
  // Namen der Treffer aussen neben den Punkt
  ns.select('text.nm').each(function (d) {
    const t = d3.select(this);
    if (d.a == null) { t.attr('x', 0).attr('y', (d.id === st.sel ? R * SS : R * HS) + 16).attr('text-anchor', 'middle'); return; }
    const ca = Math.cos(d.a), sa = Math.sin(d.a); const off = R * HS + 7;
    t.attr('x', ca * off).attr('y', sa * off + 4 + (Math.abs(ca) < 0.35 ? sa * 8 : 0))
      .attr('text-anchor', Math.abs(ca) < 0.35 ? 'middle' : ca > 0 ? 'start' : 'end');
  });
  const data = src ? conns.map(c => Object.assign({}, c, arrowGeom(src, nodes[c.j], c))) : [];
  const a = gArrows.selectAll('g.arrow').data(data, d => st.sel + '>' + d.id).join(enter => {
    const g = enter.append('g').attr('class', 'arrow');
    g.append('path').attr('class', 'ln').attr('fill', 'none').attr('stroke-linecap', 'round');
    g.append('path').attr('class', 'hd');
    g.append('title');
    return g;
  }, update => update, exit => exit.remove());
  a.select('.ln').attr('d', d => d.line).attr('stroke', col).attr('stroke-width', d => d.w);
  a.select('.hd').attr('d', d => d.tri).attr('fill', col);
  a.select('title').text(d => sentence(src, d));
  if (animate && !reduce) {
    a.select('.ln').each(function (d, k) {
      const len = this.getTotalLength();
      d3.select(this).attr('stroke-dasharray', `${len} ${len}`).attr('stroke-dashoffset', len)
        .transition().delay(move * 0.75 + k * 45).duration(480).ease(d3.easeCubicOut).attr('stroke-dashoffset', 0)
        .on('end', function () { d3.select(this).attr('stroke-dasharray', null); });
    });
    a.select('.hd').attr('opacity', 0).transition().delay((d, k) => move * 0.75 + 380 + k * 45).duration(200).attr('opacity', 1);
  } else {
    a.attr('opacity', 0).transition().delay(move).duration(150).attr('opacity', 1);
    a.select('.ln').attr('stroke-dasharray', null).attr('stroke-dashoffset', null); a.select('.hd').attr('opacity', 1);
  }
  panel(src, conns);
}
function effect(src, c) {
  if (c.beta == null) return '';
  const t = byId[c.id] || { name: c.id };
  return `Steigt ${src.it.name} in einer Woche um 1 %, bewegt sich ${t.name} im Schnitt um ${c.beta >= 0 ? '+' : '−'}${num(Math.abs(c.beta), 1)} %.`;
}
function sentence(src, c) {
  const t = byId[c.id] || { name: c.id };
  return `${t.name}: Korrelation ${(c.r > 0 ? '+' : '−') + num(Math.abs(c.r))}. ${effect(src, c)}`;
}

// ---------- Menü zum gewählten Titel
const panelEl = document.getElementById('panel'), body = document.getElementById('panelBody');
let shownId = null;
function panel(src, conns) {
  if (!src) { panelEl.classList.remove('open'); panelEl.setAttribute('aria-hidden', 'true'); shownId = null; return; }
  const it = item(src.id); const q = it.q;
  const n = per.n ? per.n[idx[src.id]] : null;
  const neg = st.neg; const col = neg ? 'var(--down)' : 'var(--up)';
  const a = it.an, t = it.trend;
  const pot = a && a.tMean && q.p ? (a.tMean / q.p - 1) * 100 : null;
  const rc = r => /verkaufen/i.test(r || '') ? 'sell' : /kaufen/i.test(r || '') ? 'buy' : 'hold';
  const tc = t ? (t.label === 'Aufwärts' ? 'buy' : t.label === 'Abwärts' ? 'sell' : 'hold') : 'none';
  const path = it.cls === 'stock' ? `${it.sector || ''} › ${it.sub || ''}` : (it.sub || '');
  const keepScroll = shownId === src.id ? body.scrollTop : 0;
  body.innerHTML = `
    <button class="close" id="pClose" aria-label="Schliessen">✕</button>
    <div class="np-h">
      <span class="av lg" style="--b:${src.g.color}">${esc(M.initials(it.name))}</span>
      <div><h2>${esc(it.name)}</h2><div class="dsub"><b>${esc(label(it))}</b> · ${esc(path)}</div></div>
    </div>
    <div class="np-grp" style="--cc:${src.g.color}">${esc(src.g.label)}</div>
    <div class="dprice-row"><span class="dprice">${fmtP(q.p, it)}</span><span class="ccy">${esc(M.cur(it))}</span><span class="chg ${dir(q.c)}">${fmtPct(q.c)}</span><span class="note">${q.t ? 'Stand ' + M.stampOf(q.t) : ''}</span></div>
    <div class="chartcard">
      <div class="chart-top"><div class="seg-ctl ranges" role="group" aria-label="Zeitraum">${RANGES.map(r => `<button data-r="${r}" aria-pressed="${r === st.range}">${r}</button>`).join('')}</div><div class="tip"></div></div>
      <div class="chart"><svg role="img" aria-label="Kursverlauf ${esc(it.name)}"></svg></div>
    </div>
    <div class="kpis two">
      <div class="kpi" style="${heat(q.top, HEAT_TOP)}"><span>Aktualität</span><b>${q.top ?? '–'}<small>/100</small></b></div>
      <div class="kpi" style="${heat(it.volRank, HEAT_VOL)}"><span>Volatilität</span><b>${it.volRank ?? '–'}<small>/100</small></b></div>
      <div class="kpi k-${a && a.rec ? rc(a.rec) : 'none'}"><span>Analysten</span><b>${a && a.rec ? esc(a.rec) : '–'}</b>${pot != null ? `<small>Ziel Ø ${fmtPct(pot, 1)}</small>` : ''}</div>
      <div class="kpi k-${tc}"><span>Trend</span><b>${t ? esc(t.label) : '–'}</b></div>
    </div>
    <h3 class="np-sec" style="color:${col}">${neg ? '▼ Bewegt sich entgegengesetzt' : '▲ Bewegt sich mit'} · ${conns.length}</h3>
    ${conns.length ? `<ul class="conn">${conns.map(c => { const o = item(c.id); return `<li data-id="${esc(c.id)}" tabindex="0">
        <span class="av xs" style="--b:${nodes[c.j].g.color}">${esc(M.initials(o.name))}</span><span class="cn">${esc(o.name)} <small>${esc(label(o))}</small></span>
        <b style="color:${col}">${(c.r > 0 ? '+' : '−') + num(Math.abs(c.r))}</b>
        <span class="rb"><i style="width:${Math.abs(c.r) * 100}%;background:${col}"></i></span><span class="s">${esc(effect(src, c))}</span></li>`; }).join('')}</ul>`
      : `<p class="note">Kein Titel erreicht die Mindeststärke ${num(st.thr)}. Unter „Einstellungen“ kannst du sie senken.</p>`}
    <a class="btn" href="kurse.html#${encodeURIComponent(it.id)}">Alle Details bei Kurse →</a>
    <p class="note">${n ? `Grundlage: ${n} Wochenkurse seit ${esc(per.from || '')}. ` : ''}Korrelation zeigt gemeinsame Bewegung, nicht Ursache und Wirkung. Keine Anlageberatung.</p>`;
  const fresh = shownId !== src.id;
  shownId = src.id;
  panelEl.classList.add('open'); panelEl.setAttribute('aria-hidden', 'false');
  body.scrollTop = keepScroll;
  if (fresh) { body.classList.remove('in'); void body.offsetWidth; body.classList.add('in'); }
  document.getElementById('pClose').addEventListener('click', () => select(null));
  const cc = body.querySelector('.chartcard');
  const drawC = () => M.chart(cc, it, st.range, narrow.matches ? 150 : 190);
  body.querySelector('.ranges').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; st.range = b.dataset.r; save();
    for (const x of body.querySelectorAll('.ranges button')) x.setAttribute('aria-pressed', String(x.dataset.r === st.range));
    drawC();
  });
  requestAnimationFrame(drawC);
}
body.addEventListener('click', e => { const li = e.target.closest('li[data-id]'); if (li) select(li.dataset.id); });
body.addEventListener('keydown', e => { const li = e.target.closest('li[data-id]'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(li.dataset.id); } });

function select(id) {
  const prev = st.sel;
  st.sel = id && idx[id] != null ? id : null;
  const n = nodes.find(x => x.id === st.sel);
  document.getElementById('q').value = n ? n.it.name : '';
  document.getElementById('hint').classList.add('gone');
  try { history.replaceState(null, '', st.sel ? '#' + encodeURIComponent(st.sel) : location.pathname); } catch (e) { /* egal */ }
  // Zoom zurücksetzen, damit der Fokus-Kreis in die sichtbare Fläche passt
  const t = d3.zoomTransform(svg.node());
  if (t.k !== 1 || t.x || t.y) svg.transition().duration(500 * T).call(zoom.transform, d3.zoomIdentity);
  if (st.sel !== prev) { panelEl.classList.toggle('open', !!st.sel); }
  requestAnimationFrame(() => draw(st.sel !== prev));
}
svg.on('click', () => { if (st.sel) select(null); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && st.sel) select(null); });

// ---------- Bedienelemente
const signEl = document.getElementById('sign');
const thr = document.getElementById('thr'), thrV = document.getElementById('thrV');
function setSign(neg) {
  st.neg = neg;
  for (const b of signEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b.dataset.s === 'neg') === neg));
  // negative Korrelationen sind meist schwächer, daher tiefere Standardschwelle
  st.thr = neg ? 0.15 : 0.5; thr.value = st.thr; thrV.textContent = num(st.thr); draw(true);
}
signEl.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setSign(b.dataset.s === 'neg'); });
thr.addEventListener('input', () => { st.thr = +thr.value; thrV.textContent = num(st.thr); draw(false); });
const cnt = document.getElementById('cnt'), cntV = document.getElementById('cntV');
cnt.value = st.cnt; cntV.textContent = st.cnt;
cnt.addEventListener('input', () => { st.cnt = +cnt.value; cntV.textContent = st.cnt; save(); draw(false); });
thrV.textContent = num(st.thr);
function segment(id, attr, key) {
  const el = document.getElementById(id);
  const sync = () => { for (const b of el.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset[attr] === st[key])); };
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st[key] = b.dataset[attr]; save(); sync(); layout(); stamp(); if (st.sel && idx[st.sel] == null) select(null); });
  return sync;
}
const syncGroup = segment('grouping', 'g', 'group');
const syncPeriod = segment('period', 'p', 'period');
const toolsEl = document.getElementById('tools'), moreBtn = document.getElementById('more');
moreBtn.addEventListener('click', () => {
  const open = !toolsEl.classList.contains('open');
  toolsEl.classList.toggle('open', open); moreBtn.setAttribute('aria-expanded', String(open));
});
document.getElementById('q').addEventListener('change', e => {
  const v = e.target.value.trim().toLowerCase(); if (!v) { select(null); return; }
  const n = nodes.find(x => x.it.name.toLowerCase() === v) || nodes.find(x => x.id.toLowerCase() === v || label(x.it).toLowerCase() === v) || nodes.find(x => x.it.name.toLowerCase().includes(v));
  if (n) select(n.id);
});
let rt = null, lastW = 0, lastH = 0;
window.addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(() => {
    const r = svg.node().getBoundingClientRect();
    // Handy: Adressleiste ein- und ausblenden ändert nur die Höhe ein wenig, dann nicht neu anordnen
    if (Math.abs(r.width - lastW) > 30 || Math.abs(r.height - lastH) > 120) { lastW = r.width; lastH = r.height; layout(); }
  }, 200);
});

function stamp() {
  if (!per) return;
  const maxN = per.n ? Math.max(...per.n) : null;
  document.getElementById('stamp').textContent = `${per.ids.length} Titel · Wochenkurse seit ${per.from || '?'} (${PERIOD_TXT[st.period]}${maxN ? ', bis zu ' + maxN + ' Wochen' : ''}) · Ziehen verschiebt, Mausrad oder zwei Finger zoomen`;
}
Promise.all([M.getJSON('korrelation.json'), M.getJSON('kurse-basis.json'), M.getJSON('kurse.json')]).then(([k, b, q]) => {
  if (!k || !k.periods || !Object.keys(k.periods).length) { document.getElementById('stamp').textContent = 'Die Korrelationsdaten fehlen gerade. Lade die Seite später neu.'; return; }
  KORR = k; BASIS = b; KURSE = q;
  byId = {}; for (const it of (b && b.items) || []) byId[it.id] = it;
  syncGroup(); syncPeriod();
  const r = svg.node().getBoundingClientRect(); lastW = r.width; lastH = r.height;
  layout(); stamp();
  document.getElementById('names').innerHTML = nodes.map(n => `<option value="${esc(n.it.name)}"></option>`).join('');
  const h = decodeURIComponent(location.hash.slice(1));
  if (h) setTimeout(() => select(h), reduce ? 0 : 800);
});
setInterval(() => { if (!document.hidden && KORR) M.getJSON('kurse.json').then(q => { if (q) { KURSE = q; if (st.sel) panel(nodes.find(n => n.id === st.sel), connections(st.sel)); } }); }, 5 * 60000);
})();
