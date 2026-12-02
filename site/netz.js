(function () {
'use strict';
const M = window.MB;
const { esc, num, fmtP, fmtPct, dir, label, heat, HEAT_TOP, HEAT_VOL } = M;
const SECTOR_ORDER = ['Technologie', 'Gesundheit', 'Finanzen', 'Konsum', 'Kommunikation', 'Industrie', 'Energie & Material', 'Krypto', 'Forex', 'Rohstoffe', 'Sonstige'];
const PERIOD_TXT = { '1j': '1 Jahr', '3j': '3 Jahre', '10j': '10 Jahre', max: 'alle Jahre' };
const RANGES = ['5T', '1M', '6M', '1J'];
const LONE = '#64748B';
// Kartenausschnitte [[Länge, Breite] links unten, [Länge, Breite] rechts oben]
const REGIONS = { welt: null, usa: [[-124, 25], [-68, 49]], europa: [[-9, 37], [28, 59]], asien: [[70, -2], [145, 45]] };
// Ausschnitt "Welt": ohne Antarktis und hohen Norden, damit das Land die Fläche füllt
const FRAME = { type: 'MultiPoint', coordinates: [[-132, 0], [154, 0], [-132, 72], [154, 72], [-132, -46], [154, -46], [11, 72], [11, -46]] };
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = window.matchMedia('(max-width: 760px)');
const T = reduce ? 0 : 1;   // Faktor für Animationsdauern

let KORR = null, BASIS = null, KURSE = null, HQ = {}, WELT = null;
const st = { mode: 'map', period: 'max', group: 'corr', neg: false, thr: 0.5, cnt: 12, sel: null, range: '1J', hl: null, region: 'welt' };
try {
  const s = JSON.parse(localStorage.getItem('mb-netz') || 'null');
  if (s) Object.assign(st, { mode: s.mode === 'cluster' ? 'cluster' : 'map', period: s.period || 'max', group: s.group || 'corr', cnt: s.cnt || 12, range: RANGES.includes(s.range) ? s.range : '1J' });
} catch (e) { /* egal */ }
function save() { try { localStorage.setItem('mb-netz', JSON.stringify({ mode: st.mode, period: st.period, group: st.group, cnt: st.cnt, range: st.range })); } catch (e) { /* egal */ } }
const isMap = () => st.mode === 'map';

const nx = document.getElementById('nx');
const svg = d3.select('#net');
const gMap = svg.append('g').attr('class', 'map');     // Weltkarte: wird als Ganzes gezoomt
const view = svg.append('g');                           // Gruppenansicht: wird als Ganzes gezoomt; Karte: bleibt fest
const gClusters = view.append('g');
const gLabels = view.append('g');
const gArrows = view.append('g');
const gNodes = view.append('g');
const zoom = d3.zoom().scaleExtent([0.5, 6]).clickDistance(8)
  .on('zoom', e => {
    if (isMap()) { gMap.attr('transform', e.transform); frame(); if (e.sourceEvent) setRegion(null); }
    else view.attr('transform', e.transform);
  })
  .on('end', () => { if (isMap()) zoomEnd(); });
svg.call(zoom).on('dblclick.zoom', null);

let nodes = [], byId = {}, per = null, idx = {}, R = 16, SS = 1.6, HS = 1.2, first = true;
let nodeSel = d3.select(null), zsSel = d3.select(null);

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
const hlKey = g => g.lone ? 'lone' : g.key;
const toolsEl = document.getElementById('tools'), lgdEl = document.getElementById('lgd');
function area() {
  const box = svg.node().getBoundingClientRect();
  const tb = toolsEl.getBoundingClientRect(), lg = lgdEl.getBoundingClientRect();
  const H = Math.max(300, box.height);
  const bottom = lg.height ? Math.max(30, box.bottom - lg.top + 10) : 30;
  return { W: Math.max(300, box.width), H, top: Math.max(12, tb.bottom - box.top + (isMap() ? 10 : 24)), bottom, side: 10 };
}

// ---------- Hauptsitz je Titel (aus hq.json, sonst aus Börsenkürzel und Markt geschätzt)
const CITY = {
  'New York': [40.758, -73.986], 'Tokio': [35.682, 139.759], 'Hongkong': [22.302, 114.177], 'Shanghai': [31.23, 121.474], 'Shenzhen': [22.543, 114.058],
  'Seoul': [37.566, 126.978], 'Taipeh': [25.033, 121.565], 'Mumbai': [19.076, 72.878], 'Singapur': [1.29, 103.852], 'Zürich': [47.377, 8.54],
  'London': [51.507, -0.128], 'Paris': [48.857, 2.352], 'Frankfurt': [50.11, 8.682], 'Amsterdam': [52.37, 4.895], 'Washington': [38.907, -77.037],
  'Bern': [46.948, 7.447], 'Peking': [39.904, 116.407], 'Houston': [29.76, -95.37], 'Johannesburg': [-26.204, 28.047], 'Toronto': [43.653, -79.383], 'Sydney': [-33.869, 151.209]
};
const SUFFIX = { T: 'Tokio', HK: 'Hongkong', SS: 'Shanghai', SZ: 'Shenzhen', KS: 'Seoul', KQ: 'Seoul', TW: 'Taipeh', TWO: 'Taipeh', NS: 'Mumbai', BO: 'Mumbai',
  SI: 'Singapur', SW: 'Zürich', L: 'London', PA: 'Paris', DE: 'Frankfurt', F: 'Frankfurt', AS: 'Amsterdam', TO: 'Toronto', AX: 'Sydney' };
function hqOf(id, it) {
  const cls = it.cls || (it.market === 'crypto' ? 'crypto' : it.market === 'fx' ? 'fx' : it.market === 'cmd' ? 'cmd' : 'stock');
  const kind = cls === 'crypto' ? 'krypto' : cls === 'fx' ? 'cb' : cls === 'cmd' ? 'hub' : 'hq';
  const h = HQ[id] || HQ[String(id).replace(/\.SW$/, '')] || HQ[id + '.SW'];
  if (cls === 'crypto') { const k = HQ._krypto || [30, -42, 'Krypto']; return { lat: k[0], lon: k[1], city: k[2], kind }; }
  if (h && h.length >= 2) return { lat: +h[0], lon: +h[1], city: h[2] || '', kind };
  let c = null;
  const m = /\.([A-Z]+)$/.exec(it.yq || id);
  if (m && SUFFIX[m[1]]) c = SUFFIX[m[1]];
  else if (cls === 'fx') {
    const n = (it.name || id).toUpperCase();
    c = /CHF|FRANKEN/.test(n) ? 'Bern' : /EUR/.test(n) ? 'Frankfurt' : /JPY|YEN/.test(n) ? 'Tokio' : /GBP|PFUND/.test(n) ? 'London' : /CNY|YUAN/.test(n) ? 'Peking'
      : /HKD/.test(n) ? 'Hongkong' : /KRW/.test(n) ? 'Seoul' : /SGD/.test(n) ? 'Singapur' : /INR/.test(n) ? 'Mumbai' : /TWD/.test(n) ? 'Taipeh' : 'Washington';
  } else if (cls === 'cmd') {
    const n = `${it.name || ''} ${it.sub || ''} ${id}`.toLowerCase();
    c = /wti|gas/.test(n) ? 'Houston' : /kupfer|copper/.test(n) ? 'Shanghai' : /platin|pallad/.test(n) ? 'Johannesburg' : 'London';
  } else {
    const r = it.region || it.market;
    c = r === 'ch' ? 'Zürich' : r === 'asia' ? 'Hongkong' : r === 'eu' ? 'Frankfurt' : 'New York';
  }
  return { lat: CITY[c][0], lon: CITY[c][1], city: c, kind, guess: true };
}
function hqText(h) {
  if (!h) return '';
  if (h.kind === 'krypto') return 'Krypto: kein Hauptsitz';
  const w = h.kind === 'cb' ? 'Notenbank' : h.kind === 'hub' ? 'Handelsplatz' : h.guess ? 'Börsenplatz' : 'Hauptsitz';
  return `${w}: ${h.city}`;
}

// ---------- Gruppenansicht: jede Gruppe ein Kreis voller Punkte, die Kreise füllen die ganze Fläche
function layout() {
  per = period();
  idx = {}; per.ids.forEach((id, i) => { idx[id] = i; });
  const groups = groupsFor();
  legend(groups);
  nx.classList.toggle('m-map', isMap()); nx.classList.toggle('m-cluster', !isMap());
  if (isMap()) return layoutMap(groups);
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
    const ox2 = o ? (o.sx != null ? o.sx : o.x) : pos[id].x, oy2 = o ? (o.sy != null ? o.sy : o.y) : pos[id].y;
    return { id, i, it: byId[id] || { id, name: id }, g: groups[i], hx: pos[id].x, hy: pos[id].y, x: ox2, y: oy2 };
  });
  zoom.scaleExtent([0.5, 6]).translateExtent([[-Infinity, -Infinity], [Infinity, Infinity]]);
  gLabels.selectAll('*').remove();
  render(clusters);
}

