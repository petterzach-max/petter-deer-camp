// Field tools on the map: deer sign pins (rubs, scrapes, tracks...) and the blood trail tracker.
import { esc, toast, fmtDay, shortName, shrinkPhoto, distM } from '../ui.js';
import { fmtTime } from '../astro.js';

const L = window.L;
export const SIGN_KINDS = [
  ['rub', 'Rub', '#8a5a2b'], ['scrape', 'Scrape', '#b23a2a'], ['tracks', 'Tracks', '#5c6f80'], ['trail', 'Trail', '#7f9a3f'],
  ['bed', 'Bed', '#c48a2a'], ['sighting', 'Sighting', '#2f4b30'], ['hogs', 'Hog sign', '#3b3a33'], ['other', 'Other', '#9a927c'],
];
const KIND = Object.fromEntries(SIGN_KINDS.map(([k, label, color]) => [k, { label, color }]));
const ACTIVE_KEY = 'camp.track.active.v1';

let ctx, map, el, signLayer, trackLayer, liveLayer;
let mode = null;          // null | 'sign' | 'track-shot' | 'track-hit'
let active = null;        // the blood trail being walked
let watchId = null, wakeLock = null, tick = null;

export function initFieldTools(c, m, root, layers) {
  ctx = c; map = m; el = root; signLayer = layers.sign; trackLayer = layers.tracks; liveLayer = layers.live;
  ctx.deleteSign = deleteSign; ctx.deleteTrack = deleteTrack;
  map.on('click', onMapClick);
  el.querySelector('.field-banner').addEventListener('click', (e) => {
    if (e.target.closest('[data-here]')) return useMyLocation();
    if (e.target.closest('[data-cancel]')) return setMode(null);
  });
  el.querySelector('.track-panel').addEventListener('click', onTrackPanel);
  document.addEventListener('visibilitychange', () => { if (active && document.visibilityState === 'visible') keepAwake(); });
  loadSign(); loadTracks();
  const saved = JSON.parse(localStorage.getItem(ACTIVE_KEY) || 'null');
  if (saved) { active = saved; resumeTracking(); }
}

export const startSign = () => setMode(mode === 'sign' ? null : 'sign');
export const startTrack = () => { if (active) return; active = { client_id: crypto.randomUUID(), started_at: new Date().toISOString(), hunter: ctx.camp.settings?.lastHunter || null, path: [], blood: [] }; renderTrackPanel(); };

function setMode(m, text) {
  mode = m;
  const b = el.querySelector('.field-banner');
  const fab = el.querySelector('[data-act="sign"]'); if (fab) fab.setAttribute('aria-pressed', String(m === 'sign'));
  if (!m) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = `<span>${text || 'Tap the map where you found sign.'}</span>
    <span class="row" style="gap:6px"><button class="btn" data-here style="min-height:34px;font-size:13px;padding:0 10px">Use my location</button>
    <button class="btn secondary" data-cancel style="min-height:34px;font-size:13px;padding:0 10px;background:#fff">Cancel</button></span>`;
}

function onMapClick(e) {
  if (!mode) return;
  const ll = [e.latlng.lat, e.latlng.lng];
  if (mode === 'sign') { setMode(null); openSignSheet(ll); }
  else if (mode === 'track-shot') { active.shot = { lat: ll[0], lon: ll[1] }; setMode(null); renderTrackPanel(); drawLive(); }
  else if (mode === 'track-hit') { active.hit = { lat: ll[0], lon: ll[1] }; setMode(null); renderTrackPanel(); drawLive(); }
}

function here() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('Location not available'));
    navigator.geolocation.getCurrentPosition((p) => res([p.coords.latitude, p.coords.longitude, p.coords.accuracy]), () => rej(new Error('Couldn’t get your location')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
  });
}

async function useMyLocation() {
  try {
    const [lat, lon] = await here();
    onMapClick({ latlng: { lat, lng: lon } });
  } catch (e) { toast(e.message); }
}

