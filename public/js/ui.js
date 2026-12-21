// Small shared UI helpers.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const shortName = (n) => String(n || '').replace(/\s+Stand$/i, '');
export const STATUS_LABEL = { good: 'Good', okay: 'Okay', neutral: 'Neutral', risky: 'Risky', bad: 'Avoid', calm: 'Calm', unset: 'Not set' };
export const STATUS_COLOR = { good: '#3b7a3a', okay: '#7f9a3f', neutral: '#9a927c', risky: '#c48a2a', bad: '#b23a2a', calm: '#6d7f8f', unset: '#b8b09a' };

/** Arrow that points the way the wind (and your scent) is going. */
export function windArrow(downwindDeg, size = 22, color = 'currentColor') {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">
    <g transform="rotate(${downwindDeg - 180} 12 12)"><path d="M12 3v15M6.5 12.5 12 18.5l5.5-6" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
}

/** Compass dial with a wind arrow for the Today card. */
export function windDial(fromDeg, label) {
  const ticks = ['N', 'E', 'S', 'W'].map((t, i) => {
    const a = (i * 90 - 90) * Math.PI / 180;
    return `<text x="${48 + Math.cos(a) * 38}" y="${48 + Math.sin(a) * 38 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#8a826c">${t}</text>`;
  }).join('');
  return `<svg class="wind-dial" viewBox="0 0 96 96" role="img" aria-label="${esc(label)}">
    <circle cx="48" cy="48" r="45" fill="#fbf7ec" stroke="#d6c9a6" stroke-width="2"/>${ticks}
    <g transform="rotate(${fromDeg} 48 48)">
      <path d="M48 16 L48 70" stroke="#2f4b30" stroke-width="5" stroke-linecap="round"/>
      <path d="M36 60 L48 76 L60 60 Z" fill="#2f4b30"/>
      <circle cx="48" cy="16" r="5" fill="#9a4a22"/>
    </g></svg>`;
}

let toastTimer;
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

export const fmtDay = (d) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