// ---------- Kartenansicht: jeder Punkt so nah wie möglich an seinem Hauptsitz
let proj = null, geoPath = null, RB = 12, layoutK = 1, mv = null, arrows = [], kryptoN = [];
const GRAT = d3.geoGraticule().extent([[-180, -60], [180.001, 80.001]]).step([20, 20]);
// Punktgrösse am Bildschirm je Zoomstufe: wächst mit, aber langsamer als die Karte
const rOf = k => Math.max(RB * 0.8, Math.min(narrow.matches ? 19 : 22, RB * Math.pow(k, 0.5)));
function setScales(k) {
  const r = rOf(k);
  SS = Math.max(1.45, Math.min(2.5, 26 / r)); HS = Math.max(1.12, Math.min(1.8, 17 / r));
  nx.style.setProperty('--ss', SS.toFixed(2)); nx.style.setProperty('--hs', HS.toFixed(2));
  nx.classList.toggle('tiny', r * 0.62 < 4.6);
}
function layoutMap(groups) {
  const { W, H, top, bottom } = area();
  proj = d3.geoNaturalEarth1().fitExtent([[6, top], [W - 6, H - bottom]], FRAME);
  geoPath = d3.geoPath(proj);
  gMap.selectAll('path').data(WELT ? [['grat', GRAT()], ['land', WELT.land], ['brd', WELT.grenzen]] : [['grat', GRAT()]])
    .join('path').attr('class', d => d[0]).attr('d', d => geoPath(d[1]));
  const N = per.ids.length;
  // Basisgrösse der Punkte aus Fläche und Anzahl
  RB = Math.max(narrow.matches ? 4.2 : 9, Math.min(15, Math.sqrt((W * (H - top - bottom)) * 0.15 / (N * Math.PI))));
  R = RB;
  const old = {}; nodes.forEach(n => { old[n.id] = n; });
  const cnt = {};
  nodes = per.ids.map((id, i) => {
    const it = byId[id] || { id, name: id, cls: 'stock' };
    const h = hqOf(id, it);
    const p = proj([h.lon, h.lat]) || [W / 2, H / 2];
    const key = Math.round(p[0] / 3) + ',' + Math.round(p[1] / 3);
    const j = cnt[key] = (cnt[key] || 0) + 1;
    const a = j * 2.39996, rr = RB * 1.1 * Math.sqrt(j - 1);
    const o = old[id];
    return { id, i, it, g: groups[i], h, ax: p[0], ay: p[1], mx: p[0] + Math.cos(a) * rr, my: p[1] + Math.sin(a) * rr,
      from: o ? [o.sx != null ? o.sx : o.x, o.sy != null ? o.sy : o.y] : null };
  });
  kryptoN = nodes.filter(n => n.h.kind === 'krypto');
  layoutK = 1; setScales(1);
  settle(1, 260);
  nodes.forEach(n => { if (n.from) { n.mx = n.from[0]; n.my = n.from[1]; } else { n.mx = n.tx; n.my = n.ty; } });
  zoom.scaleExtent([0.7, 14]).translateExtent([[-W * 0.4, -H * 0.4], [W * 1.4, H * 1.4]]);
  gClusters.selectAll('g.cl').interrupt().remove();
  render([]);
  move(first ? 0 : 700 * T);
}
function hitSet() { return new Set(st.sel ? connections(st.sel).map(c => c.id) : []); }
// Kraftsimulation: Zug zum Hauptsitz, Punkte dürfen sich nicht überlappen
function settle(k, ticks) {
  const r = rOf(k), hit = hitSet();
  const sn = nodes.map(n => ({ n, x: n.mx, y: n.my, ax: n.ax, ay: n.ay,
    rr: (r * (n.id === st.sel ? SS : hit.has(n.id) ? HS : 1) + 1.4) / k }));
  const sim = d3.forceSimulation(sn).alpha(1).alphaDecay(1 - Math.pow(0.001, 1 / ticks)).velocityDecay(0.38)
    .force('x', d3.forceX(d => d.ax).strength(0.07))
    .force('y', d3.forceY(d => d.ay).strength(0.07))
    .force('c', d3.forceCollide(d => d.rr).strength(0.9).iterations(3))
    .stop();
  for (let i = 0; i < ticks; i++) sim.tick();
  sim.force('x', null).force('y', null).force('c').strength(1);
  sim.alpha(0.05); for (let i = 0; i < 12; i++) sim.tick();
  sn.forEach(s => { s.n.tx = s.x; s.n.ty = s.y; });
}
function move(dur) {
  nodes.forEach(n => { n.fx = n.mx; n.fy = n.my; });
  mv = { t0: performance.now(), dur: Math.max(1, dur) };
  kick();
}
let timer = null;
function kick() { if (!timer) timer = d3.timer(() => { if (!frame()) { timer.stop(); timer = null; } }); }
// Ein Bild der Kartenansicht: Punkte und Pfeile in Bildschirmkoordinaten
function frame() {
  if (!isMap() || !proj) return false;
  const t = d3.zoomTransform(svg.node()), r = rOf(t.k), zs = r / RB, now = performance.now();
  let busy = false;
  if (mv) {
    const raw = Math.min(1, (now - mv.t0) / mv.dur), e = d3.easeCubicInOut(raw);
    nodes.forEach(n => { n.mx = n.fx + (n.tx - n.fx) * e; n.my = n.fy + (n.ty - n.fy) * e; });
    if (raw >= 1) mv = null; else busy = true;
  }
  nodes.forEach(n => { n.sx = t.applyX(n.mx); n.sy = t.applyY(n.my); });
  nodeSel.attr('transform', d => `translate(${d.sx.toFixed(1)},${d.sy.toFixed(1)})`);
  zsSel.attr('transform', `scale(${zs.toFixed(3)})`);
  nodeSel.filter('.sel,.hit').select('text.nm').attr('y', d => r * (d.id === st.sel ? SS : HS) + 15);
  if (kryptoN.length) {
    let x = 0, y = Infinity; kryptoN.forEach(n => { x += n.sx; y = Math.min(y, n.sy); });
    gLabels.select('text.mlbl').attr('x', (x / kryptoN.length).toFixed(1)).attr('y', (y - r - 9).toFixed(1));
  }
  if (arrows.length) {
    const src = nodes.find(n => n.id === st.sel);
    if (src) {
      gArrows.selectAll('g.arrow').each(function (d) {
        const p = d.t0 < 0 ? 1 : Math.max(0, Math.min(1, (now - d.t0) / 520));
        if (p < 1) busy = true;
        const g = mapArrow(src, nodes[d.j], d, r, d3.easeCubicOut(p));
        const s = d3.select(this);
        s.select('.ln').attr('d', g.line);
        s.select('.hd').attr('d', g.tri).attr('opacity', p >= 1 ? 1 : 0);
        s.attr('opacity', p > 0 ? 1 : 0);
      });
    }
  }
  return busy;
}
// Bogen wie eine Flugroute, immer nach oben gewölbt; p = wie weit der Pfeil schon gezeichnet ist
function mapArrow(s, t, c, r, p) {
  const rs = r * SS + 4, rt = r * HS + 5;
  const dx = t.sx - s.sx, dy = t.sy - s.sy; const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  let nxv = -uy, nyv = ux; if (nyv > 0) { nxv = -nxv; nyv = -nyv; }
  const bend = Math.min(150, L * 0.2);
  const mx = (s.sx + t.sx) / 2 + nxv * bend, my = (s.sy + t.sy) / 2 + nyv * bend;
  const a1 = Math.atan2(my - s.sy, mx - s.sx), a2 = Math.atan2(my - t.sy, mx - t.sx);
  const x1 = s.sx + Math.cos(a1) * rs, y1 = s.sy + Math.sin(a1) * rs;
  const tipx = t.sx + Math.cos(a2) * rt, tipy = t.sy + Math.sin(a2) * rt;
  const w = 1.6 + 6.5 * Math.pow(Math.abs(c.r), 1.6);
  const head = 6 + w * 1.4;
  const hx = Math.cos(a2), hy = Math.sin(a2);
  const bx = tipx + hx * head, by = tipy + hy * head; const px = -hy * head * 0.6, py = hx * head * 0.6;
  // Teilstück der quadratischen Kurve bis p (de Casteljau)
  const q1x = x1 + (mx - x1) * p, q1y = y1 + (my - y1) * p;
  const q2x = q1x + ((mx + (bx - mx) * p) - q1x) * p, q2y = q1y + ((my + (by - my) * p) - q1y) * p;
  return { line: `M${x1.toFixed(1)},${y1.toFixed(1)}Q${q1x.toFixed(1)},${q1y.toFixed(1)} ${q2x.toFixed(1)},${q2y.toFixed(1)}`,
    tri: `M${tipx.toFixed(1)},${tipy.toFixed(1)}L${(bx + px).toFixed(1)},${(by + py).toFixed(1)}L${(bx - px).toFixed(1)},${(by - py).toFixed(1)}Z`, w };
}
// Nach dem Zoomen die Punkte für die neue Grösse neu ordnen (näher an den Hauptsitz)
function zoomEnd() {
  const k = d3.zoomTransform(svg.node()).k;
  if (Math.abs(k - layoutK) / layoutK > 0.04) { layoutK = k; setScales(k); settle(k, 140); move(520 * T); }
}
function goTo(t, dur) {
  layoutK = t.k; setScales(t.k); settle(t.k, 160); move(dur);
  svg.interrupt().transition().duration(dur).ease(d3.easeCubicInOut).call(zoom.transform, t);
}
function fitBox(x0, y0, x1, y1, kMax, pad) {
  const f = freeArea(), fw = f.x1 - f.x0 - 2 * pad, fh = f.y1 - f.y0 - 2 * pad;
  let k = Math.min(fw / Math.max(20, x1 - x0), fh / Math.max(20, y1 - y0));
  k = Math.max(0.7, Math.min(kMax, k));
  return d3.zoomIdentity.translate((f.x0 + f.x1) / 2 - (x0 + x1) / 2 * k, (f.y0 + f.y1) / 2 - (y0 + y1) / 2 * k).scale(k);
}
function regionT(key) {
  const b = REGIONS[key];
  if (!b || !proj) return d3.zoomIdentity;
  const p0 = proj(b[0]), p1 = proj(b[1]);
  return fitBox(Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]), Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1]), 8, 14);
}
const geoEl = document.getElementById('geo');
function setRegion(key) {
  st.region = key;
  for (const b of geoEl.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.r === key));
}
geoEl.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !isMap()) return;
  setRegion(b.dataset.r); goTo(regionT(b.dataset.r), 850 * T);
});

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
      .attr('transform', d => `translate(${d.x || d.mx || 0},${d.y || d.my || 0})`);
    const z = g.append('g').attr('class', 'zs');
    z.append('circle').attr('class', 'halo');
    const dot = z.append('g').attr('class', 'dot');
    dot.append('circle').attr('class', 'body');
    dot.append('text').attr('class', 'tk').attr('text-anchor', 'middle');
    g.append('text').attr('class', 'nm');
    g.append('title');
    return g;
  });
  nodeSel = sel; zsSel = sel.select('g.zs');
  sel.attr('aria-label', d => d.it.name).style('--nc', d => d.g.color);
  sel.select('title').text(d => `${d.it.name} (${label(d.it)}) · ${d.g.label}${d.h ? ' · ' + hqText(d.h) : ''}`);
  sel.select('circle.body').attr('r', R).attr('fill', d => d.g.color);
  sel.select('circle.halo').attr('r', R * SS + 4);
  sel.select('text.nm').text(d => shortName(d.it.name)).style('font-size', Math.max(11, Math.min(13, (isMap() ? 12 : R * 0.6))) + 'px');
  sel.select('text.tk').each(function (d) {
    const ls = lines(d.it); const len = Math.max(...ls.map(x => x.length));
    const fs = Math.min(R * (ls.length > 1 ? 0.5 : 0.64), 2.75 * R / Math.max(2, len));
    const t = d3.select(this).style('font-size', fs.toFixed(1) + 'px');
    t.selectAll('tspan').data(ls).join('tspan').attr('x', 0)
      .attr('dy', (x, k) => ls.length === 1 ? '0.35em' : (k === 0 ? '-0.2em' : '1.05em')).text(x => x);
  });
  sel.classed('lo', d => !!st.hl && hlKey(d.g) !== st.hl);
  sel.on('click', (e, d) => { e.stopPropagation(); select(d.id); })
    .on('keydown', (e, d) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(d.id); } });
  if (first) {
    sel.select('.dot').attr('transform', 'scale(0.01)')
      .transition().delay(d => (reduce ? 0 : 100 + d.i * (isMap() ? 2.5 : 4))).duration(520 * T).ease(d3.easeBackOut.overshoot(1.7)).attr('transform', 'scale(1)')
      .on('end', function () { d3.select(this).attr('transform', null); });
  }
  first = false;
  sel.interrupt('move');
  gArrows.selectAll('g.arrow').remove(); arrows = [];
  if (isMap()) {
    zsSel.attr('transform', null);
    gLabels.selectAll('text.mlbl').data(kryptoN.length ? ['Krypto'] : []).join('text').attr('class', 'mlbl').text(d => d);
    view.attr('transform', null);
    svg.call(zoom.transform, d3.zoomIdentity);
    setRegion('welt');
    frame();
  } else {
    zsSel.attr('transform', null);
    svg.call(zoom.transform, d3.zoomIdentity);
  }
  draw(true, true);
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
  const { W, H, top, bottom } = area();
  const open = !!st.sel;
  if (narrow.matches) {
    const ph = open ? (panelEl.getBoundingClientRect().height || H * 0.56) : bottom;
    return { x0: 0, x1: W, y0: top - (isMap() ? 0 : 10), y1: H - ph };
  }
  return { x0: 0, x1: open ? W - 424 : W, y0: top - (isMap() ? 0 : 10), y1: H - (open ? 24 : bottom) };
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
// fit = Kamera auf Auswahl ausrichten (nur Karte); init = erster Aufbau
function draw(animate, init, fit) {
  const conns = st.sel ? connections(st.sel) : [];
  const src = nodes.find(n => n.id === st.sel);
  const hit = new Set(conns.map(c => c.id));
  const col = st.neg ? 'var(--down)' : 'var(--up)';
  nx.classList.toggle('has-sel', !!src);
  nx.classList.toggle('neg', st.neg);
  nx.classList.toggle('has-hl', !!st.hl && !src);
  const ns = nodeSel;
  ns.classed('sel', d => d.id === st.sel).classed('hit', d => hit.has(d.id)).classed('dim', d => !!src && d.id !== st.sel && !hit.has(d.id))
    .classed('lo', d => !src && !!st.hl && hlKey(d.g) !== st.hl);
  if (src) { ns.filter(d => hit.has(d.id)).raise(); ns.filter(d => d.id === st.sel).raise(); }
  if (isMap()) { drawMap(src, conns, col, animate, init, fit); panel(src, conns); return; }
  const fp = src ? focusLayout(src, conns) : {};
  nodes.forEach(n => { const p = fp[n.id]; n.x = p ? p.x : n.hx; n.y = p ? p.y : n.hy; n.a = p ? p.a : null; });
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
// Karte: Punkte bleiben an ihrem Ort, Pfeile laufen quer über die Karte
function drawMap(src, conns, col, animate, init, fit) {
  ns_names(src);
  const now = performance.now();
  const data = src ? conns.map((c, k) => Object.assign({}, c, { t0: animate && !reduce ? now + 380 * T + k * 50 : -1 })) : [];
  arrows = data;
  const a = gArrows.selectAll('g.arrow').data(data, d => st.sel + '>' + d.id).join(enter => {
    const g = enter.append('g').attr('class', 'arrow').attr('opacity', 0);
    g.append('path').attr('class', 'ln').attr('fill', 'none').attr('stroke-linecap', 'round');
    g.append('path').attr('class', 'hd');
    g.append('title');
    return g;
  }, update => update, exit => exit.remove());
  a.select('.ln').attr('stroke', col).attr('stroke-width', d => (1.6 + 6.5 * Math.pow(Math.abs(d.r), 1.6)).toFixed(1)).attr('stroke-dasharray', null);
  a.select('.hd').attr('fill', col);
  a.select('title').text(d => sentence(src, d));
  if (init) { frame(); return; }
  if (src && fit) {
    // Kamera auf gewählten Punkt und Treffer, mit Platz für das Menü
    const pts = [src, ...conns.map(c => nodes[c.j])];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(n => { x0 = Math.min(x0, n.ax, n.mx); x1 = Math.max(x1, n.ax, n.mx); y0 = Math.min(y0, n.ay, n.my); y1 = Math.max(y1, n.ay, n.my); });
    const pad = narrow.matches ? 22 : 54;
    const t = fitBox(x0, y0, x1, y1, narrow.matches ? 5 : 6, pad);
    setRegion(null);
    goTo(t, 850 * T);
  } else {
    settle(layoutK, 120); move((animate ? 520 : 240) * T);
  }
}
function ns_names() {
  nodeSel.select('text.nm').attr('x', 0).attr('text-anchor', 'middle');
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

// ---------- Legende: Farbe je Gruppe, antippen hebt die Gruppe hervor
function legend(groups) {
  const m = new Map();
  groups.forEach(g => {
    const k = hlKey(g);
    if (!m.has(k)) m.set(k, { key: k, label: g.lone ? 'Eigene Wege' : g.label, color: g.color, n: 0, lone: !!g.lone });
    m.get(k).n++;
  });
  const list = [...m.values()].sort((a, b) => (a.lone - b.lone) || b.n - a.n);
  if (st.hl && !m.has(st.hl)) st.hl = null;
  lgdEl.innerHTML = `<span class="lt">${st.group === 'corr' ? 'Gruppen' : 'Branchen'}</span>` + list.map(e => `<button data-k="${esc(e.key)}" aria-pressed="${st.hl === e.key}" style="--cc:${e.color}"><i></i>${esc(e.label)}<small>${e.n}</small></button>`).join('');
}
lgdEl.addEventListener('click', e => {
  const b = e.target.closest('button[data-k]'); if (!b) return;
  st.hl = st.hl === b.dataset.k ? null : b.dataset.k;
  for (const x of lgdEl.querySelectorAll('button[data-k]')) x.setAttribute('aria-pressed', String(x.dataset.k === st.hl));
  if (st.sel) select(null); else draw(false);
  if (st.hl) nodeSel.filter(d => hlKey(d.g) === st.hl).raise();
});
// Mausrad scrollt die Legende seitwärts
lgdEl.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && lgdEl.scrollWidth > lgdEl.clientWidth) { lgdEl.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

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
  const h = src.h || hqOf(src.id, it);
  const keepScroll = shownId === src.id ? body.scrollTop : 0;
  body.innerHTML = `
    <button class="close" id="pClose" aria-label="Schliessen">✕</button>
    <div class="np-h">
      <span class="av lg" style="--b:${src.g.color}">${esc(M.initials(it.name))}</span>
      <div><h2>${esc(it.name)}</h2><div class="dsub"><b>${esc(label(it))}</b> · ${esc(path)}</div></div>
    </div>
    <div class="np-tags"><span class="np-grp" style="--cc:${src.g.color}">${esc(src.g.label)}</span><span class="np-hq"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>${esc(hqText(h))}</span></div>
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
    ${conns.length ? `<ul class="conn">${conns.map(c => { const o = item(c.id); const oh = nodes[c.j].h; return `<li data-id="${esc(c.id)}" tabindex="0">
        <span class="av xs" style="--b:${nodes[c.j].g.color}">${esc(M.initials(o.name))}</span><span class="cn">${esc(o.name)} <small>${esc(label(o))}${oh && oh.kind !== 'krypto' ? ' · ' + esc(oh.city) : ''}</small></span>
        <b style="color:${col}">${(c.r > 0 ? '+' : '−') + num(Math.abs(c.r))}</b>
        <span class="rb"><i style="width:${Math.abs(c.r) * 100}%;background:${col}"></i></span><span class="s">${esc(effect(src, c))}</span></li>`; }).join('')}</ul>`
      : `<p class="note">Kein Titel erreicht die Mindeststärke ${num(st.thr)}. Unter „Einstellungen“ kannst du sie senken.</p>`}
    <a class="btn" href="kurse.html#${encodeURIComponent(it.id)}">Alle Details bei Kurse →</a>
    <p class="note">${n ? `Grundlage: ${n} Wochenkurse seit ${esc(per.from || '')}. ` : ''}Korrelation zeigt gemeinsame Bewegung, nicht Ursache und Wirkung. Ort auf der Karte: ungefährer Hauptsitz. Keine Anlageberatung.</p>`;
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
  if (st.sel) { st.hl = null; for (const x of lgdEl.querySelectorAll('button[data-k]')) x.setAttribute('aria-pressed', 'false'); }
  if (!isMap()) {
    // Zoom zurücksetzen, damit der Fokus-Kreis in die sichtbare Fläche passt
    const t = d3.zoomTransform(svg.node());
    if (t.k !== 1 || t.x || t.y) svg.transition().duration(500 * T).call(zoom.transform, d3.zoomIdentity);
  }
  if (st.sel !== prev) { panelEl.classList.toggle('open', !!st.sel); }
  requestAnimationFrame(() => draw(st.sel !== prev, false, !!st.sel && st.sel !== prev));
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
  st.thr = neg ? 0.15 : 0.5; thr.value = st.thr; thrV.textContent = num(st.thr); draw(true, false, isMap() && !!st.sel);
}
signEl.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setSign(b.dataset.s === 'neg'); });
thr.addEventListener('input', () => { st.thr = +thr.value; thrV.textContent = num(st.thr); draw(false); });
const cnt = document.getElementById('cnt'), cntV = document.getElementById('cntV');
cnt.value = st.cnt; cntV.textContent = st.cnt;
cnt.addEventListener('input', () => { st.cnt = +cnt.value; cntV.textContent = st.cnt; save(); draw(false); });
thrV.textContent = num(st.thr);
function segment(id, attr, key, after) {
  const el = document.getElementById(id);
  const sync = () => { for (const b of el.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset[attr] === st[key])); };
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || st[key] === b.dataset[attr]) return;
    st[key] = b.dataset[attr]; save(); sync();
    if (after) after();
    layout(); stamp(); if (st.sel && idx[st.sel] == null) select(null);
  });
  return sync;
}
const syncGroup = segment('grouping', 'g', 'group');
const syncPeriod = segment('period', 'p', 'period');
const syncMode = segment('mode', 'm', 'mode', () => {
  // Beim Wechsel der Ansicht Auswahl und Zoom zurücksetzen
  if (st.sel) { st.sel = null; panelEl.classList.remove('open'); try { history.replaceState(null, '', location.pathname); } catch (e) { /* egal */ } document.getElementById('q').value = ''; }
  mv = null; svg.interrupt(); view.attr('transform', null); gMap.attr('transform', null);
  nx.classList.toggle('m-map', isMap()); nx.classList.toggle('m-cluster', !isMap());
});
const moreBtn = document.getElementById('more');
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
    if (Math.abs(r.width - lastW) > 30 || Math.abs(r.height - lastH) > 120) { lastW = r.width; lastH = r.height; layout(); if (st.sel) draw(false, false, isMap()); }
  }, 200);
});

