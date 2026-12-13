/* Navi – Browser-Navigation fürs Auto. Läuft komplett im Browser, Daten bleiben lokal. */
{
'use strict';
const $ = s => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem('navi.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('navi.' + k, JSON.stringify(v)); } catch (e) {} }
};
const S = Object.assign({ key: '', voice: true, cams: true, night: 'auto', traffic: true, avoidMw: false, fuel: 'DIE', limitBeep: true, cons: 7, price: 1.6, weather: true, puck: 'arrow', mapType: 'map', hybrid: true, b3d: true }, LS.get('settings', {}));
const saveS = () => LS.set('settings', S);
const STYLES = { day: 'https://tiles.openfreemap.org/styles/liberty', night: 'https://tiles.openfreemap.org/styles/dark' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lf = s => s ? s[0].toLowerCase() + s.slice(1) : s;

/* ---------- Geometrie ---------- */
const R = 6371000, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
function dist(a, b) {
  const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function bearing(a, b) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
function projSeg(p, a, b) {
  const kx = Math.cos(rad(p[1])) * 111320, ky = 110540;
  const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky, bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky;
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  let t = L ? -(ax * dx + ay * dy) / L : 0; t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(ax + t * dx, ay + t * dy), t };
}
function prepRoute(r) {
  const c = r.coords, cum = [0];
  for (let i = 1; i < c.length; i++) cum[i] = cum[i - 1] + dist(c[i - 1], c[i]);
  r.cum = cum; r.len = cum[cum.length - 1] || 1; r.cams = []; return r;
}
function locate(r, p, from, wide) {
  let best = { d: 1e12, s: 0, i: from };
  const lo = wide ? 0 : Math.max(0, from - 10), hi = wide ? r.coords.length - 1 : Math.min(r.coords.length - 1, from + 400);
  for (let i = lo; i < hi; i++) {
    const q = projSeg(p, r.coords[i], r.coords[i + 1]);
    if (q.d < best.d) best = { d: q.d, i, s: r.cum[i] + q.t * (r.cum[i + 1] - r.cum[i]) };
  }
  return best;
}
function pointAt(r, s) {
  let lo = 0, hi = r.cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.cum[m] <= s) lo = m; else hi = m; }
  const a = r.coords[lo], b = r.coords[hi], seg = (r.cum[hi] - r.cum[lo]) || 1, t = Math.min(1, Math.max(0, (s - r.cum[lo]) / seg));
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], h: bearing(a, b) };
}

