// Forecast: Open-Meteo first (numeric wind direction + pressure), NWS hourly as fallback.
// Both are free and need no key. Cached 30 minutes so the camp's weak signal isn't hammered.

const CACHE_KEY = 'camp.forecast.v3';
const MAX_AGE_MS = 30 * 60 * 1000;
const DIR16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

async function openMeteo(lat, lon) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4),
    hourly: 'temperature_2m,precipitation_probability,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,cloud_cover',
    wind_speed_unit: 'mph', temperature_unit: 'fahrenheit', timezone: 'America/Chicago',
    past_hours: '12', forecast_days: '7', timeformat: 'unixtime',
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${p}`);
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json(), h = j.hourly;
  return {
    source: 'Open-Meteo',
    hourly: h.time.map((t, i) => ({
      t: t * 1000, tempF: h.temperature_2m[i], pop: h.precipitation_probability[i],
      windFrom: h.wind_direction_10m[i], windMph: h.wind_speed_10m[i], gustMph: h.wind_gusts_10m[i],
      pressureHpa: h.pressure_msl[i], cloud: h.cloud_cover[i],
    })),
  };
}

async function nws(lat, lon) {
  const pt = await fetch(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: { Accept: 'application/geo+json' } });
  if (!pt.ok) throw new Error(`NWS points ${pt.status}`);
  const url = (await pt.json()).properties.forecastHourly;
  const fr = await fetch(url, { headers: { Accept: 'application/geo+json' } });
  if (!fr.ok) throw new Error(`NWS hourly ${fr.status}`);
  const periods = (await fr.json()).properties.periods;
  return {
    source: 'National Weather Service',
    hourly: periods.map((p) => {
      const mph = (p.windSpeed || '').match(/\d+/g)?.map(Number) || [];
      const idx = DIR16.indexOf(p.windDirection);
      return {
        t: Date.parse(p.startTime), tempF: p.temperature, pop: p.probabilityOfPrecipitation?.value ?? null,
        windFrom: idx >= 0 ? idx * 22.5 : null, windMph: mph.length ? mph.reduce((a, b) => a + b) / mph.length : null,
        gustMph: null, pressureHpa: null, cloud: null, text: p.shortForecast,
      };
    }),
  };
}

/** Get forecast for a point. Returns { source, fetchedAt, hourly[], stale? } or throws if nothing at all. */
export async function getForecast(lat, lon, { force = false } = {}) {
  const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  if (!force && cached && Date.now() - cached.fetchedAt < MAX_AGE_MS) return cached;
  for (const fn of [openMeteo, nws]) {
    try {
      const fc = { ...(await fn(lat, lon)), fetchedAt: Date.now() };
      localStorage.setItem(CACHE_KEY, JSON.stringify(fc));
      return fc;
    } catch (e) { console.warn('forecast source failed', e); }
  }
  if (cached) return { ...cached, stale: true };
  throw new Error('No forecast available (offline?)');
}

/** Hourly row nearest to a time (ms). */
export function at(fc, tMs) {
  if (!fc?.hourly?.length) return null;
  return fc.hourly.reduce((best, h) => (Math.abs(h.t - tMs) < Math.abs(best.t - tMs) ? h : best));
}

/** Pressure trend over the 3 hours before tMs: rising / falling / steady. */
export function pressureTrend(fc, tMs) {
  const now = at(fc, tMs), before = at(fc, tMs - 3 * 3600e3);
  if (now?.pressureHpa == null || before?.pressureHpa == null || now === before) return { trend: 'unknown', delta: null };
  const delta = now.pressureHpa - before.pressureHpa;
  return { trend: delta >= 1 ? 'rising' : delta <= -1 ? 'falling' : 'steady', delta };
}

export const hpaToInHg = (h) => h * 0.0295299830714;
