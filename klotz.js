/* Klötzchen-Theme: eigener Kartenstil, eigene Muster und eigene Voxel-Figuren. Alles hier selbst gezeichnet. */
const KLOTZ = (() => {
  'use strict';
  /* ---------- Farben ---------- */
  const DAY = { land: '#c5dc8c', urban: '#ecdcb6', industry: '#dccbb4', school: '#f2dd9e', forest: '#5fa777', field: '#e3d07a', sand: '#f4deA0', rock: '#c3b6b0', ice: '#eef7fb', water: '#4fbfd4', park: '#9fce72', pitch: '#86c46a',
    road: '#fffaf0', minor: '#fffaf0', main: '#ffd873', trunk: '#ffb457', mw: '#ff8a4c', casing: '#6b4a63', path: '#a9825f', rail: '#7a6678', build: ['#e98b6d', '#f2b56b', '#d9788a', '#8fb6c9', '#efd9b0'], flat: '#dba58a', ink: '#2b1d3a', halo: '#fff8e8', waterInk: '#0d4f66', admin: '#8a4f86' };
  const NIGHT = { land: '#2c4343', urban: '#332c48', industry: '#383049', school: '#3f3650', forest: '#1d3b3c', field: '#3d4340', sand: '#4b4550', rock: '#45405a', ice: '#5b6680', water: '#17405f', park: '#29504a', pitch: '#2f5b4e',
    road: '#6f6688', minor: '#5a5273', main: '#a08250', trunk: '#b8783f', mw: '#c9643b', casing: '#191126', path: '#6d5a66', rail: '#5f5575', build: ['#6b4562', '#7b5a4e', '#5a4a7d', '#3f5f7c', '#77697e'], flat: '#51405f', ink: '#f7ecd8', halo: '#1d142b', waterInk: '#a6dcf0', admin: '#b58ac0' };

  /* ---------- Muster (Name: kl-<art>-<d|n>) ---------- */
  const rnd = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const mix = (hex, f) => { const n = parseInt(hex.slice(1), 16), t = f < 0 ? 0 : 255, a = Math.abs(f); return '#' + [16, 8, 0].map(s => Math.round(((n >> s) & 255) * (1 - a) + t * a).toString(16).padStart(2, '0')).join(''); };
  function image(id) {
    const m = id.match(/^kl-(\w+)-([dn])$/); if (!m) return null;
    const P = m[2] === 'n' ? NIGHT : DAY, kind = m[1], N = 16, k = 8, c = document.createElement('canvas');
    if (kind === 'shield') {
      c.width = 40; c.height = 32; const g = c.getContext('2d');
      g.fillStyle = P.casing; g.fillRect(4, 0, 32, 32); g.fillRect(0, 4, 40, 24); g.fillStyle = '#2b5cd9'; g.fillRect(4, 4, 32, 24);
      return { img: { width: 40, height: 32, data: new Uint8Array(g.getImageData(0, 0, 40, 32).data.buffer) }, opt: { pixelRatio: 2, stretchX: [[8, 32]], stretchY: [[8, 24]], content: [6, 5, 34, 27] } };
    }
    const base = { meadow: P.land, forest: P.forest, water: P.water, field: P.field, park: P.park }[kind]; if (!base) return null;
    c.width = c.height = N * k; const g = c.getContext('2d'), r = rnd(kind.length * 977 + kind.charCodeAt(0));
    const px = (x, y, w, h, col) => { g.fillStyle = col; for (const dx of [0, -N]) for (const dy of [0, -N]) g.fillRect((x + dx) * k, (y + dy) * k, w * k, h * k); };
    px(0, 0, N, N, base);
    if (kind === 'meadow' || kind === 'park') {
      for (let i = 0; i < 13; i++) px(r() * N | 0, r() * N | 0, 1 + (r() * 2 | 0), 1, mix(base, i % 2 ? 0.13 : -0.07));
      if (kind === 'park') { px(3, 4, 1, 1, '#ff9db0'); px(11, 12, 1, 1, '#ffe37a'); }
    } else if (kind === 'forest') {
      for (const [x, y, s] of [[0, 1, 5], [7, 0, 6], [3, 8, 6], [11, 9, 5]]) { px(x + 1, y + 1, s, s, mix(base, -0.2)); px(x, y, s, s, mix(base, 0.06)); px(x + 1, y + 1, 2, 2, mix(base, 0.24)); }
    } else if (kind === 'water') {
      for (const [x, y, w] of [[1, 2, 4], [9, 6, 5], [4, 10, 3], [12, 13, 3]]) { px(x, y, w, 1, mix(base, 0.24)); px(x + 1, y + 1, w, 1, mix(base, -0.08)); }
    } else for (let y = 0; y < N; y += 4) { px(0, y, N, 1, mix(base, -0.1)); px((y * 3) % N, y + 2, 2, 1, mix(base, 0.25)); }
    return { img: { width: N * k, height: N * k, data: new Uint8Array(g.getImageData(0, 0, N * k, N * k).data.buffer) }, opt: { pixelRatio: 4 } };
  }

  /* ---------- Kartenstil auf den OpenFreeMap-Kacheln (gleiche Kacheln und Schriften wie die normale Karte) ---------- */
  function style(night) {
    const P = night ? NIGHT : DAY, sfx = night ? '-n' : '-d', layers = [{ id: 'background', type: 'background', paint: { 'background-color': P.land } }];
    const inn = (k, ...v) => ['in', ['get', k], ['literal', v]];
    const w = (...s) => ['interpolate', ['exponential', 1.5], ['zoom'], ...s];
    const fill = (id, sl, filter, paint, minzoom = 0) => layers.push({ id: 'kl-' + id, type: 'fill', source: 'openmaptiles', 'source-layer': sl, minzoom, ...(filter ? { filter } : {}), paint: { 'fill-antialias': false, ...paint } });
    const line = (id, filter, color, width, o = {}) => layers.push({ id: 'kl-' + id, type: 'line', source: 'openmaptiles', 'source-layer': o.sl || 'transportation', minzoom: o.min || 0, ...(filter ? { filter } : {}), layout: { 'line-cap': o.cap || 'square', 'line-join': 'bevel' }, paint: { 'line-color': color, 'line-width': width, ...(o.dash ? { 'line-dasharray': o.dash } : {}), ...(o.op ? { 'line-opacity': o.op } : {}) } });
    const pat = k => ({ 'fill-pattern': `kl-${k}${sfx}` });
    layers.push({ id: 'kl-meadow', type: 'background', minzoom: 11, paint: { 'background-pattern': `kl-meadow${sfx}` } });
    fill('urban', 'landuse', inn('class', 'residential', 'suburb', 'neighbourhood', 'commercial', 'retail'), { 'fill-color': P.urban });
    fill('industry', 'landuse', inn('class', 'industrial', 'garages', 'railway', 'quarry'), { 'fill-color': P.industry });
    fill('field', 'landcover', inn('class', 'farmland'), pat('field'));
    fill('grass', 'landcover', inn('class', 'grass', 'wetland'), pat('park'));
    fill('sand', 'landcover', inn('class', 'sand'), { 'fill-color': P.sand });
    fill('rock', 'landcover', inn('class', 'rock'), { 'fill-color': P.rock });
    fill('ice', 'landcover', inn('class', 'ice'), { 'fill-color': P.ice });
    fill('school', 'landuse', inn('class', 'school', 'university', 'hospital', 'cemetery'), { 'fill-color': P.school });
    fill('pitch', 'landuse', inn('class', 'pitch', 'track', 'playground', 'stadium'), { 'fill-color': P.pitch });
    fill('forest', 'landcover', inn('class', 'wood'), pat('forest'));
    line('stream', inn('class', 'river', 'canal', 'stream', 'ditch', 'drain'), P.water, w(9, 1, 14, 3, 18, 12), { sl: 'waterway' });
    fill('water', 'water', ['!=', ['get', 'brunnel'], 'tunnel'], pat('water'));
    fill('aero', 'aeroway', ['==', ['geometry-type'], 'Polygon'], { 'fill-color': P.industry }, 11);
    line('runway', ['all', ['==', ['geometry-type'], 'LineString'], inn('class', 'runway', 'taxiway')], P.minor, w(11, 2, 16, 40), { sl: 'aeroway', min: 11 });
    fill('building', 'building', null, { 'fill-color': P.flat }, 13);
    // Straßen: erst alle Ränder, dann alle Flächen, Tunnel blasser
    line('path', inn('class', 'path', 'track'), P.path, w(13, 1, 18, 5), { min: 13, dash: [2, 1.5], cap: 'butt' });
    line('rail-a', inn('class', 'rail', 'transit'), P.rail, w(10, 1, 14, 2.5, 18, 8), { min: 10, cap: 'butt' });
    line('rail-b', inn('class', 'rail', 'transit'), P.halo, w(13, 1, 18, 5), { min: 13, dash: [1.5, 1.5], cap: 'butt' });
    const roads = [['service', ['service'], P.minor, [14, 1.5, 16, 5, 18, 14], 14], ['minor', ['minor', 'busway', 'raceway'], P.minor, [12, 1, 14, 4, 16, 10, 18, 26], 12], ['tertiary', ['tertiary'], P.road, [10, 1, 14, 6, 16, 14, 18, 32], 10], ['secondary', ['secondary'], P.main, [8, 1, 14, 8, 16, 16, 18, 36], 8],
      ['primary', ['primary'], P.main, [7, 1, 10, 2.5, 14, 9, 16, 18, 18, 40], 7], ['trunk', ['trunk'], P.trunk, [5, 1, 10, 3.5, 14, 10, 16, 20, 18, 44], 5], ['mw', ['motorway'], P.mw, [4, 1, 10, 4, 14, 11, 16, 22, 18, 48], 4]];
    const op = ['case', ['==', ['get', 'brunnel'], 'tunnel'], 0.45, 1];
    for (const [id, cl, , s, min] of roads) line(id + '-case', inn('class', ...cl), P.casing, w(...s.map((v, i) => i % 2 ? v + (v < 3 ? 1.2 : v < 12 ? 3 : 5) : v)), { min: Math.max(min, 9), op });
    for (const [id, cl, col, s, min] of roads) line(id, inn('class', ...cl), col, w(...s), { min, op });
    line('admin', ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], P.admin, w(4, 1.2, 12, 4), { sl: 'boundary', dash: [3, 2], cap: 'butt', op: 0.7 });
    const h = ['*', 3, ['ceil', ['/', ['coalesce', ['get', 'render_height'], 6], 3]]];
    layers.push({ id: 'kl-b3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14, filter: ['!=', ['get', 'hide_3d'], true], paint: {
      'fill-extrusion-color': ['match', ['%', ['round', ['*', ['coalesce', ['get', 'render_height'], 6], 7]], 5], 0, P.build[0], 1, P.build[1], 2, P.build[2], 3, P.build[3], P.build[4]],
      'fill-extrusion-height': h, 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 1 } });
    const name = ['coalesce', ['get', 'name:de'], ['get', 'name:latin'], ['get', 'name']];
    const label = (id, sl, filter, field, size, o = {}) => layers.push({ id: 'kl-' + id, type: 'symbol', source: 'openmaptiles', 'source-layer': sl, minzoom: o.min || 0, maxzoom: o.max || 24, ...(filter ? { filter } : {}),
      layout: { 'text-field': field, 'text-font': [o.font || 'Noto Sans Bold'], 'text-size': size, 'text-max-width': 8, ...(o.layout || {}) }, paint: { 'text-color': o.col || P.ink, 'text-halo-color': o.halo || P.halo, 'text-halo-width': o.hw ?? 2 } });
    label('water-l', 'water_name', null, name, 14, { col: P.waterInk, halo: night ? P.halo : '#d9f3f7', min: 8 });
    label('street', 'transportation_name', ['!', inn('class', 'motorway', 'path', 'track', 'rail', 'transit')], name, w(13, 12, 18, 17), { min: 13, layout: { 'symbol-placement': 'line', 'text-rotation-alignment': 'map' } });
    label('ref', 'transportation_name', ['all', ['has', 'ref'], inn('class', 'motorway', 'trunk', 'primary'), ['<=', ['length', ['get', 'ref']], 6]], ['get', 'ref'], 12, { min: 8, col: '#ffffff', hw: 0, layout: { 'symbol-placement': ['step', ['zoom'], 'point', 11, 'line'], 'symbol-spacing': 350, 'text-rotation-alignment': 'viewport', 'icon-rotation-alignment': 'viewport', 'icon-image': `kl-shield${sfx}`, 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 3, 1, 3] } });
    label('peak', 'mountain_peak', ['has', 'name'], ['concat', name, '\n', ['to-string', ['coalesce', ['get', 'ele'], '']], ' m'], 13, { min: 11 });
    label('village', 'place', inn('class', 'village', 'hamlet', 'suburb', 'quarter', 'neighbourhood', 'isolated_dwelling'), name, w(10, 12, 15, 17), { min: 10, max: 17 });
    label('town', 'place', inn('class', 'town'), name, w(7, 12, 14, 22), { min: 7, max: 16 });
    label('city', 'place', inn('class', 'city'), name, w(4, 12, 13, 28), { min: 4, max: 15 });
    label('country', 'place', inn('class', 'country'), name, w(2, 12, 7, 24), { max: 8 });
    return { version: 8, name: 'Klötzchen', glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } }, light: { anchor: 'viewport', color: '#ffffff', intensity: 0.35 }, layers };
  }

  /* ---------- Figuren: Quader [x, y, z, Breite, Länge, Höhe, Farbe, Teil], x rechts, y vorne, z oben. Teil 1/2 = linkes/rechtes Bein ---------- */
  const FIGS = {
    k_resi: { name: 'Resi', hint: 'Wanderin', boxes: [
      [-4, -1, 0, 3, 4, 2, '#5b3524', 1], [1, -1, 0, 3, 4, 2, '#5b3524', 2], [-4, -1, 2, 3, 3, 3, '#e9dcc0', 1], [1, -1, 2, 3, 3, 3, '#e9dcc0', 2],
      [-5, -2, 5, 10, 5, 6, '#e2a52e'], [-5, -2, 5, 10, 5, 2, '#3d5a80'], [-1, 3, 7, 2, 1, 3, '#fff3d6'],
      [-7, -1, 6, 2, 3, 5, '#e2a52e'], [5, -1, 6, 2, 3, 5, '#e2a52e'], [-7, -1, 5, 2, 3, 1, '#f0b48c'], [5, -1, 5, 2, 3, 1, '#f0b48c'],
      [-4, -6, 5, 8, 4, 7, '#c8403a'], [-3, -7, 6, 6, 1, 3, '#a32f33'], [-5, -6, 12, 10, 3, 2, '#5fb0a6'], [-3, -7, 12, 1, 1, 2, '#f4dfae'], [2, -7, 12, 1, 1, 2, '#f4dfae'],
      [-5, -4, 11, 10, 8, 7, '#f0b48c'], [-5, -5, 13, 10, 5, 5, '#a4502b'], [-6, -2, 9, 1, 3, 7, '#a4502b'], [5, -2, 9, 1, 3, 7, '#a4502b'], [-6, -2, 9, 1, 3, 1, '#c8403a'], [5, -2, 9, 1, 3, 1, '#c8403a'],
      [-3, 4, 13, 1, 1, 2, '#2b1d3a'], [2, 4, 13, 1, 1, 2, '#2b1d3a'], [-4, 4, 12, 1, 1, 1, '#ee8274'], [3, 4, 12, 1, 1, 1, '#ee8274'], [-1, 4, 12, 2, 1, 1, '#b0483f'],
      [-7, -6, 17, 14, 12, 1, '#3f7d57'], [-4, -4, 18, 8, 8, 3, '#4c9468'], [-4, -4, 18, 8, 8, 1, '#f4dfae'], [4, -2, 18, 1, 1, 5, '#e8544a'], [4, -3, 20, 1, 1, 4, '#ff8a6b']] },
    k_blechi: { name: 'Blechi', hint: 'Roboter', boxes: [
      [-7, -6, 0, 3, 12, 4, '#3b3350'], [4, -6, 0, 3, 12, 4, '#3b3350'], [-7, -5, 1, 3, 2, 2, '#8c84a8'], [-7, 3, 1, 3, 2, 2, '#8c84a8'], [4, -5, 1, 3, 2, 2, '#8c84a8'], [4, 3, 1, 3, 2, 2, '#8c84a8'],
      [-4, -4, 2, 8, 8, 2, '#6a6085'], [-5, -4, 4, 10, 8, 8, '#f07f3c'], [-4, -5, 4, 8, 10, 8, '#f07f3c'], [-5, -5, 7, 10, 10, 1, '#fff1d6'], [-2, -6, 8, 4, 1, 3, '#3b3350'], [-1, -7, 9, 1, 1, 1, '#ffd84d'],
      [-3, 5, 9, 2, 1, 2, '#ffd84d'], [1, 5, 9, 2, 1, 1, '#e8544a'], [-8, -1, 6, 3, 3, 3, '#6a6085'], [5, -1, 6, 3, 3, 3, '#6a6085'], [-8, 2, 6, 2, 3, 2, '#fff1d6'], [6, 2, 6, 2, 3, 2, '#fff1d6'],
      [-2, -2, 12, 4, 4, 1, '#6a6085'], [-4, -3, 13, 8, 7, 6, '#fff1d6'], [-5, -2, 14, 10, 5, 4, '#fff1d6'], [-3, 4, 14, 6, 1, 4, '#3b3350'], [-1, 5, 15, 2, 1, 2, '#5fe0e6'], [-4, -3, 17, 8, 1, 1, '#f07f3c'],
      [0, 0, 19, 1, 1, 3, '#6a6085'], [-1, -1, 22, 3, 3, 2, '#e8544a']] },
    k_gustl: { name: 'Gustl', hint: 'Murmeltier', boxes: [
      [-5, -1, 0, 4, 5, 2, '#5d3d2b', 1], [1, -1, 0, 4, 5, 2, '#5d3d2b', 2], [-5, -4, 2, 10, 8, 8, '#9a6a45'], [-6, -3, 3, 12, 6, 5, '#9a6a45'], [-3, 4, 3, 6, 1, 6, '#f0d5a4'],
      [-1, -8, 2, 3, 4, 3, '#7a5136'], [-1, -9, 3, 3, 2, 3, '#4d3325'], [-7, 0, 6, 1, 4, 2, '#7a5136'], [6, 0, 6, 1, 4, 2, '#7a5136'],
      [-5, -4, 10, 10, 9, 2, '#2fa7a0'], [2, -6, 7, 3, 2, 4, '#2fa7a0'], [2, -6, 7, 3, 2, 1, '#fff1d6'],
      [-5, -4, 12, 10, 8, 7, '#a87650'], [-6, -2, 12, 12, 5, 4, '#a87650'], [-3, 4, 12, 6, 2, 3, '#f0d5a4'], [-1, 6, 14, 2, 1, 1, '#2b1d3a'], [-1, 5, 11, 2, 1, 1, '#ffffff'],
      [-6, -2, 18, 2, 2, 3, '#7a5136'], [4, -2, 18, 2, 2, 3, '#7a5136'], [-5, -5, 16, 10, 1, 2, '#c8403a'], [-6, -4, 16, 1, 8, 2, '#c8403a'], [5, -4, 16, 1, 8, 2, '#c8403a'],
      [-5, 4, 15, 4, 1, 3, '#ffd84d'], [1, 4, 15, 4, 1, 3, '#ffd84d'], [-4, 5, 16, 2, 1, 1, '#2b1d3a'], [2, 5, 16, 2, 1, 1, '#2b1d3a']] },
    k_nova: { name: 'Nova', hint: 'Astronautin', boxes: [
      [-4, -1, 0, 3, 5, 2, '#7a5cc0', 1], [1, -1, 0, 3, 5, 2, '#7a5cc0', 2], [-4, -1, 2, 3, 4, 3, '#f1eefb', 1], [1, -1, 2, 3, 4, 3, '#f1eefb', 2],
      [-5, -2, 5, 10, 6, 6, '#f1eefb'], [-5, -2, 6, 10, 6, 1, '#7a5cc0'], [-2, 4, 8, 4, 1, 2, '#ff8a6b'], [-8, -1, 7, 3, 4, 4, '#f1eefb'], [5, -1, 7, 3, 4, 4, '#f1eefb'], [-8, 0, 5, 3, 4, 2, '#7a5cc0'], [5, 0, 5, 3, 4, 2, '#7a5cc0'],
      [-5, -6, 5, 4, 4, 8, '#ff8a4c'], [1, -6, 5, 4, 4, 8, '#ff8a4c'], [-1, -5, 7, 2, 3, 4, '#4a3b70'], [-4, -5, 4, 2, 2, 1, '#4a3b70'], [2, -5, 4, 2, 2, 1, '#4a3b70'], [-4, -5, 13, 2, 2, 1, '#fff1d6'], [2, -5, 13, 2, 2, 1, '#fff1d6'],
      [-5, -5, 11, 10, 10, 9, '#f1eefb'], [-6, -4, 12, 12, 8, 7, '#f1eefb'], [-4, -4, 20, 8, 8, 1, '#f1eefb'], [-4, 5, 12, 8, 1, 6, '#f2b233'], [-3, 5, 15, 2, 1, 2, '#fff0b8'], [-7, -1, 14, 1, 3, 3, '#7a5cc0'], [6, -1, 14, 1, 3, 3, '#7a5cc0'], [-1, -4, 21, 2, 7, 1, '#ff8a6b']] },
    k_funki: { name: 'Funki', hint: 'Drachenkind', boxes: [
      [-5, -1, 0, 4, 5, 3, '#2a8f86', 1], [1, -1, 0, 4, 5, 3, '#2a8f86', 2], [-5, -3, 3, 10, 7, 7, '#3cb5a6'], [-3, 4, 3, 6, 1, 6, '#ffe3a1'],
      [-2, -7, 2, 4, 4, 3, '#3cb5a6'], [-1, -11, 2, 3, 4, 2, '#3cb5a6'], [-1, -13, 2, 3, 2, 4, '#ff7e67'], [-7, 1, 6, 2, 4, 2, '#2a8f86'], [5, 1, 6, 2, 4, 2, '#2a8f86'],
      [-9, -4, 8, 4, 1, 5, '#ff7e67'], [5, -4, 8, 4, 1, 5, '#ff7e67'], [-13, -5, 10, 4, 1, 6, '#ff9d7e'], [9, -5, 10, 4, 1, 6, '#ff9d7e'], [-13, -5, 15, 8, 1, 1, '#c94f52'], [5, -5, 15, 8, 1, 1, '#c94f52'],
      [-5, -3, 10, 10, 8, 8, '#3cb5a6'], [-4, 5, 10, 8, 3, 4, '#62cdb9'], [-3, 8, 12, 1, 1, 1, '#1c5a56'], [2, 8, 12, 1, 1, 1, '#1c5a56'], [-4, 5, 15, 2, 1, 2, '#ffffff'], [2, 5, 15, 2, 1, 2, '#ffffff'], [-3, 5, 15, 1, 1, 2, '#2b1d3a'], [2, 5, 15, 1, 1, 2, '#2b1d3a'],
      [-5, -2, 18, 2, 2, 3, '#ffe3a1'], [3, -2, 18, 2, 2, 3, '#ffe3a1'], [-1, 0, 18, 2, 3, 2, '#ff7e67'], [-1, -4, 15, 2, 2, 4, '#ff7e67'], [-1, -5, 8, 2, 2, 3, '#ff7e67']] },
    k_flitz: { name: 'Flitz', hint: 'Klötzchen-Auto', boxes: [
      [-7, 4, 0, 3, 5, 5, '#2b2438'], [4, 4, 0, 3, 5, 5, '#2b2438'], [-7, -9, 0, 3, 5, 5, '#2b2438'], [4, -9, 0, 3, 5, 5, '#2b2438'], [-8, 5, 1, 1, 3, 3, '#fff1d6'], [7, 5, 1, 1, 3, 3, '#fff1d6'], [-8, -8, 1, 1, 3, 3, '#fff1d6'], [7, -8, 1, 1, 3, 3, '#fff1d6'],
      [-6, -11, 2, 12, 22, 5, '#ffc83d'], [-7, -10, 5, 14, 20, 2, '#ffc83d'], [-6, 11, 2, 12, 1, 2, '#6a6085'], [-6, -12, 2, 12, 1, 2, '#6a6085'], [-6, 11, 5, 3, 1, 2, '#ffffff'], [3, 11, 5, 3, 1, 2, '#ffffff'], [-6, -12, 5, 3, 1, 2, '#e8443c'], [3, -12, 5, 3, 1, 2, '#e8443c'], [-2, -12, 4, 4, 1, 2, '#ffffff'],
      [-6, -9, 7, 12, 14, 5, '#8fd3e8'], [-6, -9, 7, 1, 1, 5, '#ffc83d'], [5, -9, 7, 1, 1, 5, '#ffc83d'], [-6, 4, 7, 1, 1, 5, '#ffc83d'], [5, 4, 7, 1, 1, 5, '#ffc83d'], [-6, -2, 7, 12, 1, 5, '#ffc83d'],
      [-6, -9, 12, 12, 14, 2, '#fff1d6'], [-1, 7, 7, 2, 4, 1, '#e8544a'], [-4, -8, 14, 8, 1, 1, '#6a6085'], [-4, 3, 14, 8, 1, 1, '#6a6085'], [-4, -10, 15, 3, 15, 2, '#c8403a'], [0, -8, 15, 4, 6, 3, '#4c9468'], [0, -5, 15, 4, 1, 3, '#f4dfae'], [0, -1, 15, 3, 4, 2, '#7a5cc0']] }
  };
  const has = k => Object.prototype.hasOwnProperty.call(FIGS, k);

  const cache = {};
  /* Quader in Einheitswürfel zerlegen; spätere überschreiben frühere */
  function voxels(k) {
    if (cache[k]) return cache[k];
    const m = new Map();
    for (const [x, y, z, w, l, h, c, part = 0] of FIGS[k].boxes) for (let i = 0; i < w; i++) for (let j = 0; j < l; j++) for (let n = 0; n < h; n++) m.set(`${x + i},${y + j},${z + n}`, { x: x + i, y: y + j, z: z + n, c, part });
    return cache[k] = m;
  }
  const grain = v => (((v.x * 7 + v.y * 13 + v.z * 29) % 5 + 5) % 5 - 2) * 0.018;
  const toURL = c => c.toDataURL('image/png');
  const pics = {};
  /* Schrägbild für die Auswahl (Figur schaut nach vorn) */
  function portrait(k) {
    if (pics['p' + k]) return pics['p' + k];
    const m = voxels(k), S = 160, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
    const X = (x, y) => (y * 0.45 - x * 0.9), Y = (x, y, z) => (y * 0.42 + x * 0.2 - z);
    let a = 1e9, b = -1e9, d = 1e9, e = -1e9;
    for (const v of m.values()) for (const i of [0, 1]) for (const j of [0, 1]) for (const n of [0, 1]) { const p = X(v.x + i, v.y + j), q = Y(v.x + i, v.y + j, v.z + n); a = Math.min(a, p); b = Math.max(b, p); d = Math.min(d, q); e = Math.max(e, q); }
    const s = (S - 8) / Math.max(b - a, e - d), ox = S / 2 - s * (a + b) / 2, oy = S - 4 - s * e;
    const face = (pts, col) => { g.beginPath(); pts.forEach(([x, y, z], i) => g[i ? 'lineTo' : 'moveTo'](ox + s * X(x, y), oy + s * Y(x, y, z))); g.closePath(); g.fillStyle = g.strokeStyle = col; g.lineWidth = 0.6; g.fill(); g.stroke(); };
    for (const v of [...m.values()].sort((p, q) => (p.x + p.y * 2 + p.z) - (q.x + q.y * 2 + q.z))) {
      const { x, y, z } = v, t = grain(v);
      if (!m.has(`${x + 1},${y},${z}`)) face([[x + 1, y, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x + 1, y, z + 1]], mix(v.c, -0.26 + t));
      if (!m.has(`${x},${y + 1},${z}`)) face([[x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], mix(v.c, -0.05 + t));
      if (!m.has(`${x},${y},${z + 1}`)) face([[x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]], mix(v.c, 0.2 + t));
    }
    return pics['p' + k] = toURL(c);
  }
  /* Bodenplatte in Pfeilform, zeigt die Fahrtrichtung */
  const PLATE = []; for (let y = -13; y <= 17; y++) { const half = Math.round((18 - y) * 0.56), notch = y < -7 ? (-7 - y) * 2 : 0; for (let x = -half; x < half; x++) { const a = x < 0 ? -x : x + 1; if (a > notch) PLATE.push({ x, y, edge: a > half - 2 || (notch && a <= notch + 2) || (y < -6 && a <= 2) }); } }
  /* Ansicht von oben: Ersatz, wenn 3D nicht geht */
  function topView(k) {
    if (pics['t' + k]) return pics['t' + k];
    const c = document.createElement('canvas'), s = 5; c.width = c.height = 36 * s; const g = c.getContext('2d'), top = new Map();
    const dot = (x, y, col) => { g.fillStyle = col; g.fillRect((x + 18) * s, (17 - y) * s, s, s); };
    PLATE.forEach(p => dot(p.x, p.y, p.edge ? '#ffffff' : '#2b5cff'));
    for (const v of voxels(k).values()) { const key = v.x + ',' + v.y, o = top.get(key); if (!o || o.z < v.z) top.set(key, v); }
    for (const v of top.values()) dot(v.x, v.y, mix(v.c, (v.z - 14) * 0.02 + grain(v)));
    return pics['t' + k] = toURL(c);
  }
  const svg = url => `<svg viewBox="0 0 52 52"><image href="${url}" width="52" height="52"/></svg>`;

  /* ---------- three.js-Modell: nur sichtbare Flächen, Schattierung fest eingerechnet ---------- */
  const DIRS = [[1, 0, 0, -0.16], [-1, 0, 0, -0.2], [0, 1, 0, -0.1], [0, -1, 0, -0.04], [0, 0, 1, 0.14], [0, 0, -1, -0.45]];
  function build(T, k) {
    const m = voxels(k), root = new T.Group(), body = new T.Group(), legs = [], mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }), col = new T.Color();
    for (const part of [0, 1, 2]) {
      const pos = [], cols = [], pivot = part ? 5 : 0;
      for (const v of m.values()) {
        if (v.part !== part) continue;
        for (const [dx, dy, dz, sh] of DIRS) {
          const o = m.get(`${v.x + dx},${v.y + dy},${v.z + dz}`); if (o && o.part === part) continue;
          const ax = dx ? [0, 1, 0] : [1, 0, 0], ay = dz ? [0, 1, 0] : [0, 0, 1], q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => [v.x + (dx > 0 ? 1 : 0) + ax[0] * i + ay[0] * j, v.y + (dy > 0 ? 1 : 0) + ax[1] * i + ay[1] * j, v.z + (dz > 0 ? 1 : 0) + ax[2] * i + ay[2] * j - pivot]);
          col.set(mix(v.c, sh + grain(v)));
          for (const n of [0, 1, 2, 0, 2, 3]) { pos.push(...q[n]); cols.push(col.r, col.g, col.b); }
        }
      }
      if (!pos.length) continue;
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
      const mesh = new T.Mesh(g, mat); mesh.position.z = pivot; mesh.frustumCulled = false; if (part) legs[part - 1] = mesh; body.add(mesh);
    }
    const flat = (list, color, z) => { const p = []; for (const { x, y } of list) p.push(x, y, z, x + 1, y, z, x + 1, y + 1, z, x, y, z, x + 1, y + 1, z, x, y + 1, z); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); const q = new T.Mesh(g, new T.MeshBasicMaterial({ color, side: T.DoubleSide, depthWrite: false, depthTest: false })); q.renderOrder = -1; q.frustumCulled = false; root.add(q); };
    flat(PLATE.filter(p => p.edge), 0xffffff, 0); flat(PLATE.filter(p => !p.edge), 0x2b5cff, 0);
    root.add(body);
    return { root, body, legs };
  }
  return { style, image, figs: FIGS, has, portrait: k => svg(portrait(k)), top: k => svg(topView(k)), build };
})();