function stamp() {
  if (!per) return;
  const maxN = per.n ? Math.max(...per.n) : null;
  const where = isMap() ? ' · Ort = ungefährer Hauptsitz (Devisen: Notenbank, Rohstoffe: Handelsplatz)' : '';
  if (narrow.matches) { document.getElementById('stamp').textContent = `${per.ids.length} Titel · Wochenkurse seit ${per.from || '?'}${isMap() ? ' · Ort = ca. Hauptsitz' : ''}`; return; }
  document.getElementById('stamp').textContent = `${per.ids.length} Titel · Wochenkurse seit ${per.from || '?'} (${PERIOD_TXT[st.period]}${maxN ? ', bis zu ' + maxN + ' Wochen' : ''})${where} · Ziehen verschiebt, Mausrad oder zwei Finger zoomen`;
}
Promise.all([M.getJSON('korrelation.json'), M.getJSON('kurse-basis.json'), M.getJSON('kurse.json'), M.getJSON('hq.json'), M.getJSON('welt.json')]).then(([k, b, q, hq, welt]) => {
  if (!k || !k.periods || !Object.keys(k.periods).length) { document.getElementById('stamp').textContent = 'Die Korrelationsdaten fehlen gerade. Lade die Seite später neu.'; return; }
  KORR = k; BASIS = b; KURSE = q; HQ = hq || {}; WELT = welt && welt.land ? welt : null;
  byId = {}; for (const it of (b && b.items) || []) byId[it.id] = it;
  syncGroup(); syncPeriod(); syncMode();
  const r = svg.node().getBoundingClientRect(); lastW = r.width; lastH = r.height;
  layout(); stamp();
  document.getElementById('names').innerHTML = nodes.map(n => `<option value="${esc(n.it.name)}"></option>`).join('');
  const h = decodeURIComponent(location.hash.slice(1));
  if (h) setTimeout(() => select(h), reduce ? 0 : 900);
});
setInterval(() => { if (!document.hidden && KORR) M.getJSON('kurse.json').then(q => { if (q) { KURSE = q; if (st.sel) panel(nodes.find(n => n.id === st.sel), connections(st.sel)); } }); }, 5 * 60000);
})();
