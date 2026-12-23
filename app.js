/* Navi – Browser-Navigation fürs Auto. Läuft komplett im Browser, Daten bleiben lokal. */
{
'use strict';
const $ = s => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem('navi.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('navi.' + k, JSON.stringify(v)); } catch (e) {} }
};
const S = Object.assign({ key: '', voice: true, cams: true, night: 'auto', traffic: true, avoidMw: false, fuel: 'DIE', limitBeep: true, cons: 7, price: 1.6, weather: true, puck: 'arrow', theme: 'std', pucks: {}, comfort: 0, vehicle: 'car', vdims: {}, story: false, storyStyle: 'kurz', storyFreq: 'normal', engine: 'phone', piperNav: false, mapType: 'map', hybrid: true, b3d: true }, LS.get('settings', {}));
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
  const resume = typeof storyYield === 'function' ? storyYield() : () => {};
  if (S.piperNav && !force && usePiper()) { piperSayNav(t, resume); return; }
  if (NATIVE && plug('TextToSpeech')) { plug('TextToSpeech').speak({ text: t, lang: 'de-DE', rate: 1.0, volume: 1.0, queueStrategy: 1 }).then(resume, resume); return; }
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(t);
  u.lang = voice ? voice.lang : 'de-DE'; if (voice) u.voice = voice; u.rate = 1.02;
  u.onend = resume; u.onerror = resume;
  speechSynthesis.speak(u);
}
/* Navi-Ansage mit Piper; ist sie nicht schnell genug fertig, spricht die Handy-Stimme */
let navAudioQ = Promise.resolve();
function piperSayNav(t, resume) {
  navAudioQ = navAudioQ.then(async () => {
    let timer; const late = new Promise(r => timer = setTimeout(() => r(null), 2500));
    const wav = await Promise.race([piperWav(t).catch(() => null), late]); clearTimeout(timer);
    if (!wav) { await new Promise(r => phoneSay(t, r)); resume(); return; }
    await new Promise(r => { const a = new Audio(URL.createObjectURL(wav)); a.onended = r; a.onerror = r; a.play().catch(r); });
    resume();
  });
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
const klotz = () => S.theme === 'klotz';
function applyTheme() {
  const night = isNight();
  const want = klotz() ? (night ? 'klotz-night' : 'klotz-day') : night && !darkFailed ? 'night' : 'day';
  $('#map').classList.toggle('invert', night && darkFailed && !klotz());
  document.body.classList.toggle('klotz', klotz());
  document.body.classList.toggle('light', !night);
  const tc = document.querySelector('meta[name=theme-color]'); if (tc) tc.setAttribute('content', klotz() ? (night ? '#241a33' : '#fff6e2') : night ? '#0f1720' : '#ffffff');
  if (curStyle !== want) { curStyle = want; map.setStyle(klotz() ? KLOTZ.style(night) : STYLES[want], { diff: false }); }
}
/* Aussehen umschalten; jedes Aussehen merkt sich sein eigenes Fahrzeug-Symbol */
function setLook(t) {
  if (t === S.theme) return;
  S.pucks = { ...S.pucks, [S.theme]: S.puck };
  S.theme = t; saveS();
  applyTheme(); renderLook();
  setPuck(S.pucks[t] || (t === 'klotz' ? 'k_resi' : 'arrow'));
}
function renderLook() {
  document.querySelectorAll('#sLook button').forEach(b => b.classList.toggle('on', b.dataset.v === S.theme));
  $('#mKlotz').checked = klotz();
}
const empty = { type: 'FeatureCollection', features: [] };
function addLayers() {
  for (const id of ['walk', 'alts', 'route', 'jams', 'cams']) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: empty });
  const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 10, a, 17, b];
  const kl = klotz();
  map.addLayer({ id: 'walk', type: 'line', source: 'walk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7b4dff', 'line-width': w(3, 7), 'line-dasharray': [0.2, 2] } });
  map.addLayer({ id: 'alts-case', type: 'line', source: 'alts', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#5a6875', 'line-width': w(7, 18) } });
  map.addLayer({ id: 'alts', type: 'line', source: 'alts', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#a9b8c6', 'line-width': w(4, 12) } });
  map.addLayer({ id: 'route-case', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': kl ? '#ffffff' : '#0a3a8c', 'line-width': kl ? w(9, 23) : w(7, 20) } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': kl ? '#2b5cff' : '#2f86ff', 'line-width': w(4, 13) } });
  map.addLayer({ id: 'jams', type: 'line', source: 'jams', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'col'], 'line-width': w(4, 13) } });
  map.addLayer({ id: 'cams', type: 'symbol', source: 'cams', layout: {
    'icon-image': ['concat', ['case', ['==', ['get', 'sc'], 1], 'sc', 'cam'], ['case', ['>', ['get', 'max'], 0], ['concat', '-', ['to-string', ['get', 'max']]], '']],
    'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.55, 13, 0.8, 16, 1], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
  drawRoute(); drawAlts(); drawCams(); applyTraffic(); applyMapType(); applyPuck3d();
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
  map.getSource('jams').setData(route && route.jams.length ? { type: 'FeatureCollection', features: route.jams.map(j => ({ type: 'Feature', properties: { cat: j.cat, col: jamCol(j) }, geometry: { type: 'LineString', coordinates: route.coords.slice(j.a, j.b + 1) } })) } : empty);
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
const PUCKS = { arrow: 'Pfeil', van: 'Van schwarz', white: 'Auto weiß', red: 'Auto rot', sport: 'Sportwagen gelb', van3d: 'Van 3D' };
for (const [k, f] of Object.entries(KLOTZ.figs)) PUCKS[k] = f.name;
const is3d = k => k === 'van3d' || KLOTZ.has(k);
function puckSVG(k) {
  if (KLOTZ.has(k)) return KLOTZ.top(k);
  const halo = '<circle cx="26" cy="26" r="24" fill="#2f86ff2e"/>';
  if (k === 'van3d') return puckSVG('van').replace('</svg>', '<rect x="27" y="33" width="22" height="14" rx="4" fill="#2f86ff"/><text x="38" y="44" font-size="11" font-weight="800" text-anchor="middle" fill="#fff" font-family="system-ui">3D</text></svg>');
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
  renderPuckChoice(); applyPuck3d();
}
function renderPuckChoice() {
  const box = $('#puckChoice'); if (!box) return;
  const btn = k => `<button data-k="${k}" class="${k === S.puck ? 'on' : ''}">${KLOTZ.has(k) ? KLOTZ.portrait(k) : puckSVG(k)}<span>${esc(PUCKS[k])}</span>${KLOTZ.has(k) ? `<small>${esc(KLOTZ.figs[k].hint)}</small>` : ''}</button>`;
  const grp = (t, ks) => `<p class="hint">${t}</p><div class="pucks">${ks.map(btn).join('')}</div>`;
  const all = Object.keys(PUCKS), figs = grp('Klötzchen-Figuren', all.filter(KLOTZ.has)), cars = grp('Fahrzeuge', all.filter(k => !KLOTZ.has(k)));
  box.innerHTML = klotz() ? figs + cars : cars + figs;
}
/* ---------- 3D-Van (three.js, eigenes Modell im Vito-Stil) ---------- */
let THREEmod = null, puck3dFail = false, puck3dKey = null;
async function threeLib() {
  if (!THREEmod) THREEmod = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js');
  return THREEmod;
}
/* Modell in Metern: x rechts, y vorne, z oben; Mitte des Fahrzeugs am Boden */
function buildVan(T) {
  const g = new T.Group(), L = 5.14, W = 1.93, hl = L / 2;
  const paint = new T.MeshPhongMaterial({ color: 0x151515, specular: 0x8a8a8a, shininess: 70, side: T.DoubleSide });
  const glass = new T.MeshPhongMaterial({ color: 0x203347, specular: 0xbfd6ff, shininess: 120, side: T.DoubleSide });
  const dark = new T.MeshPhongMaterial({ color: 0x050505, shininess: 10, side: T.DoubleSide });
  const chrome = new T.MeshPhongMaterial({ color: 0x9aa3ab, specular: 0xffffff, shininess: 90 });
  const box = (w, l, h, x, y, z, m) => { const b = new T.Mesh(new T.BoxGeometry(w, l, h), m); b.position.set(x, y, z); g.add(b); return b; };
  // Karosserie: Seitenprofil (y, z) entlang der Breite ausgezogen
  const prof = [[-hl, 0.42], [-hl, 1.86], [0.95, 1.9], [1.78, 1.12], [2.42, 0.98], [hl, 0.78], [hl, 0.42]];
  const sh = new T.Shape(); prof.forEach(([y, z], i) => i ? sh.lineTo(y, z) : sh.moveTo(y, z)); sh.closePath();
  const bg = new T.ExtrudeGeometry(sh, { depth: W - 0.16, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 3, curveSegments: 4 });
  const pos = bg.attributes.position;
  for (let i = 0; i < pos.count; i++) { const u = pos.getX(i), v = pos.getY(i), w = pos.getZ(i); pos.setXYZ(i, w - (W - 0.16) / 2, u, v); }
  bg.computeVertexNormals(); g.add(new T.Mesh(bg, paint));
  g.add(new T.LineSegments(new T.EdgesGeometry(bg, 30), new T.LineBasicMaterial({ color: 0x6a7480 })));
  // Windschutzscheibe
  const a = Math.atan2(1.12 - 1.9, 1.78 - 0.95), len = Math.hypot(1.78 - 0.95, 1.12 - 1.9);
  const ws = box(W - 0.2, len * 0.92, 0.03, 0, (0.95 + 1.78) / 2 + 0.06, (1.9 + 1.12) / 2 + 0.07, glass); ws.rotation.x = a;
  // Seitenfenster (Fahrer, Fond) und Heckscheibe
  for (const sx of [-1, 1]) {
    box(0.03, 0.78, 0.5, sx * (W / 2 + 0.005), 0.45, 1.5, glass);
    box(0.03, 2.5, 0.48, sx * (W / 2 + 0.005), -1.05, 1.52, glass);
    box(0.035, 0.08, 0.52, sx * (W / 2 + 0.01), -0.05, 1.5, paint);
  }
  box(W - 0.45, 0.03, 0.5, 0, -hl - 0.075, 1.5, glass);
  // Dachreling
  for (const sx of [-1, 1]) box(0.05, 3.1, 0.05, sx * 0.72, -0.75, 1.99, chrome);
  // Kühlergrill, Scheinwerfer, Rückleuchten, Stoßstangen
  box(1.0, 0.04, 0.22, 0, hl + 0.075, 0.68, dark);
  box(0.16, 0.03, 0.03, 0, hl + 0.09, 0.69, chrome);
  const head = new T.MeshBasicMaterial({ color: 0xf4f8ff }), tail = new T.MeshBasicMaterial({ color: 0xe0201b });
  for (const sx of [-1, 1]) { box(0.42, 0.05, 0.13, sx * 0.66, hl + 0.06, 0.82, head); box(0.1, 0.05, 0.55, sx * 0.86, -hl - 0.075, 1.05, tail); }
  box(W + 0.04, 0.12, 0.2, 0, hl + 0.04, 0.48, dark); box(W + 0.04, 0.12, 0.2, 0, -hl - 0.04, 0.48, dark);
  box(0.06, L - 0.3, 0.14, -W / 2 - 0.03, 0, 0.5, dark); box(0.06, L - 0.3, 0.14, W / 2 + 0.03, 0, 0.5, dark);
  // Spiegel
  for (const sx of [-1, 1]) box(0.22, 0.1, 0.16, sx * (W / 2 + 0.12), 1.5, 1.25, paint);
  // Räder
  const tyre = new T.CylinderGeometry(0.34, 0.34, 0.24, 20), rim = new T.CylinderGeometry(0.2, 0.2, 0.25, 14);
  for (const y of [1.6, -1.62]) for (const sx of [-1, 1]) {
    const t = new T.Mesh(tyre, dark); t.rotation.z = Math.PI / 2; t.position.set(sx * 0.84, y, 0.34); g.add(t);
    const r = new T.Mesh(rim, chrome); r.rotation.z = Math.PI / 2; r.position.set(sx * 0.84, y, 0.34); g.add(r);
  }
  // weicher Schatten
  const shd = new T.Mesh(new T.CircleGeometry(1, 32), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }));
  shd.scale.set(1.25, 2.9, 1); shd.position.z = 0.02; g.add(shd);
  g.add(new T.HemisphereLight(0xffffff, 0x404040, 1.6));
  const sun = new T.DirectionalLight(0xffffff, 2.2); sun.position.set(-3, -4, 8); g.add(sun);
  const fill = new T.DirectionalLight(0xffffff, 0.8); fill.position.set(4, 6, 3); g.add(fill);
  return g;
}
let van3dHead = 0;
function puck3dLayer(T, key) {
  const fig = KLOTZ.has(key) ? KLOTZ.build(T, key) : null;
  return {
    id: 'puck3d', type: 'custom', renderingMode: '3d',
    onAdd(m, gl) {
      this.cam = new T.Camera(); this.scene = new T.Scene(); this.scene.add(fig ? fig.root : buildVan(T));
      this.renderer = new T.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      this.renderer.autoClear = false;
    },
    onRemove() {
      this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      this.renderer.dispose();
    },
    render(gl, arg) {
      if (!me) return;
      const mat = arg && arg.defaultProjectionData ? arg.defaultProjectionData.mainMatrix : arg;
      const moving = (me.speed || 0) > 0.8;
      if (me.heading != null && moving) van3dHead = me.heading;
      const mc = maplibregl.MercatorCoordinate.fromLngLat(me.p, 0), z = map.getZoom();
      const mpp = 40075016.686 * Math.cos(rad(me.p[1])) / (512 * 2 ** z);
      // Van: 5,14 m lang, mindestens 43 px. Figur: ein Klötzchen = 0,2 m, mindestens 3,6 px
      const s = mc.meterInMercatorCoordinateUnits() * (fig ? Math.max(0.2, 3.6 * mpp) : Math.max(1, 43 * mpp / 5.14));
      if (fig) {
        // Bei flacher Karte die Figur zum Betrachter kippen, sonst sähe man nur den Kopf von oben
        const h = rad(van3dHead - map.getBearing()), tilt = -rad(Math.max(0, 48 - map.getPitch()));
        const R = new T.Matrix4().makeRotationZ(h).multiply(new T.Matrix4().makeRotationX(tilt)).multiply(new T.Matrix4().makeRotationZ(-h));
        // Schritte laufen nur mit, wenn die Karte ohnehin neu zeichnet (kein Extra-Stromverbrauch)
        const t = moving ? performance.now() / 110 : 0;
        fig.body.matrixAutoUpdate = false; fig.body.matrix.copy(R).multiply(new T.Matrix4().makeTranslation(0, 0, Math.abs(Math.sin(t)) * 0.8));
        fig.legs.forEach((l, i) => { l.rotation.x = Math.sin(t) * (i ? -0.6 : 0.6); });
      }
      const M = new T.Matrix4().fromArray(mat);
      const Lm = new T.Matrix4().makeTranslation(mc.x, mc.y, mc.z).multiply(new T.Matrix4().makeScale(s, -s, s)).multiply(new T.Matrix4().makeRotationZ(-rad(van3dHead)));
      this.cam.projectionMatrix = M.multiply(Lm);
      this.renderer.resetState(); this.renderer.clearDepth(); this.renderer.render(this.scene, this.cam);
    }
  };
}
function applyPuck3d() {
  const key = S.puck, want = is3d(key) && !puck3dFail;
  if (meMarker) meMarker.getElement().style.visibility = want ? 'hidden' : '';
  if (!map || !map.getLayer) return;
  if (map.getLayer('puck3d') && (!want || puck3dKey !== key)) map.removeLayer('puck3d');
  if (!want || map.getLayer('puck3d') || !map.getLayer('route')) return;
  threeLib().then(T => { if (S.puck === key && map.getLayer('route') && !map.getLayer('puck3d')) { puck3dKey = key; map.addLayer(puck3dLayer(T, key)); map.triggerRepaint(); } })
    .catch(e => { console.warn(e); puck3dFail = true; toast('3D geht auf diesem Gerät gerade nicht, nehme das flache Symbol'); if (key === 'van3d') setPuck('van'); else applyPuck3d(); });
}

/* ---------- Routing ---------- */
async function getRoutes(pts, alt) {
  alt = alt && pts.length === 2;
  if (useVH()) { try { return await routeVH(pts, alt); } catch (e) { console.warn(e); if (/No path|Kein Weg|442|443/i.test(String(e.message))) throw new Error('Keine Route für dein Fahrzeug gefunden (Höhe/Breite/Gewicht)'); toast('Stressfrei/Fahrzeug-Route gerade nicht erreichbar, nehme normale Route'); } }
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
  const jams = (rt.sections || []).filter(s => s.sectionType === 'TRAFFIC').map(s => ({ a: s.startPointIndex, b: s.endPointIndex, cat: s.simpleCategory || 'JAM', mag: s.magnitudeOfDelay || 0, delay: s.delayInSeconds || 0 }));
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
    const what = jamWhat(j), min = Math.round(j.delay / 60);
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
  $('#pStops').innerHTML = stops.map((x, i) => `<span class="chip">${i + 1}. ${esc(x.name)}<button data-i="${i}" aria-label="Stopp entfernen">✕</button></span>`).join('') + (stops.length >= 2 ? '<button class="chip opt" id="btnOpt">⇅ Reihenfolge optimieren</button>' : '');
}
async function chooseDest(d) {
  $('#results').hidden = true; $('#q').blur(); unlockAudio();
  if (addingStop && dest) { addingStop = false; $('#q').placeholder = 'Wohin?'; $('#q').value = ''; stops.push({ name: d.name, sub: d.sub || '', p: d.p }); drawStops(); return computeRoutes(); }
  addingStop = false; $('#q').placeholder = 'Wohin?';
  dest = d; stops = []; drawStops(); remember(d);
  if (destMarker) destMarker.remove();
  const el = document.createElement('div'); el.className = 'dest'; el.innerHTML = pinSVG('#e53935');
  destMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(d.p).addTo(map);
  $('#pName').textContent = d.name; checkParkHeight(d);
  return computeRoutes();
}
async function computeRoutes() {
  const d = dest, from = me ? me.p : map.getCenter().toArray();
  if (!me) toast('Noch kein GPS, Route startet in der Kartenmitte');
  $('#pRoutes').innerHTML = '<div class="hint">Routen werden berechnet …</div>';
  routes = []; drawAlts(); setPanel('preview');
  try {
    const rs = (await getRoutes(routePts(from), true)).sort((a, b) => a.time - b.time); if (dest !== d) return;
    routes = rs; rs.forEach(r => r.via = viaName(r)); userPicked = false;
    const ana = analyzeRoutes(rs);
    pickRoute(0, false);
    ana.then(() => {
      if (dest !== d || routes !== rs || nav) return;
      if ((S.comfort > 0 || S.vehicle === 'low') && rs.length > 1) {
        const best = rs.reduce((a, b) => routeCost(b) < routeCost(a) ? b : a); rs.forEach(r => r.relaxed = r === best && best !== rs[0]);
        if (!userPicked && best !== route) { pickRoute(rs.indexOf(best), false); return; }
      }
      renderRoutes();
    });
    follow = false; document.body.classList.remove('follow');
    const all = rs.flatMap(r => r.coords);
    const b = all.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(all[0], all[0]));
    map.fitBounds(b, { padding: { top: 90, bottom: $('#sheet').offsetHeight + 30, left: 40, right: 80 }, bearing: 0, pitch: 0, duration: 800 });
  } catch (e) {
    console.warn(e); $('#pRoutes').innerHTML = `<div class="hint">Keine Route gefunden.${navigator.onLine ? ' (' + esc(e && e.message || e) + ')' : ' Offline: Routen brauchen Internet.'}</div><button class="ghost" id="btnRetry">Nochmal versuchen</button>`;
    $('#btnRetry').onclick = () => computeRoutes();
  }
}
let routes = [], userPicked = false;
function pickRoute(k, byUser = true) {
  if (!routes[k]) return;
  if (byUser) userPicked = true;
  setRoute(routes[k]); drawAlts(); renderWx(); loadWeather(routes[k]);
  renderRoutes();
}
const STRESS = ['', 'niedrig', 'mittel', 'hoch'];
function renderRoutes() {
  if (!routes.length) return;
  const best = Math.min(...routes.map(r => r.time)), fastest = routes.find(r => r.time === best);
  const d = vdim(), mode = [S.comfort > 0 ? 'Stressfrei ' + S.comfort + '/3' : '', d ? `${VEH[S.vehicle]} ${fmtM(d.h)} hoch` : S.vehicle === 'low' ? 'Tiefergelegt' : ''].filter(Boolean).join(' · ');
  $('#pRoutes').innerHTML = routes.map((r, i) => {
    const extra = r === fastest ? 'Schnellste' : `+${fmtDur(r.time - best)}`;
    const st = r.stressLv ? `<span class="rtS l${r.stressLv}">Stress ${STRESS[r.stressLv]}${r.relaxed ? ' · entspannteste' : ''}${r.bumps && S.vehicle === 'low' ? ` · ${r.bumps.length} Schwellen` : ''}</span>` : '';
    return `<button class="rt${r === route ? ' on' : ''}" data-k="${i}"><span class="rtT">${esc(fmtDur(r.time))}</span><span class="rtM">${esc(fmtD(r.len))} · Ankunft ${esc(fmtClock(new Date(Date.now() + r.time * 1000)))}${r.via ? ' · über ' + esc(r.via) : ''}</span><span class="rtX${r === fastest ? ' best' : ''}">${esc(extra)}</span>${r.delay > 60 ? `<span class="rtD">${esc(fmtDur(r.delay))} Stau</span>` : ''}${st}</button>`;
  }).join('') + (mode ? `<div class="hint rtMode">${esc(mode)}</div>` : '');
}
function drawAlts() {
  const src = map && map.getSource('alts'); if (!src) return;
  src.setData(nav ? empty : { type: 'FeatureCollection', features: routes.map((r, i) => r === route ? null : { type: 'Feature', properties: { k: i }, geometry: { type: 'LineString', coordinates: r.coords } }).filter(Boolean) });
}
function setRoute(r) {
  if (nav && route && route.wx && !r.wx) r.wx = route.wx.map(h => ({ ...h }));
  route = r; lastIdx = 0; stepIdx = 0; announced = {}; offCount = 0; jamWarned.clear();
  drawRoute(); camsForRoute(r);
  if (r.src === 'Valhalla' && S.key && !r.incT) ttIncidents(r);
  if (r.stress == null && !r.anaPending) analyzeRoutes([r]);
  if (nav) { poisForRoute(r); renderBar(null, null, true); if (S.story) storyPrefetch(r); }
}
function setPanel(which) {
  for (const id of ['idle', 'preview', 'navInfo']) $('#' + id).hidden = id !== which;
}
function cancelDest() {
  $('#pWarn').hidden = true;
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
  lastTrafficCheck = Date.now(); poisForRoute(route); $('#btnStory').classList.toggle('on', !!S.story); if (S.story) storyPrefetch(route);
  if (simulate) startSim(); else if (me) onPos(me.p, me.heading, me.speed, me.acc, false);
}
function stopNav(arrived) {
  nav = false; stopSim(); document.body.classList.remove('nav'); $('#banner').hidden = true; $('#rbar').hidden = true; $('#rbPop').hidden = true; stopStory(); storyFetchAt = []; $('#stMenu').hidden = true; showLimit(undefined); for (const k in alertsOn) delete alertsOn[k]; showAlerts();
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
  if (r.limits) showLimit(limitAt(r, lastIdx)); else limitAround(me.p);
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
  checkCams(s); checkJams(s); checkSection(s); checkWeather(s); checkBumps(s); showAlerts(); renderBar(s, tLeft);
  if (remain < 25 || (st.m === 'arr' && d < 20)) { if ((announced[stepIdx] || 0) < 2) say('Sie haben Ihr Ziel erreicht'); stopNav(true); return; }
  if (S.key && Date.now() - lastTrafficCheck > 240000) { if (r.src === 'Valhalla') { lastTrafficCheck = Date.now(); ttIncidents(r); } else trafficCheck(tLeft); }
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
    applyPuck3d();
  }
  meMarker.setLngLat(p); if (me.heading != null) meMarker.setRotation(me.heading);
  if (map.getLayer('puck3d')) map.triggerRepaint();
  $('#speed b').textContent = Math.round((me.speed || 0) * 3.6);
  $('#gpsState').textContent = fromSim ? 'Probefahrt' : `GPS bereit · Genauigkeit ±${Math.round(acc || 0)} m`;
  if (nav && route) progress();
  else { camsAround(p); limitAround(p); checkCams(0); showAlerts(); checkOverspeed(); $('#speed').hidden = (me.speed || 0) < 1.5; }
  if (follow) camFollow();
  if (!fromSim && Date.now() - (onPos.saved || 0) > 60000) { onPos.saved = Date.now(); LS.set('last', p); }
  if (!fromSim) trackTrip(p, me.speed || 0, acc || 0, Date.now());
  storyTick();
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
  $('#sLimit').checked = S.limitBeep; $('#sWeather').checked = S.weather; renderFavSettings(); renderPuckChoice(); renderVehSettings(); renderStorySettings();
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
  if (kmh && VDEF[S.vehicle] && heavy()) kmh = kmh > 100 ? 100 : kmh === 100 ? 80 : kmh;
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
  if (!els || (nav && route && route.limits)) return;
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
const POIK = {
  fuel: { q: b => `nwr["amenity"="fuel"]${b};`, name: 'Tankstelle', pin: '⛽' },
  shop: { q: b => `nwr["shop"="supermarket"]${b};`, name: 'Supermarkt', pin: '🛒' },
  wc: { q: b => `nwr["amenity"="toilets"]${b};`, name: 'WC', pin: 'WC' },
  cafe: { q: b => `nwr["amenity"="cafe"]${b};nwr["shop"="bakery"]${b};`, name: 'Café', pin: '☕' },
  rest: { q: b => `nwr["highway"~"^(services|rest_area)$"]${b};`, name: 'Rastplatz', pin: 'P' }
};
let poiNote = '', poiSeq = 0;
async function findPOI(kind) {
  if (!POIK[kind]) kind = 'fuel';
  poiKind = kind; poiNote = ''; renderPOI('Suche läuft …'); const seq = ++poiSeq;
  const { pts, s0 } = aheadPoints(), all = new Map(), routeMode = !!(nav && route), K = POIK[kind];
  if (kind === 'fuel') {
    try { for (const x of pts) (await econtrol(x.p)).forEach(st => all.set(st.id, st)); } catch (e) { console.warn(e); }
  }
  if (!all.size) {
    const r = routeMode ? 2500 : 6000;
    const els = await overpass(`[out:json][timeout:20];(${pts.map(x => K.q(`(around:${r},${x.p[1]},${x.p[0]})`)).join('')});out center tags;`);
    (els || []).forEach(e => { const la = e.lat ?? (e.center && e.center.lat), lo = e.lon ?? (e.center && e.center.lon); if (la == null) return;
      const t = e.tags || {};
      all.set('os' + e.id, { id: 'os' + e.id, name: t.name || t.brand || (kind === 'rest' ? (t.highway === 'services' ? 'Raststätte' : 'Rastplatz') : t.shop === 'bakery' ? 'Bäckerei' : K.name), sub: [t.brand && t.name && t.brand !== t.name ? t.brand : '', kind === 'wc' && t.fee === 'yes' ? 'kostenpflichtig' : ''].filter(Boolean).join(' · '), p: [lo, la], price: null, oh: t.opening_hours || '' }); });
  }
  if (seq !== poiSeq) return poiList;
  let list = [...all.values()].map(x => ({ ...x, ...placeOnRoute(x.p, s0) }));
  list.forEach(x => { x.openNow = x.open != null ? x.open : ohOpen(x.oh); });
  if (routeMode) {
    list = list.filter(x => x.ahead > 0 && x.off < 1500).sort((a, b) => a.ahead - b.ahead).slice(0, 20);
    list.forEach(x => x.side = sideOf(route, s0 + x.ahead, x.p));
    renderPOI('Umweg wird berechnet …');
    const ok = await detourFor(list, s0);
    if (seq !== poiSeq) return poiList;
    if (ok) {
      const good = list.filter(x => x.det != null && x.det <= 180).sort((a, b) => a.det - b.det || a.ahead - b.ahead);
      if (good.length) list = good;
      else { list = list.filter(x => x.det != null).sort((a, b) => a.det - b.det).slice(0, 6); if (list.length) poiNote = 'Nichts mit höchstens 3 Minuten Umweg. Das sind die nächstbesten:'; }
    }
  } else list.sort((a, b) => a.ahead - b.ahead);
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
  const rm = nav && route;
  $('#poiList').innerHTML = msg ? `<div class="hint">${esc(msg)}</div>` : (poiNote ? `<div class="hint">${esc(poiNote)}</div>` : '') + poiList.map((x, i) => {
    const info = [rm ? 'in ' + fmtD(x.ahead) : fmtD(x.ahead), rm && x.side ? x.side : '', x.openNow === true ? '<i class="op">offen</i>' : x.openNow === false ? '<i class="cl">zu</i>' : '', x.sub ? esc(x.sub) : ''].filter(Boolean).join(' · ');
    const det = x.det != null ? `<div class="det${x.det <= 90 ? ' good' : ''}">+${x.det < 60 ? '<1' : Math.round(x.det / 60)} min</div>` : '';
    return `<div class="poi"><div class="poiI"><b>${esc(x.name)}</b><span>${info}</span></div>${det}${x.price ? `<div class="price${x.price === cheapest ? ' best' : ''}">${esc(x.price.toFixed(3).replace('.', ','))} €</div>` : ''}<button class="ghost" data-i="${i}">${dest ? 'Als Stopp' : 'Hinfahren'}</button></div>`;
  }).join('');
  poiMarkers.forEach(m => m.remove());
  poiMarkers = msg ? [] : poiList.map(x => { const el = document.createElement('div'); el.className = 'poiPin'; el.textContent = POIK[poiKind].pin; return new maplibregl.Marker({ element: el }).setLngLat(x.p).addTo(map); });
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
  if (/erzähler (aus|stopp)|keine geschichten/.test(t)) { setStory(false); return; }
  if (/erzähler( an| ein)?$|erzähl (mir )?was|geschichten an/.test(t)) { setStory(true); return; }
  if (/^(später|merken|merk dir das)/.test(t)) { storyLater(); return; }
  if (/überspringen|nächste geschichte|^weiter$/.test(t)) { stopStory(); return; }
  if (/ton aus|stumm|ruhe|leise/.test(t)) { if (S.voice) $('#btnMute').click(); return; }
  if (/ton an|ansagen an|lauter/.test(t)) { S.voice = true; saveS(); say('Ansagen sind an'); return; }
  if (/wie (lange|weit)|wann (bin|komme)|ankunft|restzeit/.test(t)) {
    if (nav && route) say(`Ankunft um ${$('#nEta').textContent}, noch ${$('#nLeft').textContent.replace('h', 'Stunden').replace('min', 'Minuten')} und ${$('#nDist').textContent.replace('km', 'Kilometer').replace(' m', ' Meter')}`, true);
    else say('Es läuft gerade keine Navigation', true);
    return;
  }
  if (/geparkt|mein auto|zum auto|wo steht/.test(t)) { if (LS.get('parked', null)) { say('Ich zeige dir dein Auto', true); goParked(); } else say('Ich habe noch keinen Parkplatz gespeichert', true); return; }
  if (/statistik|fahrten|wie viel.*gefahren|kilometer/.test(t)) { openStats(); return; }
  const kind = /tank|sprit|diesel|benzin/.test(t) ? 'fuel' : /toilette|wc|klo/.test(t) ? 'wc' : /kaffee|café|cafe|bäcker/.test(t) ? 'cafe' : /supermarkt|einkaufen|billa|spar|hofer|lidl/.test(t) && !/stopp|halt/.test(t) ? 'shop' : /rast|pause/.test(t) ? 'rest' : null;
  if (kind) {
    $('#poi').hidden = false; const l = await findPOI(kind);
    if (l.length) { const x = l[0]; say(`${{ fuel: 'Nächste Tankstelle', rest: 'Nächste Raststätte', wc: 'Nächstes WC', cafe: 'Nächstes Café', shop: 'Nächster Supermarkt' }[kind]}: ${x.name}${x.det != null ? `, ${Math.max(1, Math.round(x.det / 60))} Minuten Umweg` : ''}, ${nav && route ? 'in ' : ''}${fmtD(x.ahead).replace('km', 'Kilometern').replace(' m', ' Metern')}${x.price ? `, ${FUELS[S.fuel]} ${x.price.toFixed(2).replace('.', ' Euro ')}` : ''}`, true); }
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

/* ---------- Stauarten ---------- */
function jamCol(j) {
  if (j.cat === 'ROAD_CLOSURE') return '#1a1a1a';
  const m = j.mag || 0;
  if (m === 1) return '#fdd835'; if (m === 2) return '#fb8c00'; if (m === 3) return '#e53935';
  return j.cat === 'ROAD_WORK' ? '#fb8c00' : '#e53935';
}
function jamWhat(j) {
  if (j.cat === 'ROAD_CLOSURE') return 'Straßensperre'; if (j.cat === 'ROAD_WORK') return 'Baustelle';
  return j.mag === 1 ? 'Stockender Verkehr' : j.mag === 2 ? 'Zähfließender Verkehr' : 'Stau';
}

/* ---------- Stressfrei und Fahrzeug-Profile (Valhalla) ---------- */
const VEH = { car: 'PKW', van: 'Transporter', camper: 'Wohnmobil', trailer: 'Anhänger', low: 'Tiefergelegt' };
const VDEF = { van: { h: 1.95, w: 2.0, l: 5.2, t: 3.2 }, camper: { h: 3.0, w: 2.35, l: 7.0, t: 3.5 }, trailer: { h: 2.2, w: 2.1, l: 10, t: 3.5 } };
const vdim = () => VDEF[S.vehicle] ? Object.assign({}, VDEF[S.vehicle], (S.vdims || {})[S.vehicle] || {}) : null;
const useVH = () => S.comfort > 0 || !!VDEF[S.vehicle];
const fmtM = v => String(Math.round(v * 100) / 100).replace('.', ',') + ' m';
const heavy = () => S.vehicle === 'trailer' || (S.vehicle === 'camper' && vdim().t > 3.5);
function decode6(str) {
  const out = []; let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (let k = 0; k < 2; k++) {
      let b, sh = 0, res = 0;
      do { b = str.charCodeAt(i++) - 63; res |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
      const d = res & 1 ? ~(res >> 1) : res >> 1;
      if (k === 0) lat += d; else lon += d;
    }
    out.push([lon / 1e6, lat / 1e6]);
  }
  return out;
}
function vhCosting() {
  const o = {}, c = S.comfort || 0;
  if (c > 0) Object.assign(o, { maneuver_penalty: 5 + c * 12, use_highways: Math.min(1, 0.5 + c * 0.15), use_living_streets: Math.max(0, Math.round((0.1 - c * 0.04) * 100) / 100), service_penalty: 15 + c * 25, use_tracks: 0, exclude_unpaved: true });
  if (S.avoidMw) o.use_highways = 0;
  const d = vdim(); if (d) Object.assign(o, { height: d.h, width: d.w, length: d.l, weight: d.t });
  if (S.vehicle && VDEF[S.vehicle] && heavy()) o.top_speed = 100;
  return o;
}
const VHT = { 7: 0, 8: 0, 9: 45, 10: 90, 11: 135, 12: 180, 13: 180, 14: -135, 15: -90, 16: -45, 17: 0, 18: 30, 19: -30, 20: 30, 21: -30, 22: 0, 23: 30, 24: -30, 25: 0, 28: 0, 29: 0, 36: 30, 37: -30 };
async function routeVH(pts, alt) {
  const req = { locations: pts.map(p => ({ lat: +p[1].toFixed(6), lon: +p[0].toFixed(6), type: 'break' })), costing: 'auto', costing_options: { auto: vhCosting() },
    units: 'kilometers', language: 'de-DE', directions_options: { units: 'kilometers', language: 'de-DE' } };
  if (alt) req.alternates = 2;
  const res = await fetch('https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(JSON.stringify(req)));
  if (!res.ok) { let m = ''; try { m = (await res.json()).error || ''; } catch (e) {} throw new Error('Valhalla ' + res.status + (m ? ': ' + m : '')); }
  const j = await res.json();
  return [j.trip, ...(j.alternates || []).map(a => a.trip)].filter(Boolean).map(vhParse);
}
function vhParse(trip) {
  const coords = [], steps = [];
  trip.legs.forEach((leg, li) => {
    const sh = decode6(leg.shape), off = coords.length ? coords.length - 1 : 0;
    if (coords.length) sh.shift();
    coords.push(...sh);
    const last = li === trip.legs.length - 1;
    for (const m of leg.maneuvers || []) {
      const t = m.type, i = Math.min(off + (m.begin_shape_index || 0), coords.length - 1);
      let text = String(m.instruction || '').replace(/\.\s*$/, ''), mm, silent = false, exit;
      if (t >= 1 && t <= 3) { mm = 'dep'; silent = true; }
      else if (t >= 4 && t <= 6) { if (last) { mm = 'arr'; text = 'Sie haben Ihr Ziel erreicht'; } else { mm = 'wp'; text = 'Sie haben Ihren Zwischenstopp erreicht'; } }
      else if (t === 26) { mm = 'rb'; exit = m.roundabout_exit_count; }
      else if (t === 27) continue;
      else { mm = VHT[t] ?? 0; silent = t === 7 || t === 8 || t === 25; }
      steps.push({ i, text, m: mm, exit, street: (m.street_names || m.begin_street_names || [])[0] || '', silent });
    }
  });
  const r = prepRoute({ coords, time: trip.summary.time, delay: 0, steps, jams: [], limits: null, src: 'Valhalla' });
  r.baseTime = r.time; return r;
}
/* Staus aus TomTom-Verkehrsmeldungen auf eine Valhalla-Route legen */
async function ttIncidents(r) {
  if (!S.key || !r || r.src !== 'Valhalla') return;
  r.incT = Date.now();
  const boxes = []; let start = 0;
  while (start < r.coords.length - 1 && r.cum[start] < 300000) {
    let w = 180, s = 90, e = -180, n = -90, i = start;
    for (; i < r.coords.length; i++) { const [x, y] = r.coords[i]; w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); if (r.cum[i] - r.cum[start] > 40000) break; }
    boxes.push([w - .002, s - .002, e + .002, n + .002].map(v => v.toFixed(5)).join(',')); start = i;
  }
  const fields = '{incidents{type,geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,delay}}}', all = [];
  await Promise.all(boxes.map(async b => {
    try { const res = await fetch(`https://api.tomtom.com/traffic/services/5/incidentDetails?key=${encodeURIComponent(S.key)}&bbox=${b}&fields=${encodeURIComponent(fields)}&language=de-DE&timeValidityFilter=present`); if (res.ok) all.push(...((await res.json()).incidents || [])); } catch (e) {}
  }));
  if (r !== route && !routes.includes(r)) return;
  const jams = [], seen = new Set();
  for (const x of all) {
    const g = x.geometry, p = x.properties || {}, ic = p.iconCategory;
    if (!g || g.type !== 'LineString' || !g.coordinates || g.coordinates.length < 2) continue;
    if (![0, 1, 6, 7, 8, 9, 14].includes(ic) && !p.delay) continue;
    const c = g.coordinates, A = locate(r, c[0], 0, true), B = locate(r, c[c.length - 1], 0, true);
    if (A.d > 35 || B.d > 35 || B.s - A.s < 30) continue;
    if (locate(r, c[c.length >> 1], 0, true).d > 40) continue;
    const key = A.i + ':' + B.i; if (seen.has(key)) continue; seen.add(key);
    jams.push({ a: A.i, b: Math.min(B.i + 1, r.coords.length - 1), cat: ic === 8 ? 'ROAD_CLOSURE' : ic === 9 ? 'ROAD_WORK' : 'JAM', mag: p.magnitudeOfDelay || 0, delay: p.delay || 0 });
  }
  jams.sort((p, q) => p.a - q.a);
  r.jams = jams; r.delay = jams.reduce((t, j) => t + j.delay, 0); r.time = r.baseTime + r.delay;
  if (r === route) drawRoute();
  if (!nav && routes.includes(r)) renderRoutes();
}

/* Stress-Bewertung: Linksabbieger ohne Ampel, Abbiegungen, 30er, Steigungen, Schwellen */
async function elevFor(r) {
  const n = Math.min(100, Math.max(2, Math.floor(r.len / 150) + 1)), sp = r.len / (n - 1), P = [];
  for (let k = 0; k < n; k++) P.push(pointAt(r, k * sp).p);
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${P.map(p => p[1].toFixed(4)).join(',')}&longitude=${P.map(p => p[0].toFixed(4)).join(',')}`);
    if (!res.ok) return 0;
    const h = (await res.json()).elevation || []; let steep = 0;
    for (let k = 1; k < h.length; k++) if (Math.abs(h[k] - h[k - 1]) / sp > 0.09) steep++;
    return steep;
  } catch (e) { return 0; }
}
function routeBoxes(r, len) {
  const boxes = []; let start = 0;
  while (start < r.coords.length - 1) {
    let w = 180, s = 90, e = -180, n = -90, i = start;
    for (; i < r.coords.length; i++) { const [x, y] = r.coords[i]; w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); if (r.cum[i] - r.cum[start] > len) break; }
    boxes.push(`(${(s - .001).toFixed(5)},${(w - .0015).toFixed(5)},${(n + .001).toFixed(5)},${(e + .0015).toFixed(5)})`); start = i;
  }
  return boxes;
}
async function analyzeRoutes(rs) {
  const low = S.vehicle === 'low';
  rs.forEach(r => {
    r.anaPending = true; r.turns = 0; r.leftPts = [];
    r.steps.forEach(st => { if (typeof st.m !== 'number' || st.silent) return; if (Math.abs(st.m) >= 60) r.turns++; if (st.m <= -60 && st.m > -180) r.leftPts.push(r.coords[st.i]); });
    r.slow30 = (r.limits || []).filter(x => x.kmh <= 30).reduce((t, x) => t + (r.cum[Math.min(x.b, r.coords.length - 1)] - r.cum[x.a]), 0) / 1000;
  });
  const lefts = rs.flatMap(r => r.leftPts).slice(0, 80);
  let q = lefts.map(p => `node["highway"="traffic_signals"](around:35,${p[1].toFixed(5)},${p[0].toFixed(5)});`).join('');
  if (low) q += rs.flatMap(r => routeBoxes(r, 15000)).map(b => `node["traffic_calming"~"^(bump|hump|table|cushion|yes)$"]${b};`).join('');
  const [els, ...steep] = await Promise.all([q ? overpass(`[out:json][timeout:25];(${q});out body;`) : Promise.resolve([]), ...rs.map(elevFor)]);
  const sig = (els || []).filter(e => e.tags && e.tags.highway === 'traffic_signals').map(e => [e.lon, e.lat]);
  const bumps = (els || []).filter(e => e.tags && e.tags.traffic_calming).map(e => [e.lon, e.lat]);
  rs.forEach((r, k) => {
    r.leftNoSig = els ? r.leftPts.filter(p => !sig.some(s => dist(s, p) < 40)).length : Math.round(r.leftPts.length / 2);
    r.steep = steep[k] || 0;
    if (low) r.bumps = bumps.map(p => { const L = locate(r, p, 0, true); return L.d < 12 ? L.s : null; }).filter(s => s != null).sort((a, b) => a - b);
    const pts = r.leftNoSig * 3 + r.turns + r.slow30 * 4 + r.steep * 2 + (low && r.bumps ? r.bumps.length * 0.5 : 0);
    r.stress = pts / Math.max(1, Math.sqrt(r.len / 1000));
    r.stressLv = r.stress < 3 ? 1 : r.stress < 6 ? 2 : 3;
    r.anaPending = false;
  });
  return rs;
}
const routeCost = r => r.time + (S.comfort || 0) * (r.stress || 0) * 40 + (S.vehicle === 'low' && r.bumps ? r.bumps.length * 20 : 0);

/* Parkhaus zu niedrig? */
async function checkParkHeight(d) {
  const box = $('#pWarn'); box.hidden = true; const v = vdim(); if (!v || !d) return;
  const els = await overpass(`[out:json][timeout:15];nwr["amenity"="parking"]["maxheight"](around:400,${d.p[1]},${d.p[0]});out center tags;`);
  if (!els || dest !== d) return;
  const low = els.map(e => ({ n: e.tags.name || (e.tags.parking === 'underground' ? 'Tiefgarage' : 'Parkhaus'), h: parseFloat(String(e.tags.maxheight).replace(',', '.')) })).filter(x => x.h > 0 && x.h < v.h + 0.05);
  if (!low.length) return;
  box.hidden = false;
  box.textContent = `Achtung, zu niedrig für dein Fahrzeug (${fmtM(v.h)}): ` + low.slice(0, 3).map(x => `${x.n} nur ${fmtM(x.h)}`).join(', ');
}

/* Bodenschwellen-Warnung (tiefergelegt) */
function checkBumps(s) {
  delete alertsOn.bump;
  if (S.vehicle !== 'low' || !route || !route.bumps) return;
  const b = route.bumps.find(x => x - s > -5 && x - s < 200); if (b == null) return;
  const d = Math.max(0, b - s);
  alertsOn.bump = { cls: 'jam', icon: '<span class="wxBig">⚠</span>', title: d > 20 ? `Bodenschwelle in ${fmtD(d)}` : 'Bodenschwelle', sub: 'Langsam fahren' };
  const key = 'bump' + Math.round(b);
  if (d < 150 && !warned.has(key)) { warned.add(key); beep(1); say('Bodenschwelle'); }
}

/* ---------- Tankstellen und Rastplätze entlang der Route (für die Leiste) ---------- */
function sideOf(r, s, p) { const a = pointAt(r, s); return ((bearing(a.p, p) - a.h + 540) % 360) - 180 > 0 ? 'rechts' : 'links'; }
async function poisForRoute(r) {
  if (!r || r.poiLoaded) return; r.poiLoaded = true;
  const boxes = routeBoxes(r, 15000);
  const els = await overpass(`[out:json][timeout:25];(${boxes.map(b => `nwr["amenity"="fuel"]${b};nwr["highway"~"^(services|rest_area)$"]${b};`).join('')});out center tags;`);
  if (!els) { r.poiLoaded = false; return; }
  const fuel = [], rest = [];
  for (const e of els) {
    const la = e.lat ?? (e.center && e.center.lat), lo = e.lon ?? (e.center && e.center.lon); if (la == null) continue;
    const t = e.tags || {}, p = [lo, la], L = locate(r, p, 0, true), isF = t.amenity === 'fuel';
    if (L.d > (isF ? 150 : 300)) continue;
    const fast = (limitAt(r, L.i) || 0) >= 110;
    if ((!isF || fast) && L.d > 25 && sideOf(r, L.s, p) === 'links') continue;
    const x = { id: e.type + e.id, s: L.s, p, name: t.name || t.brand || (isF ? 'Tankstelle' : t.highway === 'services' ? 'Raststätte' : 'Rastplatz'), sub: t.brand && t.name && t.brand !== t.name ? t.brand : '' };
    const list = isF ? fuel : rest;
    if (!list.some(y => Math.abs(y.s - x.s) < 120)) list.push(x);
  }
  r.fuel = fuel.sort((a, b) => a.s - b.s); r.rest = rest.sort((a, b) => a.s - b.s);
  if (r === route) renderBar(null, null, true);
}
let priceBusy = false;
async function fuelPrice(x) {
  if (priceBusy) return; priceBusy = true; x.tried = true;
  try {
    const list = await econtrol(x.p); let best = null, bd = 250;
    for (const y of list) { const d = dist(y.p, x.p); if (d < bd) { bd = d; best = y; } }
    if (best) { x.price = best.price; x.open = best.open; }
  } catch (e) {}
  priceBusy = false;
}

/* ---------- Routenleiste rechts ---------- */
const BI = {
  cam: `<svg viewBox="0 0 36 36"><rect x="3" y="9" width="24" height="16" rx="3" fill="#fff"/><circle cx="15" cy="17" r="5" fill="#e53935"/><path d="M27 13l6-3v14l-6-3z" fill="#fff"/></svg>`,
  sc: '<b>SC</b>',
  jam: `<svg viewBox="0 0 24 24"><path d="M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11v6.5a1 1 0 0 1-1 1h-1.2a1 1 0 0 1-1-1V17H8.2v.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" fill="#fff"/><circle cx="8" cy="13.5" r="1.4" fill="#333"/><circle cx="16" cy="13.5" r="1.4" fill="#333"/></svg>`,
  fuel: `<svg viewBox="0 0 24 24"><path d="M5 20V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v14z" fill="#fff"/><rect x="7" y="6.5" width="6" height="4" rx="1" fill="#1565c0"/><path d="M15 9h1.5l2 2v6a1.3 1.3 0 0 0 2.6 0V9l-2.6-2.6" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
  rest: '<b>P</b>', wp: '<b>●</b>',
  bump: `<svg viewBox="0 0 24 24"><path d="M2 18h20M5 18c2-6 12-6 14 0" fill="none" stroke="#111" stroke-width="2.6" stroke-linecap="round"/></svg>`
};
let barT = 0, barItems = [], lastBarS = 0, lastBarT = 0;
function renderBar(s, tLeft, force) {
  const el = $('#rbar'); if (!nav || !route) { el.hidden = true; return; }
  if (s == null) { s = lastBarS; tLeft = lastBarT; } else { lastBarS = s; lastBarT = tLeft; }
  if (!force && Date.now() - barT < 900) return; barT = Date.now();
  el.hidden = false;
  const r = route, rem = Math.max(1, r.len - s), K = 2500, LG = Math.log(1 + rem / K) || 1;
  const y = d => Math.max(0, Math.min(1, Math.log(1 + Math.max(0, d) / K) / LG));
  const H = $('#rbTrack').clientHeight || 300, items = [];
  let delayAhead = 0;
  for (const j of r.jams) {
    const a = r.cum[j.a] - s, b = r.cum[j.b] - s; if (b <= 0) continue; delayAhead += j.delay || 0;
    const min = Math.round((j.delay || 0) / 60);
    items.push({ seg: 1, d: a, d2: b, col: jamCol(j), kind: 'jam', title: jamWhat(j), sub: (a > 0 ? 'in ' + fmtD(a) : 'du bist drin') + ` · ${fmtD(r.cum[j.b] - r.cum[j.a])} lang` + (min ? ` · ca. ${min} min` : ''), prio: 1 });
  }
  if (S.cams) {
    for (const c of r.cams) { const d = c.s - s; if (d > -20) items.push({ d, kind: 'cam', title: 'Blitzer', sub: (c.max ? `${c.max} km/h · ` : '') + 'in ' + fmtD(Math.max(0, d)), prio: 0 }); }
    for (const x of r.sc || []) { const a = x.a - s, b = x.b - s; if (b > 0) items.push({ seg: 1, side: 1, d: a, d2: b, col: '#1e88e5', kind: 'sc', title: 'Section Control', sub: (x.max ? `${x.max} km/h · ` : '') + `${fmtD(x.b - x.a)} lang` + (a > 0 ? ' · in ' + fmtD(a) : ''), prio: 2 }); }
  }
  r.steps.forEach(st => { if (st.m === 'wp' && !st.passed) { const d = r.cum[st.i] - s; if (d > 0) items.push({ d, kind: 'wp', title: 'Zwischenstopp', sub: 'in ' + fmtD(d), prio: 1 }); } });
  let priced = 0;
  for (const x of r.fuel || []) {
    const d = x.s - s; if (d < -30) continue;
    if (!x.tried && priced < 3 && d < 40000) { priced++; fuelPrice(x); }
    if (d < 40000) priced++;
    items.push({ d, kind: 'fuel', title: x.name, sub: (x.price ? `${FUELS[S.fuel]} ${x.price.toFixed(3).replace('.', ',')} € · ` : '') + 'in ' + fmtD(Math.max(0, d)) + (x.open === false ? ' · geschlossen' : ''), label: x.price ? x.price.toFixed(2).replace('.', ',') : '', x, prio: 3 });
  }
  for (const x of r.rest || []) { const d = x.s - s; if (d > -30) items.push({ d, kind: 'rest', title: x.name, sub: 'in ' + fmtD(Math.max(0, d)), x, prio: 4 }); }
  if (S.weather && r.wx) for (const h of r.wx) { const d = h.s - s; if (h.haz && d > -2000) items.push({ d, kind: 'wx', title: h.haz, sub: `${h.t} °C · ` + (d > 0 ? 'in ' + fmtD(d) : 'jetzt'), ico: h.icon, prio: 2 }); }
  if (S.vehicle === 'low' && r.bumps) for (const b of r.bumps) { const d = b - s; if (d > -5) items.push({ d, kind: 'bump', title: 'Bodenschwelle', sub: 'in ' + fmtD(Math.max(0, d)), prio: 5 }); }
  barItems = items;
  const placed = [], html = [];
  items.forEach((it, n) => { if (it.seg) { const a = y(it.d), b = y(it.d2); html.push(`<div class="rbSeg${it.side ? ' sc' : ''}" style="bottom:${(a * 100).toFixed(2)}%;height:${Math.max(0.6, (b - a) * 100).toFixed(2)}%;background:${it.col}"></div>`); } });
  [...items.keys()].sort((p, q) => items[p].prio - items[q].prio || items[p].d - items[q].d).forEach(n => {
    const it = items[n], px = y(it.d) * H;
    if (placed.some(v => Math.abs(v - px) < 24) || placed.length > 18) return; placed.push(px);
    const bg = it.kind === 'jam' ? it.col : '';
    html.push(`<i class="bi ${it.kind}" data-n="${n}" style="bottom:${(px / H * 100).toFixed(2)}%${bg ? ';background:' + bg : ''}">${it.ico || BI[it.kind] || ''}${it.label ? `<em>${esc(it.label)}</em>` : ''}</i>`);
  });
  $('#rbItems').innerHTML = html.join('');
  $('#rbEta').textContent = fmtClock(new Date(Date.now() + (tLeft || 0) * 1000));
  $('#rbKm').textContent = fmtD(rem);
  const dm = Math.round(delayAhead / 60); $('#rbDelay').hidden = dm < 1; $('#rbDelay').textContent = `+${dm} min`;
  const inJam = items.find(it => it.kind === 'jam' && it.d <= 0 && it.d2 > 0);
  const next = items.filter(it => it.d > 0).sort((a, b) => a.d - b.d)[0];
  $('#rbNext').innerHTML = inJam ? `<span style="color:${inJam.col === '#fdd835' ? '#c9a800' : inJam.col}">noch ${esc(fmtD(inJam.d2))}</span>` : next ? `<i class="bi mini ${next.kind}"${next.kind === 'jam' ? ` style="background:${next.col}"` : ''}>${next.ico || BI[next.kind] || ''}</i>${esc(fmtD(next.d))}` : '';
}
let popT;
function barPop(n) {
  const it = barItems[n]; if (!it) return;
  const el = $('#rbPop'); el.hidden = false;
  el.innerHTML = `<b>${esc(it.title)}</b><span>${esc(it.sub || '')}</span>` + (it.x ? `<button class="primary" id="rbStop">Als Stopp einfügen</button>` : '');
  if (it.x) $('#rbStop').onclick = () => { el.hidden = true; usePOI({ name: it.x.name, sub: it.x.sub || '', p: it.x.p }); };
  clearTimeout(popT); popT = setTimeout(() => el.hidden = true, 6000);
}

/* ---------- Öffnungszeiten (einfache OSM-Angaben) ---------- */
const OHD = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
function ohOpen(oh, now = new Date()) {
  if (!oh) return null; oh = String(oh).trim(); if (oh === '24/7') return true;
  const dw = now.getDay(), mins = now.getHours() * 60 + now.getMinutes(); let res = null;
  for (let rule of oh.split(';')) {
    rule = rule.trim(); if (!rule) continue;
    const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*-\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))?\s*,?\s*)+)?\s*(.*)$/);
    if (!m) return null;
    let days = null;
    if (m[1]) {
      days = new Set();
      for (const part of m[1].split(',').map(x => x.trim()).filter(Boolean)) {
        const [a, b] = part.split('-').map(x => OHD.indexOf(x.trim()));
        if (b == null || b < 0) days.add(a); else for (let k = a, g = 0; g < 8; k = (k + 1) % 7, g++) { days.add(k); if (k === b) break; }
      }
    }
    const tp = m[2].trim();
    if (/^PH|^SH/.test(tp)) continue;
    if (days && !days.has(dw)) continue;
    if (/^(off|closed)$/.test(tp)) { res = false; continue; }
    if (tp === '24/7') { res = true; continue; }
    const spans = tp.split(',').map(x => x.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/));
    if (!tp || spans.some(x => !x)) return null;
    res = spans.some(x => { const a = +x[1] * 60 + +x[2], b = +x[3] * 60 + +x[4]; return b > a ? mins >= a && mins < b : mins >= a || mins < b; });
  }
  return res;
}