// ---------- deer sign ----------
async function loadSign() {
  let items = [];
  try { items = await ctx.data.listItems('sign'); } catch (e) { console.warn(e); }
  signLayer.clearLayers();
  for (const s of items) {
    const k = KIND[s.kind] || KIND.other;
    L.marker([s.lat, s.lon], { icon: L.divIcon({ className: '', html: `<div class="sign-pin" style="background:${k.color}">${k.label[0]}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] }) })
      .bindPopup(() => `<h3>${esc(k.label)}</h3><div class="small muted">${fmtDay(new Date(s.seen_at))}${s.hunter ? ` · ${esc(s.hunter)}` : ''}</div>
        ${s.note ? `<p class="small" style="margin:6px 0">${esc(s.note)}</p>` : ''}
        ${s.photo_path ? `<img class="pop-photo" data-path="${esc(s.photo_path)}" alt="Sign photo">` : ''}
        <span class="link" style="font-size:13px" onclick="window.__camp.deleteSign('${esc(s.client_id)}')">Delete</span>`)
      .on('popupopen', async (ev) => {
        const img = ev.popup.getElement().querySelector('.pop-photo'); if (!img) return;
        try { img.src = await ctx.data.photoUrl(img.dataset.path); } catch { img.remove(); }
      })
      .addTo(signLayer);
  }
  ctx.signItems = items;
}

function openSignSheet(ll) {
  const ov = document.getElementById('overlay');
  const hunters = ctx.camp.settings?.hunters || ['Dad'];
  let kind = null, hunter = ctx.camp.settings?.lastHunter || hunters[0], photo = null;
  const close = () => { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; ov.onchange = null; };
  const render = () => {
    ov.className = 'overlay'; ov.hidden = false;
    ov.innerHTML = `<div class="setup fade-in">
      <div class="spread"><div class="step">Deer sign</div><button class="link" data-x aria-label="Close">✕</button></div>
      <h1>What did you find?</h1>
      <div class="pick">${SIGN_KINDS.map(([k, label, color]) => `<button data-k="${k}" aria-pressed="${k === kind}"><span class="sign-pin" style="background:${color};flex:none">${label[0]}</span>${label}</button>`).join('')}</div>
      <div class="group-label" style="margin-top:12px">Who</div>
      <div class="chips">${hunters.map((h) => `<button class="chip" data-h="${esc(h)}" style="background:${h === hunter ? 'var(--forest)' : '#b8b09a'};border:0;padding:8px 14px;font-size:15px">${esc(h)}</button>`).join('')}</div>
      <label class="field"><span>Note</span><textarea class="sign-note" rows="2" maxlength="300" placeholder="Optional: big rub on a cedar, fresh this morning"></textarea></label>
      <label class="field"><span>Photo</span><input type="file" accept="image/*" class="sign-photo"></label>
      ${photo ? '<div class="tiny">Photo attached ✓</div>' : ''}
      <div class="setup-nav"><button class="btn secondary" data-x>Cancel</button><button class="btn" data-save ${kind ? '' : 'disabled'}>Save pin</button></div></div>`;
  };
  ov.onchange = async (e) => { if (e.target.matches('.sign-photo') && e.target.files[0]) { const note = ov.querySelector('.sign-note').value; photo = await shrinkPhoto(e.target.files[0]); render(); ov.querySelector('.sign-note').value = note; } };
  ov.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const note = ov.querySelector('.sign-note')?.value || '';
    if (b.hasAttribute('data-x')) return close();
    if (b.dataset.k) { kind = b.dataset.k; render(); ov.querySelector('.sign-note').value = note; return; }
    if (b.dataset.h) { hunter = b.dataset.h; render(); ov.querySelector('.sign-note').value = note; return; }
    if (b.hasAttribute('data-save')) {
      b.disabled = true;
      const client_id = crypto.randomUUID();
      let photo_path = null;
      if (photo) { try { photo_path = await ctx.data.uploadPhoto(photo, `sign/${client_id}.jpg`); } catch { toast('Saved without the photo (no signal)'); } }
      await ctx.data.saveItem('sign', { client_id, kind, lat: +ll[0].toFixed(6), lon: +ll[1].toFixed(6), note: note.trim() || null, photo_path, hunter, seen_at: new Date().toISOString() });
      close(); toast(`${KIND[kind].label} pinned`); loadSign();
    }
  };
  render();
}

async function deleteSign(clientId) {
  map.closePopup();
  await ctx.data.deleteItem('sign', clientId); toast('Pin removed'); loadSign();
}

// ---------- blood trail tracker ----------
async function loadTracks() {
  let items = [];
  try { items = await ctx.data.listItems('tracks'); } catch (e) { console.warn(e); }
  trackLayer.clearLayers();
  for (const t of items) drawTrack(t, trackLayer, false);
}

function drawTrack(t, layer, live) {
  const g = L.layerGroup().addTo(layer);
  if (t.path?.length > 1) L.polyline(t.path.map((p) => [p[0], p[1]]), { color: '#d62f2f', weight: live ? 4 : 3, opacity: 0.9, dashArray: live ? null : '6 6' }).addTo(g);
  if (t.shot) L.marker([t.shot.lat, t.shot.lon], { icon: L.divIcon({ className: '', html: '<div class="trk-pin shot">⌖</div>', iconSize: [24, 24], iconAnchor: [12, 12] }) }).addTo(g);
  if (t.hit) L.marker([t.hit.lat, t.hit.lon], { icon: L.divIcon({ className: '', html: '<div class="trk-pin hit">✕</div>', iconSize: [24, 24], iconAnchor: [12, 12] }) }).addTo(g);
  for (const b of t.blood || []) L.circleMarker([b[0], b[1]], { radius: 5, color: '#fff', weight: 1.5, fillColor: '#b00000', fillOpacity: 1 }).addTo(g);
  if (!live) {
    const end = t.path?.length ? t.path[t.path.length - 1] : t.hit ? [t.hit.lat, t.hit.lon] : t.shot ? [t.shot.lat, t.shot.lon] : null;
    if (end) L.marker([end[0], end[1]], { icon: L.divIcon({ className: '', html: `<div class="trk-pin end">${t.outcome === 'recovered' ? '✓' : '?'}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] }) })
      .bindPopup(`<h3>Blood trail</h3><div class="small">${fmtDay(new Date(t.started_at))} ${fmtTime(new Date(t.started_at))}${t.hunter ? ` · ${esc(t.hunter)}` : ''}</div>
        <div class="small">${t.outcome === 'recovered' ? '<b class="c-good">Deer recovered</b>' : 'Not recovered'} · ${pathLen(t.path) > 0 ? `${Math.round(pathLen(t.path) * 1.09361)} yd walked` : ''} · ${(t.blood || []).length} blood marks</div>
        <span class="link" style="font-size:13px" onclick="window.__camp.deleteTrack('${esc(t.client_id)}')">Delete trail</span>`).addTo(g);
  }
  return g;
}

