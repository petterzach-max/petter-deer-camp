// Today: current wind, pressure trend, sun/moon, and morning + evening stand rankings side by side.
import { rankStands, label16, downwindBearing, CALM_MPH, goodWindows, SECTORS } from '../wind.js';
import { at, pressureTrend, hpaToInHg, trackingConditions } from '../weather.js';
import { sunDay, moon, sitTimes, fmtTime, solunar } from '../astro.js';
import { esc, shortName, STATUS_LABEL, windDial, windArrow } from '../ui.js';
import { loadGrid, walkIn, fmtDist } from '../routes.js';
import { openCheckin } from './checkin.js';
import { openCompass } from './compass.js';
import { weekOutlook } from '../outlook.js';

let board = [], showDone = false;

let grid = null, gridSrc = null;

let el, ctx;

export function mount(root, c) {
  el = root; ctx = c;
  ctx.bus.addEventListener('forecast', render);
  ctx.bus.addEventListener('camp-changed', render);
  ctx.bus.addEventListener('checkins', render);
  ctx.bus.addEventListener('board', render);
  loadBoard();
  el.addEventListener('change', async (e) => {
    const cb = e.target.closest('[data-board-done]'); if (!cb) return;
    const it = board.find((b) => b.client_id === cb.dataset.boardDone); if (!it) return;
    await ctx.data.saveItem('board', { ...it, done: cb.checked, done_at: cb.checked ? new Date().toISOString() : null });
    loadBoard();
  });
  el.addEventListener('submit', async (e) => {
    if (!e.target.matches('.board-add')) return;
    e.preventDefault();
    const inp = e.target.querySelector('input'), text = inp.value.trim(); if (!text) return;
    inp.value = '';
    await ctx.data.saveItem('board', { text, done: false, created_by: ctx.camp.settings?.lastHunter || null });
    loadBoard();
  });
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-action="checkin"]')) return openCheckin(ctx);
    if (e.target.closest('[data-action="compass"]')) return openCompass(ctx); // static import: iOS needs the permission prompt inside the tap
    if (e.target.closest('[data-board-toggle]')) { showDone = !showDone; return render(); }
    const del = e.target.closest('[data-board-del]');
    if (del) { await ctx.data.deleteItem('board', del.dataset.boardDel); return loadBoard(); }
    const out = e.target.closest('[data-checkout]');
    if (out) {
      const c = (ctx.checkins || []).find((x) => x.client_id === out.dataset.checkout);
      await ctx.data.checkOut(out.dataset.checkout); ctx.refreshCheckins();
      if (c && out.hasAttribute('data-log')) ctx.go('log', { standId: c.stand_id, start: c.started_at, hunter: c.hunter });
      return;
    }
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
        <span class="num s-${r.status}">${r.stand.number}</span><span class="nm">${esc(shortName(r.stand.name))}${occupant(r.stand.id) ? ` <span class="here">· ${esc(occupant(r.stand.id))}</span>` : ''}</span>
        <span class="why">${esc(r.reason)}${r.stand.notes ? `<br><i>Note: ${esc(r.stand.notes)}</i>` : ''}<span class="route-hint"></span></span></button></li>`).join('')}</ul>`).join('');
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
      ${trackingLine(fc, now)}
      <button class="btn secondary block" data-action="compass" style="margin-top:10px;min-height:42px;font-size:15px">Scent compass</button>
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
    ${campCard()}
    ${boardCard()}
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
      ${solunarLine(now, lat, lon)}
      <p class="disclaimer">Shooting hours shown as ½ hour before sunrise to ½ hour after sunset (TPWD Outdoor Annual 2026–27). Always check current TPWD regulations.</p>
    </div>
    ${windowsCard(now)}
    ${weekCard(now)}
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
  const lb = leaveBy(li.dataset.when, m.lengthM);
  box.dataset.done = '1';
  box.innerHTML = `<br><b>Walk in from ${esc(m.gate.name)}</b> · ${fmtDist(m.lengthM)} · ~${lb.walkMin} min${m.exposedM > 25 ? ' (no fully clean approach)' : ''}
    <br><b>Leave ${esc(m.gate.name)} by ${fmtTime(lb.at)}</b> <span class="tiny">${lb.why}</span> <span class="link" role="link" data-route="${stand.id}" data-when="${li.dataset.when}">Map ›</span>`;
}

const occupant = (standId) => (ctx.checkins || []).filter((c) => c.stand_id === standId).map((c) => c.hunter).join(', ');

