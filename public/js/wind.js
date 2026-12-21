// Wind math: compass sectors, stand scoring, downwind scent cones.
// Convention: meteorological wind direction = where the wind comes FROM.
// Scent travels DOWNWIND, toward (from + 180) % 360.

export const SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const SECTOR_NAMES = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
export const CALM_MPH = 3;

export const norm360 = (d) => ((d % 360) + 360) % 360;

/** 8-point sector index (0 = N ... 7 = NW) for a "from" direction in degrees. */
export function sectorOf(deg) {
  return Math.round(norm360(deg) / 45) % 8;
}

/** Direction scent travels, in degrees (compass bearing). */
export function downwindBearing(fromDeg) {
  return norm360(fromDeg + 180);
}

/** 16-point label for display, e.g. 'NNW'. */
export function label16(deg) {
  const L = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return L[Math.round(norm360(deg) / 22.5) % 16];
}

const near = (a, b) => { const d = Math.abs(a - b) % 8; return Math.min(d, 8 - d) === 1; };

/**
 * Score one stand against a wind. Dad's sectors drive everything; nothing is assumed.
 * Returns { score, status, reason } where status is one of
 * 'unset' | 'calm' | 'good' | 'okay' | 'neutral' | 'risky' | 'bad'.
 */
export function scoreStand(stand, fromDeg, mph) {
  const good = stand.good || [], bad = stand.bad || [];
  if (fromDeg == null || Number.isNaN(fromDeg)) return { score: null, status: 'unset', reason: 'No wind data.' };
  if (!good.length && !bad.length) return { score: null, status: 'unset', reason: 'Winds not set up for this stand yet.' };
  const s = sectorOf(fromDeg), name = SECTORS[s];
  if (mph != null && mph < CALM_MPH) {
    return { score: 0, status: 'calm', reason: `Light and variable (${Math.round(mph)} mph). Scent may swirl, so use caution.` };
  }
  if (bad.includes(s)) return { score: -1, status: 'bad', reason: `${name} wind is on your avoid list for this stand.` };
  if (good.includes(s)) return { score: 1, status: 'good', reason: `${name} wind is one of your good winds here.` };
  const badNear = bad.find((b) => near(b, s));
  if (badNear != null) return { score: -0.5, status: 'risky', reason: `${name} is next to ${SECTORS[badNear]}, which you avoid here. A small shift would hurt.` };
  const goodNear = good.find((g) => near(g, s));
  if (goodNear != null) return { score: 0.5, status: 'okay', reason: `${name} is next to ${SECTORS[goodNear]}, one of your good winds.` };
  return { score: 0, status: 'neutral', reason: `${name} wind is not marked good or bad for this stand.` };
}

/** Rank stands (kind === 'stand') for a wind. Unset stands go last. */
export function rankStands(stands, fromDeg, mph) {
  return stands
    .filter((s) => s.kind === 'stand' && s.active !== false)
    .map((s) => ({ stand: s, ...scoreStand(s, fromDeg, mph) }))
    .sort((a, b) => (b.score ?? -9) - (a.score ?? -9) || a.stand.number - b.stand.number);
}

/** Point at distance (m) and bearing (deg) from lat/lon (spherical earth). */
export function destination(lat, lon, bearingDeg, distM) {
  const R = 6371008.8, d = distM / R, b = (bearingDeg * Math.PI) / 180;
  const p1 = (lat * Math.PI) / 180, l1 = (lon * Math.PI) / 180;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [(p2 * 180) / Math.PI, (((l2 * 180) / Math.PI + 540) % 360) - 180];
}

/** Initial bearing from point A to point B, degrees. */
export function bearing(lat1, lon1, lat2, lon2) {
  const p1 = (lat1 * Math.PI) / 180, p2 = (lat2 * Math.PI) / 180, dl = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return norm360((Math.atan2(y, x) * 180) / Math.PI);
}

/**
 * Scent cone polygon [[lat, lon], ...] pointing DOWNWIND from the stand.
 * Wider when the wind is light (less predictable), longer when it is strong.
 */
export function scentCone(lat, lon, fromDeg, mph) {
  const dir = downwindBearing(fromDeg);
  const half = mph < 5 ? 35 : mph < 10 ? 25 : 18;
  const len = Math.min(450, 180 + 18 * (mph || 0));
  const pts = [[lat, lon]];
  for (let a = -half; a <= half; a += half / 4) pts.push(destination(lat, lon, dir + a, len));
  pts.push([lat, lon]);
  return pts;
}

/** Smallest angle between two bearings, 0..180. */
export function angleDiff(a, b) {
  const d = Math.abs(norm360(a) - norm360(b));
  return d > 180 ? 360 - d : d;
}

/**
 * Hours ahead when a stand's wind is good (or next to good), merged into windows.
 * hourly: [{ t, windFrom, windMph }] (t = ms, start of hour). inLight(t) limits to legal shooting light.
 * Returns [{ start, end, strong }] where strong = at least one hour is a marked good wind.
 */
export function goodWindows(stand, hourly, { from = Date.now(), hours = 48, inLight = () => true } = {}) {
  const until = from + hours * 3600e3, out = [];
  let cur = null;
  for (const h of hourly || []) {
    if (h.t < from - 3599e3 || h.t > until) continue;
    const st = scoreStand(stand, h.windFrom, h.windMph).status;
    if ((st === 'good' || st === 'okay') && inLight(h.t)) {
      if (cur && h.t - cur.last <= 3600e3) { cur.last = h.t; cur.strong ||= st === 'good'; }
      else { cur = { start: h.t, last: h.t, strong: st === 'good' }; out.push(cur); }
    } else cur = null;
  }
  return out.map((w) => ({ start: w.start, end: w.last + 3600e3, strong: w.strong }));
}