/* ---------- Formatierung ---------- */
function fmtDist(m) {
  if (m >= 1000) return { v: (m / 1000).toFixed(m >= 10000 ? 0 : 1).replace('.', ','), u: 'km' };
  return { v: String(m >= 300 ? Math.round(m / 50) * 50 : Math.max(0, Math.round(m / 10) * 10)), u: 'm' };
}
const fmtD = m => { const f = fmtDist(m); return f.v + ' ' + f.u; };
function spokenDist(m) {
  if (m >= 950) { const k = Math.round(m / 500) / 2; return k === 1 ? 'In einem Kilometer' : `In ${String(k).replace('.', ',')} Kilometern`; }
  const r = m >= 300 ? Math.round(m / 100) * 100 : Math.round(m / 50) * 50;
  return `In ${Math.max(r, 50)} Metern`;
}
function fmtDur(s) { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${m} min` : `${Math.max(1, m)} min`; }
const fmtClock = d => d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });

/* ---------- Symbole ---------- */
function iconSVG(m, exit) {
  if (m === 'wp') return `<svg viewBox="0 0 48 48"><path d="M24 3c-8 0-14 6-14 14 0 10 14 28 14 28s14-18 14-28c0-8-6-14-14-14z" fill="#ffb300"/><circle cx="24" cy="17" r="5.5" fill="#0a5aa8"/></svg>`;
  if (m === 'arr') return `<svg viewBox="0 0 48 48"><path d="M24 3c-8 0-14 6-14 14 0 10 14 28 14 28s14-18 14-28c0-8-6-14-14-14z" fill="currentColor"/><circle cx="24" cy="17" r="5.5" fill="#0a5aa8"/></svg>`;
  if (m === 'rb') return `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="10" fill="none" stroke="currentColor" stroke-width="5"/><path d="M24 34v12" stroke="currentColor" stroke-width="5"/><path d="M31 17l6-7" stroke="currentColor" stroke-width="5"/><path d="M31 5h9v9z" fill="currentColor"/><text x="24" y="29" font-size="14" font-weight="800" text-anchor="middle" fill="currentColor" font-family="system-ui">${esc(exit || '')}</text></svg>`;
  if (m === 180) return `<svg viewBox="0 0 48 48"><path d="M31 46V20a9 9 0 0 0-18 0v10" fill="none" stroke="currentColor" stroke-width="6"/><path d="M4 27l9 12 9-12z" fill="currentColor"/></svg>`;
  const a = typeof m === 'number' ? m : 0, r = rad(a), ex = (24 + 15 * Math.sin(r)).toFixed(1), ey = (24 - 15 * Math.cos(r)).toFixed(1);
  return `<svg viewBox="0 0 48 48"><path d="M24 47V24L${ex} ${ey}" stroke="currentColor" stroke-width="6.5" fill="none" stroke-linejoin="round"/><path d="M-10 5L0-9 10 5z" transform="translate(${ex} ${ey}) rotate(${a})" fill="currentColor"/></svg>`;
}
const CAM_SVG = `<svg viewBox="0 0 36 36"><rect x="3" y="9" width="24" height="16" rx="3" fill="#fff"/><circle cx="15" cy="17" r="5" fill="#e53935"/><path d="M27 13l6-3v14l-6-3z" fill="#fff"/></svg>`;
const JAM_SVG = `<svg viewBox="0 0 36 36"><path d="M18 3l16 29H2z" fill="#1b1200"/><path d="M18 13v9M18 26v2" stroke="#ffb300" stroke-width="3.5" stroke-linecap="round"/></svg>`;

/* ---------- Sprache und Ton ---------- */
let voice = null, actx = null;
function pickVoice() {
  const vs = speechSynthesis.getVoices();
  voice = vs.find(v => v.lang === 'de-AT') || vs.find(v => v.lang === 'de-DE') || vs.find(v => /^de/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
/* Android-App (Capacitor): native Sprachausgabe, Spracherkennung und Bildschirm-an */
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const plug = n => { const C = window.Capacitor; if (!C) return null; return (C.Plugins && C.Plugins[n]) || (C.registerPlugin ? C.registerPlugin(n) : null); };
function say(t, force) {
  if (!S.voice && !force) return;
  if (NATIVE && plug('TextToSpeech')) { plug('TextToSpeech').speak({ text: t, lang: 'de-DE', rate: 1.0, volume: 1.0, queueStrategy: 1 }).catch(() => {}); return; }
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(t);
  u.lang = voice ? voice.lang : 'de-DE'; if (voice) u.voice = voice; u.rate = 1.02;
  speechSynthesis.speak(u);
}
function unlockAudio() {
  try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {}
  if ('speechSynthesis' in window && !unlockAudio.done) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); unlockAudio.done = true; }
}
function beep(n = 2) {
  if (!S.voice || !actx) return;
  for (let i = 0; i < n; i++) {
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.22;
    o.frequency.value = 1150; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.18);
  }
}
let toastT;
function toast(t, ms = 3200) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true, ms); }

/* ---------- Zustand ---------- */
let map, me = null, prevP = null, meMarker, destMarker, dest = null, route = null, nav = false, follow = true;
let sim = null, lastIdx = 0, offCount = 0, lastReroute = 0, stepIdx = 0, announced = {}, quietStart = false;
let wakeLock = null, lastTrafficCheck = 0, busy = false, curStyle = null, darkFailed = false;
const camsAll = new Map(); let lastCamFetch = null; const warned = new Set(); const jamWarned = new Set();

/* ---------- Karte ---------- */
function isNight() {
  if (S.night === 'day') return false;
  if (S.night === 'night') return true;
  const p = me ? me.p : LS.get('last', [16.37, 48.21]), d = new Date();
  const day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
  const decl = -23.44 * Math.cos(rad(360 / 365 * (day + 10)));
  const ha = (d.getUTCHours() + d.getUTCMinutes() / 60 - 12) * 15 + p[0];
  const el = deg(Math.asin(Math.sin(rad(p[1])) * Math.sin(rad(decl)) + Math.cos(rad(p[1])) * Math.cos(rad(decl)) * Math.cos(rad(ha))));
  return el < -2;
}
function applyTheme() {
  const night = isNight();
  const want = night && !darkFailed ? 'night' : 'day';
  $('#map').classList.toggle('invert', night && darkFailed);
  document.body.classList.toggle('light', !night);
  const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.setAttribute('content', night ? '#0f1720' : '#ffffff');
  if (curStyle !== want) { curStyle = want; map.setStyle(STYLES[want], { diff: false }); }
}
const empty = { type: 'FeatureCollection', features: [] };
function addLayers() {
  for (const id of ['walk', 'alts', 'route', 'jams', 'cams']) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: empty });
  const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 10, a, 17, b];
  map.addLayer({ id: 'walk', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7b4dff', 'line-width': w(3, 7), 'line-dasharray': [0.2, 2] } });
  map.addLayer({ id: 'alts-case', type: 'line', source: 'alts', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#5a6875', 'line-width': w(7, 18) } });
  map.addLayer({ id: 'alts', type: 'line', source: 'alts', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#a9b8c6', 'line-width': w(4, 12) } });
  map.addLayer({ id: 'route-case', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0a3a8c', 'line-width': w(7, 20) } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#2f86ff', 'line-width': w(4, 13) } });
  map.addLayer({ id: 'jams', type: 'line', source: 'jams', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['match', ['get', 'cat'], 'ROAD_CLOSURE', '#222', 'ROAD_WORK', '#ff9800', '#e53935'], 'line-width': w(4, 13) } });
  map.addLayer({ id: 'cams', type: 'symbol', source: 'cams', layout: {
    'icon-image': ['concat', ['case', ['==', ['get', 'sc'], 1], 'sc', 'cam'], ['case', ['>', ['get', 'max'], 0], ['concat', '-', ['to-string', ['get', 'max']]], '']],
    'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.55, 13, 0.8, 16, 1], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  drawRoute(); drawAlts(); drawCams(); applyTraffic(); applyMapType();
}
const BM = (layer, ext) => [`https://mapsneu.wien.gv.at/basemap/${layer}/normal/google3857/{z}/{y}/{x}.${ext}`];
const AT_BOUNDS = [9.3, 46.3, 17.3, 49.1];
function applyMapType() {
  if (!map.getLayer('alts-case')) return;
  for (const id of ['b3d', 'satlbl', 'sat']) { if (map.getLayer(id)) map.removeLayer(id); }
  for (const id of ['satlbl', 'sat']) { if (map.getSource(id)) map.removeSource(id); }
  const sat = S.mapType === 'sat';
  if (sat) {
    map.addSource('sat', { type: 'raster', tileSize: 256, maxzoom: 19, bounds: AT_BOUNDS, tiles: BM('bmaporthofoto30cm', 'jpeg'), attribution: 'Luftbild © basemap.at' });
    map.addLayer({ id: 'sat', type: 'raster', source: 'sat' }, map.getLayer('tt-flow') ? 'tt-flow' : 'alts-case');
    if (S.hybrid) {
      map.addSource('satlbl', { type: 'raster', tileSize: 256, maxzoom: 19, bounds: AT_BOUNDS, tiles: BM('bmapoverlay', 'png') });
      map.addLayer({ id: 'satlbl', type: 'raster', source: 'satlbl' }, map.getLayer('tt-flow') ? 'tt-flow' : 'alts-case');
    }
  }
  // 3D-Gebäude: eingebaute Ebenen nutzen, sonst eigene anlegen
  const own = map.getStyle().layers.filter(l => l.type === 'fill-extrusion' && l.id !== 'b3d');
  own.forEach(l => map.setLayoutProperty(l.id, 'visibility', S.b3d && !sat ? 'visible' : 'none'));
  const vsrc = Object.entries(map.getStyle().sources).find(([, v]) => v.type === 'vector');
  if (S.b3d && (sat || !own.length) && vsrc) {
    map.addLayer({ id: 'b3d', type: 'fill-extrusion', source: vsrc[0], 'source-layer': 'building', minzoom: 14,
      paint: { 'fill-extrusion-color': isNight() ? '#3a4654' : '#d9d4cc', 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': sat ? 0.55 : 0.85 } }, 'alts-case');
  }
  $('#mapMenu') && $('#mapMenu').querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === S.mapType));
  $('#mHybrid').checked = S.hybrid; $('#mB3d').checked = S.b3d; $('#mHybridRow').hidden = !sat;
}
function applyTraffic() {
  if (!map.getLayer('route-case')) return;
  for (const id of ['tt-flow', 'tt-inc']) { if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); }
  const on = !!(S.key && S.traffic);
  $('#btnTraffic').classList.toggle('on', on);
  if (!on) return;
  const k = encodeURIComponent(S.key);
  map.addSource('tt-flow', { type: 'raster', tileSize: 256, tiles: [`https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${k}&tileSize=256`] });
  map.addSource('tt-inc', { type: 'raster', tileSize: 256, tiles: [`https://api.tomtom.com/traffic/map/4/tile/incidents/s3/{z}/{x}/{y}.png?key=${k}&tileSize=256`] });
  map.addLayer({ id: 'tt-flow', type: 'raster', source: 'tt-flow', paint: { 'raster-opacity': 0.85 } }, 'alts-case');
  map.addLayer({ id: 'tt-inc', type: 'raster', source: 'tt-inc' }, 'alts-case');
}
function drawRoute() {
  const src = map && map.getSource('route'); if (!src) return;
  src.setData(route ? { type: 'Feature', geometry: { type: 'LineString', coordinates: route.coords } } : empty);
  map.getSource('jams').setData(route && route.jams.length ? { type: 'FeatureCollection', features: route.jams.map(j => ({ type: 'Feature', properties: { cat: j.cat }, geometry: { type: 'LineString', coordinates: route.coords.slice(j.a, j.b + 1) } })) } : empty);
}
function drawCams() {
  const src = map && map.getSource('cams'); if (!src) return;
  const f = !S.cams ? [] : [...camsAll.values()].map(c => ({ type: 'Feature', properties: { max: parseMax(c.max) || 0, sc: 0 }, geometry: { type: 'Point', coordinates: c.p } }));
  if (S.cams && route && route.sc) for (const x of route.sc) f.push({ type: 'Feature', properties: { max: x.max || 0, sc: 1 }, geometry: { type: 'Point', coordinates: pointAt(route, x.a).p } });
  src.setData({ type: 'FeatureCollection', features: f });
}
/* Blitzer-Symbol: schwarze Kamera, daneben rundes Tempo-Schild */
function camIcon(id) {
  const m = id.match(/^(cam|sc)(?:-(\d+))?$/); if (!m) return null;
  const sc = m[1] === 'sc', max = m[2] ? +m[2] : 0, k = 2;
  const W = (max ? 66 : 36) * k, H = 34 * k, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.scale(k, k);
  const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 3; g.shadowOffsetY = 1;
  rr(2, 4, 32, 26, 6); g.fillStyle = sc ? '#0a5aa8' : '#ffffff'; g.fill(); g.shadowColor = 'transparent';
  rr(4.5, 6.5, 27, 21, 4); g.fillStyle = '#111'; g.fill();
  g.fillStyle = '#ffd600'; g.fillRect(7, 9, 6, 3);
  g.beginPath(); g.arc(19, 17, 7, 0, 7); g.fillStyle = '#fff'; g.fill();
  g.beginPath(); g.arc(19, 17, 5, 0, 7); g.fillStyle = '#1d2b3a'; g.fill();
  g.beginPath(); g.arc(17.5, 15.5, 1.6, 0, 7); g.fillStyle = '#9fc4ff'; g.fill();
  if (sc) { g.fillStyle = '#fff'; g.font = 'bold 7px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('SC', 9.5, 25.5); }
  if (max) {
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 3; g.shadowOffsetY = 1;
    g.beginPath(); g.arc(50, 17, 15, 0, 7); g.fillStyle = '#fff'; g.fill(); g.shadowColor = 'transparent';
    g.beginPath(); g.arc(50, 17, 12.2, 0, 7); g.lineWidth = 4.6; g.strokeStyle = '#d32f2f'; g.stroke();
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${max >= 100 ? 9 : 12}px system-ui,sans-serif`; g.fillText(String(max), 50, 17.5);
  }
  return { width: W, height: H, data: new Uint8Array(g.getImageData(0, 0, W, H).data.buffer) };
}

/* ---------- Suche ---------- */
let searchT, searchSeq = 0;
function photonLabel(f) {
  const p = f.properties, street = [p.street, p.housenumber].filter(Boolean).join(' ');
  const title = p.name || street || p.city || 'Ort';
  const sub = [p.name && street ? street : '', [p.postcode, p.city || p.town || p.village].filter(Boolean).join(' '), p.country].filter(Boolean).join(', ');
  return { name: title, sub, p: f.geometry.coordinates };
}
async function search(q) {
  const seq = ++searchSeq, box = $('#results');
  const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m) { showResults([{ name: 'Koordinaten', sub: q, p: [+m[2], +m[1]] }]); return; }
  try {
    const bias = me ? `&lat=${me.p[1]}&lon=${me.p[0]}` : '';
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lang=de&limit=7${bias}`);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json(); if (seq !== searchSeq) return;
    showResults(j.features.map(photonLabel));
  } catch (e) {
    if (seq !== searchSeq) return;
    box.hidden = false; box.innerHTML = `<div class="empty">Suche gerade nicht möglich${navigator.onLine ? '' : ' (offline)'}.</div>`;
  }
}
let lastResults = [];
function showResults(list) {
  lastResults = list; const box = $('#results'); box.hidden = false;
  box.innerHTML = list.length ? list.map((r, i) => `<button data-i="${i}"><b>${esc(r.name)}</b><span>${esc(r.sub)}${me ? ' · ' + esc(fmtD(dist(me.p, r.p))) : ''}</span></button>`).join('')
    : '<div class="empty">Nichts gefunden.</div>';
}
function showRecent() {
  const rec = LS.get('recent', []), home = LS.get('home', null), list = (home ? [{ ...home, name: 'Zuhause', sub: home.name }] : []).concat(favs().map(f => ({ ...f, name: '★ ' + f.label, sub: f.name })), rec);
  if (list.length) showResults(list); else $('#results').hidden = true;
}
function renderQuick() {
  const home = LS.get('home', null), rec = LS.get('recent', []).slice(0, 6);
  const pk = LS.get('parked', null);
  const items = (pk ? [{ park: true }] : []).concat(home ? [{ ...home, home: true }] : [], favs().map(f => ({ ...f, fav: true })), rec, [{ parkHere: true }, { stats: true }]);
  $('#quick').innerHTML = items.map((r, i) => `<button data-i="${i}" class="${r.home ? 'home' : r.fav ? 'fav' : r.park ? 'park' : (r.parkHere || r.stats) ? 'tool' : ''}">${r.park ? '<i>P</i> Zum Auto' + (me ? ' · ' + esc(fmtD(dist(me.p, pk.p))) : '') : r.parkHere ? '<i>P</i> Hier geparkt' : r.stats ? 'Fahrten' : r.home ? ICON_HOME + 'Nach Hause' : r.fav ? (/^arbeit$/i.test(r.label) ? ICON_WORK : ICON_STAR) + esc(r.label) : esc(r.name)}</button>`).join('');
  $('#quick').onclick = e => { const b = e.target.closest('button'); if (!b) return; const it = items[+b.dataset.i];
    if (it.park) goParked(); else if (it.parkHere) { if (me) setParked(me.p); else toast('Noch kein GPS'); } else if (it.stats) openStats(); else chooseDest(it); };
}
function remember(d) {
  const rec = LS.get('recent', []).filter(r => dist(r.p, d.p) > 30);
  rec.unshift({ name: d.name, sub: d.sub || '', p: d.p }); LS.set('recent', rec.slice(0, 10)); renderQuick();
}

const ICON_HOME = '<svg class="qi" viewBox="0 0 24 24"><path d="M3 11.5L12 4l9 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.5 10v10h5v-6h3v6h5V10" fill="currentColor"/></svg>';
const ICON_WORK = '<svg class="qi" viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="13" rx="2.5" fill="currentColor"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12.5h18" stroke="var(--qbg,#fff1c7)" stroke-width="1.6"/></svg>';
const ICON_STAR = '<svg class="qi" viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor"/></svg>';
/* Fahrzeug-Symbole (von oben, Front zeigt nach oben) */
const PUCKS = { arrow: 'Pfeil', van: 'Van schwarz', white: 'Auto weiß', red: 'Auto rot', sport: 'Sportwagen gelb' };
function puckSVG(k) {
  const halo = '<circle cx="26" cy="26" r="24" fill="#2f86ff2e"/>';
  if (k === 'van') return `<svg viewBox="0 0 52 52">${halo}
    <rect x="12" y="12" width="4" height="3" rx="1" fill="#111"/><rect x="36" y="12" width="4" height="3" rx="1" fill="#111"/>
    <rect x="15" y="4" width="22" height="44" rx="5" fill="#141414" stroke="#fff" stroke-width="1.6"/>
    <rect x="17" y="5.2" width="4" height="1.8" rx=".9" fill="#fff"/><rect x="31" y="5.2" width="4" height="1.8" rx=".9" fill="#fff"/>
    <path d="M17.5 10h17l-1.5 6h-14z" fill="#6f8fae"/>
    <rect x="18" y="17.5" width="16" height="27" rx="2" fill="#262626"/>
    <path d="M20 19v24M32 19v24" stroke="#4a4a4a" stroke-width="1.2"/>
    <rect x="19" y="45.2" width="14" height="1.8" rx=".9" fill="#d32f2f"/></svg>`;
  if (k === 'white' || k === 'red' || k === 'sport') {
    const c = { white: ['#f4f4f4', '#555'], red: ['#d32f2f', '#fff'], sport: ['#ffcc00', '#222'] }[k];
    const len = k === 'sport' ? 34 : 38, y0 = 26 - len / 2, w = k === 'sport' ? 21 : 20, x0 = 26 - w / 2;
    return `<svg viewBox="0 0 52 52">${halo}
      <rect x="${x0 - 2.5}" y="${y0 + 10}" width="3" height="2.5" rx="1" fill="${c[0]}" stroke="${c[1]}" stroke-width=".6"/><rect x="${x0 + w - .5}" y="${y0 + 10}" width="3" height="2.5" rx="1" fill="${c[0]}" stroke="${c[1]}" stroke-width=".6"/>
      <rect x="${x0}" y="${y0}" width="${w}" height="${len}" rx="${k === 'sport' ? 8 : 6}" fill="${c[0]}" stroke="${c[1]}" stroke-width="1.6"/>
      <rect x="${x0 + 2}" y="${y0 + 1.2}" width="4" height="1.8" rx=".9" fill="#fff8c0"/><rect x="${x0 + w - 6}" y="${y0 + 1.2}" width="4" height="1.8" rx=".9" fill="#fff8c0"/>
      <path d="M${x0 + 2.5} ${y0 + 13}h${w - 5}l-2 ${k === 'sport' ? 6 : 5}h${-(w - 9)}z" fill="#3b4f63"/>
      <rect x="${x0 + 4}" y="${y0 + (k === 'sport' ? 19 : 18)}" width="${w - 8}" height="${k === 'sport' ? 7 : 10}" rx="2" fill="${k === 'white' ? '#e2e2e2' : c[0]}" stroke="${c[1]}" stroke-width=".5" opacity=".95"/>
      <path d="M${x0 + 4} ${y0 + len - 7}h${w - 8}l1.5 3h${-(w - 5)}z" fill="#3b4f63"/>
      <rect x="${x0 + 2}" y="${y0 + len - 2.6}" width="4" height="1.6" rx=".8" fill="#d32f2f"/><rect x="${x0 + w - 6}" y="${y0 + len - 2.6}" width="4" height="1.6" rx=".8" fill="#d32f2f"/></svg>`;
  }
  return `<svg viewBox="0 0 52 52">${halo}<path d="M26 8l12 32-12-6.5L14 40z" fill="#2f86ff" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/></svg>`;
}
function setPuck(k) {
  S.puck = PUCKS[k] ? k : 'arrow'; saveS();
  if (meMarker) meMarker.getElement().innerHTML = puckSVG(S.puck);
  renderPuckChoice();
}
function renderPuckChoice() {
  const box = $('#puckChoice'); if (!box) return;
  box.innerHTML = Object.entries(PUCKS).map(([k, l]) => `<button data-k="${k}" class="${k === S.puck ? 'on' : ''}">${puckSVG(k)}<span>${esc(l)}</span></button>`).join('');
}
/* ---------- Routing ---------- */
async function getRoutes(pts, alt) {
  alt = alt && pts.length === 2;
  if (S.key) { try { return await routeTT(pts, alt); } catch (e) { console.warn(e); toast('TomTom gerade nicht erreichbar, nehme Route ohne Verkehr'); } }
  return routeOSRM(pts, alt);
}
const routePts = from => [from, ...stops.map(x => x.p), dest.p];
const getRoute = async from => (await getRoutes(routePts(from), false))[0];
const LANE_TT = { STRAIGHT: 0, SLIGHT_RIGHT: 45, RIGHT: 90, SHARP_RIGHT: 135, RIGHT_U_TURN: 180, SLIGHT_LEFT: -45, LEFT: -90, SHARP_LEFT: -135, LEFT_U_TURN: 180 };
const LANE_OS = { uturn: 180, 'sharp right': 135, right: 90, 'slight right': 45, straight: 0, 'slight left': -45, left: -90, 'sharp left': -135, none: 0 };
function runs(vals) { const out = []; vals.forEach((v, i) => { const l = out[out.length - 1]; if (l && l.kmh === v) l.b = i + 1; else out.push({ a: i, b: i + 1, kmh: v }); }); return out.filter(x => x.kmh != null); }
function limitAt(r, i) { if (!r.limits) return undefined; for (const x of r.limits) { if (i >= x.a && i < x.b) return x.kmh; if (x.a > i) break; } return undefined; }
function viaName(r) {
  const len = {};
  r.steps.forEach((st, k) => { const nx = r.steps[k + 1]; if (!st.street || !nx) return; len[st.street] = (len[st.street] || 0) + r.cum[nx.i] - r.cum[st.i]; });
  const top = Object.entries(len).sort((a, b) => b[1] - a[1]).slice(0, 2).map(e => e[0]);
  return top.join(', ');
}
const TTA = { STRAIGHT: 0, KEEP_RIGHT: 30, BEAR_RIGHT: 45, TURN_RIGHT: 90, SHARP_RIGHT: 135, KEEP_LEFT: -30, BEAR_LEFT: -45, TURN_LEFT: -90, SHARP_LEFT: -135, MAKE_UTURN: 180, TRY_MAKE_UTURN: 180, MOTORWAY_EXIT_RIGHT: 30, MOTORWAY_EXIT_LEFT: -30, TAKE_EXIT: 30 };
function ttIcon(m) { if (/^(ARRIVE|WAYPOINT)/.test(m)) return 'arr'; if (m === 'DEPART') return 'dep'; if (/^ROUNDABOUT/.test(m)) return 'rb'; return TTA[m] ?? 0; }
async function routeTT(pts, alt) {
  const base = `https://api.tomtom.com/routing/1/calculateRoute/${pts.map(p => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join(':')}/json?key=${encodeURIComponent(S.key)}&traffic=true&travelMode=car&routeType=fastest&instructionsType=text&language=de-DE&sectionType=traffic${S.avoidMw ? '&avoid=motorways' : ''}${alt ? '&maxAlternatives=2' : ''}`;
  let res = await fetch(base + '&sectionType=speedLimit&sectionType=lanes');
  if (!res.ok) res = await fetch(base);
  if (!res.ok) throw new Error('TomTom ' + res.status);
  return (await res.json()).routes.map(ttParse);
}
function ttParse(rt) {
  const coords = rt.legs.flatMap(l => l.points.map(p => [p.longitude, p.latitude]));
  const steps = (rt.guidance && rt.guidance.instructions || []).map(x => {
    let m = ttIcon(x.maneuver || ''); if (/^WAYPOINT/.test(x.maneuver || '')) m = 'wp';
    return { i: Math.min(x.pointIndex || 0, coords.length - 1), text: x.message || '', m, exit: x.roundaboutExitNumber, street: x.street || (x.roadNumbers || [])[0] || '', silent: m === 'dep' };
  });
  const jams = (rt.sections || []).filter(s => s.sectionType === 'TRAFFIC').map(s => ({ a: s.startPointIndex, b: s.endPointIndex, cat: s.simpleCategory || 'JAM', delay: s.delayInSeconds || 0 }));
  const secs = rt.sections || [];
  const limits = secs.filter(s => s.sectionType === 'SPEED_LIMIT' && s.maxSpeedLimitInKmh).map(s => ({ a: s.startPointIndex, b: s.endPointIndex, kmh: s.maxSpeedLimitInKmh })).sort((a, b) => a.a - b.a);
  const laneSecs = secs.filter(s => s.sectionType === 'LANES' && Array.isArray(s.lanes));
  for (const st of steps) {
    if (typeof st.m !== 'number' && st.m !== 'rb') continue;
    const ls = laneSecs.find(s => s.startPointIndex <= st.i && s.endPointIndex >= st.i - 2 && s.endPointIndex <= st.i + 3);
    if (ls) st.lanes = ls.lanes.map(l => ({ a: LANE_TT[l.follow || (l.directions || [])[0]] ?? 0, ok: !!l.follow }));
  }
  return prepRoute({ coords, time: rt.summary.travelTimeInSeconds, delay: rt.summary.trafficDelayInSeconds || 0, steps, jams, limits: limits.length ? limits : null, src: 'TomTom' });
}
const ORD = ['', 'erste', 'zweite', 'dritte', 'vierte', 'fünfte', 'sechste', 'siebte', 'achte'];
const DIR = { right: ['Biegen Sie rechts ab', 90], left: ['Biegen Sie links ab', -90], 'slight right': ['Halten Sie sich leicht rechts', 45], 'slight left': ['Halten Sie sich leicht links', -45],
  'sharp right': ['Biegen Sie scharf rechts ab', 135], 'sharp left': ['Biegen Sie scharf links ab', -135], straight: ['Fahren Sie geradeaus weiter', 0], uturn: ['Wenden Sie', 180] };
function osrmText(st) {
  const m = st.maneuver, ty = m.type, mod = m.modifier || 'straight', nm = st.name || st.ref || '', on = nm ? ` auf ${nm}` : '';
  const dest = st.destinations ? ` Richtung ${st.destinations.split(':').pop().split(',')[0].trim()}` : '';
  const left = mod.includes('left'), side = left ? 'links' : 'rechts', d = DIR[mod] || DIR.straight;
  switch (ty) {
    case 'depart': return { text: `Fahren Sie los${on}`, m: 'dep', silent: true, street: nm };
    case 'arrive': return { text: 'Sie haben Ihr Ziel erreicht', m: 'arr', street: '' };
    case 'roundabout': case 'rotary': { const n = m.exit || 1; return { text: `Nehmen Sie im Kreisverkehr die ${ORD[n] || n + '.'} Ausfahrt${on}`, m: 'rb', exit: n, street: nm }; }
    case 'exit roundabout': case 'exit rotary': return null;
    case 'on ramp': return { text: `Nehmen Sie die Auffahrt${dest || on}`, m: d[1], street: nm };
    case 'off ramp': return { text: `Nehmen Sie die Ausfahrt ${side}${dest || on}`, m: left ? -30 : 30, street: nm };
    case 'fork': return { text: `Halten Sie sich an der Gabelung ${side}${dest || on}`, m: left ? -30 : 30, street: nm };
    case 'merge': return { text: `Fädeln Sie sich ein${on}`, m: d[1] / 2, street: nm, silent: true };
    case 'new name': case 'continue': case 'notification':
      if (mod === 'straight') return { text: `Weiter${on}`, m: 0, silent: true, street: nm };
      return { text: d[0] + on, m: d[1], street: nm };
    default: return { text: d[0] + on, m: d[1], street: nm };
  }
}
async function routeOSRM(pts, alt) {
  const base = `https://router.project-osrm.org/route/v1/driving/${pts.map(p => p[0].toFixed(6) + ',' + p[1].toFixed(6)).join(';')}?overview=full&geometries=geojson&steps=true${alt ? '&alternatives=2' : ''}`;
  const tries = [];
  for (const ann of ['&annotations=true', '']) { if (S.avoidMw) tries.push(base + ann + '&exclude=motorway'); tries.push(base + ann); }
  let res;
  for (const u of tries) { try { res = await fetch(u); if (res.ok) break; } catch (e) { res = null; } }
  if (!res) throw new Error('Kein Netz zum Routenserver');
  if (!res.ok) throw new Error('Route ' + res.status);
  const j = await res.json(); if (j.code !== 'Ok') throw new Error(j.message || j.code);
  return j.routes.map(osrmParse);
}
function osrmParse(rt) {
  const coords = rt.geometry.coordinates, steps = []; let k = 0;
  rt.legs.forEach((leg, li) => {
    const last = li === rt.legs.length - 1;
    for (const st of leg.steps) {
      const loc = st.maneuver.location; let bi = k, bd = 1e12;
      for (let i = k; i < coords.length; i++) { const d = dist(coords[i], loc); if (d < bd) { bd = d; bi = i; } if (d < 1) break; }
      k = bi; let x = osrmText(st); if (!x) continue;
      if (st.maneuver.type === 'arrive' && !last) x = { text: 'Sie haben Ihren Zwischenstopp erreicht', m: 'wp', street: '' };
      if (st.maneuver.type === 'depart' && li > 0) x.silent = true;
      const it = st.intersections && st.intersections[0];
      if (it && Array.isArray(it.lanes) && it.lanes.length > 1) x.lanes = it.lanes.map(l => ({ a: LANE_OS[(l.indications || [])[0]] ?? 0, ok: !!l.valid }));
      steps.push({ i: bi, ...x });
    }
  });
  const ms = rt.legs.flatMap(l => (l.annotation && l.annotation.maxspeed) || []);
  const limits = ms.length ? runs(ms.map(m => m && m.speed ? Math.round(m.unit === 'mph' ? m.speed * 1.609 : m.speed) : null)) : null;
  return prepRoute({ coords, time: rt.duration, delay: 0, steps, jams: [], limits, src: 'OSRM' });
}

/* ---------- Blitzer (OpenStreetMap) ---------- */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
async function overpass(q) {
  for (const u of OVERPASS) {
    try { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) }); if (r.ok) return (await r.json()).elements || []; } catch (e) {}
  }
  return null;
}
function addCams(els) {
  for (const e of els) if (e.lat != null) camsAll.set(e.id, { id: e.id, p: [e.lon, e.lat], max: (e.tags && e.tags.maxspeed) || '' });
  const keep = [...camsAll.values()].slice(-3000); camsAll.clear(); keep.forEach(c => camsAll.set(c.id, c));
  LS.set('cams', keep); drawCams();
}
async function camsForRoute(r) {
  if (!S.cams) return;
  const boxes = []; let start = 0;
  while (start < r.coords.length - 1) {
    let w = 180, s = 90, e = -180, n = -90, i = start;
    for (; i < r.coords.length; i++) { const [x, y] = r.coords[i]; w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); if (r.cum[i] - r.cum[start] > 15000) break; }
    boxes.push(`${(s - .001).toFixed(5)},${(w - .0015).toFixed(5)},${(n + .001).toFixed(5)},${(e + .0015).toFixed(5)}`); start = i;
  }
  const all = await overpass(`[out:json][timeout:25];(${boxes.map(b => `node["highway"="speed_camera"](${b});rel["enforcement"~"^(average_speed|section_control)$"](${b});`).join('')});out body;>;out skel qt;`);
  if (!all || r !== route) return;
  const nodes = new Map(all.filter(e => e.type === 'node').map(e => [e.id, e]));
  const rels = all.filter(e => e.type === 'relation');
  const els = all.filter(e => e.type === 'node' && e.tags && e.tags.highway === 'speed_camera');
  addCams(els);
  r.sc = [];
  for (const x of rels) {
    const ms = (x.members || []).filter(m => m.type === 'node' && nodes.has(m.ref));
    const fm = ms.find(m => m.role === 'from') || ms.find(m => m.role === 'device') || ms[0], tm = ms.find(m => m.role === 'to') || ms[ms.length - 1];
    if (!fm || !tm || fm === tm) continue;
    const pf = [nodes.get(fm.ref).lon, nodes.get(fm.ref).lat], pt = [nodes.get(tm.ref).lon, nodes.get(tm.ref).lat];
    const A = locate(r, pf, 0, true), B = locate(r, pt, 0, true);
    if (A.d > 80 || B.d > 80 || B.s - A.s < 300) continue;
    r.sc.push({ id: x.id, a: A.s, b: B.s, max: parseMax(x.tags && x.tags.maxspeed) || null, name: (x.tags && x.tags.name) || '' });
  }
  r.sc.sort((p, q) => p.a - q.a);
  drawCams();
  r.cams = els.map(e => { const p = [e.lon, e.lat], L = locate(r, p, 0, true); return { id: e.id, p, s: L.s, d: L.d, max: (e.tags && e.tags.maxspeed) || '' }; })
    .filter(c => c.d < 50).sort((a, b) => a.s - b.s);
}
async function camsAround(p) {
  if (!S.cams || (lastCamFetch && dist(lastCamFetch, p) < 2500)) return;
  lastCamFetch = p;
  const els = await overpass(`[out:json][timeout:20];node["highway"="speed_camera"](around:6000,${p[1]},${p[0]});out body;`);
  if (els) addCams(els); else lastCamFetch = null;
}
LS.get('cams', []).forEach(c => camsAll.set(c.id, c));

