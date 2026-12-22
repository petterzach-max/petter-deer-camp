// Settings: bigger text (this phone only), hunter names, redo stand setup, replay the welcome, update the app.
import { esc, toast } from '../ui.js';

export const BIG_TEXT_KEY = 'camp.bigText.v1';
export function applyTextSize() {
  document.documentElement.classList.toggle('big-text', localStorage.getItem(BIG_TEXT_KEY) === '1');
}

export function openSettings(ctx) {
  const ov = document.getElementById('overlay');
  const close = () => { ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; ov.onchange = null; };
  const render = () => {
    const hunters = ctx.camp.settings?.hunters || ['Dad'];
    ov.className = 'overlay'; ov.hidden = false;
    ov.innerHTML = `<div class="setup fade-in">
      <div class="spread"><div class="step">Settings</div><button class="link" data-x aria-label="Close">✕</button></div>
      <h1>Settings</h1>
      <div class="card">
        <label class="toggle"><span><b>Bigger text</b><br><span class="small muted">Larger words and buttons on this phone</span></span>
          <input type="checkbox" data-big ${localStorage.getItem(BIG_TEXT_KEY) === '1' ? 'checked' : ''}></label>
      </div>
      <div class="card">
        <h3>Hunters</h3>
        <p class="small muted" style="margin-top:0">Names used for check-ins and the sit log.</p>
        ${hunters.map((h) => `<div class="spread checkin-row"><span>${esc(h)}</span>${hunters.length > 1 ? `<button class="link" data-del="${esc(h)}" aria-label="Remove ${esc(h)}">Remove</button>` : ''}</div>`).join('')}
        <div class="row" style="margin-top:8px"><input class="name-in" placeholder="Add a name" maxlength="30" style="flex:1;font-size:16px;padding:10px;border-radius:10px;border:1px solid var(--line)">
          <button class="btn" data-add style="min-height:42px">Add</button></div>
      </div>
      <div class="card">
        <button class="btn secondary block" data-setup>Change stand winds</button>
        <button class="btn secondary block" style="margin-top:8px" data-replay>Replay the welcome</button>
      </div>
      <div class="card">
        <button class="btn secondary block" data-update>Update app</button>
        <p class="small muted" style="margin:8px 0 0;text-align:center">This phone has <b data-ver>…</b></p>
      </div>
      <p class="tiny" style="text-align:center">Petter Deer Camp · built for Christmas 2026</p>
    </div>`;
    installedVersion().then((v) => { const el = ov.querySelector('[data-ver]'); if (el) el.textContent = v ? `version ${v}` : 'an unknown version'; });
  };
  ov.onchange = (e) => {
    if (e.target.matches('[data-big]')) { localStorage.setItem(BIG_TEXT_KEY, e.target.checked ? '1' : '0'); applyTextSize(); }
  };
  ov.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-x')) return close();
    if (b.dataset.del) {
      const hunters = (ctx.camp.settings?.hunters || ['Dad']).filter((h) => h !== b.dataset.del);
      ctx.camp.settings = await ctx.data.saveSettings({ hunters }); return render();
    }
    if (b.hasAttribute('data-add')) {
      const name = ov.querySelector('.name-in').value.trim(); if (!name) return;
      const hunters = [...new Set([...(ctx.camp.settings?.hunters || ['Dad']), name])];
      ctx.camp.settings = await ctx.data.saveSettings({ hunters }); toast(`Added ${name}`); return render();
    }
    if (b.hasAttribute('data-setup')) { close(); return ctx.openSetup(); }
    if (b.hasAttribute('data-update')) return updateApp(b);
    if (b.hasAttribute('data-replay')) { close(); return ctx.replayWelcome(); }
  };
  render();
}

// The version the service worker has saved for offline use (cache name shell-vNN).
async function installedVersion() {
  try { const k = (await caches.keys()).find((n) => n.startsWith('shell-')); return k ? k.slice(6) : null; } catch { return null; }
}

// Make sure the server is reachable first (never strand the phone at camp with no signal),
// then pull the newest service worker and reload; the app shell is network-first, so the
// reload picks up the newest files.
async function updateApp(btn) {
  if (!navigator.onLine) return toast('Needs signal to update');
  btn.disabled = true; btn.textContent = 'Checking…';
  try {
    const res = await fetch('sw.js', { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const latest = ((await res.text()).match(/VERSION = '([^']+)'/) || [])[1];
    const have = await installedVersion();
    btn.textContent = latest && latest !== have ? `Updating to ${latest}…` : 'Up to date. Reloading…';
    const reg = await navigator.serviceWorker?.getRegistration();
    await Promise.race([reg?.update(), new Promise((r) => setTimeout(r, 4000))]).catch(() => {});
    setTimeout(() => location.reload(), 600);
  } catch {
    btn.disabled = false; btn.textContent = 'Update app';
    toast('Couldn’t reach the app server. Try again with better signal.');
  }
}
