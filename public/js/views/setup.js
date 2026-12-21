// First-run setup: for each stand, Dad taps the winds that are good to hunt it (green) and winds to avoid (red).
import { SECTORS } from '../wind.js';
import { esc } from '../ui.js';

const L = window.L;
let ctx, ov, stands, page, mini;

export function openSetup(c, { startAt = 0 } = {}) {
  ctx = c; ov = document.getElementById('overlay');
  stands = ctx.camp.stands.filter((s) => s.kind === 'stand').map((s) => ({ ...s, good: [...(s.good || [])], bad: [...(s.bad || [])] }));
  page = startAt;
  ov.className = 'overlay'; ov.hidden = false;
  render();
}

function close() {
  if (mini) { mini.remove(); mini = null; }
  ov.hidden = true; ov.innerHTML = '';
}

function compassSvg(st) {
  const cx = 150, cy = 150, R = 142, r = 46;
  const pt = (rad, b) => [cx + rad * Math.sin((b * Math.PI) / 180), cy - rad * Math.cos((b * Math.PI) / 180)];
  return `<svg class="compass" viewBox="0 0 300 300" role="group" aria-label="Wind directions for ${esc(st.name)}">
    ${SECTORS.map((name, i) => {
      const a0 = i * 45 - 22.5, a1 = i * 45 + 22.5;
      const [x0, y0] = pt(r, a0), [x1, y1] = pt(R, a0), [x2, y2] = pt(R, a1), [x3, y3] = pt(r, a1), [tx, ty] = pt(98, i * 45);
      const state = st.good.includes(i) ? 'good' : st.bad.includes(i) ? 'bad' : 'neutral';
      return `<path class="wedge ${state}" data-i="${i}" role="button" aria-label="${name} wind: ${state}" tabindex="0"
        d="M${x0},${y0} L${x1},${y1} A${R},${R} 0 0 1 ${x2},${y2} L${x3},${y3} A${r},${r} 0 0 0 ${x0},${y0} Z"/>
        <text x="${tx}" y="${ty + 7}" text-anchor="middle">${name}</text>`;
    }).join('')}
    <text x="150" y="146" text-anchor="middle" style="font-size:12px;font-weight:600;fill:#8a826c">WIND</text>
    <text x="150" y="162" text-anchor="middle" style="font-size:12px;font-weight:600;fill:#8a826c">FROM</text>
  </svg>`;
}

function render() {
  if (mini) { mini.remove(); mini = null; }
  const n = stands.length;
  if (page === 0) {
    ov.innerHTML = `<div class="setup fade-in">
      <div class="step">Setup</div>
      <h1>Your stands, your winds</h1>
      <p>You know this place better than any app. For each of your ${n} stands, tap the winds you like to hunt it in.</p>
      <div class="hint">
        <p style="margin-top:0"><b>Tap once:</b> good wind <span class="chip s-good">green</span></p>
        <p><b>Tap twice:</b> wind to avoid <span class="chip s-bad">red</span></p>
        <p style="margin-bottom:0"><b>Tap again:</b> clear it</p>
      </div>
      <p class="small muted">Directions are where the wind comes <b>from</b>, like the weatherman says. A north wind carries your scent south.</p>
      <p class="small muted">You can change any of this later from the Map or here.</p>
      <div class="setup-nav"><button class="btn secondary" data-nav="later">Later</button><button class="btn" data-nav="next">Start</button></div>
    </div>`;
  } else if (page <= n) {
    const st = stands[page - 1];
    ov.innerHTML = `<div class="setup">
      <div class="step">Stand ${page} of ${n}</div>
      <h1>${st.number}. ${esc(st.name)}</h1>
      <div class="mini-map" id="mini"></div>
      ${compassSvg(st)}
      <div class="legend"><span><i style="background:var(--good)"></i>Good</span><span><i style="background:var(--bad)"></i>Avoid</span><span><i style="background:#ddd2b4"></i>Not set</span></div>
      <div class="setup-nav"><button class="btn secondary" data-nav="back">Back</button><button class="btn" data-nav="next">${page === n ? 'Finish' : 'Next stand'}</button></div>
    </div>`;
    mini = L.map(ov.querySelector('#mini'), { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false })
      .setView([st.lat, st.lon], 16);
    L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 16, maxZoom: 18 }).addTo(mini);
    L.marker([st.lat, st.lon], { icon: L.divIcon({ className: '', html: `<div class="stand-pin" style="background:#9a4a22">${st.number}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(mini);
    ov.querySelector('.compass').addEventListener('click', (e) => {
      const w = e.target.closest('.wedge'); if (!w) return;
      const i = +w.dataset.i;
      if (st.good.includes(i)) { st.good = st.good.filter((x) => x !== i); st.bad.push(i); }
      else if (st.bad.includes(i)) { st.bad = st.bad.filter((x) => x !== i); }
      else st.good.push(i);
      const state = st.good.includes(i) ? 'good' : st.bad.includes(i) ? 'bad' : 'neutral';
      w.setAttribute('class', `wedge ${state}`); w.setAttribute('aria-label', `${SECTORS[i]} wind: ${state}`);
      if (navigator.vibrate) navigator.vibrate(8);
    });
  } else {
    const done = stands.filter((s) => s.good.length || s.bad.length).length;
    ov.innerHTML = `<div class="setup fade-in">
      <div class="step">All set</div>
      <h1>You’re ready to hunt</h1>
      <p>${done} of ${n} stands have winds set. The Today screen now ranks them for every morning and evening sit.</p>
      <ul class="rank card">${stands.map((s) => `<li class="spread"><span>${s.number}. ${esc(s.name)}</span>
        <span class="small"><span class="c-good">${s.good.map((i) => SECTORS[i]).join(' ') || '—'}</span>${s.bad.length ? ` · <span class="c-bad">${s.bad.map((i) => SECTORS[i]).join(' ')}</span>` : ''}</span></li>`).join('')}</ul>
      <div class="hint small">If a stand pin isn’t quite in the right spot, open the Map and tap the pencil to drag it.</div>
      <div class="setup-nav"><button class="btn secondary" data-nav="back">Back</button><button class="btn" data-nav="done">Done</button></div>
    </div>`;
  }
  ov.querySelector('.setup-nav').addEventListener('click', onNav);
  ov.scrollTop = 0;
}

async function onNav(e) {
  const b = e.target.closest('button[data-nav]'); if (!b) return;
  const nav = b.dataset.nav;
  if (page >= 1 && page <= stands.length) await saveCurrent();
  if (nav === 'later') return close();
  if (nav === 'back') page = Math.max(0, page - 1);
  if (nav === 'next') page += 1;
  if (nav === 'done') {
    localStorage.setItem('camp.welcomed.v1', '1');
    ctx.camp.settings = await ctx.data.saveSettings({ setupDone: true });
    close(); ctx.bus.dispatchEvent(new Event('camp-changed')); ctx.go('today');
    return;
  }
  render();
}

async function saveCurrent() {
  const st = stands[page - 1];
  st.good.sort((a, b) => a - b); st.bad.sort((a, b) => a - b);
  const real = ctx.camp.stands.find((s) => s.id === st.id);
  Object.assign(real, { good: st.good, bad: st.bad });
  await ctx.data.saveStand(real);
  ctx.bus.dispatchEvent(new Event('camp-changed'));
}
