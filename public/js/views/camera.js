// Camera tab: any number of SPYPOINT cameras. Each has a free 100-photo monthly quota, and moves between
// "spots" over time (a placement log), so photos stay tied to where the camera was when it took them.
import { esc, fmtDay, toast } from '../ui.js';
import { fmtTime } from '../astro.js';
import { SECTORS } from '../wind.js';

let el, ctx, filter = 'all', cameras = [], spots = [], photos = [];
const QUOTA = 100; // SPYPOINT free plan: 100 photos / month / camera

export function mount(root, c) {
  el = root; ctx = c; render(); ctx.bus.addEventListener('camp-changed', render);
  el.addEventListener('click', async (e) => {
    const img = e.target.closest('.photo img');
    if (img) return openPhoto(img);
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.filter) { filter = b.dataset.filter; return paint(); }
    if (b.hasAttribute('data-add-camera')) return cameraSheet();
    if (b.dataset.move) return spotSheet(cameras.find((x) => x.client_id === b.dataset.move));
    if (b.dataset.rename) return cameraSheet(cameras.find((x) => x.client_id === b.dataset.rename));
  });
}

export function show() { render(); }

function openPhoto(img) {
  const ov = document.getElementById('overlay');
  ov.className = 'overlay viewer'; ov.hidden = false;
  ov.innerHTML = `<button class="viewer-close" aria-label="Close photo">✕</button><img src="${esc(img.src)}" alt="${esc(img.alt)}"><div class="viewer-cap">${esc(img.alt)}</div>`;
  ov.onclick = () => { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; ov.className = 'overlay'; };
}

const camKey = (c) => c.id ?? c.client_id;                 // photos from the sync worker carry the numeric camera id
const spotOf = (c) => spots.filter((s) => s.camera_client_id === c.client_id && !s.ended_at).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))[0];
const monthStart = () => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d; };

async function render() {
  try { [cameras, spots, photos] = await Promise.all([ctx.data.listItems('cameras'), ctx.data.listItems('placements'), ctx.data.listPhotos(120)]); }
  catch (e) { console.warn(e); }
  cameras = cameras.filter((c) => c.active !== false).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  ctx.cameraSpots = cameras.map((c) => ({ camera: c, spot: spotOf(c) })).filter((x) => x.spot);
  ctx.bus.dispatchEvent(new Event('camera-spots'));
  paint();
}