/* ---------- Warnungen ---------- */
const alertsOn = {};
function showAlerts() {
  $('#alerts').innerHTML = Object.values(alertsOn).map(a => `<div class="alert ${a.cls || ''}">${a.icon}<div>${esc(a.title)}<small>${esc(a.sub)}</small></div></div>`).join('');
}
function checkCams(s) {
  if (!S.cams || !me) { delete alertsOn.cam; return; }
  const v = Math.max(me.speed || 0, 8), warnD = v > 22 ? 800 : v > 14 ? 500 : 300;
  let hit = null;
  if (nav && route) {
    for (const c of route.cams) { const d = c.s - s; if (d > -15 && d < warnD) { hit = { c, d: Math.max(0, d) }; break; } if (d >= warnD) break; }
  } else if (me.heading != null && (me.speed || 0) > 2) {
    for (const c of camsAll.values()) { const d = dist(me.p, c.p); if (d < warnD && angDiff(bearing(me.p, c.p), me.heading) < 30 && (!hit || d < hit.d)) hit = { c, d }; }
  }
  if (hit) {
    alertsOn.cam = { icon: CAM_SVG, title: `Blitzer in ${fmtD(hit.d)}`, sub: hit.c.max ? `Erlaubt: ${hit.c.max} km/h` : 'Tempo prüfen' };
    if (!warned.has(hit.c.id)) { warned.add(hit.c.id); beep(2); say('Achtung, Blitzer' + (hit.c.max ? `, ${hit.c.max}` : '')); }
  } else delete alertsOn.cam;
}
let scIn = null;
function checkSection(s) {
  delete alertsOn.sc;
  if (!nav || !route || !route.sc || !route.sc.length) return;
  const x = route.sc.find(z => s < z.b && s > z.a - 1000);
  if (!x) { if (scIn) { scIn = null; } return; }
  const lim = x.max ? `erlaubt ${x.max} km/h` : 'Tempolimit beachten';
  if (s < x.a) {
    alertsOn.sc = { icon: CAM_SVG, title: `Section Control in ${fmtD(x.a - s)}`, sub: lim };
    if (!warned.has('sc' + x.id)) { warned.add('sc' + x.id); beep(2); say(`Achtung, Section Control ${spokenDist(x.a - s).toLowerCase()}` + (x.max ? `, erlaubt ${x.max}` : '')); }
    return;
  }
  if (!scIn || scIn.id !== x.id) { scIn = { id: x.id, s0: s, t0: Date.now() }; say('Beginn Section Control' + (x.max ? `, erlaubt ${x.max}` : '')); }
  const dt = (Date.now() - scIn.t0) / 1000, avg = dt > 5 ? Math.round((s - scIn.s0) / dt * 3.6) : null;
  const over = x.max && avg && avg > x.max;
  alertsOn.sc = { cls: over ? '' : 'sc', icon: CAM_SVG, title: `Section Control, noch ${fmtD(x.b - s)}`, sub: (avg ? `Ø ${avg} km/h · ` : '') + lim };
  if (x.b - s < 60 && !warned.has('sce' + x.id)) { warned.add('sce' + x.id); say('Ende Section Control' + (avg ? `, Durchschnitt ${avg}` : '')); }
}
function checkJams(s) {
  delete alertsOn.jam;
  if (!nav || !route || !route.jams.length) return;
  for (const j of route.jams) {
    const a = route.cum[j.a] - s, b = route.cum[j.b] - s;
    if (b < 0 || a > 3000) continue;
    const what = j.cat === 'ROAD_CLOSURE' ? 'Straßensperre' : j.cat === 'ROAD_WORK' ? 'Baustelle' : 'Stau', min = Math.round(j.delay / 60);
    alertsOn.jam = { cls: 'jam', icon: JAM_SVG, title: a > 0 ? `${what} in ${fmtD(a)}` : `${what} auf ${fmtD(b)}`, sub: min ? `ca. ${min} min Verzögerung` : 'Langsam fahren' };
    const key = j.a + ':' + j.b;
    if (!jamWarned.has(key) && a > 0) { jamWarned.add(key); say(`Achtung, ${what} ${spokenDist(a).toLowerCase()}` + (min ? `, etwa ${min} Minuten Verzögerung` : '')); }
    break;
  }
}

