// Map: imagery, property boundary, Dad's stands and gates, live downwind scent cones, drag-to-fix, walk-in routes.
import { scoreStand, scentCone, label16, downwindBearing } from '../wind.js';
import { at } from '../weather.js';
import { sitTimes, fmtTime } from '../astro.js';
import { esc, shortName, STATUS_LABEL, STATUS_COLOR, toast } from '../ui.js';
import { loadGrid, walkIn, fmtDist } from '../routes.js';
import { initFieldTools, startSign, startTrack } from './fieldtools.js';

const L = window.L;
let el, ctx, map, layers = {}, markers = new Map(), when = 'now', editing = false, introDone = false, locWatch = null;
let grid = null, gridSrc = null, routeStandId = null, usgsLayer, naipLayer, leafLayer = null, leafManifest = null;
const IMAGERY_KEY = 'camp.imagery.v1'; // 'leafoff' (default when available) or 'summer'
const LAYERS_KEY = 'camp.layers.v1';   // show/hide choices from the layers panel, per phone

// Leaf-off 3-inch tiles rendered once into private camp storage (see tools/build_leafoff_tiles.py).
const PrivateTileLayer = L.GridLayer.extend({
  createTile(c, done) {
    const img = document.createElement('img'); img.alt = ''; img.setAttribute('role', 'presentation');
    const key = `${c.z}/${c.x}/${c.y}`;
    if (!this.options.has.has(key)) { setTimeout(() => done(null, img)); return img; }
    ctx.data.privateTile(`${key}.webp`)
      .then((u) => { if (!u) return done(null, img); img.onload = img.onerror = () => done(null, img); img.src = u; })
      .catch(() => done(null, img));
    return img;
  },
});
const USGS_URL = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}';

// Public-domain imagery. NAIP 2022 at 60 cm (USDA, served by TxGIO) for close zooms; USGS for overview.
const NAIP_URL = 'https://imagery.geographic.texas.gov/server/rest/services/NAIP/NAIP22_NCCIR_60cm/ImageServer/exportImage';
const NaipLayer = L.TileLayer.extend({
  getTileUrl(c) {
    const W = 20037508.342789244, size = (2 * W) / 2 ** c.z;
    const x0 = -W + c.x * size, y1 = W - c.y * size;
    const bbox = [x0, y1 - size, x0 + size, y1].map((v) => v.toFixed(2)).join(',');
    return `${NAIP_URL}?bbox=${bbox}&bboxSR=3857&imageSR=3857&size=512,512&format=jpg&f=image`;
  },
});

