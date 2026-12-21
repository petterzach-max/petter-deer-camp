// Today: current wind, pressure trend, sun/moon, and morning + evening stand rankings side by side.
import { rankStands, label16, downwindBearing, CALM_MPH } from '../wind.js';
import { at, pressureTrend, hpaToInHg } from '../weather.js';
import { sunDay, moon, sitTimes, fmtTime } from '../astro.js';
import { esc, shortName, STATUS_LABEL, windDial, windArrow } from '../ui.js';
import { loadGrid, walkIn, fmtDist } from '../routes.js';

let grid = null, gridSrc = null;

let el, ctx;

export function mount(root, c) {
  el = root; ctx = c;
  ctx.bus.addEventListener('forecast', render);
  ctx.bus.addEventListener('camp-changed', render);
  el.addEventListener('click', (e) => {
    const go = e.target.closest('[data-route]');
    if (go) { ctx.go('map', { routeTo: +go.dataset.route, when: go.dataset.when }); return; }
    const li = e.target.closest('.rank li'); if (li) { li.classList.toggle('open'); if (li.classList.contains('open')) routeHint(li); }
    if (e.target.closest('[data-action="setup"]')) ctx.openSetup();
    if (e.target.closest('[data-action="retry"]')) ctx.refreshForecast(true);
  });
  render();
}

function windLine(h) {
  if (!h || h.windFrom == null) return 'No wind data';
  const calm = h.windMph != null && h.windMph < CALM_MPH;
  return `${calm ? 'Light & variable' : `${label16(h.windFrom)} wind`} · ${Math.round(h.windMph ?? 0)} mph${h.gustMph ? ` (gusts ${Math.round(h.gustMph)})` : ''}`;
}

function rankList(h, which) {
  const ranked = rankStands(ctx.camp.stands, h?.windFrom, h?.windMph);
  if (!ranked.length) return '';
  if (ranked.every((r) => r.status === 'unset')) {
    return `<p class="small muted">Set your stand winds to see rankings.</p><button class="btn secondary block" data-action="setup">Set up stands</button>`;
  }
  const groups = [
    ['Best', ranked.filter((r) => ['good', 'okay'].includes(r.status))],
    ['So-so', ranked.filter((r) => ['neutral', 'calm'].includes(r.status))],
    ['Avoid', ranked.filter((r) => ['risky', 'bad'].includes(r.status))],
    ['Not set up', ranked.filter((r) => r.status === 'unset')],
  ].filter(([, g]) => g.length);
  return groups.map(([label, g]) => `<div class="group-label">${label}</div><ul class="rank">${g.map((r) => `
      <li data-stand="${r.stand.id}" data-when="${which}"><button type="button" aria-label="${esc(r.stand.name)}: ${STATUS_LABEL[r.status]}">
        <span class="num s-${r.status}">${r.stand.number}</span><span class="nm">${esc(shortName(r.stand.name))}</span>
        <span class="why">${esc(r.reason)}<span class="route-hint"></span></span></button></li>`).join('')}</ul>`).join('');
}

