// Skylike: outbox. Loads first. A change made without signal is kept on this device and sent, in order, when it's back.
"use strict";
/* Every write goes through skyFetch (01-core gives it to Supabase). When a change to one of these tables can't reach the
   server it is stored here and the app is told it worked, so the screen keeps showing it. Rows carry their own id, so
   sending one twice does no harm. Anything else (sign-in, AI, photos, calendars in Google) still needs signal. */
const OB_KEY = 'skylike:outbox', OB_TABLES = new Set(['list_items', 'lists', 'notes', 'pantry', 'ticks', 'star_ledger', 'local_events', 'meals', 'recipes', 'grocery_spend', 'chores', 'countdowns', 'reminders', 'rewards', 'bring_rules', 'routines']);
const OB_WAIT = 12000, OB_TRIES = 25;
const obList = () => { try { const q = JSON.parse(localStorage.getItem(OB_KEY) || '[]'); return Array.isArray(q) ? q : []; } catch { return []; } };
const obSave = q => { if (q.length) localStorage.setItem(OB_KEY, JSON.stringify(q)); else localStorage.removeItem(OB_KEY); }; // throws when the device is full: the caller then says it wasn't saved
const obMine = () => obList().filter(o => o.hid === S.hid);
// late: it couldn't be sent straight away, so the person is told now and again once it has gone
const obAdd = (op, late = true) => { obSave(obList().concat(Object.assign({id: obId(), hid: S.hid, at: Date.now(), late}, op))); if (typeof saveSnap === 'function') saveSnap(); if (late) obNotice(); };
const obLate = id => { const q = obList(), o = q.find(x => x.id === id); if (o && !o.late) { o.late = true; try { obSave(q); } catch {} } obNotice(); };
const obDrop = id => obSave(obList().filter(o => o.id !== id));
const obId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const obNoSignal = res => [408, 425, 429, 502, 503, 504, 520, 521, 522, 523, 524].includes(res.status);
let obTold = 0;
function obNotice() {
  if (typeof renderRail === 'function') renderRail();
  if (Date.now() - obTold < 10 * 60e3) return; obTold = Date.now();
  setTimeout(() => toast("No signal. It's saved on this device and will send when you're back online.", 4500), 50);
}
async function obTimed(url, init, ms = OB_WAIT) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, Object.assign({}, init, {signal: c.signal})); } finally { clearTimeout(t); }
}
// What can wait: a plain insert, update or delete on one of the tables above (not one that needs the saved row back).
function obOp(url, init) {
  const method = String((init && init.method) || 'GET').toUpperCase(), at = url.indexOf('/rest/v1/');
  if (at < 0 || !['POST', 'PATCH', 'DELETE'].includes(method)) return null;
  const path = url.slice(at), table = path.slice(9).split('?')[0], prefer = new Headers(init.headers || {}).get('prefer') || '';
  if (!OB_TABLES.has(table) || /return=representation/.test(prefer)) return null;
  let body = typeof init.body === 'string' ? init.body : null;
  if (method === 'POST' && body && body[0] === '{') { const row = JSON.parse(body); if (!row.id) { row.id = uid(); body = JSON.stringify(row); } }
  return {method, path, table, prefer, body};
}
const obDone = () => new Response(null, {status: 204});
const obTouched = {}; // when this screen last changed each table, so a refresh already on its way can't put the old rows back
async function skyFetch(input, init) {
  const url = typeof input === 'string' ? input : input.url, op = S.hid ? obOp(url, init) : null;
  if (!op) return /\/rest\/v1\/households\b/.test(url) ? obTimed(url, init) : fetch(input, init);
  obTouched[op.table] = Date.now();
  if (obMine().length) { obAdd(op); obFlush(); return obDone(); } // earlier changes are waiting: keep them in order
  let res;
  try { res = await obTimed(url, Object.assign({}, init, {body: op.body})); } catch (e) { obAdd(op); return obDone(); }
  if (obNoSignal(res) || res.status === 401) { obAdd(op); return obDone(); } // 401: the sign-in is still being renewed
  if (res.ok && typeof saveSnap === 'function') saveSnap();
  return res;
}
// Send what's waiting, oldest first. Stops at the first sign of no signal and tries again later.
let obBusy = null;
const obFlush = () => obBusy || (obBusy = (navigator.locks ? navigator.locks.request('skylike-outbox', obRun) : obRun()).catch(() => ({sent: 0, lost: 0, late: 0})).finally(() => { obBusy = null; }));
async function obRun() {
  let sent = 0, lost = 0, late = 0;
  const gone = op => { sent++; if (op.late) late++; obDrop(op.id); };
  for (;;) {
    const op = obMine()[0]; if (!op) break;
    if (op.kind === 'settings') { const r = await settingsSend(op); if (r === 'wait') { obLate(op.id); break; } if (r === 'ok') gone(op); else { lost++; obDrop(op.id); } continue; }
    const {data} = await sb.auth.getSession(), token = data && data.session && data.session.access_token; if (!token) break;
    const headers = {apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}; if (op.prefer) headers.Prefer = op.prefer;
    let res; try { res = await obTimed(SUPABASE_URL + op.path, {method: op.method, headers, body: op.body}); } catch { break; }
    if (res.ok) { gone(op); continue; }
    if (res.status === 401) break;
    if (obNoSignal(res) || res.status >= 500) { // the server is having a moment: keep it, but not forever
      const n = (op.tries || 0) + 1; if (n < OB_TRIES) { obSave(obList().map(o => o.id === op.id ? Object.assign({}, o, {tries: n}) : o)); break; }
    } else if (op.method === 'POST' && res.status === 409 && ((await res.json().catch(() => ({}))).code === '23505')) { gone(op); continue; } // it did arrive the first time
    lost++; obDrop(op.id);
  }
  if (sent) obTold = 0;
  if (typeof renderRail === 'function') renderRail();
  if (lost) toast(lost === 1 ? "One change made without signal couldn't be saved." : `${lost} changes made without signal couldn't be saved.`, 5000);
  else if (late && !obMine().length) toast(late === 1 ? 'Back online. Your change is saved.' : `Back online. Your ${late} changes are saved.`, 3000);
  return {sent, lost, late};
}
const obHeldTables = () => new Set(obMine().map(o => o.table).filter(Boolean));