const pathLen = (p) => (p || []).reduce((a, x, i) => (i ? a + distM(p[i - 1], x) : 0), 0);
const save = () => localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));

function drawLive() { liveLayer.clearLayers(); if (active) drawTrack(active, liveLayer, true); }

function renderTrackPanel() {
  const p = el.querySelector('.track-panel');
  if (!active) { p.hidden = true; return; }
  p.hidden = false; save();
  const mine = (ctx.checkins || []).find((c) => c.hunter === active.hunter);
  const myStand = mine && ctx.camp.stands.find((s) => s.id === mine.stand_id);
  if (!active.shot) {
    p.innerHTML = `<b>Blood trail · step 1 of 3</b><div class="small">Where did you shoot from?</div>
      <div class="track-btns">${myStand ? `<button class="btn" data-shot-stand="${myStand.id}">${esc(shortName(myStand.name))}</button>` : ''}
      <button class="btn" data-shot-here>My location</button><button class="btn secondary" data-shot-map>Tap the map</button><button class="btn secondary" data-abort>Cancel</button></div>`;
  } else if (!active.hit && !active.hitSkipped) {
    p.innerHTML = `<b>Blood trail · step 2 of 3</b><div class="small">Where was the deer when you shot? Tap the map, or skip.</div>
      <div class="track-btns"><button class="btn" data-hit-map>Tap the map</button><button class="btn secondary" data-hit-skip>Skip</button><button class="btn secondary" data-abort>Cancel</button></div>`;
  } else if (!active.tracking) {
    p.innerHTML = `<b>Blood trail · step 3 of 3</b><div class="small">Wait before following, then start. The phone records your path while the screen stays on.</div>
      <div class="track-btns"><button class="btn" data-go>Start tracking</button><button class="btn secondary" data-abort>Cancel</button></div>`;
  } else {
    const mins = Math.round((Date.now() - Date.parse(active.tracking)) / 60e3);
    p.innerHTML = `<div class="spread"><b>Tracking</b><span class="small">${Math.round(pathLen(active.path) * 1.09361)} yd · ${mins} min · ${active.blood.length} blood</span></div>
      <div class="small muted">${active.gps || 'Waiting for GPS…'}</div>
      <div class="track-btns"><button class="btn blood" data-blood>Blood here</button><button class="btn" data-found>Found the deer</button><button class="btn secondary" data-stop>Stop</button></div>`;
  }
}

