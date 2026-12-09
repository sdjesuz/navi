/* Navi – Browser-Navigation fürs Auto. Läuft komplett im Browser, Daten bleiben lokal. */
{
'use strict';
const $ = s => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem('navi.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('navi.' + k, JSON.stringify(v)); } catch (e) {} }
};
const S = Object.assign({ key: '', voice: true, cams: true, night: 'auto', traffic: true, avoidMw: false }, LS.get('settings', {}));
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
function say(t, force) {
  if ((!S.voice && !force) || !('speechSynthesis' in window)) return;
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
  if (curStyle !== want) { curStyle = want; map.setStyle(STYLES[want], { diff: false }); }
}
const empty = { type: 'FeatureCollection', features: [] };
function addLayers() {
  for (const id of ['alts', 'route', 'jams', 'cams']) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: empty });
  const w = (a, b) => ['interpolate', ['linear'], ['zoom'], 10, a, 17, b];
  map.addLayer({ id: 'alts-case', type: 'line', source: 'alts', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#5a6875', 'line-width': w(7, 18) } });
  map.addLayer({ id: 'alts', type: 'line', source: 'alts', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#a9b8c6', 'line-width': w(4, 12) } });
  map.addLayer({ id: 'route-case', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#0a3a8c', 'line-width': w(7, 20) } });
  map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#2f86ff', 'line-width': w(4, 13) } });
  map.addLayer({ id: 'jams', type: 'line', source: 'jams', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['match', ['get', 'cat'], 'ROAD_CLOSURE', '#222', 'ROAD_WORK', '#ff9800', '#e53935'], 'line-width': w(4, 13) } });
  map.addLayer({ id: 'cams', type: 'circle', source: 'cams', paint: { 'circle-radius': w(4, 11), 'circle-color': '#e53935', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 } });
  drawRoute(); drawAlts(); drawCams(); applyTraffic();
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
  src.setData({ type: 'FeatureCollection', features: S.cams ? [...camsAll.values()].map(c => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c.p } })) : [] });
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
  const rec = LS.get('recent', []), home = LS.get('home', null), list = (home ? [{ ...home, name: 'Zuhause', sub: home.name }] : []).concat(rec);
  if (list.length) showResults(list); else $('#results').hidden = true;
}
function renderQuick() {
  const home = LS.get('home', null), rec = LS.get('recent', []).slice(0, 6);
  const items = (home ? [{ ...home, home: true }] : []).concat(rec);
  $('#quick').innerHTML = items.map((r, i) => `<button data-i="${i}" class="${r.home ? 'home' : ''}">${r.home ? 'Nach Hause' : esc(r.name)}</button>`).join('');
  $('#quick').onclick = e => { const b = e.target.closest('button'); if (b) chooseDest(items[+b.dataset.i]); };
}
function remember(d) {
  const rec = LS.get('recent', []).filter(r => dist(r.p, d.p) > 30);
  rec.unshift({ name: d.name, sub: d.sub || '', p: d.p }); LS.set('recent', rec.slice(0, 10)); renderQuick();
}

/* ---------- Routing ---------- */
async function getRoutes(from, to, alt) {
  if (S.key) { try { return await routeTT(from, to, alt); } catch (e) { console.warn(e); toast('TomTom gerade nicht erreichbar, nehme Route ohne Verkehr'); } }
  return routeOSRM(from, to, alt);
}
const getRoute = async (from, to) => (await getRoutes(from, to, false))[0];
function viaName(r) {
  const len = {};
  r.steps.forEach((st, k) => { const nx = r.steps[k + 1]; if (!st.street || !nx) return; len[st.street] = (len[st.street] || 0) + r.cum[nx.i] - r.cum[st.i]; });
  const top = Object.entries(len).sort((a, b) => b[1] - a[1]).slice(0, 2).map(e => e[0]);
  return top.join(', ');
}
const TTA = { STRAIGHT: 0, KEEP_RIGHT: 30, BEAR_RIGHT: 45, TURN_RIGHT: 90, SHARP_RIGHT: 135, KEEP_LEFT: -30, BEAR_LEFT: -45, TURN_LEFT: -90, SHARP_LEFT: -135, MAKE_UTURN: 180, TRY_MAKE_UTURN: 180, MOTORWAY_EXIT_RIGHT: 30, MOTORWAY_EXIT_LEFT: -30, TAKE_EXIT: 30 };
function ttIcon(m) { if (/^(ARRIVE|WAYPOINT)/.test(m)) return 'arr'; if (m === 'DEPART') return 'dep'; if (/^ROUNDABOUT/.test(m)) return 'rb'; return TTA[m] ?? 0; }
async function routeTT(f, t, alt) {
  const u = `https://api.tomtom.com/routing/1/calculateRoute/${f[1]},${f[0]}:${t[1]},${t[0]}/json?key=${encodeURIComponent(S.key)}&traffic=true&travelMode=car&routeType=fastest&instructionsType=text&language=de-DE&sectionType=traffic${S.avoidMw ? '&avoid=motorways' : ''}${alt ? '&maxAlternatives=2' : ''}`;
  const res = await fetch(u); if (!res.ok) throw new Error('TomTom ' + res.status);
  return (await res.json()).routes.map(ttParse);
}
function ttParse(rt) {
  const coords = rt.legs.flatMap(l => l.points.map(p => [p.longitude, p.latitude]));
  const steps = (rt.guidance && rt.guidance.instructions || []).map(x => {
    const m = ttIcon(x.maneuver || '');
    return { i: Math.min(x.pointIndex || 0, coords.length - 1), text: x.message || '', m, exit: x.roundaboutExitNumber, street: x.street || (x.roadNumbers || [])[0] || '', silent: m === 'dep' };
  });
  const jams = (rt.sections || []).filter(s => s.sectionType === 'TRAFFIC').map(s => ({ a: s.startPointIndex, b: s.endPointIndex, cat: s.simpleCategory || 'JAM', delay: s.delayInSeconds || 0 }));
  return prepRoute({ coords, time: rt.summary.travelTimeInSeconds, delay: rt.summary.trafficDelayInSeconds || 0, steps, jams, src: 'TomTom' });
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
async function routeOSRM(f, t, alt) {
  const base = `https://router.project-osrm.org/route/v1/driving/${f[0]},${f[1]};${t[0]},${t[1]}?overview=full&geometries=geojson&steps=true${alt ? '&alternatives=2' : ''}`;
  let res = await fetch(base + (S.avoidMw ? '&exclude=motorway' : ''));
  if (!res.ok && S.avoidMw) res = await fetch(base);
  if (!res.ok) throw new Error('Route ' + res.status);
  const j = await res.json(); if (j.code !== 'Ok') throw new Error(j.message || j.code);
  return j.routes.map(osrmParse);
}
function osrmParse(rt) {
  const coords = rt.geometry.coordinates, steps = []; let k = 0;
  for (const st of rt.legs[0].steps) {
    const loc = st.maneuver.location; let bi = k, bd = 1e12;
    for (let i = k; i < coords.length; i++) { const d = dist(coords[i], loc); if (d < bd) { bd = d; bi = i; } if (d < 1) break; }
    k = bi; const s = osrmText(st); if (s) steps.push({ i: bi, ...s });
  }
  return prepRoute({ coords, time: rt.duration, delay: 0, steps, jams: [], src: 'OSRM' });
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
  const els = await overpass(`[out:json][timeout:25];(${boxes.map(b => `node["highway"="speed_camera"](${b});`).join('')});out body;`);
  if (!els || r !== route) return;
  addCams(els);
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
async function chooseDest(d) {
  $('#results').hidden = true; $('#q').blur(); unlockAudio();
  dest = d; remember(d);
  if (destMarker) destMarker.remove();
  const el = document.createElement('div'); el.className = 'dest';
  el.innerHTML = `<svg viewBox="0 0 34 44" width="34" height="44"><path d="M17 1C8 1 1 8 1 17c0 12 16 26 16 26s16-14 16-26C33 8 26 1 17 1z" fill="#e53935" stroke="#fff" stroke-width="2"/><circle cx="17" cy="17" r="6" fill="#fff"/></svg>`;
  destMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(d.p).addTo(map);
  const from = me ? me.p : map.getCenter().toArray();
  if (!me) toast('Noch kein GPS, Route startet in der Kartenmitte');
  $('#pName').textContent = d.name; $('#pRoutes').innerHTML = '<div class="hint">Routen werden berechnet …</div>';
  routes = []; drawAlts(); setPanel('preview');
  try {
    const rs = (await getRoutes(from, d.p, true)).sort((a, b) => a.time - b.time); if (dest !== d) return;
    routes = rs; rs.forEach(r => r.via = viaName(r));
    pickRoute(0);
    follow = false; document.body.classList.remove('follow');
    const all = rs.flatMap(r => r.coords);
    const b = all.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(all[0], all[0]));
    map.fitBounds(b, { padding: { top: 90, bottom: $('#sheet').offsetHeight + 30, left: 40, right: 80 }, bearing: 0, pitch: 0, duration: 800 });
  } catch (e) {
    console.warn(e); $('#pRoutes').innerHTML = `<div class="hint">Keine Route gefunden.${navigator.onLine ? '' : ' Offline: Routen brauchen Internet.'}</div>`;
  }
}
let routes = [];
function pickRoute(k) {
  if (!routes[k]) return;
  setRoute(routes[k]); drawAlts();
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
  route = r; lastIdx = 0; stepIdx = 0; announced = {}; offCount = 0; jamWarned.clear();
  drawRoute(); camsForRoute(r);
}
function setPanel(which) {
  for (const id of ['idle', 'preview', 'navInfo']) $('#' + id).hidden = id !== which;
}
function cancelDest() {
  dest = null; route = null; routes = []; drawRoute(); drawAlts(); if (destMarker) destMarker.remove(); destMarker = null; setPanel('idle'); $('#q').value = '';
  recenter();
}

/* ---------- Navigation ---------- */
async function startNav(simulate) {
  if (!route) return;
  unlockAudio(); nav = true; drawAlts(); document.body.classList.add('nav'); setPanel('navInfo'); $('#banner').hidden = false; $('#speed').hidden = false;
  warned.clear(); quietStart = false;
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  map.setPadding({ top: Math.round(window.innerHeight * 0.4), bottom: $('#sheet').offsetHeight, left: 0, right: 0 });
  recenter();
  say(`Los geht's. ${fmtD(route.len).replace('km', 'Kilometer').replace(' m', ' Meter')}, etwa ${fmtDur(route.time).replace('h', 'Stunden').replace('min', 'Minuten')}.`);
  lastTrafficCheck = Date.now();
  if (simulate) startSim(); else if (me) onPos(me.p, me.heading, me.speed, me.acc, false);
}
function stopNav(arrived) {
  nav = false; stopSim(); document.body.classList.remove('nav'); $('#banner').hidden = true; for (const k in alertsOn) delete alertsOn[k]; showAlerts();
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  if (arrived) toast('Ziel erreicht');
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
  try { const r = await getRoute(me.p, dest.p); if (nav) { setRoute(r); quietStart = false; } } catch (e) { toast('Neue Route gerade nicht möglich'); }
  busy = false;
}
async function trafficCheck(remain) {
  if (busy || !S.key || sim || !dest || !me) return; busy = true; lastTrafficCheck = Date.now();
  try {
    const r = (await routeTT(me.p, dest.p, false))[0];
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
  while (stepIdx < r.steps.length && (r.cum[r.steps[stepIdx].i] <= s + 3 || r.steps[stepIdx].m === 'dep')) stepIdx++;
  const st = r.steps[stepIdx] || { text: 'Sie haben Ihr Ziel erreicht', m: 'arr', i: r.coords.length - 1 };
  const d = Math.max(0, r.cum[st.i] - s), f = fmtDist(d);
  $('#bIcon').innerHTML = iconSVG(st.m, st.exit);
  $('#bDist').innerHTML = `<b>${esc(f.v)}</b><span>${esc(f.u)}</span>`;
  $('#bText').textContent = st.street || st.text;
  const nx = r.steps[stepIdx + 1];
  if (nx && r.cum[nx.i] - r.cum[st.i] < 150 && !nx.silent) { $('#bNext').hidden = false; $('#bNext').innerHTML = 'danach ' + iconSVG(nx.m, nx.exit); } else $('#bNext').hidden = true;
  $('#nEta').textContent = fmtClock(new Date(Date.now() + tLeft * 1000));
  $('#nLeft').textContent = fmtDur(tLeft); $('#nDist').textContent = fmtD(remain);

  const v = Math.max(me.speed || 0, 8), far = v > 22 ? 1500 : v > 15 ? 700 : 350, now = Math.max(60, v * 6);
  const lvl = announced[stepIdx] || 0;
  if (quietStart) { announced[stepIdx] = d <= far ? 1 : 0; quietStart = false; }
  else if (!st.silent) {
    if (lvl < 1 && d <= far && d > now + v * 4) {
      say(st.m === 'arr' ? `${spokenDist(d)} erreichen Sie Ihr Ziel` : `${spokenDist(d)} ${lf(st.text)}`); announced[stepIdx] = 1;
    } else if (lvl < 2 && d <= now) {
      let t = st.m === 'arr' ? st.text : `Jetzt ${lf(st.text)}`;
      if (nx && !nx.silent && r.cum[nx.i] - r.cum[st.i] < 150) t += `, und danach ${lf(nx.text)}`;
      say(t); announced[stepIdx] = 2;
    }
  }
  checkCams(s); checkJams(s); showAlerts();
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
    el.innerHTML = `<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" fill="#2f86ff33"/><path d="M22 6l11 30-11-6-11 6z" fill="#2f86ff" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg>`;
    meMarker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(p).addTo(map);
    if (follow) map.jumpTo({ center: p, zoom: 15 });
  }
  meMarker.setLngLat(p); if (me.heading != null) meMarker.setRotation(me.heading);
  $('#speed b').textContent = Math.round((me.speed || 0) * 3.6);
  $('#gpsState').textContent = fromSim ? 'Probefahrt' : `GPS bereit · Genauigkeit ±${Math.round(acc || 0)} m`;
  if (nav && route) progress();
  else { camsAround(p); checkCams(0); showAlerts(); $('#speed').hidden = (me.speed || 0) < 1.5; }
  if (follow) camFollow();
  if (!fromSim && Date.now() - (onPos.saved || 0) > 60000) { onPos.saved = Date.now(); LS.set('last', p); }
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

/* ---------- Übertragen auf anderes Gerät ---------- */
const r5 = p => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];
const slim = d => d && { name: d.name, sub: d.sub || '', p: r5(d.p) };
function exportCode() {
  const data = { v: 1, s: { key: S.key, voice: S.voice, cams: S.cams, night: S.night, avoidMw: S.avoidMw, traffic: S.traffic },
    h: slim(LS.get('home', null)), r: LS.get('recent', []).slice(0, 5).map(slim) };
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

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    const mic = $('#btnMic'); mic.hidden = false;
    mic.onclick = () => {
      unlockAudio();
      const rec = new SR(); rec.lang = 'de-AT'; rec.interimResults = false; rec.maxAlternatives = 1;
      mic.classList.add('rec');
      rec.onresult = ev => { const t = ev.results[0][0].transcript; $('#q').value = t; search(t); };
      rec.onerror = ev => { if (ev.error === 'not-allowed') toast('Mikrofon nicht erlaubt'); };
      rec.onend = () => mic.classList.remove('rec');
      try { rec.start(); } catch (e) { mic.classList.remove('rec'); }
    };
  }

  $('#btnStart').onclick = () => { if (!me) { toast('Warte auf GPS. Zum Ausprobieren geht die Probefahrt.'); return; } if (dist(me.p, route.coords[0]) > 200) { chooseDest(dest).then(() => startNav(false)); return; } startNav(false); };
  $('#btnSim').onclick = () => startNav(true);
  $('#btnCancel').onclick = cancelDest;
  $('#btnHome').onclick = () => { if (dest) { LS.set('home', { name: dest.name, sub: dest.sub, p: dest.p }); renderQuick(); toast('Als Zuhause gespeichert'); } };
  $('#btnStop').onclick = () => { say('Navigation beendet'); stopNav(false); };
  const muteIcon = () => $('#btnMute').innerHTML = S.voice
    ? '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8a5 5 0 0 1 0 8M18.5 5.5a8.5 8.5 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l6 6M22 9l-6 6" stroke="#e53935" stroke-width="2.4" stroke-linecap="round"/></svg>';
  muteIcon();
  $('#btnMute').onclick = () => { S.voice = !S.voice; saveS(); muteIcon(); if (!S.voice) speechSynthesis.cancel(); toast(S.voice ? 'Ansagen an' : 'Ansagen aus', 1500); };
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