/* ---------- Ziel und Vorschau ---------- */
let stops = [], stopMarkers = [], addingStop = false;
const pinSVG = (c, n) => `<svg viewBox="0 0 34 44" width="34" height="44"><path d="M17 1C8 1 1 8 1 17c0 12 16 26 16 26s16-14 16-26C33 8 26 1 17 1z" fill="${c}" stroke="#fff" stroke-width="2"/>${n ? `<text x="17" y="22" font-size="15" font-weight="800" text-anchor="middle" fill="#111" font-family="system-ui">${n}</text>` : '<circle cx="17" cy="17" r="6" fill="#fff"/>'}</svg>`;
function drawStops() {
  stopMarkers.forEach(m => m.remove());
  stopMarkers = stops.map((x, i) => { const el = document.createElement('div'); el.className = 'dest'; el.innerHTML = pinSVG('#ffb300', i + 1); return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(x.p).addTo(map); });
  $('#pStops').innerHTML = stops.map((x, i) => `<span class="chip">${i + 1}. ${esc(x.name)}<button data-i="${i}" aria-label="Stopp entfernen">✕</button></span>`).join('');
}
async function chooseDest(d) {
  $('#results').hidden = true; $('#q').blur(); unlockAudio();
  if (addingStop && dest) { addingStop = false; $('#q').placeholder = 'Wohin?'; $('#q').value = ''; stops.push({ name: d.name, sub: d.sub || '', p: d.p }); drawStops(); return computeRoutes(); }
  addingStop = false; $('#q').placeholder = 'Wohin?';
  dest = d; stops = []; drawStops(); remember(d);
  if (destMarker) destMarker.remove();
  const el = document.createElement('div'); el.className = 'dest'; el.innerHTML = pinSVG('#e53935');
  destMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(d.p).addTo(map);
  $('#pName').textContent = d.name;
  return computeRoutes();
}
async function computeRoutes() {
  const d = dest, from = me ? me.p : map.getCenter().toArray();
  if (!me) toast('Noch kein GPS, Route startet in der Kartenmitte');
  $('#pRoutes').innerHTML = '<div class="hint">Routen werden berechnet …</div>';
  routes = []; drawAlts(); setPanel('preview');
  try {
    const rs = (await getRoutes(routePts(from), true)).sort((a, b) => a.time - b.time); if (dest !== d) return;
    routes = rs; rs.forEach(r => r.via = viaName(r));
    pickRoute(0);
    follow = false; document.body.classList.remove('follow');
    const all = rs.flatMap(r => r.coords);
    const b = all.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(all[0], all[0]));
    map.fitBounds(b, { padding: { top: 90, bottom: $('#sheet').offsetHeight + 30, left: 40, right: 80 }, bearing: 0, pitch: 0, duration: 800 });
  } catch (e) {
    console.warn(e); $('#pRoutes').innerHTML = `<div class="hint">Keine Route gefunden.${navigator.onLine ? ' (' + esc(e && e.message || e) + ')' : ' Offline: Routen brauchen Internet.'}</div><button class="ghost" id="btnRetry">Nochmal versuchen</button>`;
    $('#btnRetry').onclick = () => computeRoutes();
  }
}
let routes = [];
function pickRoute(k) {
  if (!routes[k]) return;
  setRoute(routes[k]); drawAlts(); renderWx(); loadWeather(routes[k]);
  const best = routes[0].time;
  $('#pRoutes').innerHTML = routes.map((r, i) => {
    const extra = i === 0 ? 'Schnellste' : `+${fmtDur(r.time - best)}`;
    return `<button class="rt${r === route ? ' on' : ''}" data-k="${i}"><span class="rtT">${esc(fmtDur(r.time))}</span><span class="rtM">${esc(fmtD(r.len))} · Ankunft ${esc(fmtClock(new Date(Date.now() + r.time * 1000)))}${r.via ? ' · über ' + esc(r.via) : ''}</span><span class="rtX${i === 0 ? ' best' : ''}">${esc(extra)}</span>${r.delay > 60 ? `<span class="rtD">${esc(fmtDur(r.delay))} Stau</span>` : ''}</button>`;
  }).join('');
}
function drawAlts() {
  const src = map && map.getSource('alts'); if (!src) return;
  src.setData(nav ? empty : { type: 'FeatureCollection', features: routes.map((r, i) => r === route ? null : { type: 'Feature', properties: { k: i }, geometry: { type: 'LineString', coordinates: r.coords } }).filter(Boolean) });
}
function setRoute(r) {
  if (nav && route && route.wx && !r.wx) r.wx = route.wx.map(h => ({ ...h }));
  route = r; lastIdx = 0; stepIdx = 0; announced = {}; offCount = 0; jamWarned.clear();
  drawRoute(); camsForRoute(r);
}
function setPanel(which) {
  for (const id of ['idle', 'preview', 'navInfo']) $('#' + id).hidden = id !== which;
}
function cancelDest() {
  dest = null; route = null; routes = []; stops = []; addingStop = false; $('#q').placeholder = 'Wohin?'; drawStops(); drawRoute(); drawAlts(); drawCams(); if (destMarker) destMarker.remove(); destMarker = null; setPanel('idle'); $('#q').value = '';
  recenter();
}