/* ---------- Umweg-Berechnung für „Auf dem Weg“ ---------- */
async function detourFor(list, s0) {
  const n = list.length; if (!n || !route) return false;
  const A = list.map(x => { const sr = s0 + x.ahead; return sr - 1200 <= s0 && me ? me.p : pointAt(route, sr - 1200).p; });
  const B = list.map(x => pointAt(route, Math.min(route.len, s0 + x.ahead + 1500)).p);
  const C = list.map(x => x.p), all = [...A, ...C, ...B];
  const rng = (a, b) => Array.from({ length: b - a }, (_, k) => a + k).join(';');
  try {
    const res = await fetch(`https://router.project-osrm.org/table/v1/driving/${all.map(p => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(';')}?sources=${rng(0, 2 * n)}&destinations=${rng(n, 3 * n)}`);
    const j = await res.json(); if (j.code !== 'Ok') return false;
    const D = j.durations;
    list.forEach((x, i) => { const ac = D[i][i], cb = D[n + i][n + i], ab = D[i][n + i]; x.det = ac == null || cb == null || ab == null ? null : Math.max(0, ac + cb - ab); });
    return true;
  } catch (e) { return false; }
}

/* ---------- Reihenfolge der Stopps optimieren ---------- */
async function optimizeStops() {
  if (stops.length < 2 || !dest) return;
  const from = me ? me.p : map.getCenter().toArray(), pts = [from, ...stops.map(x => x.p), dest.p];
  toast('Reihenfolge wird optimiert …', 1500);
  try {
    const res = await fetch(`https://router.project-osrm.org/trip/v1/driving/${pts.map(p => p[0].toFixed(6) + ',' + p[1].toFixed(6)).join(';')}?source=first&destination=last&roundtrip=false&overview=false`);
    const j = await res.json(); if (j.code !== 'Ok') throw new Error(j.code);
    const order = j.waypoints.map((w, i) => ({ i, k: w.waypoint_index })).slice(1, -1).sort((a, b) => a.k - b.k).map(o => stops[o.i - 1]);
    const same = order.every((x, i) => x === stops[i]);
    stops = order; drawStops();
    toast(same ? 'Die Reihenfolge war schon die beste' : 'Reihenfolge optimiert: ' + stops.map(x => x.name).join(' → '), 4000);
    if (!same) computeRoutes();
  } catch (e) { toast('Optimieren gerade nicht möglich'); }
}