async function onTrackPanel(e) {
  const b = e.target.closest('button'); if (!b || !active) return;
  if (b.hasAttribute('data-abort')) { if (!active.tracking || active.path.length < 2) return finish(null); }
  if (b.dataset.shotStand) { const s = ctx.camp.stands.find((x) => x.id === +b.dataset.shotStand); active.shot = { lat: s.lat, lon: s.lon }; active.stand_id = s.id; }
  if (b.hasAttribute('data-shot-here')) { try { const [lat, lon] = await here(); active.shot = { lat, lon }; } catch (x) { return toast(x.message); } }
  if (b.hasAttribute('data-shot-map')) return setMode('track-shot', 'Tap where you shot from.');
  if (b.hasAttribute('data-hit-map')) return setMode('track-hit', 'Tap where the deer was standing.');
  if (b.hasAttribute('data-hit-skip')) active.hitSkipped = true;
  if (b.hasAttribute('data-go')) { active.tracking = new Date().toISOString(); startGps(); }
  if (b.hasAttribute('data-blood')) {
    const last = active.path[active.path.length - 1];
    if (!last) return toast('No GPS fix yet');
    active.blood.push([last[0], last[1], Date.now()]); toast('Blood marked'); if (navigator.vibrate) navigator.vibrate(15);
  }
  if (b.hasAttribute('data-found')) return finish('recovered');
  if (b.hasAttribute('data-stop')) {
    const p = el.querySelector('.track-panel');
    p.innerHTML = `<b>Stop tracking</b><div class="small">Did you find the deer?</div>
      <div class="track-btns"><button class="btn" data-found>Yes, recovered</button><button class="btn secondary" data-lost>Not yet, save trail</button><button class="btn secondary" data-resume>Keep tracking</button></div>`;
    p.onclick = async (ev) => {
      const x = ev.target.closest('button'); if (!x) return;
      p.onclick = null;
      if (x.hasAttribute('data-found')) return finish('recovered');
      if (x.hasAttribute('data-lost')) return finish('lost');
      renderTrackPanel();
    };
    return;
  }
  drawLive(); renderTrackPanel();
}

function startGps() {
  if (!navigator.geolocation) { toast('Location not available'); return; }
  keepAwake();
  watchId = navigator.geolocation.watchPosition((pos) => {
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    active.gps = `GPS ±${Math.round(accuracy)} m`;
    if (accuracy <= 30) {
      const last = active.path[active.path.length - 1];
      if (!last || distM(last, [lat, lon]) >= 3) { active.path.push([+lat.toFixed(6), +lon.toFixed(6), Date.now()]); drawLive(); }
      if (active.path.length === 1) map.setView([lat, lon], Math.max(map.getZoom(), 18));
    }
    renderTrackPanel();
  }, () => { active.gps = 'GPS not available. Check location permission.'; renderTrackPanel(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  clearInterval(tick); tick = setInterval(renderTrackPanel, 30e3);
}

async function keepAwake() {
  try { if ('wakeLock' in navigator && (!wakeLock || wakeLock.released)) wakeLock = await navigator.wakeLock.request('screen'); } catch { /* not supported */ }
}

function resumeTracking() {
  drawLive(); renderTrackPanel();
  if (active.tracking) { toast('Picked up your blood trail where you left off'); startGps(); }
}

async function finish(outcome) {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null; clearInterval(tick);
  try { await wakeLock?.release(); } catch { /* ignore */ }
  const t = active; active = null; localStorage.removeItem(ACTIVE_KEY);
  liveLayer.clearLayers(); el.querySelector('.track-panel').hidden = true; setMode(null);
  if (!outcome) return;
  const { tracking, gps, hitSkipped, ...row } = t;
  await ctx.data.saveItem('tracks', { ...row, ended_at: new Date().toISOString(), outcome });
  toast(outcome === 'recovered' ? 'Trail saved. Congratulations!' : 'Trail saved');
  loadTracks();
}

async function deleteTrack(clientId) {
  map.closePopup();
  await ctx.data.deleteItem('tracks', clientId); toast('Trail removed'); loadTracks();
}