/** Who's sitting where right now. */
function campCard() {
  const list = ctx.checkins || [];
  const byId = new Map(ctx.camp.stands.map((s) => [s.id, s]));
  return `<div class="card">
    <div class="spread"><h2>At camp now</h2><button class="btn" style="min-height:38px;font-size:15px;padding:0 14px" data-action="checkin">Check in</button></div>
    ${list.length ? list.map((c) => `<div class="checkin-row">
        <div><b>${esc(c.hunter)}</b> · ${esc(shortName(byId.get(c.stand_id)?.name || 'Stand'))}<br><span class="tiny">since ${fmtTime(new Date(c.started_at))}${c.pending ? ' · waiting for signal' : ''}</span></div>
        <div class="row" style="gap:6px"><button class="btn secondary" style="min-height:36px;font-size:13px;padding:0 10px" data-checkout="${esc(c.client_id)}">Done</button>
        <button class="btn" style="min-height:36px;font-size:13px;padding:0 10px" data-checkout="${esc(c.client_id)}" data-log>Done + log</button></div>
      </div>`).join('') : '<p class="small muted" style="margin:6px 0 0">Nobody is checked in to a stand.</p>'}
  </div>`;
}

const hourFmt = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined }).replace(':00', '').toLowerCase();
const dayFmt = (d) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - today) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Tmrw' : d.toLocaleDateString([], { weekday: 'short' });
};

/** For each stand, the hours in the next 2 days (legal light only) when its wind is good. */
function windowsCard(now) {
  if (!ctx.forecast) return '';
  const stands = ctx.camp.stands.filter((s) => s.kind === 'stand' && (s.good?.length || s.bad?.length));
  if (!stands.length) return '';
  const light = new Map();
  const inLight = (t) => {
    const d = new Date(t), k = d.toDateString();
    if (!light.has(k)) light.set(k, sunDay(d, ctx.center.lat, ctx.center.lon));
    const s = light.get(k);
    return t + 3600e3 > s.legalStart.getTime() && t < s.legalEnd.getTime();
  };
  const lightOf = (t) => { inLight(t); return light.get(new Date(t).toDateString()); };
  const clamp = (w) => { // forecast hours are whole hours; trim each window to that day's legal light
    const s = lightOf(w.start);
    return { ...w, start: Math.max(w.start, s.legalStart.getTime(), now.getTime()), end: Math.min(w.end, s.legalEnd.getTime()) };
  };
  const rows = stands.map((s) => ({ s, w: goodWindows(s, ctx.forecast.hourly, { from: now.getTime(), hours: 48, inLight }).map(clamp).filter((w) => w.end - w.start >= 20 * 60e3) }));
  const withW = rows.filter((r) => r.w.length).sort((a, b) => a.w[0].start - b.w[0].start);
  const none = rows.filter((r) => !r.w.length);
  return `<div class="card"><h3>Good-wind windows · next 2 days</h3>
    ${withW.map(({ s, w }) => `<div class="win-row"><span class="num s-good" style="flex:none">${s.number}</span>
      <div><b>${esc(shortName(s.name))}</b><br>${w.slice(0, 3).map((x) => `<span class="win ${x.strong ? 'strong' : ''}">${dayFmt(new Date(x.start))} ${hourFmt(new Date(x.start))}–${hourFmt(new Date(x.end))}</span>`).join(' ')}</div></div>`).join('')}
    ${none.length ? `<p class="tiny" style="margin-top:8px">No good wind forecast for: ${none.map((r) => esc(shortName(r.s.name))).join(', ')}.</p>` : ''}
    <p class="tiny">Dark green = one of your good winds; light = next to one. Shooting light only.</p></div>`;
}

function solunarLine(now, lat, lon) {
  const ps = solunar(now, lat, lon);
  if (!ps.length) return '';
  const nowT = now.getTime();
  return `<div class="solunar">${ps.map((p) => `<span class="sol ${p.kind}${nowT >= p.start && nowT <= p.end ? ' now' : ''}" title="${esc(p.label)}">
    <b>${p.kind === 'major' ? 'Major' : 'Minor'}</b> ${fmtTime(p.start)}–${fmtTime(p.end)}</span>`).join('')}</div>
    <div class="tiny">Solunar feeding periods: majors when the moon is overhead or underfoot, minors at moonrise and moonset.</div>`;
}

// ---------- camp board ----------
async function loadBoard() {
  try { board = await ctx.data.listItems('board'); } catch (e) { console.warn(e); }
  render();
}

