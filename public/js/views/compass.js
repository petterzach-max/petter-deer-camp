// Live scent compass: point the phone where you're facing; the arrow shows where your scent is drifting.
import { at } from '../weather.js';
import { label16, downwindBearing, norm360, CALM_MPH } from '../wind.js';
import { esc } from '../ui.js';

let handler = null, absHandler = null;

/** Relative direction as a clock position and words, given scent bearing and the way you face. */
export function clockFor(scentBearing, heading) {
  const rel = norm360(scentBearing - heading);
  const hour = Math.round(rel / 30) % 12 || 12;
  const side = rel < 22.5 || rel >= 337.5 ? 'straight ahead of you' : rel < 157.5 ? 'to your right' : rel <= 202.5 ? 'straight behind you' : 'to your left';
  const fb = rel > 100 && rel < 260 ? 'behind ' : rel <= 80 || rel >= 280 ? 'out in front ' : '';
  return { rel, hour, words: side.startsWith('straight') ? side : `${fb}${side}`.trim() };
}

export async function openCompass(ctx) {
  // iOS asks for motion permission; this must run inside the tap that opened the compass.
  let permission = 'granted';
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    try { permission = await DeviceOrientationEvent.requestPermission(); } catch { permission = 'denied'; }
  }
  const ov = document.getElementById('overlay');
  const h = ctx.forecast ? at(ctx.forecast, Date.now()) : null;
  const scent = h?.windFrom != null ? downwindBearing(h.windFrom) : null;
  const calm = h?.windMph != null && h.windMph < CALM_MPH;
  let heading = null, got = false;

  const close = () => {
    if (handler) window.removeEventListener('deviceorientation', handler);
    if (absHandler) window.removeEventListener('deviceorientationabsolute', absHandler);
    handler = absHandler = null; ov.hidden = true; ov.innerHTML = ''; ov.onclick = null; ov.className = 'overlay';
  };

  ov.className = 'overlay compass-ov'; ov.hidden = false;
  ov.innerHTML = `<button class="viewer-close" data-x aria-label="Close compass">✕</button>
    <div class="cmp-title">Scent compass</div>
    <div class="cmp-wind">${h?.windFrom != null ? `Wind from the ${label16(h.windFrom)} at ${Math.round(h.windMph ?? 0)} mph` : 'No wind data right now'}</div>
    <svg class="cmp-dial" viewBox="0 0 300 300" aria-hidden="true">
      <circle cx="150" cy="150" r="140" fill="none" stroke="#e8dfc4" stroke-width="3"/>
      <g class="cmp-ring">${['N', 'E', 'S', 'W'].map((t, i) => {
        const a = (i * 90 - 90) * Math.PI / 180;
        return `<text x="${150 + Math.cos(a) * 118}" y="${150 + Math.sin(a) * 118 + 8}" text-anchor="middle" font-size="24" font-weight="700" fill="${t === 'N' ? '#ffb27a' : '#e8dfc4'}">${t}</text>`;
      }).join('')}</g>
      <path d="M150 6 l12 22 h-24z" fill="#fff"/>
      <g class="cmp-arrow" ${scent == null || calm ? 'style="display:none"' : ''}>
        <path d="M150 210 L150 70" stroke="#ff8a4a" stroke-width="12" stroke-linecap="round"/>
        <path d="M122 98 L150 52 L178 98 Z" fill="#ff8a4a"/>
      </g>
      <circle cx="150" cy="150" r="9" fill="#fff"/>
    </svg>
    <div class="cmp-text" aria-live="polite"></div>
    <div class="cmp-note">The white marker at the top is the way you're facing. Hold the phone flat and turn with it.</div>`;
  ov.onclick = (e) => { if (e.target.closest('[data-x]')) close(); };

  const ring = ov.querySelector('.cmp-ring'), arrow = ov.querySelector('.cmp-arrow'), text = ov.querySelector('.cmp-text');
  const draw = () => {
    const hd = heading ?? 0;
    ring.setAttribute('transform', `rotate(${-hd} 150 150)`);
    if (scent != null && !calm) {
      arrow.setAttribute('transform', `rotate(${norm360(scent - hd)} 150 150)`);
      const c = clockFor(scent, hd);
      text.innerHTML = heading == null
        ? `Your scent drifts <b>${label16(scent)}</b>.<br><span class="cmp-note">${esc(noCompassMsg())}</span>`
        : `Your scent is drifting <b>${c.words}</b><br><span class="cmp-clock">${c.hour} o'clock</span>`;
    } else {
      text.innerHTML = calm ? 'Wind is light and variable. Scent may swirl any direction.' : 'No wind data. Open Today with signal to load the forecast.';
    }
  };
  let waited = false;
  const noCompassMsg = () => (permission !== 'granted'
    ? 'Compass access was declined. Close the app, reopen it, and tap Allow when asked.'
    : waited ? 'No compass reading on this device, so the dial is north-up.' : 'Waiting for the phone compass…');
  handler = (e) => {
    let hd = null;
    if (typeof e.webkitCompassHeading === 'number') hd = e.webkitCompassHeading;          // iOS: degrees from north
    else if (e.absolute && typeof e.alpha === 'number') hd = norm360(360 - e.alpha);      // Android absolute
    if (hd == null) return;
    heading = hd; got = true; draw();
  };
  absHandler = (e) => { if (typeof e.alpha === 'number') { heading = norm360(360 - e.alpha); got = true; draw(); } };
  if (permission === 'granted') {
    window.addEventListener('deviceorientation', handler);
    window.addEventListener('deviceorientationabsolute', absHandler);
  }
  draw();
  setTimeout(() => { waited = true; if (!got) draw(); }, 2500);
}
