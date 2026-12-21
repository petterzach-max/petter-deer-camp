// Log a sit: who → stand → time (auto) → what you saw. Weather is attached automatically.
import { at, pressureTrend } from '../weather.js';
import { sunDay, moon, fmtTime } from '../astro.js';
import { label16 } from '../wind.js';
import { esc, shortName, toast, fmtDay } from '../ui.js';

const COUNTS = [['bucks', 'Bucks'], ['does', 'Does'], ['hogs', 'Hogs'], ['turkey', 'Turkey'], ['predators', 'Coyote / bobcat']];
let el, ctx, form;

const pad = (n) => String(n).padStart(2, '0');
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function defaultWindow(which) {
  const now = new Date(), { lat, lon } = ctx.center, sun = sunDay(now, lat, lon);
  if (which === 'morning') return [sun.legalStart, new Date(Math.min(now.getTime(), sun.sunrise.getTime() + 3 * 3600e3))];
  return [new Date(sun.sunset.getTime() - 3 * 3600e3), new Date(Math.min(Math.max(now.getTime(), sun.sunset.getTime() - 3600e3), sun.legalEnd.getTime()))];
}

function freshForm(standId) {
  const which = new Date().getHours() < 13 ? 'morning' : 'evening';
  const [s, e] = defaultWindow(which);
  return { hunter: ctx.camp.settings?.lastHunter || (ctx.camp.settings?.hunters || ['Dad'])[0], standId: standId ?? null, which,
    start: s, end: e, bucks: 0, does: 0, hogs: 0, turkey: 0, predators: 0, harvested: false, points: '', weight: '', photo: null, notes: '' };
}

export function mount(root, c) {
  el = root; ctx = c; form = freshForm();
  el.addEventListener('click', onClick);
  el.addEventListener('change', onChange);
  ctx.bus.addEventListener('sits-changed', renderList);
  render();
}

export function show(params = {}) {
  if (params.standId == null) return;
  form.standId = params.standId;
  if (params.hunter) form.hunter = params.hunter;
  if (params.start) { form.start = new Date(params.start); form.end = new Date(); form.which = form.start.getHours() < 12 ? 'morning' : 'evening'; }
  render(); el.scrollTop = 0;
}

function render() {
  const hunters = ctx.camp.settings?.hunters || ['Dad'];
  const stands = ctx.camp.stands.filter((s) => s.kind === 'stand');
  el.innerHTML = `
    <div class="card">
      <h2>Log a sit</h2>
      <div class="group-label">Who</div>
      <div class="chips" id="hunters">${hunters.map((h) => `<button class="seg-btn chip" style="background:${h === form.hunter ? 'var(--forest)' : '#b8b09a'};border:0;padding:8px 14px;font-size:15px" data-hunter="${esc(h)}">${esc(h)}</button>`).join('')}
        <button class="chip" style="background:transparent;color:var(--forest);border:1px dashed var(--forest);padding:8px 12px;font-size:15px" data-act="add-hunter">+ Name</button></div>
      <div class="group-label" style="margin-top:12px">Stand</div>
      <div class="pick">${stands.map((s) => `<button data-stand="${s.id}" aria-pressed="${s.id === form.standId}"><span class="num s-neutral" style="flex:none">${s.number}</span>${esc(shortName(s.name))}</button>`).join('')}</div>
      <div class="group-label" style="margin-top:12px">When</div>
      <div class="seg" role="group"><button data-which="morning" aria-pressed="${form.which === 'morning'}">Morning</button><button data-which="evening" aria-pressed="${form.which === 'evening'}">Evening</button></div>
      <label class="field" style="margin:8px 0 4px"><span>Start</span><input type="datetime-local" data-f="start" value="${toLocalInput(form.start)}"></label>
      <label class="field" style="margin:4px 0"><span>End</span><input type="datetime-local" data-f="end" value="${toLocalInput(form.end)}"></label>
      <div class="group-label" style="margin-top:8px">What you saw</div>
      <div class="counters">${COUNTS.map(([k, label]) => `
        <div class="counter"><span class="lbl">${label}</span><button data-dec="${k}" aria-label="One fewer ${label}">−</button><output>${form[k]}</output><button data-inc="${k}" aria-label="One more ${label}">+</button></div>`).join('')}</div>
      <label class="toggle"><span>Harvested one?</span><input type="checkbox" data-f="harvested" ${form.harvested ? 'checked' : ''}></label>
      <div ${form.harvested ? '' : 'hidden'} id="harvest">
        <div class="row">
          <label class="field" style="flex:1"><span>Points</span><input type="number" inputmode="numeric" min="0" max="30" data-f="points" value="${esc(form.points)}"></label>
          <label class="field" style="flex:1"><span>Rough weight (lb)</span><input type="number" inputmode="numeric" min="0" max="400" data-f="weight" value="${esc(form.weight)}"></label>
        </div>
        <label class="field"><span>Photo</span><input type="file" accept="image/*" data-f="photo"></label>
        ${form.photo ? '<div class="tiny">Photo attached ✓</div>' : ''}
      </div>
      <label class="field"><span>Notes</span><textarea rows="2" data-f="notes" placeholder="Optional">${esc(form.notes)}</textarea></label>
      <button class="btn block" data-act="save" ${form.standId == null ? 'disabled' : ''}>${form.standId == null ? 'Pick a stand first' : 'Save sit'}</button>
      <p class="tiny" style="text-align:center">Wind, temperature, pressure and moon are added automatically.</p>
    </div>
    <div class="card"><h2>Recent sits</h2><div id="sit-list"><p class="small muted">Loading…</p></div></div>`;
  renderList();
}