export function mount(root, c) {
  el = root; ctx = c;
  el.innerHTML = `
    <div id="map"></div>
    <div class="map-ui">
      <div class="seg" role="group" aria-label="Wind time">
        <button data-when="now" aria-pressed="true">Now</button>
        <button data-when="morning" aria-pressed="false">Morning</button>
        <button data-when="evening" aria-pressed="false">Evening</button>
      </div>
    </div>
    <div class="edit-banner" hidden>Drag a stand to its real spot. Tap the pencil when you’re done.</div>
    <div class="edit-banner field-banner" hidden></div>
    <div class="track-panel" hidden></div>
    <div class="edit-banner measure-banner" hidden></div>
    <div class="map-wind" id="map-wind"></div>
    <div class="route-card" hidden></div>
    <div class="map-fab">
      <button class="fab" data-act="locate" aria-label="Show where I am" aria-pressed="false"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7.5"/></svg></button>
      <button class="fab" data-act="home" aria-label="Show whole property"><svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/></svg></button>
      <button class="fab" data-act="layers" aria-label="Map layers"><svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/></svg></button>
      <button class="fab" data-act="sign" aria-label="Pin deer sign" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M12 21s-6-5.4-6-10a6 6 0 1 1 12 0c0 4.6-6 10-6 10z"/><path d="M12 8v5M9.5 10.5h5"/></svg></button>
      <button class="fab" data-act="track" aria-label="Start a blood trail"><svg viewBox="0 0 24 24"><path d="M12 3s-5 6.2-5 10a5 5 0 0 0 10 0c0-3.8-5-10-5-10z"/></svg></button>
      <button class="fab" data-act="edit" aria-label="Move stands" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/></svg></button>
    </div>
    <div class="layers-panel" hidden>
      <div class="imagery-pick" hidden>
        <label><input type="radio" name="imagery" value="leafoff"> Leaf-off 2020 (sharpest)</label>
        <label><input type="radio" name="imagery" value="summer"> Summer 2022</label>
      </div>
      <label><input type="checkbox" data-layer="stands" checked> Stands</label>
      <label><input type="checkbox" data-layer="labels" checked> Stand names</label>
      <label><input type="checkbox" data-layer="gates" checked> Gates</label>
      <label><input type="checkbox" data-layer="cones" checked> Scent cones</label>
      <label><input type="checkbox" data-layer="boundary" checked> Property line (county)</label>
      <label><input type="checkbox" data-layer="hand"> Dad’s hand-drawn line</label>
      <label><input type="checkbox" data-layer="creeks" checked> Creeks</label>
      <label><input type="checkbox" data-layer="trails" checked> Trails</label>
      <label><input type="checkbox" data-layer="sign" checked> Deer sign</label>
      <label><input type="checkbox" data-layer="tracks" checked> Blood trails</label>
      <label><input type="checkbox" data-layer="cams" checked> Trail cameras</label>
      <button class="btn secondary block" data-offline style="margin-top:8px;min-height:40px;font-size:14px">Save map for offline</button>
      <div class="tiny offline-status"></div>
    </div>`;

  map = L.map(el.querySelector('#map'), { zoomControl: false, attributionControl: true, maxZoom: 19, zoomSnap: 0.25 });
  ctx.map = map;
  // crossOrigin: tiles load in CORS mode so the service worker can store them for offline use
  // (both imagery servers send Access-Control-Allow-Origin). NAIP is 60 cm, so z17 is its real detail.
  usgsLayer = L.tileLayer(USGS_URL, { maxNativeZoom: 16, maxZoom: 19, attribution: 'USGS The National Map', crossOrigin: true }).addTo(map);
  naipLayer = new NaipLayer('', { className: 'hires', minZoom: 13, maxNativeZoom: 17, maxZoom: 19, tileSize: 256, attribution: 'USDA NAIP 2022 via TxGIO',
    bounds: [[25.8, -106.7], [36.6, -93.5]], crossOrigin: true }).addTo(map);

  layers.boundary = L.layerGroup().addTo(map);
  layers.hand = L.layerGroup();
  layers.creeks = L.layerGroup().addTo(map);
  layers.trails = L.layerGroup().addTo(map);
  layers.cones = L.layerGroup().addTo(map);
  layers.route = L.layerGroup().addTo(map);
  layers.gates = L.layerGroup().addTo(map);
  layers.stands = L.layerGroup().addTo(map);
  layers.me = L.layerGroup().addTo(map);
  layers.sign = L.layerGroup().addTo(map);
  layers.tracks = L.layerGroup().addTo(map);
  layers.live = L.layerGroup().addTo(map);
  layers.rings = L.layerGroup().addTo(map);
  layers.cams = L.layerGroup().addTo(map);
  restoreLayerChoices();
  ctx.bus.addEventListener('camera-spots', () => drawCameraSpots(ctx.cameraSpots));
  loadCameraSpots();
  ctx.ringsAt = ringsAt;
  map.on('click', onMeasureClick);
  el.querySelector('.measure-banner').addEventListener('click', (e) => { if (e.target.closest('[data-done]')) clearRings(); });
  ctx.showRoute = showRoute;
  ctx.editNotes = editNotes;
  ctx.checkInHere = (id) => import('./checkin.js').then((m) => m.openCheckin(ctx, { standId: id }));

  el.querySelector('.seg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-when]'); if (!b) return;
    when = b.dataset.when;
    el.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    drawWind();
    if (routeStandId != null) showRoute(routeStandId, { fit: false });
  });
  el.querySelector('.route-card').addEventListener('click', (e) => { if (e.target.closest('[data-act="close-route"]')) clearRoute(); });
  el.querySelector('.map-fab').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    ({ edit: toggleEdit, home: fitProperty, layers: () => { el.querySelector('.layers-panel').hidden ^= 1; }, locate: () => toggleLocate(b), sign: startSign, track: startTrack })[b.dataset.act]();
  });
  el.querySelector('.layers-panel').addEventListener('click', (e) => { if (e.target.closest('[data-offline]')) saveOffline(e.target.closest('[data-offline]')); });
  el.querySelector('.layers-panel').addEventListener('change', (e) => {
    if (e.target.name === 'imagery') { localStorage.setItem(IMAGERY_KEY, e.target.value); applyImagery(); return; }
    const k = e.target.dataset.layer; if (!k) return;
    setLayerShown(k, e.target.checked);
    const saved = layerChoices(); saved[k] = e.target.checked;
    localStorage.setItem(LAYERS_KEY, JSON.stringify(saved));
  });

  ctx.bus.addEventListener('forecast', () => { drawWind(); if (routeStandId != null) showRoute(routeStandId, { fit: false }); });
  ctx.bus.addEventListener('camp-changed', () => { drawStatic(); drawStands(); drawWind(); });
  ctx.bus.addEventListener('checkins', () => { if (!ctx.introRunning) drawStands(); });
  drawStatic();
  initFieldTools(ctx, map, el, layers);
  setupLeafOff();
}