/* ---------- Navigation ---------- */
async function startNav(simulate) {
  if (!route) return;
  unlockAudio(); nav = true; drawAlts(); document.body.classList.add('nav'); setPanel('navInfo'); $('#banner').hidden = false; $('#speed').hidden = false;
  warned.clear(); quietStart = false;
  try { if (NATIVE && plug('KeepAwake')) await plug('KeepAwake').keepAwake(); else if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  map.setPadding({ top: Math.round(window.innerHeight * 0.4), bottom: $('#sheet').offsetHeight, left: 0, right: 0 });
  recenter();
  say(`Los geht's. ${fmtD(route.len).replace('km', 'Kilometer').replace(' m', ' Meter')}, etwa ${fmtDur(route.time).replace('h', 'Stunden').replace('min', 'Minuten')}.`);
  lastTrafficCheck = Date.now();
  if (simulate) startSim(); else if (me) onPos(me.p, me.heading, me.speed, me.acc, false);
}
function stopNav(arrived) {
  nav = false; stopSim(); document.body.classList.remove('nav'); $('#banner').hidden = true; showLimit(undefined); for (const k in alertsOn) delete alertsOn[k]; showAlerts();
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  if (NATIVE && plug('KeepAwake')) plug('KeepAwake').allowSleep().catch(() => {});
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  if (arrived) { toast('Ziel erreicht'); if (!sim && trip) endTrip(); }
  cancelDest(); map.easeTo({ pitch: 0, bearing: 0, zoom: 15, duration: 600 });
}
function startSim() {
  stopSim(); let s = 0; const v = route.len > 30000 ? 30 : 15;
  sim = setInterval(() => {
    s += v; if (s > route.len) s = route.len;
    const q = pointAt(route, s); onPos(q.p, q.h, v, 5, true);
  }, 1000);
  toast('Probefahrt: die Fahrt wird simuliert');
}
function stopSim() { if (sim) clearInterval(sim); sim = null; }
async function reroute() {
  if (busy || !dest || !me) return; busy = true; lastReroute = Date.now(); say('Route wird neu berechnet');
  try { const r = await getRoute(me.p); if (nav) { setRoute(r); quietStart = false; } } catch (e) { toast('Neue Route gerade nicht möglich'); }
  busy = false;
}
async function trafficCheck(remain) {
  if (busy || !S.key || sim || !dest || !me) return; busy = true; lastTrafficCheck = Date.now();
  try {
    const r = (await routeTT(routePts(me.p), false))[0];
    if (nav) {
      const saved = remain - r.time;
      setRoute(r); quietStart = true;
      if (saved > 180) say(`Schnellere Route gefunden, spart etwa ${Math.round(saved / 60)} Minuten`);
    }
  } catch (e) {}
  busy = false;
}
function progress() {
  const r = route, L = locate(r, me.p, lastIdx);
  if (L.d > Math.max(45, (me.acc || 0) * 1.5)) { offCount++; if (offCount >= 3 && Date.now() - lastReroute > 10000 && !sim) reroute(); }
  else { offCount = 0; lastIdx = L.i; }
  const s = L.s, remain = r.len - s, frac = remain / r.len, tLeft = r.time * frac;
  while (stepIdx < r.steps.length && (r.cum[r.steps[stepIdx].i] <= s + 3 || r.steps[stepIdx].m === 'dep')) {
    if (r.steps[stepIdx].m === 'wp' && stops.length && !r.steps[stepIdx].passed) { r.steps[stepIdx].passed = true; stops.shift(); drawStops(); }
    stepIdx++;
  }
  const st = r.steps[stepIdx] || { text: 'Sie haben Ihr Ziel erreicht', m: 'arr', i: r.coords.length - 1 };
  const d = Math.max(0, r.cum[st.i] - s), f = fmtDist(d);
  $('#bIcon').innerHTML = iconSVG(st.m, st.exit);
  $('#bDist').innerHTML = `<b>${esc(f.v)}</b><span>${esc(f.u)}</span>`;
  $('#bText').textContent = st.m === 'wp' ? 'Zwischenstopp' : (st.street || st.text);
  const ln = st.lanes && d < 1200 && st.lanes.some(l => !l.ok) && st.lanes.some(l => l.ok) ? st.lanes : null;
  $('#lanes').hidden = !ln; if (ln) $('#lanes').innerHTML = ln.map(l => `<i class="${l.ok ? 'ok' : ''}">${iconSVG(l.a === 180 ? 180 : l.a)}</i>`).join('');
  showLimit(limitAt(r, lastIdx));
  const nx = r.steps[stepIdx + 1];
  if (nx && r.cum[nx.i] - r.cum[st.i] < 150 && !nx.silent) { $('#bNext').hidden = false; $('#bNext').innerHTML = 'danach ' + iconSVG(nx.m, nx.exit); } else $('#bNext').hidden = true;
  $('#nEta').textContent = fmtClock(new Date(Date.now() + tLeft * 1000));
  $('#nLeft').textContent = fmtDur(tLeft); $('#nDist').textContent = fmtD(remain);

  const v = Math.max(me.speed || 0, 8), far = v > 22 ? 1500 : v > 15 ? 700 : 350, now = Math.max(60, v * 6);
  const lvl = announced[stepIdx] || 0;
  if (quietStart) { announced[stepIdx] = d <= far ? 1 : 0; quietStart = false; }
  else if (!st.silent) {
    if (lvl < 1 && d <= far && d > now + v * 4) {
      say(st.m === 'arr' ? `${spokenDist(d)} erreichen Sie Ihr Ziel` : st.m === 'wp' ? `${spokenDist(d)} erreichen Sie Ihren Zwischenstopp` : `${spokenDist(d)} ${lf(st.text)}`); announced[stepIdx] = 1;
    } else if (lvl < 2 && d <= now) {
      let t = st.m === 'arr' || st.m === 'wp' ? st.text : `Jetzt ${lf(st.text)}`;
      if (nx && !nx.silent && r.cum[nx.i] - r.cum[st.i] < 150) t += `, und danach ${lf(nx.text)}`;
      say(t); announced[stepIdx] = 2;
    }
  }
  checkCams(s); checkJams(s); checkSection(s); checkWeather(s); showAlerts();
  if (remain < 25 || (st.m === 'arr' && d < 20)) { if ((announced[stepIdx] || 0) < 2) say('Sie haben Ihr Ziel erreicht'); stopNav(true); return; }
  if (S.key && Date.now() - lastTrafficCheck > 240000) trafficCheck(tLeft);
}

/* ---------- Position ---------- */
function onPos(p, heading, speed, acc, fromSim) {
  if (sim && !fromSim) return;
  if (heading == null || isNaN(heading)) heading = prevP && dist(prevP, p) > 4 ? bearing(prevP, p) : (me && me.heading);
  if (!prevP || dist(prevP, p) > 4) prevP = p;
  me = { p, heading: heading ?? null, speed: speed ?? 0, acc: acc ?? 0 };
  if (!meMarker) {
    const el = document.createElement('div'); el.className = 'me';
    el.innerHTML = puckSVG(S.puck);
    meMarker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(p).addTo(map);
    if (follow) map.jumpTo({ center: p, zoom: 15 });
  }
  meMarker.setLngLat(p); if (me.heading != null) meMarker.setRotation(me.heading);
  $('#speed b').textContent = Math.round((me.speed || 0) * 3.6);
  $('#gpsState').textContent = fromSim ? 'Probefahrt' : `GPS bereit · Genauigkeit ±${Math.round(acc || 0)} m`;
  if (nav && route) progress();
  else { camsAround(p); limitAround(p); checkCams(0); showAlerts(); checkOverspeed(); $('#speed').hidden = (me.speed || 0) < 1.5; }
  if (follow) camFollow();
  if (!fromSim && Date.now() - (onPos.saved || 0) > 60000) { onPos.saved = Date.now(); LS.set('last', p); }
  if (!fromSim) trackTrip(p, me.speed || 0, acc || 0, Date.now());
}
function camFollow() {
  if (!me) return;
  const o = { center: me.p, duration: 900, essential: true };
  if (nav) { o.pitch = 50; o.zoom = me.speed > 25 ? 15 : me.speed > 14 ? 16 : 17; if (me.heading != null && me.speed > 1) o.bearing = me.heading; }
  map.easeTo(o);
}
function recenter() {
  follow = true; document.body.classList.add('follow');
  if (me) camFollow();
}
function startGPS() {
  if (!('geolocation' in navigator)) { $('#gpsState').textContent = 'Dieses Gerät hat kein GPS im Browser.'; return; }
  navigator.geolocation.watchPosition(
    pos => { const c = pos.coords; onPos([c.longitude, c.latitude], c.heading, c.speed, c.accuracy, false); },
    err => { $('#gpsState').textContent = err.code === 1 ? 'Standort nicht erlaubt. Bitte im Browser für diese Seite freigeben.' : 'GPS-Signal wird gesucht …'; },
    { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
}

/* ---------- Offline-Karten ---------- */
function tilesFor(b, z) {
  const n = 2 ** z, x = lon => Math.floor((lon + 180) / 360 * n);
  const y = lat => Math.floor((1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2 * n);
  const x0 = Math.max(0, x(b.getWest())), x1 = Math.min(n - 1, x(b.getEast())), y0 = Math.max(0, y(b.getNorth())), y1 = Math.min(n - 1, y(b.getSouth()));
  return { x0, x1, y0, y1, count: (x1 - x0 + 1) * (y1 - y0 + 1) };
}
function tileCount(b) { let c = 0; for (let z = 0; z <= 14; z++) c += tilesFor(b, z).count; return c; }
function updateOffEst() {
  const c = tileCount(map.getBounds());
  $('#offEst').textContent = `Aktueller Ausschnitt: ${c.toLocaleString('de-AT')} Kartenteile, ca. ${Math.max(1, Math.round(c * 0.04))} MB.` + (c > 25000 ? ' Zu groß, bitte weiter hineinzoomen.' : '');
  $('#btnOffSave').disabled = c > 25000;
  showOffState();
}
async function showOffState() {
  const areas = LS.get('offline', []);
  let usage = '';
  try { const e = await navigator.storage.estimate(); usage = ` · belegt ca. ${Math.round(e.usage / 1048576)} MB`; } catch (e) {}
  $('#offState').textContent = areas.length ? `${areas.length} Gegend(en) gespeichert${usage}` : 'Noch nichts gespeichert.';
}
async function saveOffline() {
  if (!('caches' in window)) { toast('Offline-Speicher wird hier nicht unterstützt'); return; }
  const b = map.getBounds(), btn = $('#btnOffSave'); btn.disabled = true;
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) {}
  const prog = $('#offProg'), bar = prog.querySelector('i'), lbl = prog.querySelector('span'); prog.hidden = false; lbl.textContent = 'Vorbereitung …';
  try {
    const mapCache = await caches.open('navi-map'), tileCache = await caches.open('navi-tiles');
    const urls = [];
    for (const key of ['day', 'night']) {
      const sr = await fetch(STYLES[key]); if (!sr.ok) continue;
      await mapCache.put(STYLES[key], sr.clone()); const st = await sr.json();
      const sprites = Array.isArray(st.sprite) ? st.sprite.map(s => s.url) : st.sprite ? [st.sprite] : [];
      for (const sp of sprites) for (const suf of ['.json', '.png', '@2x.json', '@2x.png']) urls.push([mapCache, sp + suf]);
      const stacks = new Set();
      for (const l of st.layers) { const tf = l.layout && l.layout['text-font']; if (Array.isArray(tf) && tf.every(x => typeof x === 'string')) stacks.add(tf.join(',')); }
      if (st.glyphs) for (const fs of stacks) for (const rg of ['0-255', '256-511', '8192-8447']) urls.push([mapCache, st.glyphs.replace('{fontstack}', encodeURIComponent(fs)).replace('{range}', rg)]);
      for (const src of Object.values(st.sources)) {
        if (src.type !== 'vector') continue;
        let tiles = src.tiles, maxz = src.maxzoom ?? 14;
        if (src.url) { const tr = await fetch(src.url); await mapCache.put(src.url, tr.clone()); const tj = await tr.json(); tiles = tj.tiles; maxz = tj.maxzoom ?? maxz; }
        if (!tiles) continue;
        for (let z = 0; z <= Math.min(14, maxz); z++) { const t = tilesFor(b, z); for (let x = t.x0; x <= t.x1; x++) for (let y = t.y0; y <= t.y1; y++) urls.push([tileCache, tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y)]); }
      }
    }
    const seen = new Set(), list = urls.filter(([, u]) => !seen.has(u) && seen.add(u));
    let done = 0, failed = 0;
    const worker = async () => {
      while (list.length) {
        const [c, u] = list.pop();
        try { if (!(await c.match(u))) { const r = await fetch(u); if (r.ok) await c.put(u, r); else failed++; } } catch (e) { failed++; }
        done++; if (done % 10 === 0 || !list.length) { const tot = done + list.length; bar.style.width = (done / tot * 100).toFixed(1) + '%'; lbl.textContent = `${done} von ${tot}`; }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const areas = LS.get('offline', []); areas.push({ b: b.toArray(), t: Date.now() }); LS.set('offline', areas);
    lbl.textContent = failed ? `Fertig, ${failed} Teile fehlen (Netz?)` : 'Fertig, Gegend ist offline verfügbar.';
  } catch (e) { console.warn(e); lbl.textContent = 'Speichern fehlgeschlagen. Bitte mit Internet nochmal versuchen.'; }
  btn.disabled = false; showOffState();
}
async function deleteOffline() {
  try { await caches.delete('navi-tiles'); await caches.delete('navi-map'); } catch (e) {}
  LS.set('offline', []); showOffState(); toast('Offline-Karten gelöscht');
}

/* ---------- Einstellungen ---------- */
function openSettings() {
  $('#settings').hidden = false;
  $('#sLimit').checked = S.limitBeep; $('#sWeather').checked = S.weather; renderFavSettings(); renderPuckChoice();
  $('#sVoice').checked = S.voice; $('#sCams').checked = S.cams; $('#sAvoid').checked = S.avoidMw; $('#sKey').value = S.key;
  document.querySelectorAll('#sNight button').forEach(b => b.classList.toggle('on', b.dataset.v === S.night));
  $('#keyState').textContent = S.key ? 'Schlüssel ist gespeichert.' : 'Kein Schlüssel eingetragen.';
  updateOffEst();
}
async function saveKey() {
  const k = $('#sKey').value.trim(), st = $('#keyState');
  S.key = k; saveS();
  if (!k) { st.textContent = 'Schlüssel entfernt. Stauinfo ist aus.'; applyTraffic(); return; }
  st.textContent = 'Teste Schlüssel …';
  try {
    const r = await fetch(`https://api.tomtom.com/search/2/geocode/Wien.json?limit=1&key=${encodeURIComponent(k)}`);
    if (r.ok) { st.innerHTML = '<span class="ok">Schlüssel funktioniert. Stauinfo ist aktiv.</span>'; S.traffic = true; saveS(); applyTraffic(); }
    else st.innerHTML = `<span class="bad">Schlüssel wird abgelehnt (Fehler ${r.status}). Bitte nochmal kopieren.</span>`;
  } catch (e) { st.innerHTML = '<span class="bad">Test nicht möglich, bist du online?</span>'; }
}

/* ---------- Tempolimit ---------- */
let curLimit, lastLimitFetch = null, lastLimitT = 0, overBeepT = 0;
function parseMax(v) {
  if (!v) return undefined; v = String(v).trim();
  const tab = { 'AT:urban': 50, 'AT:rural': 100, 'AT:trunk': 100, 'AT:motorway': 130, 'DE:urban': 50, 'DE:rural': 100, 'DE:living_street': 7, 'CH:urban': 50, 'CH:rural': 80, 'CH:motorway': 120, walk: 7 };
  if (tab[v]) return tab[v];
  if (/none|signals|variable/.test(v)) return undefined;
  const m = v.match(/^(\d+)\s*(mph)?/); if (!m) return undefined;
  return Math.round(m[2] ? +m[1] * 1.609 : +m[1]);
}
function showLimit(kmh) {
  curLimit = kmh || undefined;
  const el = $('#limit'); el.hidden = !curLimit; if (curLimit) el.querySelector('b').textContent = curLimit;
  checkOverspeed();
}
function checkOverspeed() {
  const v = me ? (me.speed || 0) * 3.6 : 0, over = !!curLimit && v > curLimit + 3;
  $('#speed').classList.toggle('fast', over); $('#limit').classList.toggle('over', over);
  if (over && S.limitBeep && Date.now() - overBeepT > 30000) { overBeepT = Date.now(); beep(1); }
}
async function limitAround(p) {
  if (!me || (me.speed || 0) < 2 || Date.now() - lastLimitT < 12000 || (lastLimitFetch && dist(lastLimitFetch, p) < 120)) return;
  lastLimitT = Date.now(); lastLimitFetch = p;
  const els = await overpass(`[out:json][timeout:10];way(around:18,${p[1]},${p[0]})["highway"]["maxspeed"];out tags;`);
  if (!els || nav) return;
  const vals = els.map(e => parseMax(e.tags && e.tags.maxspeed)).filter(Boolean);
  showLimit(vals.length ? vals[0] : undefined);
}

/* ---------- Tankstellen und Raststätten ---------- */
let poiKind = 'fuel', poiList = [], poiMarkers = [];
const FUELS = { DIE: 'Diesel', SUP: 'Super', GAS: 'Erdgas' };
function aheadPoints() {
  if (nav && route && me) {
    const s0 = locate(route, me.p, lastIdx).s, out = [];
    for (const k of [1500, 10000, 22000, 38000]) if (s0 + k < route.len) out.push({ p: pointAt(route, s0 + k).p, s: s0 + k });
    if (!out.length) out.push({ p: route.coords[route.coords.length - 1], s: route.len });
    return { pts: out, s0 };
  }
  const p = me ? me.p : map.getCenter().toArray();
  return { pts: [{ p, s: 0 }], s0: 0 };
}
function placeOnRoute(p, s0) {
  if (!(nav && route)) return { ahead: me ? dist(me.p, p) : 0, off: 0 };
  let best = { d: 1e12, s: 0 };
  for (let i = Math.max(0, lastIdx - 5); i < route.coords.length - 1; i++) { const q = projSeg(p, route.coords[i], route.coords[i + 1]); if (q.d < best.d) best = { d: q.d, s: route.cum[i] + q.t * (route.cum[i + 1] - route.cum[i]) }; }
  return { ahead: best.s - s0, off: best.d };
}
async function econtrol(p) {
  const r = await fetch(`https://api.e-control.at/sprit/1.0/search/gas-stations/by-address?latitude=${p[1].toFixed(5)}&longitude=${p[0].toFixed(5)}&fuelType=${S.fuel}&includeClosed=false`);
  if (!r.ok) throw new Error('econtrol ' + r.status);
  return (await r.json()).map(x => {
    const pr = (x.prices || []).find(y => y.amount) || null;
    return { id: 'ec' + x.id, name: x.name || 'Tankstelle', sub: [x.location && x.location.address, x.location && x.location.city].filter(Boolean).join(', '), p: [+x.location.longitude, +x.location.latitude], price: pr ? pr.amount : null, open: x.open };
  });
}
async function findPOI(kind) {
  poiKind = kind; renderPOI('Suche läuft …');
  const { pts, s0 } = aheadPoints(), all = new Map(), routeMode = nav && route;
  if (kind === 'fuel') {
    try { for (const x of pts) (await econtrol(x.p)).forEach(st => all.set(st.id, st)); } catch (e) { console.warn(e); }
  }
  if (!all.size) {
    const tag = kind === 'fuel' ? 'node["amenity"="fuel"]' : 'nwr["highway"~"^(services|rest_area)$"]';
    const r = routeMode ? 2500 : 6000;
    const els = await overpass(`[out:json][timeout:20];(${pts.map(x => `${tag}(around:${r},${x.p[1]},${x.p[0]});`).join('')});out center tags;`);
    (els || []).forEach(e => { const la = e.lat ?? (e.center && e.center.lat), lo = e.lon ?? (e.center && e.center.lon); if (la == null) return;
      const t = e.tags || {}; all.set('os' + e.id, { id: 'os' + e.id, name: t.name || t.brand || (kind === 'fuel' ? 'Tankstelle' : t.highway === 'services' ? 'Raststätte' : 'Rastplatz'), sub: t.brand && t.name ? t.brand : '', p: [lo, la], price: null }); });
  }
  let list = [...all.values()].map(x => ({ ...x, ...placeOnRoute(x.p, s0) }));
  list = routeMode ? list.filter(x => x.ahead > 0 && x.off < 1500).sort((a, b) => a.ahead - b.ahead) : list.sort((a, b) => a.ahead - b.ahead);
  poiList = list.slice(0, 15);
  const pr = poiList.map(x => x.price).filter(Boolean); if (pr.length && kind === 'fuel') { S.price = Math.round(Math.min(...pr) * 1000) / 1000; saveS(); }
  renderPOI(poiList.length ? '' : 'Nichts gefunden' + (navigator.onLine ? '.' : ' (offline).'));
  return poiList;
}
function renderPOI(msg) {
  $('#poiTabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === poiKind));
  $('#poiFuel').hidden = poiKind !== 'fuel';
  $('#poiFuel').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.f === S.fuel));
  const cheapest = Math.min(...poiList.filter(x => x.price).map(x => x.price));
  $('#poiList').innerHTML = msg ? `<div class="hint">${esc(msg)}</div>` : poiList.map((x, i) => `<div class="poi"><div class="poiI"><b>${esc(x.name)}</b><span>${esc(nav && route ? 'in ' + fmtD(x.ahead) + (x.off > 300 ? ' · ' + fmtD(x.off) + ' abseits' : '') : fmtD(x.ahead))}${x.sub ? ' · ' + esc(x.sub) : ''}</span></div>${x.price ? `<div class="price${x.price === cheapest ? ' best' : ''}">${esc(x.price.toFixed(3).replace('.', ','))} €</div>` : ''}<button class="ghost" data-i="${i}">${dest ? 'Als Stopp' : 'Hinfahren'}</button></div>`).join('');
  poiMarkers.forEach(m => m.remove());
  poiMarkers = msg ? [] : poiList.map(x => { const el = document.createElement('div'); el.className = 'poiPin'; el.textContent = poiKind === 'fuel' ? '⛽' : 'P'; return new maplibregl.Marker({ element: el }).setLngLat(x.p).addTo(map); });
}
function openPOI(kind) { $('#poi').hidden = false; findPOI(kind || poiKind); }
function closePOI() { $('#poi').hidden = true; poiMarkers.forEach(m => m.remove()); poiMarkers = []; }
async function usePOI(x) {
  closePOI();
  if (!dest) return chooseDest({ name: x.name, sub: x.sub, p: x.p });
  stops.unshift({ name: x.name, sub: x.sub, p: x.p }); drawStops();
  if (nav) { say(`Zwischenstopp ${x.name} hinzugefügt`); busy = false; lastReroute = 0; await reroute(); }
  else computeRoutes();
}

/* ---------- Favoriten ---------- */
const favs = () => LS.get('favs', []);
function saveFav(label) {
  if (!dest) return; label = String(label || '').trim().slice(0, 30); if (!label) return;
  if (label.toLowerCase() === 'zuhause') { LS.set('home', { name: dest.name, sub: dest.sub || '', p: dest.p }); }
  else { const f = favs().filter(x => x.label.toLowerCase() !== label.toLowerCase()); f.push({ label, name: dest.name, sub: dest.sub || '', p: dest.p }); LS.set('favs', f); }
  renderQuick(); toast(`Als „${label}“ gespeichert`); $('#favDlg').hidden = true;
}
function renderFavSettings() {
  const f = favs();
  $('#favList').innerHTML = f.length ? f.map((x, i) => `<div class="favRow"><span><b>${esc(x.label)}</b> ${esc(x.name)}</span><button class="ghost small" data-i="${i}">Löschen</button></div>`).join('') : '<div class="hint">Noch keine Favoriten. Ziel wählen und auf „Speichern“ tippen.</div>';
}

/* ---------- Sprachbefehle ---------- */
async function listenNative(onText) {
  const R = plug('SpeechRecognition');
  try {
    const av = await R.available(); if (!av.available) { toast('Spracherkennung ist auf dem Handy nicht verfügbar'); return; }
    const pm = await R.requestPermissions(); if (pm && pm.speechRecognition && pm.speechRecognition !== 'granted') { toast('Mikrofon nicht erlaubt'); return; }
    document.body.classList.add('listening');
    const res = await R.start({ language: 'de-AT', maxResults: 1, partialResults: false, popup: false, prompt: 'Wohin?' });
    const t = res && res.matches && res.matches[0]; if (t) onText(t); else toast('Nichts gehört', 1500);
  } catch (e) { toast('Nichts gehört', 1500); }
  document.body.classList.remove('listening');
}
function listen(onText) {
  if (NATIVE && plug('SpeechRecognition')) { if (plug('TextToSpeech')) plug('TextToSpeech').stop().catch(() => {}); return listenNative(onText); }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Spracheingabe wird von diesem Browser nicht unterstützt'); return; }
  unlockAudio();
  const rec = new SR(); rec.lang = 'de-AT'; rec.interimResults = false; rec.maxAlternatives = 1;
  document.body.classList.add('listening');
  rec.onresult = ev => onText(ev.results[0][0].transcript);
  rec.onerror = ev => { if (ev.error === 'not-allowed') toast('Mikrofon nicht erlaubt'); else if (ev.error === 'no-speech') toast('Nichts gehört', 1500); };
  rec.onend = () => document.body.classList.remove('listening');
  try { if ('speechSynthesis' in window) speechSynthesis.cancel(); rec.start(); } catch (e) { document.body.classList.remove('listening'); }
}
async function goTo(d, start) {
  if (nav) stopNav(false);
  await chooseDest(d);
  if (start && route) startNav(false);
}
async function command(raw, fromSearch) {
  const t = raw.toLowerCase().replace(/[.!?]/g, '').trim();
  toast('„' + raw + '“', 2500);
  if (/(navigation )?(beenden|abbrechen)|^stopp?$|stopp? navigation/.test(t)) { if (nav) { say('Navigation beendet'); stopNav(false); } else cancelDest(); return; }
  if (/ton aus|stumm|ruhe|leise/.test(t)) { if (S.voice) $('#btnMute').click(); return; }
  if (/ton an|ansagen an|lauter/.test(t)) { S.voice = true; saveS(); say('Ansagen sind an'); return; }
  if (/wie (lange|weit)|wann (bin|komme)|ankunft|restzeit/.test(t)) {
    if (nav && route) say(`Ankunft um ${$('#nEta').textContent}, noch ${$('#nLeft').textContent.replace('h', 'Stunden').replace('min', 'Minuten')} und ${$('#nDist').textContent.replace('km', 'Kilometer').replace(' m', ' Meter')}`, true);
    else say('Es läuft gerade keine Navigation', true);
    return;
  }
  if (/geparkt|mein auto|zum auto|wo steht/.test(t)) { if (LS.get('parked', null)) { say('Ich zeige dir dein Auto', true); goParked(); } else say('Ich habe noch keinen Parkplatz gespeichert', true); return; }
  if (/statistik|fahrten|wie viel.*gefahren|kilometer/.test(t)) { openStats(); return; }
  const kind = /tank|sprit|diesel|benzin/.test(t) ? 'fuel' : /rast|pause|toilette|wc|kaffee/.test(t) ? 'rest' : null;
  if (kind) {
    $('#poi').hidden = false; const l = await findPOI(kind);
    if (l.length) { const x = l[0]; say(`${kind === 'fuel' ? 'Nächste Tankstelle' : 'Nächste Raststätte'}: ${x.name}, ${nav && route ? 'in ' : ''}${fmtD(x.ahead).replace('km', 'Kilometern').replace(' m', ' Metern')}${x.price ? `, ${FUELS[S.fuel]} ${x.price.toFixed(2).replace('.', ' Euro ')}` : ''}`, true); }
    else say('Leider nichts gefunden', true);
    return;
  }
  const home = LS.get('home', null);
  if (/nach hause|heim|zu hause|zuhause/.test(t)) { if (home) { say('Route nach Hause', true); goTo(home, true); } else say('Es ist noch kein Zuhause gespeichert', true); return; }
  const fav = favs().find(f => t.includes(f.label.toLowerCase()));
  if (fav) { say(`Route zu ${fav.label}`, true); goTo(fav, true); return; }
  const stopM = t.match(/(?:zwischenstopp|stopp|halt)(?: bei| in| an| auf)? (.+)/);
  const goM = t.match(/(?:navigiere|navigieren|fahre|fahr|fahren|bring mich|route)(?: mich)?(?: bitte)? (?:nach|zu|zum|zur|in die|ins|in den|an den|zu der) (.+)/) || t.match(/^(?:nach|zum|zur) (.+)/);
  const q = (stopM && dest ? stopM[1] : goM ? goM[1] : fromSearch ? raw : '').trim();
  if (!q) { say('Das habe ich nicht verstanden', true); return; }
  try {
    const bias = me ? `&lat=${me.p[1]}&lon=${me.p[0]}` : '';
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lang=de&limit=5${bias}`);
    const list = (await r.json()).features.map(photonLabel);
    if (fromSearch && !goM && !(stopM && dest)) { $('#q').value = raw; showResults(list); return; }
    if (!list.length) { say(`${q} habe ich nicht gefunden`, true); return; }
    const d = list[0];
    if (stopM && dest) { if (nav) { stops.unshift({ name: d.name, sub: d.sub, p: d.p }); drawStops(); say(`Zwischenstopp ${d.name} hinzugefügt`, true); lastReroute = 0; reroute(); } else { addingStop = true; chooseDest(d); } return; }
    say(`Route zu ${d.name}`, true); goTo(d, true);
  } catch (e) { say('Die Suche geht gerade nicht', true); }
}

/* ---------- Fahrten und Parkplatz ---------- */
let trip = LS.get('tripCur', null), parkMarker = null, walkShown = false;
if (trip && Date.now() - trip.lastT > 15 * 60000) { trip = null; LS.set('tripCur', null); }
function trackTrip(p, speed, acc, t) {
  if (!trip) {
    if (speed > 4.2 && acc < 50) trip = { start: t, p0: p, km: 0, sec: 0, max: 0, last: p, lastT: t, stopT: null };
    return;
  }
  const dt = (t - trip.lastT) / 1000, d = dist(trip.last, p);
  if (dt > 0 && acc < 40 && d < dt * 70) { trip.km += d / 1000; if (speed > 1.5) trip.sec += dt; trip.last = p; }
  trip.lastT = t; trip.max = Math.max(trip.max, speed * 3.6);
  if (speed < 1) { if (!trip.stopT) trip.stopT = t; else if (t - trip.stopT > 300000) endTrip(); } else trip.stopT = null;
  if (t - (trackTrip.saved || 0) > 20000) { trackTrip.saved = t; LS.set('tripCur', trip); }
}
async function placeName(p) {
  try { const r = await fetch(`https://photon.komoot.io/reverse?lon=${p[0]}&lat=${p[1]}&lang=de`); const j = await r.json(); if (j.features && j.features[0]) { const l = photonLabel(j.features[0]); return l.sub ? `${l.name}, ${l.sub.split(',')[0]}` : l.name; } } catch (e) {}
  return '';
}
async function endTrip() {
  const tr = trip; trip = null; LS.set('tripCur', null); if (!tr) return;
  if (tr.km < 0.3) return;
  setParked(tr.last, true);
  const rec = { start: tr.start, end: tr.lastT, km: Math.round(tr.km * 100) / 100, sec: Math.round(tr.sec), max: Math.round(tr.max), a: r5(tr.p0), b: r5(tr.last), from: '', to: '' };
  const trips = LS.get('trips', []); trips.push(rec); LS.set('trips', trips.slice(-2000));
  rec.from = await placeName(tr.p0); rec.to = await placeName(tr.last);
  const t2 = LS.get('trips', []); const i = t2.findIndex(x => x.start === rec.start); if (i >= 0) { t2[i] = rec; LS.set('trips', t2); }
}
function setParked(p, auto) {
  LS.set('parked', { p: r5(p), t: Date.now() }); drawParked(); renderQuick();
  if (!auto) toast('Parkplatz gemerkt');
}
function drawParked() {
  const pk = LS.get('parked', null);
  if (parkMarker) { parkMarker.remove(); parkMarker = null; }
  if (!pk || !map) return;
  const el = document.createElement('div'); el.className = 'parkPin'; el.textContent = 'P';
  el.onclick = e => { e.stopPropagation(); goParked(); };
  parkMarker = new maplibregl.Marker({ element: el }).setLngLat(pk.p).addTo(map);
}
async function goParked() {
  const pk = LS.get('parked', null); if (!pk) return;
  follow = false; document.body.classList.remove('follow');
  const from = me ? me.p : null;
  if (!from) { map.flyTo({ center: pk.p, zoom: 17 }); return; }
  const d = dist(from, pk.p);
  toast(`Dein Auto steht ${fmtD(d)} entfernt` + (pk.t ? `, geparkt ${new Date(pk.t).toLocaleString('de-AT', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''), 5000);
  let line = [from, pk.p];
  try {
    const r = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/driving/${from[0]},${from[1]};${pk.p[0]},${pk.p[1]}?overview=full&geometries=geojson`);
    const j = await r.json(); if (j.routes && j.routes[0]) { line = j.routes[0].geometry.coordinates; toast(`Zu Fuß ${fmtD(j.routes[0].distance)}, ca. ${fmtDur(j.routes[0].duration)}`, 5000); }
  } catch (e) {}
  const src = map.getSource('walk'); if (src) src.setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: line } });
  walkShown = true;
  const b = line.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(line[0], line[0]));
  map.fitBounds(b, { padding: { top: 100, bottom: $('#sheet').offsetHeight + 40, left: 50, right: 90 }, maxZoom: 18, pitch: 0, bearing: 0 });
}
function clearWalk() { if (!walkShown) return; walkShown = false; const src = map.getSource('walk'); if (src) src.setData(empty); }