async function renderList() {
  const box = el.querySelector('#sit-list'); if (!box) return;
  const sits = await ctx.data.listSits(30);
  if (!sits.length) { box.innerHTML = '<p class="small muted">No sits logged yet.</p>'; return; }
  const byId = new Map(ctx.camp.stands.map((s) => [s.id, s]));
  box.innerHTML = sits.map((s) => {
    const st = byId.get(s.stand_id), d = new Date(s.started_at);
    const NOUN = { bucks: ['buck', 'bucks'], does: ['doe', 'does'], hogs: ['hog', 'hogs'], turkey: ['turkey', 'turkeys'], predators: ['predator', 'predators'] };
    const seen = COUNTS.filter(([k]) => s[k]).map(([k]) => `${s[k]} ${NOUN[k][s[k] === 1 ? 0 : 1]}`).join(', ') || 'nothing seen';
    return `<div class="sit-item"><div class="spread"><b>${esc(st ? shortName(st.name) : 'Stand')}</b><span class="tiny">${fmtDay(d)} ${fmtTime(d)}${s.pending ? ' · waiting for signal' : ''}</span></div>
      <div class="small">${esc(s.hunter || '')} · ${esc(seen)}${s.harvested ? ' · <b class="c-good">harvest</b>' : ''}</div>
      ${s.wx?.windFrom != null ? `<div class="tiny">${label16(s.wx.windFrom)} ${Math.round(s.wx.windMph)} mph · ${Math.round(s.wx.tempF)}°F</div>` : ''}</div>`;
  }).join('');
}

async function onClick(e) {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.hunter) { form.hunter = t.dataset.hunter; return render(); }
  if (t.dataset.stand) { form.standId = +t.dataset.stand; return render(); }
  if (t.dataset.which) { form.which = t.dataset.which; [form.start, form.end] = defaultWindow(form.which); return render(); }
  if (t.dataset.inc) { form[t.dataset.inc]++; return render(); }
  if (t.dataset.dec) { form[t.dataset.dec] = Math.max(0, form[t.dataset.dec] - 1); return render(); }
  if (t.dataset.act === 'add-hunter') {
    const name = (prompt('Hunter’s name') || '').trim(); if (!name) return;
    const hunters = [...new Set([...(ctx.camp.settings?.hunters || ['Dad']), name])];
    ctx.camp.settings = await ctx.data.saveSettings({ hunters }); form.hunter = name; return render();
  }
  if (t.dataset.act === 'save') return save(t);
}

async function onChange(e) {
  const f = e.target.dataset.f; if (!f) return;
  if (f === 'harvested') { form.harvested = e.target.checked; return render(); }
  if (f === 'start' || f === 'end') { form[f] = new Date(e.target.value); return; }
  if (f === 'photo') { const file = e.target.files[0]; if (file) { form.photo = await shrink(file); render(); } return; }
  form[f] = e.target.value;
}

/** Downscale a photo to ~1280px JPEG so it uploads on one bar of signal. */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(); img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('photo'))), 'image/jpeg', 0.72); URL.revokeObjectURL(img.src);
    };
    img.onerror = reject; img.src = URL.createObjectURL(file);
  });
}

async function save(btn) {
  btn.disabled = true; btn.textContent = 'Saving…';
  const mid = (form.start.getTime() + form.end.getTime()) / 2, fc = ctx.forecast;
  const h = fc ? at(fc, mid) : null, mn = moon(new Date(mid), ctx.center.lat, ctx.center.lon);
  const client_id = crypto.randomUUID();
  let photo_path = null;
  if (form.harvested && form.photo) {
    try { photo_path = await ctx.data.uploadPhoto(form.photo, `harvest/${client_id}.jpg`); } catch (e) { console.warn(e); toast('Photo will need re-adding (no signal)'); }
  }
  await ctx.data.addSit({
    client_id, hunter: form.hunter, stand_id: form.standId, started_at: form.start.toISOString(), ended_at: form.end.toISOString(),
    bucks: form.bucks, does: form.does, hogs: form.hogs, turkey: form.turkey, predators: form.predators,
    harvested: form.harvested, harvest: form.harvested ? { points: form.points ? +form.points : null, weight_lb: form.weight ? +form.weight : null, photo_path } : null,
    notes: form.notes || null,
    wx: h ? { windFrom: h.windFrom, windMph: h.windMph, tempF: h.tempF, pressureHpa: h.pressureHpa, pressureTrend: pressureTrend(fc, mid).trend, source: fc.source } : null,
    moon_phase: mn.phase, moon_fraction: mn.fraction,
  });
  ctx.camp.settings = await ctx.data.saveSettings({ lastHunter: form.hunter });
  toast('Sit saved'); form = freshForm(); render(); ctx.bus.dispatchEvent(new Event('sits-changed'));
}
