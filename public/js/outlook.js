// Best days this week: for each day, how many stands get one of their marked good winds
// during the morning sit (legal light to sunrise + 3 h) and the evening sit (sunset - 3 h to legal end).
import { scoreStand } from './wind.js';
import { sunDay, moon } from './astro.js';

export function weekOutlook(stands, hourly, lat, lon, { from = new Date(), days = 7 } = {}) {
  const setUp = stands.filter((s) => s.kind === 'stand' && s.active !== false && (s.good?.length || s.bad?.length));
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(from); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i);
    const dayH = (hourly || []).filter((h) => new Date(h.t).toDateString() === d.toDateString());
    if (dayH.length < 12) break; // forecast doesn't reach this day
    const sun = sunDay(d, lat, lon);
    const am = [sun.legalStart.getTime(), sun.sunrise.getTime() + 3 * 3600e3];
    const pm = [sun.sunset.getTime() - 3 * 3600e3, sun.legalEnd.getTime()];
    const inWin = (w) => dayH.filter((h) => h.t + 3600e3 > w[0] && h.t < w[1]);
    const goodStands = (w) => setUp.filter((s) => inWin(w).some((h) => scoreStand(s, h.windFrom, h.windMph).status === 'good'));
    const temps = dayH.map((h) => h.tempF).filter((x) => x != null);
    const press = dayH.map((h) => h.pressureHpa).filter((x) => x != null);
    out.push({
      date: d,
      am: goodStands(am), pm: goodStands(pm), total: setUp.length,
      lo: temps.length ? Math.min(...temps) : null, hi: temps.length ? Math.max(...temps) : null,
      pressure: press.length ? press.reduce((a, b) => a + b) / press.length : null,
      rain: Math.max(0, ...dayH.map((h) => h.pop ?? 0)),
      moon: moon(d, lat, lon).fraction,
    });
  }
  out.forEach((o, i) => { o.dPressure = i && o.pressure != null && out[i - 1].pressure != null ? o.pressure - out[i - 1].pressure : null; });
  const score = (o) => o.am.length + o.pm.length;
  const best = Math.max(0, ...out.map(score));
  out.forEach((o) => { o.best = best > 0 && score(o) === best; });
  return out;
}