function boardCard() {
  const open = board.filter((b) => !b.done), done = board.filter((b) => b.done).sort((a, b) => Date.parse(b.done_at || 0) - Date.parse(a.done_at || 0));
  const row = (b) => `<div class="board-row${b.done ? ' done' : ''}">
      <label><input type="checkbox" data-board-done="${esc(b.client_id)}" ${b.done ? 'checked' : ''}><span>${esc(b.text)}${b.created_by ? ` <span class="tiny">· ${esc(b.created_by)}</span>` : ''}</span></label>
      ${b.done ? `<button class="link" data-board-del="${esc(b.client_id)}" aria-label="Delete">✕</button>` : ''}</div>`;
  return `<div class="card">
    <div class="spread"><h2>Camp board</h2><span class="tiny">${open.length} to do</span></div>
    ${open.map(row).join('') || '<p class="small muted" style="margin:4px 0">Nothing on the list.</p>'}
    <form class="board-add row" style="margin-top:8px"><input placeholder="Add: bring corn, fix ladder…" maxlength="140" aria-label="New camp board item">
      <button class="btn" style="min-height:42px;padding:0 14px">Add</button></form>
    ${done.length ? `<button class="link" data-board-toggle style="font-size:13px;margin-top:6px">${showDone ? 'Hide' : 'Show'} done (${done.length})</button>${showDone ? done.slice(0, 15).map(row).join('') : ''}` : ''}
  </div>`;
}

// ---------- best days this week ----------
function weekCard(now) {
  if (!ctx.forecast) return '';
  const wk = weekOutlook(ctx.camp.stands, ctx.forecast.hourly, ctx.center.lat, ctx.center.lon, { from: now });
  if (!wk.length) return '';
  if (!wk[0].total) return `<div class="card"><h3>Best days this week</h3><p class="small muted">Set up your stand winds to see which days line up.</p></div>`;
  const dayName = (d, i) => (i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }));
  const press = (o) => (o.dPressure == null ? '' : o.dPressure >= 2 ? '↗ pressure rising' : o.dPressure <= -2 ? '↘ pressure falling' : '');
  const names = (arr) => arr.map((s) => s.number).join(', ');
  return `<div class="card"><h3>Best days this week</h3>
    ${wk.map((o, i) => `<div class="day-row${o.best ? ' best' : ''}">
      <div class="spread"><b>${dayName(o.date, i)}${o.best ? ' ★' : ''}</b><span class="small">${o.lo != null ? `${Math.round(o.lo)}–${Math.round(o.hi)}°F` : ''}${o.rain >= 40 ? ` · ${o.rain}% rain` : ''}</span></div>
      <div class="small"><span class="pill">AM ${o.am.length}/${o.total}</span>${o.am.length ? ` <span class="muted">stands ${names(o.am)}</span>` : ''}
        &nbsp;<span class="pill">PM ${o.pm.length}/${o.total}</span>${o.pm.length ? ` <span class="muted">stands ${names(o.pm)}</span>` : ''}</div>
      <div class="tiny">${[press(o), `moon ${Math.round(o.moon * 100)}%`].filter(Boolean).join(' · ')}</div>
    </div>`).join('')}
    <p class="tiny">Counts stands with one of your good winds during the morning or evening sit. Forecasts past 3 days are rough.</p></div>`;
}

// ---------- leave-by time ----------
const HUNT_PACE_M_PER_MIN = 40; // ~1.5 mph: a slow, quiet walk in
/** When to start walking from the gate: settled 20 min before legal light (AM) or 2.5 h before sunset (PM). */
function leaveBy(which, lengthM) {
  const walkMin = Math.max(5, Math.round(lengthM / HUNT_PACE_M_PER_MIN / 5) * 5);
  const s = sitTimes(new Date(), ctx.center.lat, ctx.center.lon)[which].sun;
  const target = which === 'morning' ? new Date(s.legalStart.getTime() - 20 * 60e3) : new Date(s.sunset.getTime() - 150 * 60e3);
  return { walkMin, at: new Date(target.getTime() - walkMin * 60e3),
    why: which === 'morning' ? `(settled 20 min before legal light ${fmtTime(s.legalStart)})` : `(settled 2½ h before sunset ${fmtTime(s.sunset)})` };
}

// ---------- tracking conditions ----------
function trackingLine(fc, now) {
  const tc = trackingConditions(fc, now.getTime()); if (!tc) return '';
  const rain = tc.daysSinceRain == null ? 'No rain in the last 14 days'
    : tc.daysSinceRain === 0 ? `Rained today (${tc.lastRainIn.toFixed(2)} in)`
    : `Last rain ${tc.daysSinceRain === 1 ? 'yesterday' : `${tc.daysSinceRain} days ago`} (${tc.lastRainIn.toFixed(2)} in)`;
  const hint = tc.daysSinceRain != null && tc.daysSinceRain <= 3 ? 'Fresh tracks should stand out.' : tc.daysSinceRain == null ? 'Dry ground: tracks are harder to read.' : '';
  return `<div class="track-cond"><div>${rain}${tc.low != null ? ` · Tonight's low <b>${Math.round(tc.low)}°F</b>` : ''}</div>${hint ? `<div class="tiny">${hint}</div>` : ''}</div>`;
}