function paint() {
  const s = ctx.camp.settings || {};
  const real = photos.filter((p) => p.species_source !== 'demo');
  const demo = [...(s.demoPhotos || []), ...photos.filter((p) => p.species_source === 'demo').map((p) => ({ path: p.storage_path, caption: p.raw?.caption }))];
  const shown = filter === 'all' ? real : real.filter((p) => String(p.camera_id) === filter);
  const ms = monthStart();

  const camCards = cameras.map((c) => {
    const used = real.filter((p) => p.camera_id === c.id && new Date(p.captured_at) >= ms).length;
    const sp = spotOf(c);
    return `<div class="cam-row">
      <div class="spread"><b>${esc(c.nickname || 'Camera')}</b><span class="small"><b>${used}</b> / ${QUOTA} this month</span></div>
      <div class="meter"><i style="width:${Math.min(100, (used / QUOTA) * 100)}%"></i></div>
      <div class="small" style="margin-top:4px">${sp ? `At <b>${esc(sp.name || 'a spot')}</b> since ${fmtDay(new Date(sp.started_at))}${sp.facing_deg != null ? ` · facing ${SECTORS[Math.round(sp.facing_deg / 45) % 8]}` : ''}` : '<span class="muted">Not placed yet</span>'}</div>
      <div class="row" style="gap:6px;margin-top:6px">
        <button class="btn" data-move="${esc(c.client_id)}" style="min-height:38px;font-size:14px;padding:0 12px">${sp ? 'Moved it' : 'Place it'}</button>
        <button class="btn secondary" data-rename="${esc(c.client_id)}" style="min-height:38px;font-size:14px;padding:0 12px">Edit</button>
      </div></div>`;
  }).join('');

  const history = spots.filter((p) => p.ended_at).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)).slice(0, 8);
  const camName = (id) => esc(cameras.find((c) => c.client_id === id)?.nickname || 'Camera');

  el.innerHTML = `
    ${real.length ? '' : `<div class="card">
      <h2>Trail cameras</h2>
      <p><b>SPYPOINT FLEX-M</b>: coming soon. Once it's up, new pictures show up here on their own, with the wind and weather when each was taken.</p>
      <ul class="small muted" style="padding-left:18px;margin:6px 0">
        <li>Each camera's free plan sends <b>100 photos a month</b>, about 3 a day.</li>
        <li>Set 1 photo per trigger with a delay, so the month doesn't run out in a week.</li>
        <li>Aim at a trail or creek crossing, not a feeder.</li>
      </ul>
    </div>`}
    <div class="card">
      <div class="spread"><h2>Cameras</h2><button class="btn secondary" data-add-camera style="min-height:36px;font-size:14px;padding:0 12px">+ Add camera</button></div>
      ${camCards || '<p class="small muted">No cameras added yet. Add the FLEX-M when it\'s mounted, and tap "Place it" while you\'re standing at it.</p>'}
      ${history.length ? `<div class="group-label" style="margin-top:10px">Past spots</div>${history.map((h) => `<div class="sit-item small">${camName(h.camera_client_id)} · <b>${esc(h.name || 'spot')}</b> · ${fmtDay(new Date(h.started_at))}–${fmtDay(new Date(h.ended_at))}</div>`).join('')}` : ''}
    </div>
    ${real.length ? `<div class="card"><div class="spread"><h2>Latest</h2></div>
      ${cameras.length > 1 ? `<div class="chips" style="margin-bottom:8px">${[['all', 'All'], ...cameras.filter((c) => c.id != null).map((c) => [String(c.id), c.nickname || 'Camera'])].map(([k, l]) =>
        `<button class="chip" data-filter="${esc(k)}" style="background:${filter === k ? 'var(--forest)' : '#b8b09a'};border:0;padding:6px 12px">${esc(l)}</button>`).join('')}</div>` : ''}
      <div class="photos" id="real"></div></div>` : ''}
    <div class="card"><h2>${real.length ? 'From the archive' : 'Around camp'}</h2>
      ${demo.length ? '<div class="photos" id="demo"></div>' : '<p class="small muted">Old camp photos will go here.</p>'}
    </div>`;
  fill('#real', shown.map((p) => ({ path: p.storage_path, caption: `${p.species || ''} · ${fmtDay(new Date(p.captured_at))} ${fmtTime(new Date(p.captured_at))}` })));
  fill('#demo', demo);
}

async function fill(sel, items) {
  const box = el.querySelector(sel); if (!box) return;
  box.innerHTML = items.map((_, i) => `<div class="photo" data-i="${i}">Loading…</div>`).join('');
  items.forEach(async (it, i) => {
    const cell = box.querySelector(`[data-i="${i}"]`);
    try {
      const url = await ctx.data.photoUrl(it.path);
      cell.innerHTML = `<img src="${esc(url)}" alt="${esc(it.caption || 'Camp photo')}" loading="lazy">${it.caption ? `<div class="cap">${esc(it.caption)}</div>` : ''}`;
    } catch { cell.textContent = 'Photo unavailable'; }
  });
}

