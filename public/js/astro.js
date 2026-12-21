// Sun, moon and legal shooting light (client-side SunCalc, no API).
// Texas legal shooting hours for game animals: 1/2 hour before sunrise to 1/2 hour after sunset
// (TPWD Outdoor Annual 2026-27). The UI always tells the hunter to check current regulations.

const SC = () => window.SunCalc;
const HALF_HOUR = 30 * 60 * 1000;

export function sunDay(date, lat, lon) {
  const noon = new Date(date); noon.setHours(12, 0, 0, 0);
  const t = SC().getTimes(noon, lat, lon);
  return {
    sunrise: t.sunrise, sunset: t.sunset,
    legalStart: new Date(t.sunrise.getTime() - HALF_HOUR),
    legalEnd: new Date(t.sunset.getTime() + HALF_HOUR),
  };
}

export function moon(date, lat, lon) {
  const ill = SC().getMoonIllumination(date);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const times = SC().getMoonTimes(day, lat, lon);
  return { phase: ill.phase, fraction: ill.fraction, name: phaseName(ill.phase), rise: times.rise || null, set: times.set || null };
}

export function phaseName(p) {
  if (p < 0.03 || p > 0.97) return 'New moon';
  if (p < 0.22) return 'Waxing crescent';
  if (p < 0.28) return 'First quarter';
  if (p < 0.47) return 'Waxing gibbous';
  if (p < 0.53) return 'Full moon';
  if (p < 0.72) return 'Waning gibbous';
  if (p < 0.78) return 'Last quarter';
  return 'Waning crescent';
}

/**
 * The next morning and evening sits, as forecast times:
 * morning = sunrise + 1 h, evening = sunset - 2 h (when wind matters most for each sit).
 */
export function sitTimes(now, lat, lon) {
  const today = sunDay(now, lat, lon);
  const tomorrowDate = new Date(now.getTime() + 864e5);
  const tomorrow = sunDay(tomorrowDate, lat, lon);
  const amToday = new Date(today.sunrise.getTime() + 3600e3);
  const pmToday = new Date(today.sunset.getTime() - 2 * 3600e3);
  const morningIsToday = now < new Date(today.sunrise.getTime() + 3 * 3600e3);
  const eveningIsToday = now < today.legalEnd;
  return {
    morning: morningIsToday ? { t: amToday, day: 'Today', sun: today } : { t: new Date(tomorrow.sunrise.getTime() + 3600e3), day: 'Tomorrow', sun: tomorrow },
    evening: eveningIsToday ? { t: pmToday, day: 'Today', sun: today } : { t: new Date(tomorrow.sunset.getTime() - 2 * 3600e3), day: 'Tomorrow', sun: tomorrow },
  };
}

export const fmtTime = (d) => (d ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—');