/* ---- settings: two screens can change different things without erasing each other ----
   The household's settings are one record. Instead of writing this screen's whole copy over it, work out what changed
   here and apply only that to the newest copy. Lists whose entries have an id (saved places, for example) merge by entry. */
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const byId = x => Array.isArray(x) && x.every(i => isObj(i) && i.id != null);
const same = (a, b) => { if (a === b) return true; if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i])); if (isObj(a) && isObj(b)) { const k = Object.keys(a), l = Object.keys(b); return k.length === l.length && k.every(x => x in b && same(a[x], b[x])); } return false; };
function settingsDiff(a, b, path = []) {
  const out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const p = path.concat(k), x = a[k], y = b[k];
    if (y === undefined) { if (x !== undefined) out.push({p, del: 1}); }
    else if (same(x, y)) continue;
    else if (isObj(y) && Object.keys(y).length && (isObj(x) || x === undefined)) out.push(...settingsDiff(x || {}, y, p));
    else if (byId(y) && (byId(x) || x === undefined) && (y.length || (x || []).length)) {
      const old = x || [];
      old.filter(i => !y.some(j => j.id === i.id)).forEach(i => out.push({p, rm: i.id}));
      y.forEach(j => { if (!same(old.find(i => i.id === j.id), j)) out.push({p, put: j}); });
    } else out.push({p, set: y});
  }
  return out;
}
function settingsApply(settings, ops) {
  const out = JSON.parse(JSON.stringify(settings || {}));
  for (const o of ops) {
    let t = out; for (const k of o.p.slice(0, -1)) t = isObj(t[k]) ? t[k] : (t[k] = {});
    const k = o.p[o.p.length - 1];
    if (o.del) delete t[k];
    else if ('set' in o) t[k] = o.set;
    else { const list = byId(t[k]) ? t[k] : (t[k] = []), id = 'rm' in o ? o.rm : o.put.id, i = list.findIndex(x => x.id === id); if ('rm' in o) { if (i >= 0) list.splice(i, 1); } else if (i >= 0) list[i] = o.put; else list.push(o.put); }
  }
  return out;
}
// this screen's unsent settings, laid over a copy that just arrived
const mySettingsOps = but => obMine().filter(o => o.kind === 'settings' && o.id !== but).flatMap(o => o.ops);
const withMySettings = h => { const ops = mySettingsOps(); return ops.length && h ? Object.assign({}, h, {settings: settingsApply(h.settings, ops)}) : h; };
// 'ok', 'wait' (no signal) or 'no'. The counter (_rev) makes sure nobody else saved between our read and our write.
async function settingsSend({id, ops}) {
  for (let n = 0; n < 5; n++) {
    const got = await sb.from('households').select('settings').eq('id', S.hid).maybeSingle();
    if (got.error) return got.status ? (got.status >= 500 || got.status === 401 ? 'wait' : 'no') : 'wait';
    if (!got.data) return 'no';
    const now = got.data.settings || {}, rev = now._rev, next = settingsApply(now, ops); next._rev = (+rev || 0) + 1;
    let q = sb.from('households').update({settings: next}).eq('id', S.hid); q = rev == null ? q.is('settings->_rev', null) : q.eq('settings->>_rev', String(rev));
    const put = await q.select('id');
    if (put.error) return put.status ? (put.status >= 500 || put.status === 401 ? 'wait' : 'no') : 'wait';
    if (put.data && put.data.length) { if (S.household && S.household.id === S.hid) S.household.settings = settingsApply(next, mySettingsOps(id)); return 'ok'; }
  }
  return 'wait';
}
