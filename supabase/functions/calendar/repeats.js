// A calendar file's repeat rule → Skylike's own { freq, days, by, until, count }, when Skylike can say exactly the same thing.
// Anything it can't say (every third week, the last Friday, dates taken out) gives null, and each date is listed on its own instead.
const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
/** @param rule {freq, interval, count, parts} as ical.js reads it; startKey the first day; untilKey the last day it can fall on, if any */
export function simpleRepeat(rule, startKey, untilKey) {
  const P = rule.parts || {}, has = Object.keys(P).filter(k => P[k] && P[k].length), every = rule.interval || 1;
  const wd = new Date(startKey + "T12:00:00Z").getUTCDay(), dom = +startKey.slice(8, 10), only = (...ok) => has.every(k => ok.includes(k));
  const end = { ...(untilKey ? { until: untilKey } : {}), ...(rule.count ? { count: rule.count } : {}) };
  if (rule.count && (rule.count < 2 || rule.count > 200)) return null;
  if (rule.freq === "DAILY" && every === 1 && only()) return { freq: "day", ...end };
  if (rule.freq === "WEEKLY" && every <= 2 && only("BYDAY")) {
    const days = P.BYDAY && P.BYDAY.length ? P.BYDAY.map(d => DAYS.indexOf(String(d))) : [wd];
    if (days.includes(-1) || !days.includes(wd) || (every === 2 && days.length > 1 && days.includes(0))) return null; // Sunday starts Skylike's fortnight and ends the calendar's
    return { freq: every === 2 ? "fortnight" : "week", days: [...new Set(days)].sort(), ...end };
  }
  if (rule.freq === "MONTHLY" && every === 1 && only("BYMONTHDAY") && (!P.BYMONTHDAY || (P.BYMONTHDAY.length === 1 && +P.BYMONTHDAY[0] === dom))) return { freq: "month", by: "date", ...end };
  if (rule.freq === "MONTHLY" && every === 1 && only("BYDAY") && P.BYDAY.length === 1 && String(P.BYDAY[0]).replace(/^\+/, "") === Math.ceil(dom / 7) + DAYS[wd] && dom <= 28) return { freq: "month", by: "weekday", ...end };
  if (rule.freq === "YEARLY" && every === 1 && only("BYMONTH", "BYMONTHDAY") && (!P.BYMONTH || (P.BYMONTH.length === 1 && +P.BYMONTH[0] === +startKey.slice(5, 7))) && (!P.BYMONTHDAY || (P.BYMONTHDAY.length === 1 && +P.BYMONTHDAY[0] === dom))) return { freq: "year", ...end };
  return null;
}
