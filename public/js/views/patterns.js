// Patterns: what the logged sits (and later, camera photos) say about stands, winds and times.
import { SECTORS, sectorOf } from '../wind.js';
import { esc, shortName } from '../ui.js';

let el, ctx;
const MIN_SITS = 10;

export function mount(root, c) { el = root; ctx = c; ctx.bus.addEventListener('sits-changed', render); render(); }
export function show() { render(); }

const seen = (s) => (s.bucks || 0) + (s.does || 0);
function bars(rows, unit = '') {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return `<div class="bars">${rows.map((r) => `<div class="bar"><span>${esc(r.k)}</span><div class="track"><div class="fill" style="width:${(r.v / max) * 100}%"></div></div><span>${r.v}${unit}</span></div>`).join('')}</div>`;
}

async function render() {
  const sits = await ctx.data.listSits(1000);
  const n = sits.length;
  if (!n) {
    el.innerHTML = `<div class="card"><h2>Patterns</h2><p class="muted">Collecting data… Log your sits and this page will start showing which stands, winds and times are producing deer.</p>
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

  el.innerHTML = `
    <div class="card"><h2>Patterns</h2>
      <p class="small muted">${n} sit${n === 1 ? '' : 's'} logged.${n < MIN_SITS ? ` Early days: patterns get trustworthy after about ${MIN_SITS}.` : ''}</p>
      ${best && best.v ? `<p><b>${esc(best.k)}</b> has produced the most deer so far: ${best.v} seen over ${best.sits} sit${best.sits === 1 ? '' : 's'}${best.bucks ? `, including ${best.bucks} buck${best.bucks === 1 ? '' : 's'}` : ''}.</p>` : ''}
    </div>
    <div class="card"><h3>Deer seen by stand</h3>${bars(byStand)}</div>
    ${byWind.length ? `<div class="card"><h3>Deer seen by wind</h3>${bars(byWind)}</div>` : ''}
    <div class="card"><h3>Morning vs evening</h3>${bars([{ k: `Morning (${am.length})`, v: am.reduce((a, s) => a + seen(s), 0) }, { k: `Evening (${pm.length})`, v: pm.reduce((a, s) => a + seen(s), 0) }])}</div>
    ${trend.length ? `<div class="card"><h3>Deer per sit by pressure</h3>${bars(trend)}</div>` : ''}`;
}
