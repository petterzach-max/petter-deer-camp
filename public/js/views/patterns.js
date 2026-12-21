// Patterns: what the logged sits (and later, camera photos) say about stands, winds and times.
import { SECTORS, sectorOf } from '../wind.js';
import { esc, shortName, fmtDay } from '../ui.js';
import { SIGN_KINDS } from './fieldtools.js';

let el, ctx, season = null;
const MIN_SITS = 10;

export function mount(root, c) {
  el = root; ctx = c; ctx.bus.addEventListener('sits-changed', render);
  el.addEventListener('change', (e) => { if (e.target.matches('[data-season]')) { season = +e.target.value; render(); } });
  el.addEventListener('click', (e) => { const img = e.target.closest('.recap-photo img'); if (img) window.open(img.src, '_blank'); });
  render();
}

// Hunting "season" = Aug 1 to Jul 31, labelled by its starting year (2026 -> "2026-27").
const seasonOf = (d) => { const x = new Date(d); return x.getMonth() >= 7 ? x.getFullYear() : x.getFullYear() - 1; };
const seasonLabel = (y) => `${y}–${String((y + 1) % 100).padStart(2, '0')}`;

async function recapCard(allSits) {
  const years = [...new Set([seasonOf(new Date()), ...allSits.map((s) => seasonOf(s.started_at))])].sort((a, b) => b - a);
  if (season == null) season = years[0];
  const sits = allSits.filter((s) => seasonOf(s.started_at) === season);
  const sum = (k) => sits.reduce((a, s) => a + (s[k] || 0), 0);
  const hours = sits.reduce((a, s) => a + (s.ended_at ? Math.max(0, Date.parse(s.ended_at) - Date.parse(s.started_at)) : 0), 0) / 3600e3;
  const byStand = new Map();
  for (const s of sits) { const r = byStand.get(s.stand_id) || { n: 0, deer: 0 }; r.n++; r.deer += seen(s); byStand.set(s.stand_id, r); }
  const names = new Map(ctx.camp.stands.map((s) => [s.id, shortName(s.name)]));
  const bestStand = [...byStand.entries()].filter(([, r]) => r.n >= 2).sort((a, b) => b[1].deer / b[1].n - a[1].deer / a[1].n)[0];
  const harvests = sits.filter((s) => s.harvested);
  const photos = await Promise.all(harvests.map(async (h) => { try { return h.harvest?.photo_path ? await ctx.data.photoUrl(h.harvest.photo_path) : null; } catch { return null; } }));
  return `<div class="card recap">
    <div class="spread"><h2>Season recap</h2>
      <select data-season aria-label="Season" style="font-size:15px;padding:6px 8px;border-radius:8px;border:1px solid var(--line);background:#fff">${years.map((y) => `<option value="${y}" ${y === season ? 'selected' : ''}>${seasonLabel(y)}</option>`).join('')}</select></div>
    ${sits.length ? `
    <div class="recap-stats">
      <div><b>${sits.length}</b><span>sits</span></div><div><b>${Math.round(hours)}</b><span>hours</span></div>
      <div><b>${sum('bucks')}</b><span>bucks seen</span></div><div><b>${sum('does')}</b><span>does seen</span></div>
      <div><b>${sum('hogs')}</b><span>hogs</span></div><div><b>${harvests.length}</b><span>harvested</span></div>
    </div>
    ${bestStand ? `<p class="small">Best stand: <b>${esc(names.get(bestStand[0]) || 'Stand')}</b>, ${(bestStand[1].deer / bestStand[1].n).toFixed(1)} deer per sit.</p>` : ''}
    ${harvests.length ? `<h3>Harvests</h3>${harvests.map((h, i) => `<div class="recap-harvest">
        ${photos[i] ? `<div class="recap-photo"><img src="${esc(photos[i])}" alt="Harvest photo"></div>` : ''}
        <div><b>${esc(h.hunter || '')}</b> · ${esc(names.get(h.stand_id) || '')}<br><span class="small muted">${new Date(h.started_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}${h.harvest?.points ? ` · ${h.harvest.points} points` : ''}${h.harvest?.weight_lb ? ` · ~${h.harvest.weight_lb} lb` : ''}</span></div></div>`).join('')}` : ''}
    ` : `<p class="small muted">No sits logged for ${seasonLabel(season)} yet.</p>`}
  </div>`;
}
export function show() { render(); }

/** Deer sign found in the last 30 days, by type, plus the latest few pins. */
async function signCard() {
  let items = [];
  try { items = await ctx.data.listItems('sign'); } catch { return ''; }
  const since = Date.now() - 30 * 864e5, recent = items.filter((s) => Date.parse(s.seen_at) >= since);
  if (!items.length) return '';
  const rows = SIGN_KINDS.map(([k, label]) => ({ k: label, v: recent.filter((s) => s.kind === k).length })).filter((r) => r.v);
  const label = Object.fromEntries(SIGN_KINDS.map(([k, l]) => [k, l]));
  return `<div class="card"><h3>Deer sign · last 30 days</h3>
    ${rows.length ? bars(rows) : '<p class="small muted">Nothing pinned in the last 30 days.</p>'}
    <div class="group-label" style="margin-top:8px">Latest pins</div>
    ${items.slice(0, 5).map((s) => `<div class="sit-item"><b>${esc(label[s.kind] || 'Sign')}</b> · <span class="small">${fmtDay(new Date(s.seen_at))}${s.hunter ? ` · ${esc(s.hunter)}` : ''}</span>${s.note ? `<div class="small muted">${esc(s.note)}</div>` : ''}</div>`).join('')}
    <p class="tiny">Pin sign from the Map with the pin button.</p></div>`;
}

const seen = (s) => (s.bucks || 0) + (s.does || 0);
function bars(rows, unit = '') {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return `<div class="bars">${rows.map((r) => `<div class="bar"><span>${esc(r.k)}</span><div class="track"><div class="fill" style="width:${(r.v / max) * 100}%"></div></div><span>${r.v}${unit}</span></div>`).join('')}</div>`;
}

async function render() {
  const all = await ctx.data.listSits(1000);
  const recap = (await recapCard(all)) + (await signCard());
  const sits = all;
  const n = sits.length;
  if (!n) {
    el.innerHTML = recap + `<div class="card"><h2>Patterns</h2><p class="muted">Collecting data… Log your sits and this page will start showing which stands, winds and times are producing deer.</p>
      <p class="small muted">Best with ${MIN_SITS}+ sits. Camera photos will be added once the camera is up.</p></div>`;
    return;
  }
  const stands = ctx.camp.stands.filter((s) => s.kind === 'stand');
  const byStand = stands.map((st) => { const ss = sits.filter((s) => s.stand_id === st.id); return { k: shortName(st.name), v: ss.reduce((a, s) => a + seen(s), 0), sits: ss.length, bucks: ss.reduce((a, s) => a + (s.bucks || 0), 0) }; })
    .filter((r) => r.sits).sort((a, b) => b.v - a.v);
  const byWind = SECTORS.map((name, i) => { const ss = sits.filter((s) => s.wx?.windFrom != null && sectorOf(s.wx.windFrom) === i); return { k: `${name} wind`, v: ss.reduce((a, s) => a + seen(s), 0), sits: ss.length }; }).filter((r) => r.sits);
  const am = sits.filter((s) => new Date(s.started_at).getHours() < 12), pm = sits.filter((s) => new Date(s.started_at).getHours() >= 12);
  const trend = ['rising', 'steady', 'falling'].map((t) => { const ss = sits.filter((s) => s.wx?.pressureTrend === t); return { k: `Pressure ${t}`, v: ss.length ? +(ss.reduce((a, s) => a + seen(s), 0) / ss.length).toFixed(1) : 0, sits: ss.length }; }).filter((r) => r.sits);
  const best = byStand[0];

  el.innerHTML = recap + `
    <div class="card"><h2>Patterns</h2>
      <p class="small muted">${n} sit${n === 1 ? '' : 's'} logged.${n < MIN_SITS ? ` Early days: patterns get trustworthy after about ${MIN_SITS}.` : ''}</p>
      ${best && best.v ? `<p><b>${esc(best.k)}</b> has produced the most deer so far: ${best.v} seen over ${best.sits} sit${best.sits === 1 ? '' : 's'}${best.bucks ? `, including ${best.bucks} buck${best.bucks === 1 ? '' : 's'}` : ''}.</p>` : ''}
    </div>
    <div class="card"><h3>Deer seen by stand</h3>${bars(byStand)}</div>
    ${byWind.length ? `<div class="card"><h3>Deer seen by wind</h3>${bars(byWind)}</div>` : ''}
    <div class="card"><h3>Morning vs evening</h3>${bars([{ k: `Morning (${am.length})`, v: am.reduce((a, s) => a + seen(s), 0) }, { k: `Evening (${pm.length})`, v: pm.reduce((a, s) => a + seen(s), 0) }])}</div>
    ${trend.length ? `<div class="card"><h3>Deer per sit by pressure</h3>${bars(trend)}</div>` : ''}`;
}