function render() {
  if (!ctx.camp) return;
  const { lat, lon } = ctx.center, now = new Date(), fc = ctx.forecast;
  const sun = sunDay(now, lat, lon), mn = moon(now, lat, lon), sits = sitTimes(now, lat, lon);
  const cur = fc ? at(fc, now.getTime()) : null;
  const pt = fc ? pressureTrend(fc, now.getTime()) : { trend: 'unknown' };
  const trendTxt = { rising: '↗ Rising', falling: '↘ Falling', steady: '→ Steady', unknown: '' }[pt.trend];
  const setupNeeded = !ctx.camp.settings?.setupDone;

  const nowCard = cur ? `
    <div class="card">
      <div class="spread"><h2>Right now</h2><span class="tiny">${esc(fc.source)}${fc.stale ? ' · old data' : ''}</span></div>
      <div class="now">
        ${cur.windFrom != null ? windDial(cur.windFrom, windLine(cur)) : ''}
        <div>
          <div class="big">${cur.windFrom != null ? label16(cur.windFrom) : '—'} <span style="font-size:20px">${Math.round(cur.windMph ?? 0)} mph</span></div>
          <div class="small muted">${cur.windFrom != null ? `Wind from the ${label16(cur.windFrom)}. Your scent drifts ${label16(downwindBearing(cur.windFrom))}.` : ''}</div>
          ${cur.gustMph ? `<div class="small muted">Gusts to ${Math.round(cur.gustMph)} mph</div>` : ''}
        </div>
      </div>
      <div class="kv">
        <div>Temp <b>${Math.round(cur.tempF)}°F</b></div>
        <div>Rain chance <b>${cur.pop ?? '—'}%</b></div>
        ${cur.pressureHpa != null ? `<div>Pressure <b>${hpaToInHg(cur.pressureHpa).toFixed(2)}"</b></div><div><b>${trendTxt}</b> <span class="tiny">${pt.delta != null ? `${pt.delta > 0 ? '+' : ''}${pt.delta.toFixed(1)} hPa/3h` : ''}</span></div>` : ''}
        ${cur.cloud != null ? `<div>Clouds <b>${Math.round(cur.cloud)}%</b></div>` : ''}
      </div>
    </div>` : `
    <div class="card"><h2>Weather</h2><p class="muted small">${fc === undefined ? 'Loading forecast…' : 'No forecast right now (no signal?).'}</p>
      ${fc === null ? '<button class="btn secondary" data-action="retry">Try again</button>' : ''}</div>`;

  const sitCol = (title, s, which) => {
    const h = fc ? at(fc, s.t.getTime()) : null;
    return `<div class="sit-col">
      <h3>${title}</h3>
      <div class="sit-wind">${s.day} ${fmtTime(s.t)}<br>${h ? `${h.windFrom != null ? windArrow(downwindBearing(h.windFrom), 14) : ''} ${esc(windLine(h))}` : '—'}</div>
      ${fc ? rankList(h, which) : '<p class="small muted">Waiting on forecast…</p>'}
    </div>`;
  };

  const hours = fc ? fc.hourly.filter((h) => h.t >= now.getTime() - 3600e3).slice(0, 18) : [];
  const hourStrip = hours.length ? `
    <div class="card"><h3>Next hours</h3><div class="hours">${hours.map((h) => `
      <div class="hour"><div>${new Date(h.t).toLocaleTimeString([], { hour: 'numeric' })}</div>
      ${h.windFrom != null ? windArrow(downwindBearing(h.windFrom), 22, '#2f4b30') : ''}
      <div><b>${h.windFrom != null ? label16(h.windFrom) : '—'}</b></div><div>${Math.round(h.windMph ?? 0)}</div></div>`).join('')}
    </div><div class="tiny">Arrows show where your scent goes. Wind speed in mph.</div></div>` : '';

  el.innerHTML = `
    ${setupNeeded ? `<div class="card" style="border-color:var(--rust)"><h2>Welcome, ${esc(window.CAMP_CONFIG.hunterGreeting)}</h2>
      <p class="small muted">Tell the app which winds are good for each stand, and it will rank them for every sit.</p>
      <button class="btn block" data-action="setup">Set up my stands</button></div>` : ''}
    ${nowCard}
    <div class="sits">${sitCol('Morning sit', sits.morning, 'morning')}${sitCol('Evening sit', sits.evening, 'evening')}</div>
    <div class="card" style="margin-top:12px">
      <div class="sun-strip">
        <div><div class="t">${fmtTime(sun.legalStart)}</div><div class="l">Legal light</div></div>
        <div><div class="t">${fmtTime(sun.sunrise)}</div><div class="l">Sunrise</div></div>
        <div><div class="t">${fmtTime(sun.sunset)}</div><div class="l">Sunset</div></div>
        <div><div class="t">${fmtTime(sun.legalEnd)}</div><div class="l">Legal end</div></div>
      </div>
      <div class="spread" style="margin-top:10px">
        <div class="small">${moonIcon(mn.phase)} <b>${mn.name}</b> · ${Math.round(mn.fraction * 100)}% lit</div>
        <div class="small muted">Rise ${fmtTime(mn.rise)} · Set ${fmtTime(mn.set)}</div>
      </div>
      <p class="disclaimer">Shooting hours shown as ½ hour before sunrise to ½ hour after sunset (TPWD Outdoor Annual 2026–27). Always check current TPWD regulations.</p>
    </div>
    ${hourStrip}
    <p class="tiny" style="text-align:center">Rankings come only from the winds you set for each stand. Tap a stand to see why.</p>`;
}

function moonIcon(p) {
  // Moon glyph: lit limb (half circle) plus a terminator ellipse whose x-radius follows the phase.
  const waxing = p < 0.5, k = Math.cos(2 * Math.PI * p) * 8;
  const d = `M10 2 A8 8 0 0 ${waxing ? 1 : 0} 10 18 A${Math.abs(k)} 8 0 0 ${(k > 0) === waxing ? 0 : 1} 10 2`;
  return `<svg width="18" height="18" viewBox="0 0 20 20" style="vertical-align:-4px" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="#3b3a33"/><path d="${d}" fill="#f1e6c2"/></svg>`;
}

/** When a stand is opened in a ranking list, add the walk-in suggestion for that sit's wind. */
function routeHint(li) {
  const box = li.querySelector('.route-hint'); if (!box || box.dataset.done) return;
  if (gridSrc !== ctx.camp.costGrid) { grid = loadGrid(ctx.camp.costGrid); gridSrc = ctx.camp.costGrid; }
  if (!grid || !ctx.forecast) return;
  const stand = ctx.camp.stands.find((s) => s.id === +li.dataset.stand);
  const t = sitTimes(new Date(), ctx.center.lat, ctx.center.lon)[li.dataset.when].t;
  const h = at(ctx.forecast, t.getTime());
  const r = walkIn(grid, stand, ctx.camp.gates, h?.windFrom, h?.windMph); if (!r) return;
  const m = r.windSmart || r.shortest;
  box.dataset.done = '1';
  box.innerHTML = `<br><b>Walk in from ${esc(m.gate.name)}</b> · ${fmtDist(m.lengthM)}${m.exposedM > 25 ? ' (no fully clean approach)' : ''} <span class="link" role="link" data-route="${stand.id}" data-when="${li.dataset.when}">Map ›</span>`;
}