async function setupLeafOff() {
  leafManifest = await ctx.data.privateTileManifest();
  if (!leafManifest?.tiles?.length) return;
  leafLayer = new PrivateTileLayer({ className: 'hires', has: new Set(leafManifest.tiles), tileSize: 256, minZoom: 14, maxNativeZoom: 19, maxZoom: 19, zIndex: 2,
    attribution: 'StratMap 2020 leaf-off · TxGIO/CAPCOG' });
  leafLayer.on('tileunload', (e) => { if (e.tile.src?.startsWith('blob:')) URL.revokeObjectURL(e.tile.src); });
  el.querySelector('.imagery-pick').hidden = false;
  applyImagery();
}

function applyImagery() {
  if (!leafLayer) return;
  const pick = localStorage.getItem(IMAGERY_KEY) || 'leafoff';
  el.querySelectorAll('input[name="imagery"]').forEach((r) => { r.checked = r.value === pick; });
  if (pick === 'leafoff') leafLayer.addTo(map); else map.removeLayer(leafLayer);
}

export function show(params = {}) {
  setTimeout(() => {
    map.invalidateSize();
    if (!introDone && !ctx.introRunning) { fitProperty(false); drawStands(); drawWind(); introDone = true; }
    if (params.when && params.when !== when) {
      when = params.when;
      el.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.when === when)));
      drawWind();
    }
    if (params.routeTo != null) showRoute(params.routeTo);
  }, 30);
}

function propertyBounds() {
  const b = ctx.camp.boundary ? L.geoJSON(ctx.camp.boundary).getBounds() : L.latLngBounds(ctx.camp.stands.map((s) => [s.lat, s.lon]));
  return b.pad(0.06);
}
function fitProperty(animate = true) { map.fitBounds(propertyBounds(), { animate }); }