// ---------- add / edit a camera ----------
function cameraSheet(cam = null) {
  const ov = document.getElementById('overlay');
  const close = () => { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; };
  ov.className = 'overlay'; ov.hidden = false;
  ov.innerHTML = `<div class="setup fade-in">
    <div class="spread"><div class="step">${cam ? 'Edit camera' : 'Add a camera'}</div><button class="link" data-x aria-label="Close">✕</button></div>
    <h1>${cam ? esc(cam.nickname || 'Camera') : 'New trail camera'}</h1>
    <label class="field"><span>Name</span><input class="cam-name" maxlength="40" value="${esc(cam?.nickname || '')}" placeholder="e.g. Creek crossing cam"></label>
    <label class="field"><span>Model</span><input class="cam-model" maxlength="40" value="${esc(cam?.model || 'FLEX-M')}"></label>
    <label class="field"><span>SPYPOINT camera ID (optional)</span><input class="cam-sid" maxlength="60" value="${esc(cam?.spypoint_camera_id || '')}" placeholder="Fill in later; the sync links photos by it"></label>
    ${cam ? '<button class="btn secondary block" data-retire style="margin-top:6px">Remove this camera</button>' : ''}
    <div class="setup-nav"><button class="btn secondary" data-x>Cancel</button><button class="btn" data-save>Save</button></div></div>`;
  ov.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-x')) return close();
    if (b.hasAttribute('data-retire')) { await ctx.data.saveItem('cameras', { ...cam, active: false }); close(); toast('Camera removed'); return render(); }
    if (b.hasAttribute('data-save')) {
      const nickname = ov.querySelector('.cam-name').value.trim() || 'Trail camera';
      const sid = ov.querySelector('.cam-sid').value.trim();
      await ctx.data.saveItem('cameras', { ...(cam || {}), nickname, model: ov.querySelector('.cam-model').value.trim() || null, spypoint_camera_id: sid || null, active: true });
      close(); toast(cam ? 'Camera saved' : 'Camera added'); render();
    }
  };
}

// ---------- place / move a camera ----------
function spotSheet(cam) {
  const ov = document.getElementById('overlay');
  const stands = ctx.camp.stands;
  let where = null, facing = null;
  const close = () => { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; };
  const render2 = () => {
    ov.className = 'overlay'; ov.hidden = false;
    const name = ov.querySelector('.spot-name')?.value ?? '';
    ov.innerHTML = `<div class="setup fade-in">
      <div class="spread"><div class="step">Camera spot</div><button class="link" data-x aria-label="Close">✕</button></div>
      <h1>Where is ${esc(cam.nickname || 'the camera')} now?</h1>
      <label class="field"><span>Name this spot</span><input class="spot-name" maxlength="60" placeholder="e.g. Creek crossing below Field Stand" value="${esc(name)}"></label>
      <div class="group-label">Location</div>
      <div class="pick"><button data-here aria-pressed="${where?.src === 'gps'}">📍 I'm standing at it</button>
        ${stands.map((s) => `<button data-near="${s.id}" aria-pressed="${where?.src === s.id}">Near ${esc(s.name.replace(/ Stand$/, ''))}</button>`).join('')}</div>
      ${where ? `<div class="tiny" style="margin-top:4px">${where.src === 'gps' ? `GPS fix ±${Math.round(where.acc)} m` : 'Approximate; drag it on the map later if needed'}</div>` : ''}
      <div class="group-label" style="margin-top:12px">Facing (optional)</div>
      <div class="chips">${SECTORS.map((d, i) => `<button class="chip" data-face="${i * 45}" style="background:${facing === i * 45 ? 'var(--forest)' : '#b8b09a'};border:0;padding:6px 12px">${d}</button>`).join('')}</div>
      <div class="setup-nav"><button class="btn secondary" data-x>Cancel</button><button class="btn" data-save ${where ? '' : 'disabled'}>Save spot</button></div></div>`;
  };
  ov.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-x')) return close();
    if (b.hasAttribute('data-here')) {
      if (!navigator.geolocation) return toast('Location not available');
      navigator.geolocation.getCurrentPosition((p) => { where = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, src: 'gps' }; render2(); },
        () => toast('Couldn\'t get your location'), { enableHighAccuracy: true, timeout: 15000 });
      return;
    }
    if (b.dataset.near) { const s = stands.find((x) => x.id === +b.dataset.near); where = { lat: s.lat, lon: s.lon, src: s.id }; return render2(); }
    if (b.dataset.face) { facing = +b.dataset.face; return render2(); }
    if (b.hasAttribute('data-save')) {
      const now = new Date().toISOString();
      const name = ov.querySelector('.spot-name').value.trim() || 'Camera spot';
      const cur = spotOf(cam);
      if (cur) await ctx.data.saveItem('placements', { ...cur, ended_at: now });
      await ctx.data.saveItem('placements', { camera_client_id: cam.client_id, camera_id: cam.id ?? null, name, lat: +where.lat.toFixed(6), lon: +where.lon.toFixed(6), facing_deg: facing, started_at: now });
      close(); toast(`${cam.nickname || 'Camera'} placed at ${name}`); render();
    }
  };
  render2();
}
