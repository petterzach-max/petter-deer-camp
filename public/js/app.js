// App entry: sign-in, load camp, tabs, forecast refresh, first-run welcome.
import * as data from './data.js';
import { getForecast } from './weather.js';
import { esc, toast } from './ui.js';
import * as today from './views/today.js';
import * as mapView from './views/map.js';
import * as camera from './views/camera.js';
import * as log from './views/log.js';
import * as patterns from './views/patterns.js';
import { openSetup } from './views/setup.js';
import { playIntro } from './views/intro.js';
import { openSettings, applyTextSize } from './views/settings.js';

const VIEWS = { today, map: mapView, camera, log, patterns };
const WELCOMED_KEY = 'camp.welcomed.v1'; // device-local on purpose: the camp account is shared
const mounted = new Set();
const bus = new EventTarget();
const ctx = { bus, data, camp: null, forecast: undefined, center: null, introRunning: false, checkins: [], go, openSetup: () => openSetup(ctx), refreshForecast, refreshCheckins, replayWelcome };
window.__camp = ctx; // used by map popups

function go(tab, params = {}) {
  if (!VIEWS[tab]) tab = 'today';
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.dataset.tab === tab));
  document.querySelectorAll('.tabbar button').forEach((b) => (b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  const el = document.getElementById(`view-${tab}`);
  if (!mounted.has(tab)) { VIEWS[tab].mount(el, ctx); mounted.add(tab); }
  VIEWS[tab].show?.(params);
  if (location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
}

function setStatus() {
  const s = document.getElementById('status'), fc = ctx.forecast;
  const pending = data.pendingCount();
  const parts = [];
  if (ctx.camp?.offline || !navigator.onLine) parts.push('Offline');
  if (pending) parts.push(`${pending} waiting to sync`);
  if (fc?.fetchedAt) parts.push(`Wx ${new Date(fc.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
  s.textContent = parts.join(' · ');
  s.classList.toggle('warn', !!(ctx.camp?.offline || pending || fc?.stale));
}

async function refreshForecast(force = false) {
  try { ctx.forecast = await getForecast(ctx.center.lat, ctx.center.lon, { force }); }
  catch (e) { console.warn(e); ctx.forecast = null; }
  setStatus(); bus.dispatchEvent(new Event('forecast'));
}

async function refreshCheckins() {
  try { ctx.checkins = await data.listCheckins(); } catch (e) { console.warn(e); }
  bus.dispatchEvent(new Event('checkins'));
}

function centerOf(camp) {
  const pts = camp.stands.length ? camp.stands : [{ lat: window.CAMP_CONFIG.regionCenter[0], lon: window.CAMP_CONFIG.regionCenter[1] }];
  return { lat: pts.reduce((a, s) => a + s.lat, 0) / pts.length, lon: pts.reduce((a, s) => a + s.lon, 0) / pts.length };
}

function loginScreen() {
  return new Promise((resolve) => {
    const ov = document.getElementById('overlay');
    ov.className = 'overlay'; ov.hidden = false;
    ov.innerHTML = `<form class="login fade-in">
      <h1 style="font-size:32px">${esc(window.CAMP_CONFIG.campName)}</h1>
      <p class="muted">Enter the camp passcode. You only do this once on each phone.</p>
      <input type="password" autocomplete="current-password" inputmode="text" placeholder="Passcode" required>
      <div class="error"></div>
      <button class="btn block" type="submit">Open camp</button></form>`;
    ov.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = ov.querySelector('button'), err = ov.querySelector('.error');
      btn.disabled = true; err.textContent = '';
      try { await data.signIn(ov.querySelector('input').value.trim()); ov.hidden = true; ov.innerHTML = ''; resolve(); }
      catch (x) { err.textContent = x.message; btn.disabled = false; }
    });
  });
}

// Replay in place: a page reload in a home-screen app can make iOS shrink the screen
// by the status-bar height, leaving a blank strip under the tabs.
function replayWelcome() { localStorage.removeItem(WELCOMED_KEY); return welcome(); }

// iOS bug (WebKit 313800): some iPhones draw a home-screen app's window ~60 pt shorter than
// the screen and paint the leftover strip themselves, where the page can't reach. When that
// happens, drop the home-bar padding (the home bar is in that strip) and let the tab bar
// match the strip's color so the bottom reads as one piece.
function fitStandaloneScreen() {
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const gap = standalone && /iPhone/.test(navigator.userAgent) && innerHeight > innerWidth ? screen.height - innerHeight : 0;
  // Only when the page runs under the status bar (top inset > 0). With a solid status bar the
  // window is legitimately shorter by the status bar, and the home bar is inside it.
  document.documentElement.classList.toggle('short-view', gap >= 20 && gap <= 100 && safeTop() > 0);
}
function safeTop() {
  const p = document.createElement('div');
  p.style.cssText = 'position:fixed;visibility:hidden;height:env(safe-area-inset-top,0px)';
  document.body.appendChild(p); const h = p.offsetHeight; p.remove(); return h;
}

async function welcome() {
  go('map');
  const ov = document.getElementById('overlay');
  await playIntro(ctx, mapView);
  ov.className = 'overlay transparent'; ov.hidden = false;
  ov.insertAdjacentHTML('beforeend', `<div class="welcome-card fade-in">
    <h2 style="font-size:22px">Your stands, on your land</h2>
    <p class="muted small" style="margin:6px 0 12px">Every morning and evening this app checks the wind and tells you which stands to hunt, based on the winds <b>you</b> pick for each one.</p>
    <button class="btn block" data-go="setup">Set up my stands</button>
    <button class="btn secondary block" style="margin-top:8px" data-go="map">Look around first</button></div>`);
  ov.querySelector('.welcome-card').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    ov.hidden = true; ov.innerHTML = '';
    localStorage.setItem(WELCOMED_KEY, '1'); // per phone: every phone gets its own fly-in once
    if (b.dataset.go === 'setup') openSetup(ctx);
  });
}

async function start() {
  applyTextSize();
  fitStandaloneScreen();
  addEventListener('resize', fitStandaloneScreen);
  document.addEventListener('visibilitychange', fitStandaloneScreen);
  document.querySelector('.tabbar').addEventListener('click', (e) => { const b = e.target.closest('button[data-tab]'); if (b) go(b.dataset.tab); });
  document.getElementById('settings-btn').addEventListener('click', () => ctx.camp && openSettings(ctx));
  await data.init();
  if (!(await data.isSignedIn())) await loginScreen();
  try { ctx.camp = await data.loadCamp(); }
  catch (e) {
    document.getElementById('view-today').innerHTML = `<div class="card"><h2>Can’t load the camp</h2><p class="muted">${esc(e.message)}</p><p class="small">Check your signal and reopen the app.</p></div>`;
    go('today'); return;
  }
  ctx.center = centerOf(ctx.camp);
  setStatus();
  refreshForecast();
  refreshCheckins();
  if (!localStorage.getItem(WELCOMED_KEY)) await welcome();
  else go((location.hash || '#today').slice(1));

  // keep things fresh and flush offline saves when signal returns
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refreshForecast(); refreshCheckins(); data.flushOutbox().then(setStatus); } });
  setInterval(() => { if (document.visibilityState === 'visible') refreshCheckins(); }, 60 * 1000);
  window.addEventListener('online', () => data.flushOutbox().then((n) => { if (n) toast(`Synced ${n} saved item${n > 1 ? 's' : ''}`); setStatus(); }));
  setInterval(() => refreshForecast(), 30 * 60 * 1000);

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
}

start();
