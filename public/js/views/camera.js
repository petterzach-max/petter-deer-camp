// Camera tab. Until the FLEX-M is mounted and syncing, shows the setup status, quota and old camp photos.
import { esc, fmtDay } from '../ui.js';
import { fmtTime } from '../astro.js';

let el, ctx;
const QUOTA = 100; // SPYPOINT free plan: 100 photos / month / camera

export function mount(root, c) {
  el = root; ctx = c; render(); ctx.bus.addEventListener('camp-changed', render);
  el.addEventListener('click', (e) => {
    const img = e.target.closest('.photo img'); if (!img) return;
    const ov = document.getElementById('overlay');
    ov.className = 'overlay viewer'; ov.hidden = false;
    ov.innerHTML = `<button class="viewer-close" aria-label="Close photo">✕</button><img src="${esc(img.src)}" alt="${esc(img.alt)}"><div class="viewer-cap">${esc(img.alt)}</div>`;
    ov.onclick = () => { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; ov.className = 'overlay'; };
  });
}

async function render() {
  const s = ctx.camp.settings || {};
  let photos = [];
  try { photos = await ctx.data.listPhotos(60); } catch (e) { console.warn(e); }
  const real = photos.filter((p) => p.species_source !== 'demo');
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const used = real.filter((p) => new Date(p.captured_at) >= monthStart).length;
  const demo = [...(s.demoPhotos || []), ...photos.filter((p) => p.species_source === 'demo').map((p) => ({ path: p.storage_path, caption: p.raw?.caption }))];

  el.innerHTML = `
    ${real.length ? '' : `<div class="card">
      <h2>Trail camera</h2>
      <p><b>SPYPOINT FLEX-M</b>: coming soon. Once it’s up, new pictures show up here on their own, with the wind and weather when each was taken.</p>
      <ul class="small muted" style="padding-left:18px;margin:6px 0">
        <li>Free plan sends <b>100 photos a month</b>, about 3 a day.</li>
        <li>Set it to 1 photo per trigger with a delay, so the month doesn’t run out in a week.</li>
        <li>Aim it at a trail or creek crossing, not a feeder.</li>
      </ul>
    </div>`}
    <div class="card">
      <div class="spread"><h3>Photos this month</h3><span class="small"><b>${used}</b> / ${QUOTA}</span></div>
      <div class="meter"><i style="width:${Math.min(100, (used / QUOTA) * 100)}%"></i></div>
      <div class="tiny" style="margin-top:4px">${real.length ? `Last sync ${s.lastSync ? fmtDay(new Date(s.lastSync)) + ' ' + fmtTime(new Date(s.lastSync)) : '—'}` : 'Camera not connected yet'}</div>
    </div>
    ${real.length ? `<div class="card"><h2>Latest</h2><div class="photos" id="real"></div></div>` : ''}
    <div class="card"><h2>${real.length ? 'From the archive' : 'Around camp'}</h2>
      ${demo.length ? '<div class="photos" id="demo"></div>' : '<p class="small muted">Old camp photos will go here.</p>'}
    </div>`;
  fill('#real', real.map((p) => ({ path: p.storage_path, caption: `${p.species || ''} · ${fmtDay(new Date(p.captured_at))} ${fmtTime(new Date(p.captured_at))}` })));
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
