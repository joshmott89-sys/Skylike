// What a sync has to write: only events that are new or different, and only removals of ones that are gone.
// (Writing every event every 5 minutes also sent every event to every open screen every 5 minutes.)
const keyOf = r => r.calendar_id + "|" + r.event_id;
const same = (a, b) => Date.parse(a.starts_at) === Date.parse(b.starts_at) && Date.parse(a.ends_at) === Date.parse(b.ends_at)
  && !!a.all_day === !!b.all_day && (a.title || "") === (b.title || "") && (a.location || "") === (b.location || "");
/** @param fetched rows from the calendars now; saved rows in the database; handled calendars that answered this time; window {from, to} */
export function calendarChanges(fetched, saved, handled, { from, to }) {
  const want = new Map(fetched.map(r => [keyOf(r), r])), have = new Map(saved.map(r => [keyOf(r), r]));
  const write = [...want.values()].filter(r => { const h = have.get(keyOf(r)); return h ? !same(r, h) : Date.parse(r.ends_at) >= from.getTime(); }); // one that's already over would be written, sent to every screen and deleted again, every time
  const remove = saved.filter(r => handled.has(r.calendar_id) && !want.has(keyOf(r)) && Date.parse(r.starts_at) >= from.getTime() && Date.parse(r.starts_at) < to.getTime()).map(r => r.id);
  return { write, remove };
}