/* ---------- Statistik ---------- */
let statRange = 'week';
function statWindow(range) {
  const now = new Date(), d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === 'week') { const wd = (d0.getDay() + 6) % 7; const a = new Date(d0); a.setDate(a.getDate() - wd); return { a, b: new Date(a.getTime() + 7 * 864e5), buckets: 7, label: i => ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][i], idx: t => Math.floor((t - a) / 864e5) }; }
  if (range === 'month') { const a = new Date(now.getFullYear(), now.getMonth(), 1), b = new Date(now.getFullYear(), now.getMonth() + 1, 1), n = Math.round((b - a) / 864e5); return { a, b, buckets: n, label: i => (i % 5 === 0 || i === n - 1) ? String(i + 1) : '', idx: t => new Date(t).getDate() - 1 }; }
  const a = new Date(now.getFullYear(), 0, 1), b = new Date(now.getFullYear() + 1, 0, 1);
  return { a, b, buckets: 12, label: i => ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'][i], idx: t => new Date(t).getMonth() };
}
function renderStats() {
  const w = statWindow(statRange), all = LS.get('trips', []).concat(trip && trip.km > 0.3 ? [{ start: trip.start, end: trip.lastT, km: trip.km, sec: trip.sec, max: trip.max, from: 'läuft gerade', to: '' }] : []);
  const list = all.filter(x => x.start >= w.a.getTime() && x.start < w.b.getTime());
  const km = list.reduce((a, x) => a + x.km, 0), sec = list.reduce((a, x) => a + x.sec, 0);
  const cost = km * (+S.cons || 0) / 100 * (+S.price || 0);
  const bins = Array(w.buckets).fill(0); list.forEach(x => { const i = w.idx(x.start); if (i >= 0 && i < bins.length) bins[i] += x.km; });
  const mx = Math.max(1, ...bins);
  document.querySelectorAll('#statTabs button').forEach(b => b.classList.toggle('on', b.dataset.r === statRange));
  const fmtKm = v => v >= 100 ? Math.round(v).toLocaleString('de-AT') : v.toFixed(1).replace('.', ',');
  $('#statTiles').innerHTML = [
    ['Kilometer', fmtKm(km) + ' km'], ['Fahrzeit', sec ? fmtDur(sec) : '0 min'], ['Fahrten', String(list.length)],
    ['Ø Tempo', sec > 60 ? Math.round(km / (sec / 3600)) + ' km/h' : '–'], ['Spritkosten', cost.toFixed(2).replace('.', ',') + ' €'], ['Spitze', list.length ? Math.round(Math.max(...list.map(x => x.max || 0))) + ' km/h' : '–']
  ].map(([l, v]) => `<div class="tile"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  $('#statBars').innerHTML = bins.map((v, i) => `<div class="bcol" title="${esc(fmtKm(v))} km"><i style="height:${(v / mx * 100).toFixed(1)}%"></i><span>${esc(w.label(i))}</span></div>`).join('');
  const recent = all.slice(-15).reverse();
  $('#statList').innerHTML = recent.length ? recent.map(x => `<div class="trip"><div><b>${esc(new Date(x.start).toLocaleString('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</b><span>${esc([x.from, x.to].filter(Boolean).join(' → ') || 'Fahrt')}</span></div><div class="tripN">${esc(fmtKm(x.km))} km<span>${esc(fmtDur(x.sec || 60))}</span></div></div>`).join('')
    : '<div class="hint">Noch keine Fahrten. Fahrten werden automatisch erfasst, solange die App offen ist.</div>';
  $('#stCons').value = S.cons; $('#stPrice').value = S.price;
}
function openStats() { $('#stats').hidden = false; renderStats(); }

/* ---------- Wetter auf der Route (Open-Meteo) ---------- */
let wxReq = 0, lastWx = 0;
function wxIcon(code, snow, t) {
  if (code >= 95) return '⛈'; if (snow > 0 || (code >= 71 && code <= 77) || code === 85 || code === 86) return '❄';
  if ([56, 57, 66, 67].includes(code)) return '🧊'; if (code >= 51) return '🌧'; if (code === 45 || code === 48) return '🌫';
  if (code >= 2) return '☁'; return '☀';
}
function wxHazard(h) {
  if ([56, 57, 66, 67].includes(h.code)) return 'Eisregen, Glatteis';
  if (h.snow > 0.2) return h.t <= 1 ? 'Schneefall, Glättegefahr' : 'Schneefall';
  if (h.t <= 1 && h.rain > 0.1) return 'Glättegefahr';
  if (h.code >= 95) return 'Gewitter';
  if (h.gust >= 70) return 'Sturmböen';
  if (h.rain >= 4) return 'Starkregen';
  if (h.code === 45 || h.code === 48) return 'Nebel';
  if (h.t <= 0) return 'Frost, Glätte möglich';
  return '';
}
async function loadWeather(r, sFrom = 0) {
  if (!S.weather || !r) return;
  const id = ++wxReq, len = r.len, pts = [];
  const step = Math.max(8000, (len - sFrom) / 9);
  for (let s = sFrom; s < len; s += step) pts.push(s);
  if (!pts.length || len - pts[pts.length - 1] > 2000) pts.push(len); else pts[pts.length - 1] = len;
  const P = pts.map(s => pointAt(r, s).p);
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${P.map(p => p[1].toFixed(3)).join(',')}&longitude=${P.map(p => p[0].toFixed(3)).join(',')}&hourly=temperature_2m,precipitation,snowfall,weather_code,wind_gusts_10m&timezone=UTC&forecast_days=2`;
    const res = await fetch(u); if (!res.ok) throw new Error('wetter ' + res.status);
    let j = await res.json(); if (!Array.isArray(j)) j = [j];
    if (id !== wxReq || r !== route) return;
    const sNow = sFrom;
    r.wx = j.map((w, i) => {
      const s = pts[i], eta = Date.now() + r.time * ((s - sNow) / len) * 1000;
      const hrs = w.hourly.time.map(t => Date.parse(t + 'Z')); let k = 0, best = 1e15;
      hrs.forEach((t, n) => { const d = Math.abs(t - eta); if (d < best) { best = d; k = n; } });
      const H = w.hourly, h = { s, eta, t: Math.round(H.temperature_2m[k]), rain: H.precipitation[k] || 0, snow: H.snowfall[k] || 0, code: H.weather_code[k] || 0, gust: H.wind_gusts_10m[k] || 0 };
      h.icon = wxIcon(h.code, h.snow, h.t); h.haz = wxHazard(h); return h;
    });
    lastWx = Date.now(); renderWx();
  } catch (e) { console.warn(e); }
}
function renderWx() {
  const box = $('#pWeather'); if (!box) return;
  if (!S.weather || !route || !route.wx || nav) { box.hidden = true; return; }
  const haz = route.wx.find(h => h.haz);
  box.hidden = false;
  box.innerHTML = `<div class="wxRow">${route.wx.map(h => `<span class="wx${h.haz ? ' bad' : ''}"><b>${h.icon} ${h.t}°</b><small>${h.s < 500 ? 'jetzt' : fmtClock(new Date(h.eta))}</small></span>`).join('')}</div>` +
    (haz ? `<div class="wxWarn">Achtung: ${esc(haz.haz)} ab km ${Math.round(haz.s / 1000)}, ca. ${fmtClock(new Date(haz.eta))}</div>` : '');
}
function checkWeather(s) {
  delete alertsOn.wx;
  if (!S.weather || !nav || !route) return;
  if (Date.now() - lastWx > 600000 && !sim) { lastWx = Date.now(); loadWeather(route, s); }
  if (!route.wx) return;
  const h = route.wx.find(x => x.haz && x.s - s > -3000 && x.s - s < 8000);
  if (!h) return;
  const d = Math.max(0, h.s - s);
  alertsOn.wx = { cls: 'jam', icon: `<span class="wxBig">${h.icon}</span>`, title: d > 300 ? `${h.haz} in ${fmtD(d)}` : h.haz, sub: `${h.t} °C · vorsichtig fahren` };
  const key = 'wx' + Math.round(h.s);
  if (!warned.has(key)) { warned.add(key); say(`Achtung, ${h.haz}${d > 300 ? ' ' + spokenDist(d).toLowerCase() : ''}, ${h.t} Grad`); }
}

/* ---------- Übertragen auf anderes Gerät ---------- */
const r5 = p => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];
const slim = d => d && { name: d.name, sub: d.sub || '', p: r5(d.p) };
function exportCode() {
  const data = { v: 1, s: { key: S.key, voice: S.voice, cams: S.cams, night: S.night, avoidMw: S.avoidMw, traffic: S.traffic },
    h: slim(LS.get('home', null)), r: LS.get('recent', []).slice(0, 5).map(slim), f: favs().slice(0, 8).map(x => ({ label: x.label, ...slim(x) })) };
  const b = btoa(unescape(encodeURIComponent(JSON.stringify(data))));
  return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const exportLink = () => location.origin + location.pathname + '#import-' + exportCode();
function parseCode(txt) {
  let c = String(txt || '').trim(); const i = c.indexOf('#import-'); if (i >= 0) c = c.slice(i + 8);
  c = c.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/'); while (c.length % 4) c += '=';
  const d = JSON.parse(decodeURIComponent(escape(atob(c))));
  if (!d || d.v !== 1 || typeof d.s !== 'object') throw new Error('format');
  return d;
}
function askImport(d) {
  const parts = [];
  if (d.s.key) parts.push('TomTom-Schlüssel');
  if (d.h) parts.push('Zuhause: ' + d.h.name);
  if (d.r && d.r.length) parts.push(d.r.length + ' Ziele im Verlauf');
  if (d.f && d.f.length) parts.push(d.f.length + ' Favoriten');
  parts.push('Einstellungen');
  $('#dlgText').textContent = 'Folgendes wird auf diesem Gerät gespeichert: ' + parts.join(', ') + '. Bisherige Werte werden ersetzt.';
  $('#dlg').hidden = false;
  $('#dlgNo').onclick = () => { $('#dlg').hidden = true; };
  $('#dlgYes').onclick = () => {
    $('#dlg').hidden = true;
    const ok = (v, t) => typeof v === t;
    if (ok(d.s.key, 'string')) S.key = d.s.key.slice(0, 200);
    for (const k of ['voice', 'cams', 'avoidMw', 'traffic']) if (ok(d.s[k], 'boolean')) S[k] = d.s[k];
    if (['auto', 'day', 'night'].includes(d.s.night)) S.night = d.s.night;
    saveS();
    const okD = x => x && typeof x.name === 'string' && Array.isArray(x.p) && x.p.length === 2 && x.p.every(Number.isFinite);
    if (okD(d.h)) LS.set('home', { name: d.h.name, sub: String(d.h.sub || ''), p: d.h.p });
    if (Array.isArray(d.r)) { const old = LS.get('recent', []); const add = d.r.filter(okD).map(x => ({ name: x.name, sub: String(x.sub || ''), p: x.p })); LS.set('recent', add.concat(old.filter(o => !add.some(a => dist(a.p, o.p) < 30))).slice(0, 10)); }
    if (Array.isArray(d.f)) { const f = favs(); d.f.filter(x => okD(x) && typeof x.label === 'string').forEach(x => { const i = f.findIndex(o => o.label.toLowerCase() === x.label.toLowerCase()); const v = { label: x.label.slice(0, 30), name: x.name, sub: String(x.sub || ''), p: x.p }; if (i >= 0) f[i] = v; else f.push(v); }); LS.set('favs', f); }
    renderQuick(); applyTraffic(); applyTheme(); drawCams();
    if (!$('#settings').hidden) openSettings();
    toast('Daten übernommen');
  };
}
function showQR() {
  const box = $('#qrBox'), link = exportLink();
  if (!window.qrcode) { toast('QR-Code braucht einmal Internet. Nimm sonst „Text kopieren“.', 4000); return; }
  const q = qrcode(0, 'L'); q.addData(link); q.make();
  $('#qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0 });
  box.hidden = false;
  $('#btnExport').textContent = 'QR-Code ausblenden';
  $('#btnExport').onclick = () => { box.hidden = true; $('#qr').innerHTML = ''; $('#btnExport').textContent = 'QR-Code zeigen'; $('#btnExport').onclick = showQR; };
}
async function copyCode() {
  try { await navigator.clipboard.writeText(exportLink()); toast('Kopiert. Am anderen Gerät öffnen oder in Einstellungen einfügen.', 4000); }
  catch (e) { $('#impText').value = exportLink(); $('#impText').select(); toast('Bitte den markierten Text selbst kopieren', 4000); }
}
function checkImportHash() {
  if (!location.hash.startsWith('#import-')) return;
  const h = location.hash; history.replaceState(null, '', location.pathname + location.search);
  try { askImport(parseCode(h)); } catch (e) { toast('Übertragungs-Link ist unvollständig'); }
}

/* ---------- Start ---------- */
function init() {
  map = new maplibregl.Map({ container: 'map', style: STYLES.day, center: LS.get('last', [16.37, 48.21]), zoom: 13, attributionControl: { compact: true }, maxPitch: 60 });
  curStyle = 'day';
  map.on('style.load', addLayers);
  map.on('styleimagemissing', e => { const im = camIcon(e.id); if (im && !map.hasImage(e.id)) map.addImage(e.id, im, { pixelRatio: 2 }); });
  map.on('error', e => {
    const u = String(e && e.error && (e.error.url || e.error.message) || '');
    if (curStyle === 'night' && !darkFailed && u.includes('/styles/dark')) { darkFailed = true; curStyle = null; applyTheme(); }
  });
  map.on('load', applyTheme);
  map.on('click', 'alts-case', e => { const f = e.features && e.features[0]; if (f && !nav) pickRoute(+f.properties.k); });
  map.on('mouseenter', 'alts-case', () => map.getCanvas().style.cursor = 'pointer');
  map.on('mouseleave', 'alts-case', () => map.getCanvas().style.cursor = '');
  $('#pRoutes').onclick = e => { const b = e.target.closest('button'); if (b) pickRoute(+b.dataset.k); };
  map.on('dragstart', () => { follow = false; document.body.classList.remove('follow'); });
  map.on('contextmenu', async e => {
    if (nav) return;
    const p = [e.lngLat.lng, e.lngLat.lat]; let name = 'Punkt auf der Karte', sub = '';
    try { const r = await fetch(`https://photon.komoot.io/reverse?lon=${p[0]}&lat=${p[1]}&lang=de`); const j = await r.json(); if (j.features && j.features[0]) { const l = photonLabel(j.features[0]); name = l.name; sub = l.sub; } } catch (err) {}
    chooseDest({ name, sub, p });
  });
  setInterval(() => map.isStyleLoaded() && applyTheme(), 300000);
  document.body.classList.add('follow');

  const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--sheetH', $('#sheet').offsetHeight + 'px')); ro.observe($('#sheet'));

  $('#searchForm').onsubmit = e => { e.preventDefault(); if (lastResults[0] && !$('#results').hidden) chooseDest(lastResults[0]); else if ($('#q').value.trim()) search($('#q').value.trim()); };
  $('#q').addEventListener('input', () => { clearTimeout(searchT); const v = $('#q').value.trim(); if (v.length < 3) { showRecent(); return; } searchT = setTimeout(() => search(v), 350); });
  $('#q').addEventListener('focus', () => { if ($('#q').value.trim().length < 3) showRecent(); });
  $('#results').onclick = e => { const b = e.target.closest('button'); if (b) chooseDest(lastResults[+b.dataset.i]); };
  map.on('click', () => { $('#results').hidden = true; $('#q').blur(); });

  if (window.SpeechRecognition || window.webkitSpeechRecognition || (NATIVE && plug('SpeechRecognition'))) {
    $('#btnMic').hidden = false; $('#btnVoice').hidden = false;
    $('#btnMic').onclick = () => listen(t => command(t, true));
    $('#btnVoice').onclick = () => listen(t => command(t, false));
  }
  $('#btnPoi').onclick = () => openPOI('fuel');
  $('#statClose').onclick = () => $('#stats').hidden = true;
  $('#stats').onclick = e => { if (e.target.id === 'stats') $('#stats').hidden = true; };
  $('#statTabs').onclick = e => { const b = e.target.closest('button'); if (b) { statRange = b.dataset.r; renderStats(); } };
  $('#stCons').onchange = e => { S.cons = Math.max(0, +String(e.target.value).replace(',', '.') || 0); saveS(); renderStats(); };
  $('#stPrice').onchange = e => { S.price = Math.max(0, +String(e.target.value).replace(',', '.') || 0); saveS(); renderStats(); };
  $('#stClear').onclick = () => { $('#stClear').hidden = true; $('#stClearYes').hidden = false; };
  $('#stClearYes').onclick = () => { LS.set('trips', []); $('#stClearYes').hidden = true; $('#stClear').hidden = false; renderStats(); toast('Fahrten gelöscht'); };
  $('#btnStats').onclick = () => { $('#settings').hidden = true; openStats(); };
  map.on('dragstart', clearWalk);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && trip) LS.set('tripCur', trip); });
  map.on('load', drawParked);
  $('#btnLayers').onclick = e => { e.stopPropagation(); $('#mapMenu').hidden = !$('#mapMenu').hidden; };
  $('#mapMenu').onclick = e => {
    e.stopPropagation();
    const b = e.target.closest('[data-t]'); if (b) { S.mapType = b.dataset.t; saveS(); applyMapType(); }
  };
  $('#mHybrid').onchange = e => { S.hybrid = e.target.checked; saveS(); applyMapType(); };
  $('#mB3d').onchange = e => { S.b3d = e.target.checked; saveS(); applyMapType(); if (S.b3d && !nav && map.getPitch() < 30) map.easeTo({ pitch: 50, zoom: Math.max(map.getZoom(), 16), duration: 700 }); if (!S.b3d && !nav) map.easeTo({ pitch: 0, duration: 500 }); };
  document.addEventListener('click', e => { if (!e.target.closest('#mapMenu') && !e.target.closest('#btnLayers')) $('#mapMenu').hidden = true; });
  $('#poiClose').onclick = closePOI;
  $('#poiTabs').onclick = e => { const b = e.target.closest('button'); if (b) findPOI(b.dataset.k); };
  $('#poiFuel').onclick = e => { const b = e.target.closest('button'); if (b) { S.fuel = b.dataset.f; saveS(); findPOI('fuel'); } };
  $('#poiList').onclick = e => { const b = e.target.closest('button'); if (b) usePOI(poiList[+b.dataset.i]); };
  $('#btnAddStop').onclick = () => { addingStop = true; $('#q').placeholder = 'Zwischenstopp suchen …'; $('#q').value = ''; $('#q').focus(); };
  $('#pStops').onclick = e => { const b = e.target.closest('button'); if (b) { stops.splice(+b.dataset.i, 1); drawStops(); computeRoutes(); } };
  $('#btnFav').onclick = () => { $('#favDlg').hidden = false; $('#favName').value = ''; };
  $('#favDlg').onclick = e => { const b = e.target.closest('button[data-l]'); if (b) saveFav(b.dataset.l); if (e.target.id === 'favDlg') $('#favDlg').hidden = true; };
  $('#favSave').onclick = () => saveFav($('#favName').value);
  $('#favCancel').onclick = () => $('#favDlg').hidden = true;
  $('#favList').onclick = e => { const b = e.target.closest('button'); if (!b) return; const f = favs(); f.splice(+b.dataset.i, 1); LS.set('favs', f); renderFavSettings(); renderQuick(); };
  $('#sLimit').onchange = e => { S.limitBeep = e.target.checked; saveS(); };
  $('#puckChoice').onclick = e => { const b = e.target.closest('button'); if (b) setPuck(b.dataset.k); };
  $('#sWeather').onchange = e => { S.weather = e.target.checked; saveS(); renderWx(); if (S.weather && route) loadWeather(route); };

  $('#btnStart').onclick = () => { if (!me) { toast('Warte auf GPS. Zum Ausprobieren geht die Probefahrt.'); return; } if (dist(me.p, route.coords[0]) > 200) { chooseDest(dest).then(() => startNav(false)); return; } startNav(false); };
  $('#btnSim').onclick = () => startNav(true);
  $('#btnCancel').onclick = cancelDest;
  $('#btnStop').onclick = () => { say('Navigation beendet'); stopNav(false); };
  const muteIcon = () => $('#btnMute').innerHTML = S.voice
    ? '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8a5 5 0 0 1 0 8M18.5 5.5a8.5 8.5 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l6 6M22 9l-6 6" stroke="#e53935" stroke-width="2.4" stroke-linecap="round"/></svg>';
  muteIcon();
  $('#btnMute').onclick = () => { S.voice = !S.voice; saveS(); muteIcon(); if (!S.voice) { if ('speechSynthesis' in window) speechSynthesis.cancel(); if (NATIVE && plug('TextToSpeech')) plug('TextToSpeech').stop().catch(() => {}); } toast(S.voice ? 'Ansagen an' : 'Ansagen aus', 1500); };
  $('#btnCenter').onclick = recenter;
  $('#btnTraffic').onclick = () => { if (!S.key) { toast('Für Stauinfo bitte zuerst den TomTom-Schlüssel in den Einstellungen eintragen', 4500); return; } S.traffic = !S.traffic; saveS(); applyTraffic(); };

  $('#btnSettings').onclick = openSettings;
  const closeSettings = () => { $('#settings').hidden = true; $('#qrBox').hidden = true; $('#qr').innerHTML = ''; $('#btnExport').textContent = 'QR-Code zeigen'; $('#btnExport').onclick = showQR; };
  $('#btnClose').onclick = closeSettings;
  $('#settings').onclick = e => { if (e.target.id === 'settings') closeSettings(); };
  $('#sVoice').onchange = e => { S.voice = e.target.checked; saveS(); muteIcon(); };
  $('#sCams').onchange = e => { S.cams = e.target.checked; saveS(); drawCams(); };
  $('#sAvoid').onchange = e => { S.avoidMw = e.target.checked; saveS(); };
  $('#sNight').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.night = b.dataset.v; saveS(); document.querySelectorAll('#sNight button').forEach(x => x.classList.toggle('on', x === b)); applyTheme(); };
  $('#btnTestVoice').onclick = () => { unlockAudio(); beep(1); say('In 300 Metern biegen Sie rechts ab', true); };
  $('#btnKeySave').onclick = saveKey;
  $('#btnOffSave').onclick = saveOffline;
  $('#btnOffDel').onclick = deleteOffline;
  $('#btnClearHist').onclick = () => { LS.set('recent', []); renderQuick(); toast('Verlauf gelöscht'); };
  $('#btnClearHome').onclick = () => { LS.set('home', null); renderQuick(); toast('Zuhause gelöscht'); };
  document.addEventListener('visibilitychange', async () => { if (nav && document.visibilityState === 'visible' && 'wakeLock' in navigator) { try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {} } });
  document.addEventListener('pointerdown', unlockAudio, { once: true });

  $('#btnExport').onclick = showQR;
  $('#btnCopy').onclick = copyCode;
  $('#btnImport').onclick = () => { try { askImport(parseCode($('#impText').value)); $('#impText').value = ''; } catch (e) { toast('Der Text ist kein gültiger Übertragungs-Code'); } };
  window.addEventListener('hashchange', checkImportHash);

  renderQuick(); startGPS(); checkImportHash();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (window.maplibregl) init();
else document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:auto 16px 40% 16px;z-index:50;background:#0f1720;padding:20px;border-radius:16px;text-align:center">Die Karte konnte nicht geladen werden. Bitte einmal mit Internet öffnen.</div>');
}