function drawStatic() {
  const c = ctx.camp;
  layers.boundary.clearLayers(); layers.hand.clearLayers(); layers.creeks.clearLayers(); layers.trails.clearLayers(); layers.gates.clearLayers();
  if (c.boundary) L.geoJSON(c.boundary, { style: { color: '#f4e3a1', weight: 3, fill: false }, interactive: false }).addTo(layers.boundary);
  if (c.boundaryHand) L.geoJSON(c.boundaryHand, { style: { color: '#ffffff', weight: 2.5, fill: false, dashArray: '6 6' }, interactive: false }).addTo(layers.hand);
  if (c.creeks) L.geoJSON(c.creeks, { style: { color: '#5fb2e6', weight: 2.5, opacity: 0.9 }, interactive: false }).addTo(layers.creeks);
  if (c.trails) L.geoJSON(c.trails, { style: { color: '#f2c27b', weight: 2.5, opacity: 0.85, dashArray: '2 6', lineCap: 'round' }, interactive: false }).addTo(layers.trails);
  for (const g of c.gates) {
    L.marker([g.lat, g.lon], { icon: L.divIcon({ className: '', html: '<div class="gate-pin"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), keyboard: false })
      .bindTooltip(esc(g.name), { permanent: true, direction: 'top', className: 'stand-label gate-label', offset: [0, -8] })
      .addTo(layers.gates);
  }
}

function windFor(w) {
  const fc = ctx.forecast; if (!fc) return null;
  const now = new Date();
  if (w === 'now') return { h: at(fc, now.getTime()), label: 'Now' };
  const s = sitTimes(now, ctx.center.lat, ctx.center.lon)[w];
  return { h: at(fc, s.t.getTime()), label: `${w === 'morning' ? 'Morning' : 'Evening'} · ${s.day} ${fmtTime(s.t)}` };
}

const occupants = (id) => (ctx.checkins || []).filter((c) => c.stand_id === id).map((c) => c.hunter);

function pinHtml(s, status, animate) {
  const bg = s.kind === 'stand' ? STATUS_COLOR[status] || STATUS_COLOR.unset : '';
  const occ = occupants(s.id).length ? ' occupied' : '';
  return `<div class="stand-pin ${s.kind === 'stand' ? '' : 'camp'}${occ} ${animate ? 'pop-in' : ''}" style="${bg ? `background:${bg}` : ''}">${s.number}</div>`;
}

export function drawStands({ animateDelay = 0 } = {}) {
  layers.stands.clearLayers(); markers.clear();
  const wf = windFor(when);
  ctx.camp.stands.forEach((s, i) => {
    const sc = s.kind === 'stand' && wf?.h ? scoreStand(s, wf.h.windFrom, wf.h.windMph) : { status: 'unset', reason: '' };
    const add = () => {
      const m = L.marker([s.lat, s.lon], {
        draggable: editing, autoPan: true,
        icon: L.divIcon({ className: '', html: pinHtml(s, sc.status, animateDelay > 0), iconSize: [30, 30], iconAnchor: [15, 15] }),
      }).bindTooltip(esc(shortName(s.name)) + (occupants(s.id).length ? ` · ${esc(occupants(s.id).join(', '))}` : ''), { permanent: true, direction: 'right', className: 'stand-label', offset: [12, 0] });
      m.bindPopup(() => popupHtml(s));
      m.on('dragend', async () => {
        const p = m.getLatLng(); s.lat = +p.lat.toFixed(6); s.lon = +p.lng.toFixed(6);
        await ctx.data.saveStand(s); toast(`${shortName(s.name)} moved`); drawWind();
      });
      m.addTo(layers.stands); markers.set(s.id, m);
      if (animateDelay > 0) m.getTooltip()?.getElement()?.classList.add('label-in');
    };
    animateDelay > 0 ? setTimeout(add, i * animateDelay) : add();
  });
}

function popupHtml(s) {
  const wf = windFor(when);
  if (s.kind !== 'stand') return `<h3>${esc(s.name)}</h3><div class="small muted">Camp</div>`;
  const sc = wf?.h ? scoreStand(s, wf.h.windFrom, wf.h.windMph) : null;
  return `<h3>${s.number}. ${esc(s.name)}</h3>
    ${sc ? `<div><span class="chip" style="background:${STATUS_COLOR[sc.status]}">${STATUS_LABEL[sc.status]}</span> <span class="small muted">${esc(wf.label)}</span></div><p class="small" style="margin:6px 0">${esc(sc.reason)}</p>` : ''}
    ${occupants(s.id).length ? `<p class="small c-risky" style="margin:4px 0">${esc(occupants(s.id).join(', '))} checked in here</p>` : ''}
    <p class="small" style="margin:4px 0">${s.notes ? `<i>${esc(s.notes)}</i> ` : ''}<span class="link" style="font-size:13px" onclick="window.__camp.editNotes(${s.id})">${s.notes ? 'Edit note' : '+ Add a note'}</span></p>
    <div class="row" style="gap:6px;margin-bottom:6px">
      <button class="btn secondary" style="min-height:40px;font-size:14px;flex:1;padding:0 8px" onclick="window.__camp.checkInHere(${s.id})">Check in here</button>
      <button class="btn secondary" style="min-height:40px;font-size:14px;flex:1;padding:0 8px" onclick="window.__camp.ringsAt(${s.id})">Distances</button>
    </div>
    <div class="row" style="gap:6px">
      <button class="btn secondary" style="min-height:40px;font-size:14px;flex:1;padding:0 8px" onclick="window.__camp.showRoute(${s.id})">Walk-in route</button>
      <button class="btn" style="min-height:40px;font-size:14px;flex:1;padding:0 8px" onclick="window.__camp.go('log',{standId:${s.id}})">Log a sit</button>
    </div>`;
}

export function drawWind() {
  if (!map) return;
  layers.cones.clearLayers();
  const wf = windFor(when), box = el.querySelector('#map-wind');
  if (!wf?.h || wf.h.windFrom == null) { box.innerHTML = ctx.forecast === null ? 'No forecast (no signal?)' : 'Loading wind…'; drawStands(); return; }
  const { windFrom, windMph } = wf.h;
  for (const s of ctx.camp.stands) {
    if (s.kind !== 'stand') continue;
    const sc = scoreStand(s, windFrom, windMph);
    L.polygon(scentCone(s.lat, s.lon, windFrom, windMph ?? 5), {
      color: STATUS_COLOR[sc.status], weight: 2, fillColor: STATUS_COLOR[sc.status], fillOpacity: 0.38, interactive: false,
    }).addTo(layers.cones);
  }
  box.innerHTML = `<b>${label16(windFrom)} ${Math.round(windMph ?? 0)} mph</b><br><span class="tiny">${esc(wf.label)} · scent drifts ${label16(downwindBearing(windFrom))}</span>`;
  if (!ctx.introRunning) drawStands();
}

function toggleEdit() {
  editing = !editing;
  if (editing && !layerShown('stands')) { setLayerShown('stands', true); el.querySelector('[data-layer="stands"]').checked = true; }
  el.querySelector('[data-act="edit"]').setAttribute('aria-pressed', String(editing));
  el.querySelector('.edit-banner').hidden = !editing;
  markers.forEach((m) => (editing ? m.dragging.enable() : m.dragging.disable()));
  if (!editing) toast('Stand spots saved');
}

function toggleLocate(btn) {
  if (locWatch != null) { navigator.geolocation.clearWatch(locWatch); locWatch = null; layers.me.clearLayers(); btn.setAttribute('aria-pressed', 'false'); return; }
  if (!navigator.geolocation) return toast('Location not available');
  btn.setAttribute('aria-pressed', 'true');
  let first = true;
  locWatch = navigator.geolocation.watchPosition((p) => {
    layers.me.clearLayers();
    const ll = [p.coords.latitude, p.coords.longitude];
    L.circle(ll, { radius: p.coords.accuracy, color: '#2b7bd6', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(layers.me);
    L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2.5, fillColor: '#2b7bd6', fillOpacity: 1 }).addTo(layers.me);
    if (first) { map.setView(ll, Math.max(map.getZoom(), 16)); first = false; }
  }, () => { toast('Couldn’t get your location'); btn.setAttribute('aria-pressed', 'false'); locWatch = null; }, { enableHighAccuracy: true, maximumAge: 10000 });
}

function layerChoices() { try { return JSON.parse(localStorage.getItem(LAYERS_KEY)) || {}; } catch { return {}; } }
function layerShown(k) { const v = layerChoices()[k]; return v === undefined ? k !== 'hand' : v; }
function setLayerShown(k, on) {
  if (k === 'labels') { el.classList.toggle('no-labels', !on); return; }
  if (!layers[k]) return;
  on ? layers[k].addTo(map) : map.removeLayer(layers[k]);
}
/** Put back the show/hide choices this phone made last time. */
function restoreLayerChoices() {
  const saved = layerChoices();
  for (const [k, on] of Object.entries(saved)) {
    const box = el.querySelector(`.layers-panel [data-layer="${k}"]`);
    if (!box) continue;
    box.checked = on; setLayerShown(k, on);
  }
}

// ---------- Christmas-morning intro (driven by intro.js) ----------
const INTRO_LAYERS = ['boundary', 'creeks', 'trails', 'cones', 'gates', 'stands', 'sign', 'tracks', 'cams'];

/** Behind the black screen: hide every pin and line, and park on the property so its sharp imagery loads. */
export function introPrepare() {
  ctx.introRunning = true; introDone = true; el.classList.add('intro');
  map.invalidateSize();
  INTRO_LAYERS.forEach((k) => map.removeLayer(layers[k]));
  layers.stands.clearLayers(); markers.clear(); layers.cones.clearLayers();
  map.fitBounds(propertyBounds(), { animate: false });
}

function introStart() {
  const end = map.getBoundsZoom(propertyBounds());
  return { center: L.latLng(window.CAMP_CONFIG.regionCenter), zoom: Math.max(9, end - 4.25), end };
}

/** Fetch the USGS tiles the fly-in will pass over, so it never shows empty squares. Resolves when done. */
export function introPreload() {
  const { center: a, zoom: z0, end: z1 } = introStart();
  const b = propertyBounds().getCenter();
  const size = map.getSize(), pad = L.point(256, 256), urls = new Set();
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const z = Math.min(16, Math.round(z0 - 0.75 + (z1 - z0 + 0.75) * t));
    const c = L.latLng(a.lat + (b.lat - a.lat) * t, a.lng + (b.lng - a.lng) * t);
    const p = map.project(c, z), half = size.divideBy(2).add(pad);
    const lo = p.subtract(half).divideBy(256).floor(), hi = p.add(half).divideBy(256).floor();
    for (let x = lo.x; x <= hi.x; x++) for (let y = lo.y; y <= hi.y; y++) urls.add(L.Util.template(USGS_URL, { z, x, y }));
  }
  return Promise.all([...urls].map((u) => new Promise((res) => {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = im.onerror = res; im.src = u;
  })));
}

/** Jump high above the county and glide down to the property on the fast imagery. */
export function introFly({ duration = 7, signal } = {}) {
  return new Promise((resolve) => {
    const { center, zoom } = introStart();
    el.classList.add('intro-fly');
    map.setView(center, zoom, { animate: false });
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    signal?.addEventListener('abort', () => { map.stop(); finish(); }, { once: true });
    setTimeout(() => {
      if (done) return;
      map.once('moveend', finish);
      map.flyToBounds(propertyBounds(), { duration, easeLinearity: 0.15 });
      // If the phone pauses the animation (app sent to background), don't leave the intro hanging.
      setTimeout(() => { if (!done) { map.stop(); map.fitBounds(propertyBounds(), { animate: false }); finish(); } }, duration * 1000 + 4000);
    }, 900);
  });
}

/** Skip: straight to the property. */
export function introSkip() { map.stop(); map.fitBounds(propertyBounds(), { animate: false }); }

/** Arrival: sharp imagery fades in, the property line draws itself, then creeks, stands, gates and wind. */
export async function introReveal({ fast = false } = {}) {
  const wait = (ms) => new Promise((r) => setTimeout(r, fast ? 0 : ms));
  el.classList.remove('intro-fly');
  if (layerShown('boundary')) { layers.boundary.addTo(map); if (!fast) drawOn(layers.boundary, 2200); }
  await wait(900);
  for (const k of ['creeks', 'trails']) if (layerShown(k)) { layers[k].addTo(map); if (!fast) fadeIn(layers[k], 1200); }
  await wait(700);
  if (layerShown('stands')) layers.stands.addTo(map);
  drawStands({ animateDelay: fast ? 0 : 150 });
  await wait(ctx.camp.stands.length * 150 + 600);
  if (layerShown('gates')) { layers.gates.addTo(map); if (!fast) fadeIn(layers.gates, 900); }
  for (const k of ['sign', 'tracks', 'cams']) if (layerShown(k)) layers[k].addTo(map);
  if (layerShown('cones')) layers.cones.addTo(map);
  drawWind(); // while introRunning is still set, so the pins just drawn keep their animation
  ctx.introRunning = false; el.classList.remove('intro');
  if (!fast) fadeIn(layers.cones, 1400);
  await wait(1000);
}

function eachLeaf(group, fn) {
  group.eachLayer((l) => (l.eachLayer ? eachLeaf(l, fn) : fn(l)));
}
/** Animate a line layer drawing itself from one end to the other. */
function drawOn(group, ms) {
  eachLeaf(group, (l) => {
    const p = l._path; if (!p?.getTotalLength) return;
    const len = Math.ceil(p.getTotalLength());
    p.style.transition = 'none'; p.style.strokeDasharray = `${len} ${len}`; p.style.strokeDashoffset = String(len);
    p.getBoundingClientRect();
    p.style.transition = `stroke-dashoffset ${ms}ms cubic-bezier(.45,0,.2,1)`; p.style.strokeDashoffset = '0';
    setTimeout(() => { p.style.transition = ''; p.style.strokeDasharray = ''; p.style.strokeDashoffset = ''; }, ms + 80);
  });
}
/** Fade lines or markers (and their labels) in. Opacity only, so Leaflet's positioning is untouched. */
function fadeIn(group, ms) {
  eachLeaf(group, (l) => {
    for (const e of [l._path, l.getElement?.(), l.getTooltip?.()?.getElement()]) {
      if (!e) continue;
      e.style.transition = 'none'; e.style.opacity = '0'; e.getBoundingClientRect();
      e.style.transition = `opacity ${ms}ms ease`; e.style.opacity = '';
      setTimeout(() => { e.style.transition = ''; }, ms + 80);
    }
  });
}

// ---------- walk-in routes ----------
function clearRoute() { routeStandId = null; layers.route.clearLayers(); el.querySelector('.route-card').hidden = true; }

export function showRoute(standId, { fit = true } = {}) {
  if (!map) return;
  if (gridSrc !== ctx.camp.costGrid) { grid = loadGrid(ctx.camp.costGrid); gridSrc = ctx.camp.costGrid; }
  const card = el.querySelector('.route-card'), s = ctx.camp.stands.find((x) => x.id === standId);
  map.closePopup(); layers.route.clearLayers(); routeStandId = standId;
  const closeBtn = '<button class="link" data-act="close-route" aria-label="Close route">✕</button>';
  if (!grid) { card.hidden = false; card.innerHTML = `<div class="spread"><span>Walk-in routes need the property map data.</span>${closeBtn}</div>`; return; }
  const wf = windFor(when), h = wf?.h;
  const r = walkIn(grid, s, ctx.camp.gates, h?.windFrom, h?.windMph);
  if (!r) { card.hidden = false; card.innerHTML = `<div class="spread"><span>No route found to ${esc(s.name)}.</span>${closeBtn}</div>`; return; }
  const line = (rt, style) => L.polyline(rt.coords, { interactive: false, ...style }).addTo(layers.route);
  const main = r.windSmart || r.shortest, color = main.exposedM > 25 ? '#e0a030' : '#3b7a3a';
  if (r.windSmart) line(r.shortest, { color: '#b23a2a', weight: 3, opacity: 0.85, dashArray: '6 8' });
  line(main, { color: '#fff', weight: 7, opacity: 0.9 });
  line(main, { color, weight: 4.5, opacity: 1 });
  L.circleMarker([main.gate.lat, main.gate.lon], { radius: 12, color: '#fff', weight: 3, fill: false, interactive: false }).addTo(layers.route);
  const calm = h?.windMph != null && h.windMph < 3;
  const scentNote = (rt) => (rt.exposedM > 25 ? `your scent drifts onto the stand for about ${fmtDist(rt.exposedM)}` : 'your scent stays off the stand');
  card.hidden = false;
  card.innerHTML = `<div class="spread"><b>${s.number}. ${esc(shortName(s.name))}</b>${closeBtn}</div>
    <div class="small muted">${esc(wf?.label || '')}${h?.windFrom != null ? ` · ${label16(h.windFrom)} ${Math.round(h.windMph ?? 0)} mph` : ''}</div>
    ${calm ? '<div class="small c-risky">Light and variable wind. Scent may swirl whichever way you go.</div>' : ''}
    <div class="route-line"><i style="background:${color}"></i><div><b>${r.windSmart ? 'Wind-smart: ' : ''}from ${esc(main.gate.name)}</b> · ${fmtDist(main.lengthM)}<br><span class="small muted">${calm ? 'Easiest walk in' : scentNote(main)}</span></div></div>
    ${r.windSmart ? `<div class="route-line"><i class="dash"></i><div><b>Shortest: from ${esc(r.shortest.gate.name)}</b> · ${fmtDist(r.shortest.lengthM)}<br><span class="small muted">${scentNote(r.shortest)}</span></div></div>` : ''}
    <div class="tiny" style="margin-top:6px">Follows open ground and avoids timber and creek crossings, based on aerial imagery. You know the real trails.</div>`;
  if (fit) map.fitBounds(L.latLngBounds([...main.coords, ...(r.windSmart ? r.shortest.coords : [])]).pad(0.2), { paddingBottomRight: [50, 190], paddingTopLeft: [0, 50] });
}

// ---------- stand notes ----------
function editNotes(standId) {
  const s = ctx.camp.stands.find((x) => x.id === standId); if (!s) return;
  map.closePopup();
  const ov = document.getElementById('overlay');
  const close = () => { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; };
  ov.className = 'overlay'; ov.hidden = false;
  ov.innerHTML = `<div class="setup fade-in">
    <div class="step">Stand note</div><h1>${s.number}. ${esc(s.name)}</h1>
    <p class="small muted">Anything worth remembering: ladder needs a new strap, feeder filled Dec 20, shoot east only…</p>
    <textarea class="note-in" rows="5" maxlength="500" style="width:100%;font:inherit;font-size:17px;padding:12px;border-radius:12px;border:1px solid var(--line)">${esc(s.notes || '')}</textarea>
    <div class="setup-nav"><button class="btn secondary" data-x>Cancel</button><button class="btn" data-save>Save note</button></div></div>`;
  ov.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-x')) return close();
    if (b.hasAttribute('data-save')) {
      s.notes = ov.querySelector('.note-in').value.trim() || null;
      await ctx.data.saveStand(s); close(); toast('Note saved');
      ctx.bus.dispatchEvent(new Event('camp-changed'));
    }
  };
}

// ---------- offline map ----------
/** Tile URLs covering the property (with a margin) for the zooms the app actually uses. */
function offlineTileUrls() {
  const b = propertyBounds().pad(0.25), urls = [];
  const tilesFor = (layer, zMin, zMax) => {
    for (let z = zMin; z <= zMax; z++) {
      const nw = map.project(b.getNorthWest(), z).divideBy(256).floor(), se = map.project(b.getSouthEast(), z).divideBy(256).floor();
      for (let x = nw.x; x <= se.x; x++) for (let y = nw.y; y <= se.y; y++) {
        if (layer === naipLayer) { const c = L.point(x, y); c.z = z; urls.push(naipLayer.getTileUrl(c)); }
        else urls.push(L.Util.template(USGS_URL, { x, y, z })); // template, not getTileUrl (that uses the map's current zoom)
      }
    }
  };
  tilesFor(usgsLayer, 11, 16);
  tilesFor(naipLayer, 13, 17);
  return urls;
}

async function saveOffline(btn) {
  const status = el.querySelector('.offline-status');
  const urls = offlineTileUrls();
  if (leafManifest?.tiles?.length) for (const t of leafManifest.tiles) urls.push({ leaf: `${t}.webp` });
  btn.disabled = true;
  let done = 0, failed = 0;
  const total = urls.length;
  const next = async () => {
    while (urls.length) {
      const u = urls.shift();
      try {
        if (u.leaf) { const o = await ctx.data.privateTile(u.leaf); if (!o) failed++; else URL.revokeObjectURL(o); }
        else { const r = await fetch(u, { mode: 'cors' }); if (!r.ok) failed++; }
      } catch { failed++; }
      done++;
      status.textContent = `Saving map… ${done} of ${total} tiles (keep the app open)`;
    }
  };
  status.textContent = `Saving map… 0 of ${total} tiles`;
  await Promise.all([next(), next(), next(), next()]);
  btn.disabled = false;
  const ok = done - failed;
  status.textContent = failed ? `Saved ${ok} of ${total} tiles. Try again with better signal for the rest.` : `Map saved for offline (${total} tiles).`;
  localStorage.setItem('camp.offlineSavedAt', new Date().toISOString());
  toast(failed ? 'Some map tiles didn’t save' : 'Map saved for offline');
}

// ---------- distance rings + tap-to-measure ----------
const YD = 0.9144;
let measureFrom = null;

function ringsAt(standId) {
  const s = ctx.camp.stands.find((x) => x.id === standId); if (!s) return;
  map.closePopup(); layers.rings.clearLayers(); measureFrom = s;
  for (const yd of [50, 100, 150, 200]) {
    L.circle([s.lat, s.lon], { radius: yd * YD, color: '#fff', weight: yd % 100 ? 1.5 : 2.5, opacity: 0.9, fill: false, dashArray: yd % 100 ? '4 6' : null, interactive: false }).addTo(layers.rings);
    const north = destinationLL(s.lat, s.lon, 0, yd * YD);
    L.marker(north, { interactive: false, icon: L.divIcon({ className: '', html: `<div class="ring-label">${yd} yd</div>`, iconSize: [50, 18], iconAnchor: [25, 9] }) }).addTo(layers.rings);
  }
  map.fitBounds(L.latLng(s.lat, s.lon).toBounds(2 * 210 * YD), { padding: [20, 60] });
  const b = el.querySelector('.measure-banner'); b.hidden = false;
  b.innerHTML = `<span>Distances from <b>${esc(shortName(s.name))}</b>. Tap the map to measure.</span> <button class="btn secondary" data-done style="min-height:32px;font-size:13px;padding:0 10px;background:#fff">Done</button>`;
}

function clearRings() { measureFrom = null; layers.rings.clearLayers(); el.querySelector('.measure-banner').hidden = true; }

function onMeasureClick(e) {
  if (!measureFrom) return;
  const a = L.latLng(measureFrom.lat, measureFrom.lon), b = e.latlng;
  const yd = Math.round(a.distanceTo(b) / YD);
  layers.rings.eachLayer((l) => { if (l.options?.measure) layers.rings.removeLayer(l); });
  L.polyline([a, b], { color: '#ffd54a', weight: 3, measure: true, interactive: false }).addTo(layers.rings);
  L.marker(b, { measure: true, interactive: false, icon: L.divIcon({ className: '', html: `<div class="measure-label">${yd} yd</div>`, iconSize: [64, 22], iconAnchor: [32, -6] }) }).addTo(layers.rings);
}

function destinationLL(lat, lon, bearingDeg, distM) {
  const R = 6371008.8, d = distM / R, br = bearingDeg * Math.PI / 180, p1 = lat * Math.PI / 180, l1 = lon * Math.PI / 180;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(br));
  const l2 = l1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 * 180 / Math.PI, l2 * 180 / Math.PI];
}

