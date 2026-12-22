// Skylike connector (MCP, Streamable HTTP, JSON responses). Works in Claude, ChatGPT and Gemini as a custom connector.
// URL: https://<project>.supabase.co/functions/v1/mcp/<household link token>  (made in Settings → Advanced → Connect an AI)
// Read the family's week; add events, to-dos, groceries, dinners and notes. Adds only: nothing is ever deleted.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, accept, mcp-session-id, mcp-protocol-version",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "mcp-session-id",
};
const reply = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const rpcOk = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

// ---- dates in the household's time zone ----
function local(tz: string, d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, weekday: "long" }).formatToParts(d).map(x => [x.type, x.value]));
  return { key: `${p.year}-${p.month}-${p.day}`, time: `${String(+p.hour % 24).padStart(2, "0")}:${p.minute}`, weekday: p.weekday };
}
const addDays = (k: string, n: number) => { const d = new Date(k + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (k: string) => new Date(k + "T12:00:00Z").getUTCDay();
const daysBetween = (a: string, b: string) => Math.round((new Date(b + "T12:00:00Z").getTime() - new Date(a + "T12:00:00Z").getTime()) / 864e5);
function zoned(k: string, hhmm: string, tz: string) { // wall-clock time in tz → exact ISO time
  const guess = Date.parse(`${k}T${hhmm}:00Z`);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const asTz = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return new Date(guess - (asTz - guess)).toISOString();
}
const fmtTime = (iso: string, tz: string) => new Intl.DateTimeFormat("en-AU", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso)).replace(" ", "").toLowerCase();
const fmtTime24 = (iso: string, tz: string) => local(tz, new Date(iso)).time;
const isDay = (s: unknown) => /^\d{4}-\d\d-\d\d$/.test(String(s || ""));
const isTime = (s: unknown) => /^\d{1,2}:\d\d$/.test(String(s || ""));
const pad = (t: string) => t.length === 4 ? "0" + t : t;

// Repeating Skylike events (same rules as the app).
function occursOn(R: any, startK: string, k: string) {
  const dd = daysBetween(startK, k); if (dd < 0) return false;
  const wd0 = weekday(startK), wd = weekday(k), days = R.days && R.days.length ? R.days : [wd0];
  if (R.freq === "day") return true;
  if (R.freq === "week" || R.freq === "fortnight") return days.includes(wd) && (R.freq === "week" || Math.floor((dd + wd0) / 7) % 2 === 0);
  const d0 = +startK.slice(8, 10), m0 = +startK.slice(5, 7), d = +k.slice(8, 10), m = +k.slice(5, 7);
  if (R.freq === "month") return R.monthBy === "weekday" ? wd === wd0 && Math.ceil(d / 7) === Math.ceil(d0 / 7) : d === d0;
  if (R.freq === "year") return m === m0 && d === d0;
  return false;
}

type H = { id: string; tz: string; members: any[] };
const nameOf = (h: H, id: string) => (h.members.find(m => m.id === id) || {}).name || "";
function who(h: H, name: unknown) {
  const n = String(name || "").trim().toLowerCase(); if (!n) return null;
  return h.members.find(m => m.name.toLowerCase() === n) || h.members.find(m => m.name.toLowerCase().startsWith(n) || n.startsWith(m.name.toLowerCase())) || null;
}
async function listId(h: H, kind: string) {
  const { data } = await admin.from("lists").select("id").eq("household_id", h.id).eq("kind", kind).order("sort").limit(1).maybeSingle();
  return data?.id || null;
}

async function overview(h: H, days: number) {
  const L = local(h.tz), end = addDays(L.key, days);
  const from = zoned(L.key, "00:00", h.tz), to = zoned(end, "00:00", h.tz);
  const [{ data: gc }, { data: le }, { data: lr }] = await Promise.all([
    admin.from("events_cache").select("title,starts_at,ends_at,all_day,location").eq("household_id", h.id).lt("starts_at", to).gt("ends_at", from).order("starts_at").limit(300),
    admin.from("local_events").select("title,starts_at,ends_at,all_day,location,member_ids").eq("household_id", h.id).is("repeat", null).lt("starts_at", to).gt("ends_at", from).limit(300),
    admin.from("local_events").select("title,starts_at,all_day,location,member_ids,repeat").eq("household_id", h.id).not("repeat", "is", null),
  ]);
  const byDay: Record<string, [string, string][]> = {};
  const push = (k: string, e: any) => { if (k >= L.key && k < end) (byDay[k] = byDay[k] || []).push([e.all_day ? "0" : "1" + fmtTime24(e.starts_at, h.tz), line(e)]); };
  const line = (e: any) => `${e.all_day ? "All day" : fmtTime(e.starts_at, h.tz)} ${e.title}${e.location ? " @ " + e.location : ""}${(e.member_ids || []).length ? " (" + e.member_ids.map((id: string) => nameOf(h, id)).filter(Boolean).join(", ") + ")" : ""}`;
  for (const e of [...(gc || []), ...(le || [])]) {
    if (e.all_day) { for (let k = e.starts_at.slice(0, 10); k < e.ends_at.slice(0, 10); k = addDays(k, 1)) push(k, e); }
    else push(local(h.tz, new Date(e.starts_at)).key, e);
  }
  for (const r of lr || []) {
    const sk = r.all_day ? r.starts_at.slice(0, 10) : local(h.tz, new Date(r.starts_at)).key, R = r.repeat;
    for (let k = L.key; k < end; k = addDays(k, 1)) {
      if (!occursOn(R, sk, k) || (R.skip || []).includes(k) || (R.until && k > R.until)) continue;
      push(k, ({ ...r, starts_at: new Date(new Date(r.starts_at).getTime() + daysBetween(sk, k) * 864e5).toISOString() }));
    }
  }
  const calendar = Object.keys(byDay).sort().map(k => `${k} (${new Date(k + "T12:00:00Z").toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" })}): ${byDay[k].sort((x, y) => x[0].localeCompare(y[0])).map(x => x[1]).join("; ")}`);
  const { data: lists } = await admin.from("lists").select("id,kind,name").eq("household_id", h.id);
  const ids = (lists || []).filter((l: any) => l.kind === "todo" || l.kind === "grocery").map((l: any) => l.id);
  const { data: items } = ids.length ? await admin.from("list_items").select("list_id,text,assignee").eq("household_id", h.id).eq("done", false).in("list_id", ids).order("created_at").limit(200) : { data: [] as any[] };
  const kindOf = (id: string) => ((lists || []).find((l: any) => l.id === id) || {}).kind;
  const { data: meals } = await admin.from("meals").select("day,slot,title").eq("household_id", h.id).gte("day", L.key).lt("day", addDays(L.key, 8)).eq("slot", "dinner").order("day");
  const { data: notes } = await admin.from("notes").select("text").eq("household_id", h.id).order("created_at", { ascending: false }).limit(8);
  return {
    today: `${L.key} (${L.weekday}), time ${L.time}, ${h.tz}`,
    people: h.members.map(m => `${m.name} (${m.kind === "kid" ? "kid" : "adult"})`),
    calendar: calendar.length ? calendar : ["Nothing on the calendar"],
    todos: (items || []).filter((i: any) => kindOf(i.list_id) === "todo").map((i: any) => i.text + (i.assignee ? " → " + nameOf(h, i.assignee) : "")),
    groceries: (items || []).filter((i: any) => kindOf(i.list_id) === "grocery").map((i: any) => i.text),
    dinners: (meals || []).map((m: any) => `${m.day}: ${m.title}`),
    notes: (notes || []).map((n: any) => String(n.text).slice(0, 200)),
  };
}

const TOOLS = [
  { name: "get_family_overview", description: "Read the family's Skylike hub: today's date, the people, calendar events for the next few days, open to-dos (with who they're for), the grocery list, planned dinners and sticky notes. Call this first before answering questions or adding things.", inputSchema: { type: "object", properties: { days: { type: "integer", description: "How many days of calendar to include, 1-31 (default 7)" } } } },
  { name: "add_event", description: "Add an event to the family's Skylike calendar (shows on the wall screen and phones, with leave reminders if it has a place). Use real dates (YYYY-MM-DD) in the family's time zone and 24-hour times. Leave start empty for an all-day event; set last_date for something spanning several days.", inputSchema: { type: "object", properties: { title: { type: "string", description: "Short title, e.g. 'Swimming lesson'" }, date: { type: "string", description: "YYYY-MM-DD" }, start: { type: "string", description: "HH:MM, 24-hour; empty = all day" }, end: { type: "string", description: "HH:MM (optional)" }, last_date: { type: "string", description: "YYYY-MM-DD last day, for multi-day all-day events (optional)" }, location: { type: "string" }, who: { type: "string", description: "Family member's name it's for (optional)" }, notes: { type: "string" } }, required: ["title", "date"] } },
  { name: "add_todos", description: "Add one or more to-dos to the family's shared to-do list. Optionally give them to a grown-up by name (they get a phone notification).", inputSchema: { type: "object", properties: { items: { type: "array", items: { type: "string" }, description: "To-do texts" }, who: { type: "string", description: "Adult's name to give them to (optional)" } }, required: ["items"] } },
  { name: "add_groceries", description: "Add items to the family's grocery list (Australian names, e.g. capsicum, mince). Items already on the list are skipped.", inputSchema: { type: "object", properties: { items: { type: "array", items: { type: "string" } } }, required: ["items"] } },
  { name: "plan_dinner", description: "Set the planned dinner for a date. This replaces whatever dinner was planned that night, so only use it when asked.", inputSchema: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD" }, title: { type: "string", description: "e.g. 'Spaghetti bolognese'" } }, required: ["date", "title"] } },
  { name: "add_note", description: "Pin a sticky note on the family board.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
];
const RO = new Set(["get_family_overview"]);
const toolList = TOOLS.map(t => ({ ...t, annotations: { readOnlyHint: RO.has(t.name), destructiveHint: t.name === "plan_dinner", openWorldHint: false } }));
const text = (s: string, isError = false) => ({ content: [{ type: "text", text: s }], ...(isError ? { isError: true } : {}) });

async function callTool(h: H, name: string, a: any) {
  if (name === "get_family_overview") return text(JSON.stringify(await overview(h, Math.min(31, Math.max(1, +a.days || 7))), null, 1));
  if (name === "add_event") {
    const title = String(a.title || "").trim().slice(0, 120), date = String(a.date || "");
    if (!title || !isDay(date)) return text("Need a title and a date as YYYY-MM-DD.", true);
    const w = who(h, a.who), allDay = !isTime(a.start) || isDay(a.last_date);
    let sa: string, ea: string;
    if (allDay) { const last = isDay(a.last_date) && a.last_date > date ? a.last_date : date; sa = date + "T00:00:00Z"; ea = addDays(last, 1) + "T00:00:00Z"; }
    else { sa = zoned(date, pad(a.start), h.tz); ea = isTime(a.end) ? zoned(date, pad(a.end), h.tz) : new Date(Date.parse(sa) + 3600e3).toISOString(); if (Date.parse(ea) < Date.parse(sa)) ea = zoned(addDays(date, 1), pad(a.end), h.tz); else if (ea === sa) ea = new Date(Date.parse(sa) + 3600e3).toISOString(); } // an earlier end is after midnight
    const { error } = await admin.from("local_events").insert({ household_id: h.id, title, starts_at: sa, ends_at: ea, all_day: allDay, location: String(a.location || "").slice(0, 200) || null, notes: String(a.notes || "").slice(0, 1000) || null, member_id: w ? w.id : null, member_ids: w ? [w.id] : [] });
    if (error) return text("Couldn't add it: " + error.message, true);
    return text(`Added "${title}" on ${date}${allDay ? (isDay(a.last_date) && a.last_date > date ? " to " + a.last_date : " (all day)") : " at " + fmtTime(sa, h.tz)}${w ? " for " + w.name : ""}.${a.who && !w ? ` (No family member called ${a.who}, so it's for everyone.)` : ""}`);
  }
  if (name === "add_todos" || name === "add_groceries") {
    const kind = name === "add_todos" ? "todo" : "grocery", lid = await listId(h, kind);
    if (!lid) return text(`This family has no ${kind === "todo" ? "to-do" : "grocery"} list yet.`, true);
    let items = (Array.isArray(a.items) ? a.items : [a.items]).map((s: unknown) => String(s || "").trim()).filter(Boolean).slice(0, 40);
    if (kind === "grocery") {
      const { data: have } = await admin.from("list_items").select("text").eq("list_id", lid).eq("done", false);
      const had = new Set((have || []).map((i: any) => String(i.text).toLowerCase()));
      items = items.filter((t: string) => !had.has(t.toLowerCase()));
    }
    if (!items.length) return text("Nothing new to add (already on the list).");
    const w = kind === "todo" ? who(h, a.who) : null, adult = w && w.kind !== "kid" ? w : null, now = Date.now();
    const rows = items.map((t: string, i: number) => ({ household_id: h.id, list_id: lid, text: t.charAt(0).toUpperCase() + t.slice(1, 200), added_by: null, assignee: adult ? adult.id : null, sort: now / 1000 + i, done: false }));
    const { error } = await admin.from("list_items").insert(rows);
    if (error) return text("Couldn't add them: " + error.message, true);
    return text(`Added ${rows.length} to ${kind === "todo" ? "To do" : "Groceries"}${adult ? " for " + adult.name : ""}: ${rows.map((r: any) => r.text).join(", ")}.`);
  }
  if (name === "plan_dinner") {
    const title = String(a.title || "").trim().slice(0, 120); if (!title || !isDay(a.date)) return text("Need a date (YYYY-MM-DD) and a dinner.", true);
    const { error } = await admin.from("meals").upsert({ household_id: h.id, day: a.date, slot: "dinner", title, url: null, ingredients: [], real: false, double_batch: false, cooked: false, leftovers_of: null, emoji: null, est_cost: null, notes: null }, { onConflict: "household_id,day,slot" });
    if (error) return text("Couldn't plan it: " + error.message, true);
    return text(`Dinner on ${a.date} is now ${title}.`);
  }
  if (name === "add_note") {
    const t = String(a.text || "").trim().slice(0, 400); if (!t) return text("The note is empty.", true);
    const { error } = await admin.from("notes").insert({ household_id: h.id, text: t, color: "yellow", author_id: null });
    if (error) return text("Couldn't pin it: " + error.message, true);
    return text("Note pinned on the family board.");
  }
  return text("Unknown tool: " + name, true);
}

async function household(token: string): Promise<H | null> {
  if (!/^sk_[0-9a-f]{48}$/.test(token)) return null;
  const { data: hp } = await admin.from("household_private").select("household_id").eq("mcp_token", token).maybeSingle();
  if (!hp) return null;
  const [{ data: hh }, { data: members }] = await Promise.all([
    admin.from("households").select("timezone").eq("id", hp.household_id).single(),
    admin.from("members").select("id,name,kind").eq("household_id", hp.household_id).order("sort"),
  ]);
  admin.from("household_private").update({ mcp_used_at: new Date().toISOString() }).eq("household_id", hp.household_id).then(() => {});
  return { id: hp.household_id, tz: hh?.timezone || "Australia/Perth", members: members || [] };
}

async function handle(h: H, msg: any) {
  const { id, method, params } = msg || {};
  if (method === "initialize") return rpcOk(id, { protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "skylike", title: "Skylike family hub", version: "1.0.0" },
    instructions: "Skylike is this family's shared calendar and lists hub (wall screen + phones). Call get_family_overview first to learn today's date, the people and what's on. You can only add things (events, to-dos, groceries, dinners, notes); you can't delete or edit. Confirm with the person before adding several things at once." });
  if (method === "ping") return rpcOk(id, {});
  if (method === "tools/list") return rpcOk(id, { tools: toolList });
  if (method === "tools/call") {
    try { return rpcOk(id, await callTool(h, String(params?.name || ""), params?.arguments || {})); }
    catch (e) { return rpcOk(id, text("Something went wrong: " + String((e as Error).message || e), true)); }
  }
  if (method === "resources/list") return rpcOk(id, { resources: [] });
  if (method === "prompts/list") return rpcOk(id, { prompts: [] });
  if (id === undefined || id === null) return null; // a notification: nothing to say back
  return rpcErr(id, -32601, "Method not found: " + method);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const token = new URL(req.url).pathname.split("/").filter(Boolean).pop() || "";
  const h = await household(token);
  if (!h) return reply({ error: "This Skylike link isn't valid any more. Make a new one in Skylike: Settings → Advanced → Connect an AI." }, 404);
  if (req.method === "GET") return new Response("Skylike connector: add this URL as a custom connector in Claude, ChatGPT or Gemini.", { status: 405, headers: { ...cors, Allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: cors });
  const body = await req.json().catch(() => null);
  if (!body) return reply(rpcErr(null, -32700, "Parse error"), 400);
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(m => handle(h, m)))).filter(Boolean);
    return out.length ? reply(out) : new Response(null, { status: 202, headers: cors });
  }
  const out = await handle(h, body);
  return out ? reply(out) : new Response(null, { status: 202, headers: cors });
});
