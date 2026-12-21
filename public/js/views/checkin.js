// "Who's sitting where": a quick sheet to check in to a stand. One stand per hunter at a time.
import { esc, shortName, toast } from '../ui.js';

export function openCheckin(ctx, { standId = null } = {}) {
  const ov = document.getElementById('overlay');
  const hunters = ctx.camp.settings?.hunters || ['Dad'];
  let hunter = ctx.camp.settings?.lastHunter || hunters[0], stand = standId;
  const stands = ctx.camp.stands.filter((s) => s.kind === 'stand');
  const close = () => { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; };

  const render = () => {
    const taken = new Map((ctx.checkins || []).filter((c) => c.hunter !== hunter).map((c) => [c.stand_id, c.hunter]));
    ov.className = 'overlay'; ov.hidden = false;
    ov.innerHTML = `<div class="setup fade-in">
      <div class="spread"><div class="step">Check in</div><button class="link" data-x aria-label="Close">✕</button></div>
      <h1>Where are you sitting?</h1>
      <div class="group-label">Who</div>
      <div class="chips">${hunters.map((h) => `<button class="chip" data-h="${esc(h)}" style="background:${h === hunter ? 'var(--forest)' : '#b8b09a'};border:0;padding:8px 14px;font-size:15px">${esc(h)}</button>`).join('')}</div>
      <div class="group-label" style="margin-top:12px">Stand</div>
      <div class="pick">${stands.map((s) => `<button data-s="${s.id}" aria-pressed="${s.id === stand}">
        <span class="num s-neutral" style="flex:none">${s.number}</span><span>${esc(shortName(s.name))}${taken.has(s.id) ? `<br><span class="tiny c-risky">${esc(taken.get(s.id))} is here</span>` : ''}</span></button>`).join('')}</div>
      ${stand != null && taken.has(stand) ? `<p class="small c-risky" style="margin:10px 0 0">${esc(taken.get(stand))} is already checked in there.</p>` : ''}
      <div class="setup-nav"><button class="btn secondary" data-x>Cancel</button><button class="btn" data-go ${stand == null ? 'disabled' : ''}>Check in</button></div>
    </div>`;
  };

  ov.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-x')) return close();
    if (b.dataset.h) { hunter = b.dataset.h; return render(); }
    if (b.dataset.s) { stand = +b.dataset.s; return render(); }
    if (b.hasAttribute('data-go')) {
      b.disabled = true;
      await ctx.data.checkIn(hunter, stand);
      ctx.camp.settings = await ctx.data.saveSettings({ lastHunter: hunter });
      close();
      const s = stands.find((x) => x.id === stand);
      toast(`${hunter} checked in at ${shortName(s.name)}`);
      ctx.refreshCheckins();
    }
  };
  render();
}
