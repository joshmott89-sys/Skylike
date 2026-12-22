// Times in a calendar file that don't say where they are. A time with no zone, or with a zone the file never explains, would
// otherwise be read in the server's own zone (UTC), so 9:00 would show as 5 pm in Perth. The best answer, in order: the zone
// the time names, the zone the whole calendar names (X-WR-TIMEZONE), then the family's own.
const fmts = new Map(), known = new Map();
const fmt = tz => { let f = fmts.get(tz); if (!f) fmts.set(tz, f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })); return f; };
const offsetAt = (tz, ms) => { const p = {}; for (const x of fmt(tz).formatToParts(ms)) p[x.type] = +x.value; return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - Math.floor(ms / 1000); };
// remembered by day, because a long daily event asks thousands of times
const days = new Map(), dayOffset = (tz, d) => { const k = tz + d; let o = days.get(k); if (o === undefined) { if (days.size > 20000) days.clear(); days.set(k, o = offsetAt(tz, d * 864e5)); } return o; };
/** Seconds ahead of UTC when the clocks in `tz` read this time (`wall` is that reading, as if it were UTC, in ms).
    A reading that happens twice (clocks going back) is the first of the two; one that never happens moves on by the gap. */
export function wallOffset(tz, wall) { const day = Math.floor(wall / 864e5), a = dayOffset(tz, day - 1), b = dayOffset(tz, day + 2); if (a === b) return a; return offsetAt(tz, wall - a * 1000) === a ? a : offsetAt(tz, wall - b * 1000) === b ? b : a; }
/** The zone's proper name, or "" if it isn't one. Some calendars write a path in front of it: /example.org/20240101/Australia/Perth */
export function zoneName(s) {
  const t = String(s || "").trim().replace(/^"|"$/g, ""); if (known.has(t)) return known.get(t);
  const parts = t.split("/").filter(Boolean); let out = "";
  for (let i = 0; i < parts.length && !out; i++) { const n = parts.slice(i).join("/"); if (!/^[A-Za-z]/.test(n) || (i && !n.includes("/"))) continue; try { fmt(n); out = n; } catch { /* not a zone */ } }
  if (known.size < 500) known.set(t, out); return out;
}
const TIMES = ["dtstart", "dtend", "recurrence-id", "exdate", "rdate"];
/** Give every such time in the file its zone, before anything reads it. */
export function settleZones(ICAL, comp, home) {
  const mine = new Set(comp.getAllSubcomponents("vtimezone").map(z => String(z.getFirstPropertyValue("tzid"))));
  const base = zoneName(comp.getFirstPropertyValue("x-wr-timezone")) || zoneName(home) || "UTC";
  class Zone extends ICAL.Timezone { utcOffset(t) { return wallOffset(this.of, Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second)); } }
  const use = tz => { const id = "skylike:" + tz; if (!ICAL.TimezoneService.has(id)) { const z = new Zone({ tzid: id }); z.of = tz; ICAL.TimezoneService.register(z, id); } return id; };
  for (const v of comp.getAllSubcomponents("vevent")) {
    for (const p of TIMES.flatMap(n => v.getAllProperties(n))) {
      if (p.type !== "date-time" || !p.jCal.slice(3).some(x => typeof x === "string" && !/Z$/.test(x))) continue;
      const said = p.getParameter("tzid"); if (said && mine.has(String(said))) continue;
      p.setParameter("tzid", use(zoneName(said) || base));
    }
    // an end written in the same plain way ("until 9:00 on the 31st") is in the event's own zone too
    const start = v.getFirstPropertyValue("dtstart");
    if (start && !start.isDate) for (const r of v.getAllProperties("rrule")) { const u = r.getFirstValue().until; if (u && !u.isDate && u.zone === ICAL.Timezone.localTimezone) u.zone = start.zone; }
  }
}