/* ---------- Einstellungen Fahrweise und Fahrzeug ---------- */
const COMFORT_TXT = ['Schnellste Route, wie bisher.', 'Etwas ruhiger: weniger Abbiegen, Wohnstraßen und 30er-Zonen werden gemieden.', 'Entspannt: große Straßen bevorzugt, wenig Abbiegen, Linksabbieger ohne Ampel zählen stark.', 'Ganz entspannt: etwas Umweg ist ok, Hauptsache stressfrei.'];
function renderVehSettings() {
  $('#sComfort').value = S.comfort || 0; $('#sComfortTxt').textContent = COMFORT_TXT[S.comfort || 0];
  document.querySelectorAll('#sVehicle button').forEach(b => b.classList.toggle('on', b.dataset.v === S.vehicle));
  const d = vdim(); $('#vDims').hidden = !d;
  if (d) { $('#vH').value = String(d.h).replace('.', ','); $('#vW').value = String(d.w).replace('.', ','); $('#vL').value = String(d.l).replace('.', ','); $('#vT').value = String(d.t).replace('.', ','); }
  let t = '';
  if (S.vehicle === 'low') t = 'Bodenschwellen werden gezählt, Routen mit weniger Schwellen bevorzugt, und du wirst vor jeder Schwelle gewarnt.';
  else if (d) t = 'Die Route meidet zu niedrige Unterführungen, zu schmale Straßen und Gewichtsgrenzen. Beim Ziel wirst du vor zu niedrigen Parkhäusern gewarnt.' + (heavy() ? ' Das Tempolimit zeigt 100 auf der Autobahn und 80 auf Freilandstraßen.' : '');
  if (useVH()) t += ' Die Route rechnet dafür Valhalla (OpenStreetMap). Staus kommen weiter von TomTom. Die Kartendaten sind nicht überall vollständig: Schilder gelten immer.';
  $('#sVehTxt').textContent = t.trim();
}
function saveDims() {
  if (!VDEF[S.vehicle]) return;
  const num = id => { const v = parseFloat(String($(id).value).replace(',', '.')); return v > 0 && v < 50 ? v : undefined; };
  S.vdims = S.vdims || {}; const d = {};
  for (const [k, id] of [['h', '#vH'], ['w', '#vW'], ['l', '#vL'], ['t', '#vT']]) { const v = num(id); if (v) d[k] = v; }
  S.vdims[S.vehicle] = d; saveS(); renderVehSettings();
}