// ---------- trail camera spots ----------
async function loadCameraSpots() {
  try {
    const [cams, spots] = await Promise.all([ctx.data.listItems('cameras'), ctx.data.listItems('placements')]);
    const live = cams.filter((c) => c.active !== false).map((c) => ({
      camera: c, spot: spots.filter((s) => s.camera_client_id === c.client_id && !s.ended_at).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))[0],
    })).filter((x) => x.spot);
    drawCameraSpots(live);
  } catch (e) { console.warn(e); }
}

function drawCameraSpots(list = []) {
  if (!layers.cams) return;
  layers.cams.clearLayers();
  for (const { camera, spot } of list) {
    const rot = spot.facing_deg != null ? `<div class="cam-face" style="transform:rotate(${spot.facing_deg}deg)"></div>` : '';
    L.marker([spot.lat, spot.lon], { icon: L.divIcon({ className: '', html: `<div class="cam-pin">${rot}<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="18" rx="3"/><circle cx="12" cy="10" r="3"/></svg></div>`, iconSize: [28, 28], iconAnchor: [14, 14] }) })
      .bindTooltip(esc(camera.nickname || 'Camera'), { permanent: true, direction: 'right', className: 'stand-label', offset: [14, 0] })
      .bindPopup(`<h3>${esc(camera.nickname || 'Camera')}</h3><div class="small">${esc(spot.name || '')}</div><div class="small muted">Since ${new Date(spot.started_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</div>
        <span class="link" style="font-size:13px" onclick="window.__camp.go('camera')">Open Camera tab ›</span>`)
      .addTo(layers.cams);
  }
}