/* ---------- Erzähler: Geschichten zu Orten entlang der Strecke ---------- */
const PIPER_VOICE = 'de_DE-thorsten-medium';
let piperMod = null, piperOk = false;
async function piperLib() {
  if (!piperMod) piperMod = await import('https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/+esm');
  return piperMod;
}
async function piperCheck() {
  if (S.engine !== 'piper') return;
  try { const t = await piperLib(); piperOk = (await t.stored()).includes(PIPER_VOICE); } catch (e) { piperOk = false; }
  renderStorySettings();
}
async function piperDownload() {
  const st = $('#pipState'); st.textContent = 'Stimme wird geladen …';
  try {
    const t = await piperLib();
    await t.download(PIPER_VOICE, p => { if (p && p.total) st.textContent = `Stimme wird geladen … ${Math.round(p.loaded / p.total * 100)} %`; });
    piperOk = true; S.engine = 'piper'; saveS(); renderStorySettings(); toast('Thorsten-Stimme ist bereit');
  } catch (e) { console.warn(e); st.textContent = 'Laden hat nicht geklappt. Bitte mit WLAN nochmal versuchen.'; }
}
async function piperWav(text) {
  const t = await piperLib();
  return t.predict({ text, voiceId: PIPER_VOICE });
}
const usePiper = () => S.engine === 'piper' && piperOk;

/* Wiedergabe: Geschichte kann für Navi-Ansagen pausiert werden */
let story = null; // { it, audio, phone, paused }
function chime() {
  if (!actx || !S.voice) return;
  [[660, 0], [880, 0.18]].forEach(([f, d]) => {
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + d;
    o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.55);
  });
}
function phoneSay(t, onend) {
  if (NATIVE && plug('TextToSpeech')) { plug('TextToSpeech').speak({ text: t, lang: 'de-DE', rate: 1.0, volume: 1.0, queueStrategy: 0 }).then(() => onend && onend()).catch(() => onend && onend()); return; }
  if (!('speechSynthesis' in window)) { onend && onend(); return; }
  const u = new SpeechSynthesisUtterance(t);
  u.lang = voice ? voice.lang : 'de-DE'; if (voice) u.voice = voice; u.rate = 1.02;
  if (onend) { u.onend = onend; u.onerror = onend; }
  speechSynthesis.speak(u);
}
function stopStory(silent) {
  if (!story) return;
  const s = story; story = null;
  if (s.audio) { s.audio.pause(); URL.revokeObjectURL(s.audio.src); }
  if (s.phone) { if (NATIVE && plug('TextToSpeech')) plug('TextToSpeech').stop().catch(() => {}); else if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  storyCard();
}
/* vor einer Navi-Ansage: Geschichte anhalten (Piper) bzw. abbrechen (Handy-Stimme) */
function storyYield() {
  if (!story) return () => {};
  if (story.audio && !story.audio.paused) { const s = story; s.audio.pause(); return () => { if (story === s) s.audio.play().catch(() => {}); }; }
  if (story.phone) stopStory();
  return () => {};
}
async function playStory(it, text) {
  stopStory(true);
  const s = { it, text }; story = s; storyCard();
  chime();
  await new Promise(r => setTimeout(r, 700));
  if (story !== s) return;
  const done = () => { if (story === s) { story = null; storyCard(); } };
  if (usePiper()) {
    try {
      const wav = await piperWav(text); if (story !== s) return;
      s.audio = new Audio(URL.createObjectURL(wav)); s.audio.onended = done; s.audio.onerror = done;
      await s.audio.play(); return;
    } catch (e) { console.warn('Piper', e); if (story !== s) return; }
  }
  s.phone = true; phoneSay(text, done);
}

/* Orte aus Wikipedia */
const storyPool = new Map(), storyDone = new Set(LS.get('storyDone', []));
let storyFetchAt = [], storyLastT = 0, storyLastP = null, storyTickT = 0, storyQ = Promise.resolve();
const SKW = {
  plus: [[/burg|schloss|festung|ruine|stift\b|kloster|abtei|basilika|dom\b|wallfahrt/i, 3], [/berg\b|gipfel|see\b|wasserfall|klamm|schlucht|höhle|naturdenkmal|nationalpark|aussicht|moor\b/i, 2.5],
    [/kirche|kapelle|turm|brücke|viadukt|denkmal|museum|römer|kelten|schlacht|kraftwerk|staudamm|pass\b|tunnel/i, 1.5]],
  minus: [[/ist eine (markt)?gemeinde|ist eine stadtgemeinde|katastralgemeinde|ortschaft|ortsteil|ist ein dorf|ist eine rotte|zählsprengel|bezirk\b|wahlkreis/i, 3],
    [/bahnhof|haltestelle|haltepunkt|straße|autobahn|schnellstraße|anschlussstelle|unternehmen|gmbh|fußball|sportverein|schule|gymnasium|krankenhaus|friedhof|bundesstraße|landesstraße|sender|umspannwerk/i, 2.5]],
  odd: /sage|legende|mythos|spuk|geist|hexe|drache|teufel|schatz|mord|hinrichtung|galgen|pest|verlassen|lost place|rekord|größte|älteste|höchste|längste|kurios|einzige|geheim|verschollen|einsturz|katastrophe/i
};
function storyScore(x) {
  const t = x.title + ' ' + x.ext.slice(0, 220);
  let k = 0;
  for (const [re, w] of SKW.plus) if (re.test(t)) { k = Math.max(k, w); }
  for (const [re, w] of SKW.minus) if (re.test(x.ext.slice(0, 160))) k -= w;
  const lenS = Math.max(0, Math.min(2.2, Math.log10(x.len || 1000) - 3));
  const odd = SKW.odd.test(x.ext) ? 1 : 0;
  x.odd = odd;
  return k + lenS + (S.storyStyle === 'kurios' ? odd * 2.5 : odd * 0.5);
}
async function wikiNear(p, radius) {
  const u = `https://de.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${p[1].toFixed(5)}|${p[0].toFixed(5)}&gsradius=${Math.min(10000, Math.round(radius))}&gslimit=40&format=json&origin=*`;
  const j = await (await fetch(u)).json();
  const geo = ((j.query && j.query.geosearch) || []).filter(g => !storyPool.has(g.pageid));
  for (let k = 0; k < geo.length; k += 20) {
    const part = geo.slice(k, k + 20);
    const u2 = `https://de.wikipedia.org/w/api.php?action=query&pageids=${part.map(g => g.pageid).join('|')}&prop=extracts|info&exintro=1&explaintext=1&exsentences=3&exlimit=20&format=json&origin=*`;
    const j2 = await (await fetch(u2)).json(), pages = (j2.query && j2.query.pages) || {};
    for (const g of part) {
      const pg = pages[g.pageid]; if (!pg || !pg.extract) continue;
      const x = { id: g.pageid, title: g.title, p: [g.lon, g.lat], len: pg.length || 0, ext: pg.extract };
      x.score = storyScore(x); storyPool.set(x.id, x);
    }
  }
}
function storyLoad(p, radius) {
  storyQ = storyQ.then(() => wikiNear(p, radius)).catch(e => console.warn('wiki', e));
  return storyQ;
}
/* entlang der Route vorab laden (gegen Funklöcher) */
function storyPrefetch(r) {
  if (!S.story || !r) return;
  storyFetchAt = [];
  for (let s = 0; s < r.len && storyFetchAt.length < 60; s += 6000) storyFetchAt.push(s);
  storyFetchAt.forEach(s => storyLoad(pointAt(r, s).p, 4500));
}
function cleanExt(t, n) {
  t = t.replace(/\[[^\]]*\]/g, '');
  for (let k = 0; k < 3; k++) t = t.replace(/\s*\([^()]*\)/g, '');
  t = t.replace(/\s+([,.;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  const out = []; let cur = '';
  for (const w of t.split(' ')) {
    cur += (cur ? ' ' : '') + w;
    if (/[.!?]$/.test(w) && !/^(z\.|B\.|St\.|u\.|a\.|bzw\.|ca\.|Jh\.|Nr\.|Hl\.|hl\.|v\.|n\.|Chr\.|d\.|h\.|o\.|Dr\.|Prof\.|[0-9]+\.)$/.test(w) && w.length > 2) { out.push(cur); cur = ''; if (out.length >= n) break; }
  }
  if (out.length < n && cur) out.push(cur);
  return out.join(' ');
}
const QUASSEL = { high: { gap: 20 * 60e3, min: 3.2, cross: 1500 }, normal: { gap: 6 * 60e3, min: 1.8, cross: 2000 }, explore: { gap: 75e3, min: 0.6, cross: 3000 } };
function relGeo(it) {
  // Entfernung entlang der Fahrt (along) und seitlich (cross), Seite links/rechts
  if (nav && route) {
    if (it.rt !== route) { const L = locate(route, it.p, 0, true); it.rt = route; it.rs = L.s; it.rd = L.d; it.rside = L.d > 30 ? sideOf(route, L.s, it.p) : ''; }
    const s = locate(route, me.p, lastIdx).s;
    return { along: it.rs - s, cross: it.rd, side: it.rside };
  }
  if (me.heading == null) return null;
  const d = dist(me.p, it.p), rel = ((bearing(me.p, it.p) - me.heading + 540) % 360) - 180;
  return { along: d * Math.cos(rad(rel)), cross: Math.abs(d * Math.sin(rad(rel))), side: Math.abs(rel) < 12 ? '' : rel > 0 ? 'rechts' : 'links' };
}
function storyText(it, g) {
  const fog = route && route.wx && route.wx.some(h => (h.code === 45 || h.code === 48) && nav && Math.abs(h.s - locate(route, me.p, lastIdx).s) < 8000);
  const dark = isNight(), side = g.side, far = g.along > 400 ? `, in etwa ${spokenDist(g.along).replace(/^In /, '')}` : '';
  let intro;
  if (dark || fog) intro = `${dark ? 'Draußen ist es dunkel' : 'Bei dem Nebel sieht man wenig'}, aber ${side ? side + ' von dir' : 'direkt vor dir'}${far} liegt ${it.title}.`;
  else if (side) intro = `Schau ${g.along > 400 ? 'gleich ' : ''}nach ${side}${far}: ${it.title}.`;
  else intro = `Direkt vor dir${far}: ${it.title}.`;
  if (g.cross > 1200) intro = intro.replace(/: /, ', etwas weiter weg: ');
  return intro + ' ' + cleanExt(it.ext, S.storyStyle === 'kurios' ? 3 : 2);
}
function storyTick() {
  if (!S.story || !me || Date.now() - storyTickT < 2000) return;
  storyTickT = Date.now();
  if (!nav && (!storyLastP || dist(storyLastP, me.p) > 3000) && (me.speed || 0) > 3) { storyLastP = me.p; storyLoad(me.p, 6000); }
  if (nav && route && storyFetchAt.length) { const s = locate(route, me.p, lastIdx).s; storyFetchAt = storyFetchAt.filter(x => x > s - 6000); }
  if (story || (me.speed || 0) < 3) return;
  const Q = QUASSEL[S.storyFreq] || QUASSEL.normal;
  if (Date.now() - storyLastT < Q.gap) return;
  const v = Math.max(me.speed, 5);
  // Navi hat Vorrang: kommt bald ein Abbiege-Hinweis, warten
  if (nav && route) {
    const st = route.steps[stepIdx];
    if (st && !st.silent && st.m !== 'arr') { const dStep = route.cum[st.i] - locate(route, me.p, lastIdx).s, far = v > 22 ? 1500 : v > 15 ? 700 : 350; if (dStep - far < v * 40) return; }
  }
  let best = null;
  for (const it of storyPool.values()) {
    if (storyDone.has(it.id) || it.score < Q.min || (S.storyStyle === 'kurios' && !it.odd && it.score < Q.min + 2.5)) continue;
    const g = relGeo(it); if (!g || g.cross > Q.cross) continue;
    const words = (it.ext.match(/\s+/g) || []).length * (S.storyStyle === 'kurios' ? 0.9 : 0.65) + 14, dur = words / 2.4 + 3;
    const want = v * dur * 0.8;
    if (g.along < want - 250 || g.along > want + v * 10 + 300) continue;
    if (!best || it.score > best.it.score) best = { it, g };
  }
  if (!best) return;
  storyDone.add(best.it.id); LS.set('storyDone', [...storyDone].slice(-800)); storyLastT = Date.now();
  playStory(best.it, storyText(best.it, best.g));
}
function storyCard() {
  const el = $('#story'); if (!el) return;
  if (!story) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<div class="stI"><small>Erzähler</small><b>${esc(story.it.title)}</b></div><button id="stLater" class="stB">★<span>Später</span></button><button id="stSkip" class="stB">⏭<span>Weiter</span></button>`;
}
function storyLater(it) {
  it = it || (story && story.it); if (!it) return;
  const l = LS.get('later', []);
  if (!l.some(x => x.id === it.id)) { l.unshift({ id: it.id, title: it.title, p: it.p, t: Date.now() }); LS.set('later', l.slice(0, 200)); }
  toast('Für später gemerkt: ' + it.title, 2500);
}
function setStory(on) {
  S.story = on; saveS(); if (!on) stopStory();
  $('#btnStory').classList.toggle('on', on);
  if (on && nav && route) storyPrefetch(route);
  toast(on ? 'Erzähler an' : 'Erzähler aus', 1500);
}
function renderStoryMenu() {
  $('#stMenu').querySelectorAll('[data-sty]').forEach(b => b.classList.toggle('on', b.dataset.sty === S.storyStyle));
  $('#stMenu').querySelectorAll('[data-frq]').forEach(b => b.classList.toggle('on', b.dataset.frq === S.storyFreq));
  document.querySelectorAll('#sStyle button').forEach(b => b.classList.toggle('on', b.dataset.sty === S.storyStyle));
  document.querySelectorAll('#sFreq button').forEach(b => b.classList.toggle('on', b.dataset.frq === S.storyFreq));
}
function renderStorySettings() {
  if (!$('#sStory')) return;
  $('#sStory').checked = !!S.story; $('#sPiperNav').checked = !!S.piperNav;
  document.querySelectorAll('#sEngine button').forEach(b => b.classList.toggle('on', b.dataset.e === (S.engine || 'phone')));
  const pip = S.engine === 'piper';
  $('#pipBox').hidden = !pip;
  if (pip) { $('#btnPipLoad').hidden = piperOk; $('#pipState').textContent = piperOk ? 'Thorsten-Stimme ist am Handy gespeichert.' : 'Noch nicht geladen (einmalig ca. 60 MB, am besten im WLAN).'; $('#sPiperNavRow').hidden = !piperOk; }
  renderStoryMenu();
}
async function testVoice() {
  unlockAudio();
  const t = 'Hallo, ich bin dein Erzähler. In 300 Metern biegen Sie rechts ab.';
  if (S.engine === 'piper') {
    if (!piperOk) { toast('Bitte zuerst die Stimme laden'); return; }
    toast('Stimme wird vorbereitet …', 1500);
    try { const a = new Audio(URL.createObjectURL(await piperWav(t))); await a.play(); } catch (e) { console.warn(e); toast('Piper-Stimme konnte nicht abspielen'); }
  } else phoneSay(t);
}
function openLater() {
  const l = LS.get('later', []);
  $('#laterList').innerHTML = l.length ? l.map((x, i) => `<div class="poi"><div class="poiI"><b>${esc(x.title)}</b><span>${esc(new Date(x.t).toLocaleDateString('de-AT', { day: 'numeric', month: 'short' }))} · ${esc(fmtClock(new Date(x.t)))}</span></div><a class="ghost lk" href="https://de.wikipedia.org/?curid=${x.id}" target="_blank" rel="noopener">Wiki</a><button class="ghost" data-go="${i}">Hinfahren</button><button class="ghost" data-del="${i}" aria-label="Löschen">✕</button></div>`).join('') : '<div class="hint">Noch nichts gemerkt. Tipp während einer Geschichte auf ★ Später.</div>';
  $('#later').hidden = false;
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
  map = new maplibregl.Map({ container: 'map', style: klotz() ? KLOTZ.style(isNight()) : STYLES.day, center: LS.get('last', [16.37, 48.21]), zoom: 13, attributionControl: { compact: true }, maxPitch: 60 });
  curStyle = klotz() ? (isNight() ? 'klotz-night' : 'klotz-day') : 'day';
  if (klotz()) applyTheme();
  renderLook();
  map.on('style.load', addLayers);
  map.on('styleimagemissing', e => { const k = KLOTZ.image(e.id); if (k && !map.hasImage(e.id)) { map.addImage(e.id, k.img, k.opt); return; } const im = camIcon(e.id); if (im && !map.hasImage(e.id)) map.addImage(e.id, im, { pixelRatio: 2 }); });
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
  $('#pStops').onclick = e => { const b = e.target.closest('button'); if (b && b.id === 'btnOpt') { optimizeStops(); return; } if (b) { stops.splice(+b.dataset.i, 1); drawStops(); computeRoutes(); } };
  $('#btnFav').onclick = () => { $('#favDlg').hidden = false; $('#favName').value = ''; };
  $('#favDlg').onclick = e => { const b = e.target.closest('button[data-l]'); if (b) saveFav(b.dataset.l); if (e.target.id === 'favDlg') $('#favDlg').hidden = true; };
  $('#favSave').onclick = () => saveFav($('#favName').value);
  $('#favCancel').onclick = () => $('#favDlg').hidden = true;
  $('#favList').onclick = e => { const b = e.target.closest('button'); if (!b) return; const f = favs(); f.splice(+b.dataset.i, 1); LS.set('favs', f); renderFavSettings(); renderQuick(); };
  $('#sLimit').onchange = e => { S.limitBeep = e.target.checked; saveS(); };
  $('#puckChoice').onclick = e => { const b = e.target.closest('button'); if (b) setPuck(b.dataset.k); };
  let stPress = null, stLong = false;
  $('#btnStory').addEventListener('pointerdown', () => { stLong = false; stPress = setTimeout(() => { stLong = true; renderStoryMenu(); $('#stMenu').hidden = false; }, 550); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => $('#btnStory').addEventListener(ev, () => clearTimeout(stPress)));
  $('#btnStory').onclick = () => { if (stLong) return; unlockAudio(); setStory(!S.story); };
  $('#stMenu').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sty) { S.storyStyle = b.dataset.sty; storyPool.forEach(x => x.score = storyScore(x)); }
    if (b.dataset.frq) S.storyFreq = b.dataset.frq;
    if (b.id === 'stMenuLater') { $('#stMenu').hidden = true; openLater(); }
    if (b.id === 'stMenuClose') $('#stMenu').hidden = true;
    saveS(); renderStoryMenu();
  };
  $('#story').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'stLater') storyLater(); if (b.id === 'stSkip') stopStory(); };
  $('#sStory').onchange = e => { S.story = e.target.checked; saveS(); if (!S.story) stopStory(); };
  $('#sStyle').onclick = e => { const b = e.target.closest('button'); if (b) { S.storyStyle = b.dataset.sty; saveS(); storyPool.forEach(x => x.score = storyScore(x)); renderStoryMenu(); } };
  $('#sFreq').onclick = e => { const b = e.target.closest('button'); if (b) { S.storyFreq = b.dataset.frq; saveS(); renderStoryMenu(); } };
  $('#sEngine').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.engine = b.dataset.e; saveS(); renderStorySettings(); piperCheck(); };
  $('#btnPipLoad').onclick = piperDownload;
  $('#btnPipTest').onclick = testVoice;
  $('#sPiperNav').onchange = e => { S.piperNav = e.target.checked; saveS(); };
  $('#btnLater').onclick = () => { $('#settings').hidden = true; openLater(); };
  $('#laterClose').onclick = () => $('#later').hidden = true;
  $('#later').onclick = e => {
    if (e.target.id === 'later') { $('#later').hidden = true; return; }
    const b = e.target.closest('button'); if (!b) return; const l = LS.get('later', []);
    if (b.dataset.del) { l.splice(+b.dataset.del, 1); LS.set('later', l); openLater(); }
    if (b.dataset.go) { const x = l[+b.dataset.go]; $('#later').hidden = true; if (x) chooseDest({ name: x.title, sub: 'Gemerkt vom Erzähler', p: x.p }); }
  };
  piperCheck();
  $('#sComfort').oninput = e => { S.comfort = +e.target.value; saveS(); renderVehSettings(); };
  $('#sVehicle').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.vehicle = b.dataset.v; saveS(); renderVehSettings(); };
  $('#vDims').onchange = saveDims;
  $('#rbItems').onclick = e => { const b = e.target.closest('.bi'); if (b) barPop(+b.dataset.n); };
  $('#rbPop').onclick = e => { if (e.target.id !== 'rbStop') $('#rbPop').hidden = true; };
  new ResizeObserver(() => document.documentElement.style.setProperty('--bannerH', $('#banner').offsetHeight + 'px')).observe($('#banner'));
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

  $('#btnSettings').onclick = () => { setSig = JSON.stringify([S.comfort, S.vehicle, S.vdims]); openSettings(); };
  let setSig = '';
  const closeSettings = () => { const sig = JSON.stringify([S.comfort, S.vehicle, S.vdims]); if (dest && !nav && sig !== setSig) { computeRoutes(); checkParkHeight(dest); } $('#settings').hidden = true; $('#qrBox').hidden = true; $('#qr').innerHTML = ''; $('#btnExport').textContent = 'QR-Code zeigen'; $('#btnExport').onclick = showQR; };
  $('#btnClose').onclick = closeSettings;
  $('#settings').onclick = e => { if (e.target.id === 'settings') closeSettings(); };
  $('#sVoice').onchange = e => { S.voice = e.target.checked; saveS(); muteIcon(); };
  $('#sCams').onchange = e => { S.cams = e.target.checked; saveS(); drawCams(); };
  $('#sAvoid').onchange = e => { S.avoidMw = e.target.checked; saveS(); };
  $('#sNight').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.night = b.dataset.v; saveS(); document.querySelectorAll('#sNight button').forEach(x => x.classList.toggle('on', x === b)); applyTheme(); };
  $('#sLook').onclick = e => { const b = e.target.closest('button'); if (b) setLook(b.dataset.v); };
  $('#mKlotz').onchange = e => setLook(e.target.checked ? 'klotz' : 'std');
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
