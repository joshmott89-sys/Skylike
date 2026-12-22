// A small stand-in for the database, sign-in and live updates, so tests never touch the real one.
// It copies the parts that matter here: rows are filtered like the real API, a repeated id is refused, and a deletion is
// announced with only the row's id, never to a listener that filters by family (which is what the real server does).
const uuid = () => crypto.randomUUID();
export function fakeSupabase(seed = {}) {
  const T = structuredClone(seed), log = [], socks = new Set();
  const table = t => (T[t] = T[t] || []);
  const val = v => v === undefined ? null : v, get = (r, col) => { const p = col.split(/->>?/); let x = r[p[0]]; for (const k of p.slice(1)) x = x == null ? null : x[k]; return val(x); };
  const cmp = (a, b) => { const n = [a, b].map(x => /^\d{4}-\d\d-\d\dT/.test(x) ? Date.parse(x) : x); return n[0] < n[1] ? -1 : n[0] > n[1] ? 1 : 0; };
  const test = (r, col, expr) => { let not = false; if (expr.startsWith('not.')) { not = true; expr = expr.slice(4); } const i = expr.indexOf('.'), op = expr.slice(0, i), v = expr.slice(i + 1), x = get(r, col);
    const ok = op === 'eq' ? String(x) === v : op === 'neq' ? String(x) !== v : op === 'is' ? (v === 'null' ? x === null : String(x) === v) : op === 'in' ? v.slice(1, -1).split(',').map(s => s.replace(/^"|"$/g, '')).includes(String(x)) : op === 'like' ? new RegExp('^' + v.replace(/[*%]/g, '.*') + '$').test(String(x)) : op === 'gte' ? cmp(x, v) >= 0 : op === 'gt' ? cmp(x, v) > 0 : op === 'lte' ? cmp(x, v) <= 0 : op === 'lt' ? cmp(x, v) < 0 : true; return not ? !ok : ok; };
  const SKIP = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
  const filter = q => r => [...q].every(([k, v]) => SKIP.has(k) ? true : k === 'or' ? v.slice(1, -1).split(/,(?![^(]*\))/).some(p => { const i = p.indexOf('.'); return test(r, p.slice(0, i), p.slice(i + 1)); }) : test(r, k, v));
  const tell = (type, t, row, old) => socks.forEach(s => s.change(type, t, row, old));
  const api = {
    T, log, table, fail: null, // fail: null | 'offline' | a status number
    insert(t, row) { const r = { id: uuid(), created_at: new Date().toISOString(), ...row }; table(t).push(r); tell('INSERT', t, r); return r; },
    remove(t, id) { T[t] = table(t).filter(r => r.id !== id); tell('DELETE', t, null, { id }); },
    // returns null for "no signal"
    async handle(method, href, headers = {}, body = '') {
      const u = new URL(href); if (api.fail === 'offline') return null;
      const J = (s, b, h = {}) => ({ status: s, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*', ...h }, body: b === undefined ? '' : JSON.stringify(b) });
      if (method === 'OPTIONS') return J(200, {});
      if (u.pathname.startsWith('/auth/')) return u.pathname.endsWith('/token') ? J(200, api.session()) : J(200, api.session().user);
      if (u.pathname.startsWith('/functions/')) { log.push({ method, fn: u.pathname.split('/').pop(), body }); return J(200, { ok: true }); }
      if (api.fail) return J(api.fail, { message: 'busy' });
      if (u.pathname.startsWith('/rest/v1/rpc/')) return J(200, u.pathname.endsWith('calendar_status') ? [{ connected: true, last_sync_at: new Date().toISOString() }] : null);
      const t = u.pathname.slice('/rest/v1/'.length), prefer = headers.prefer || '', back = /return=representation/.test(prefer), one = /vnd.pgrst.object/.test(headers.accept || ''), hit = filter(u.searchParams);
      const out = rows => one ? (rows.length === 1 ? J(200, rows[0]) : J(406, { code: 'PGRST116', message: 'no rows', details: `Results contain ${rows.length} rows` })) : J(200, rows);
      if (method === 'GET' || method === 'HEAD') { const [a, b] = (headers.range || '').split('-').map(Number), off = +u.searchParams.get('offset') || 0, lim = +u.searchParams.get('limit') || 1000; let rows = table(t).filter(hit); rows = headers.range ? rows.slice(a, b + 1) : rows.slice(off, off + lim); return out(structuredClone(rows)); }
      log.push({ method, t, q: u.search, body });
      if (method === 'POST') {
        const rows = [].concat(JSON.parse(body)), keys = (u.searchParams.get('on_conflict') || 'id').split(','), up = /resolution=merge-duplicates/.test(prefer), done = [];
        for (const row of rows) { const old = table(t).find(r => keys.every(k => String(r[k]) === String(row[k])) && row[keys[0]] !== undefined);
          if (old && !up) return J(409, { code: '23505', message: 'duplicate key' });
          if (old) { Object.assign(old, row); done.push(old); tell('UPDATE', t, old); } else done.push(api.insert(t, row)); }
        return back ? out(done) : J(201);
      }
      const rows = table(t).filter(hit);
      if (method === 'PATCH') { const p = JSON.parse(body); rows.forEach(r => { Object.assign(r, structuredClone(p)); tell('UPDATE', t, r); }); return back ? out(rows) : J(204); }
      if (method === 'DELETE') { T[t] = table(t).filter(r => !rows.includes(r)); rows.forEach(r => tell('DELETE', t, null, { id: r.id })); return back ? out(rows) : J(204); }
      return J(405, {});
    },
    session: () => { const exp = Math.floor(Date.now() / 1000) + 3600, b = o => Buffer.from(JSON.stringify(o)).toString('base64url'), user = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'sample@example.com' };
      return { access_token: `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub: 'u1', exp, role: 'authenticated' })}.${Buffer.from('sig').toString('base64url')}`, refresh_token: 'r1', token_type: 'bearer', expires_in: 3600, expires_at: exp, user }; },
    // one live connection, speaking just enough of the realtime protocol
    socket(send) {
      const binds = new Map(); let n = 0;
      const s = {
        message(raw) { const m = JSON.parse(raw), reply = (response = {}) => send(JSON.stringify({ topic: m.topic, event: 'phx_reply', payload: { status: 'ok', response }, ref: m.ref }));
          if (m.event === 'phx_join') { const L = ((m.payload.config || {}).postgres_changes || []).map(c => ({ ...c, id: ++n })); binds.set(m.topic, L); reply({ postgres_changes: L }); setTimeout(() => send(JSON.stringify({ topic: m.topic, event: 'system', payload: { status: 'ok', extension: 'postgres_changes', message: 'Subscribed to PostgreSQL', channel: m.topic }, ref: null })), 5); } else reply(); },
        change(type, t, row, old) { for (const [topic, L] of binds) { const ids = L.filter(b => b.table === t && (b.event === '*' || b.event === type)).filter(b => { if (!b.filter) return true; if (type === 'DELETE') return false; const [c, e] = b.filter.split(/=(.*)/); return test(row, c, e); }).map(b => b.id); if (!ids.length) continue;
          const columns = Object.keys(row || old).map(name => ({ name, type: 'text' })); // the app parses values by column type; text leaves them as they are
          send(JSON.stringify({ topic, event: 'postgres_changes', payload: { ids, data: { schema: 'public', table: t, type, commit_timestamp: new Date().toISOString(), columns, errors: null, ...(row ? { record: row } : {}), ...(type === 'DELETE' ? { old_record: old } : type === 'UPDATE' ? { old_record: { id: row.id } } : {}) } }, ref: null })); } },
        close() { socks.delete(s); }
      };
      socks.add(s); return s;
    }
  };
  return api;
}
export const HID = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222';
export function sampleFamily(day) {
  const h = household_id => ({ household_id }), at = t => `${day}T${t}:00+08:00`;
  return { households: [{ id: HID, name: 'Sample', timezone: 'Australia/Perth', join_code: 'SAMPLE', settings: { places: [{ id: 'p1', name: 'School', emoji: '🏫', address: '' }], kitchen: { servings: 4 } } }],
    memberships: [{ household_id: HID, user_id: 'u1', role: 'owner' }],
    members: [{ id: 'm1', ...h(HID), name: 'Alex', kind: 'adult', color: '#2F7BB5', home_view: 'family', user_id: 'u1', sort: 0 }, { id: 'm2', ...h(HID), name: 'Sam', kind: 'adult', color: '#7B5EA7', home_view: 'family', sort: 1 }, { id: 'm3', ...h(HID), name: 'Ruby', kind: 'kid', color: '#D49A12', home_view: 'family', emoji: '🐨', sort: 2 }],
    lists: [{ id: 'l1', ...h(HID), name: 'Groceries', kind: 'grocery', sort: 0 }, { id: 'l2', ...h(HID), name: 'To do', kind: 'todo', sort: 1 }],
    list_items: [{ id: 'i1', ...h(HID), list_id: 'l1', text: 'Milk', done: false, sort: 1 }, { id: 'i2', ...h(HID), list_id: 'l1', text: 'Bananas', done: false, sort: 2 }, { id: 'i3', ...h(HID), list_id: 'l2', text: 'Book car service', done: false, sort: 3, assignee: 'm2' }],
    notes: [{ id: 'n1', ...h(HID), text: 'Plumber on Thursday', color: 'sand', author_id: 'm2', pinned: false, created_at: at('07:00') }],
    calendars: [{ id: 'c1', ...h(HID), google_id: 'ics:a', name: 'Family', enabled: true, member_id: null }],
    events_cache: [{ id: 'e1', ...h(HID), calendar_id: 'ics:a', event_id: 'dentist@1', title: 'Dentist', starts_at: at('15:00'), ends_at: at('15:30'), all_day: false }],
    pantry: [{ id: 'f1', ...h(HID), name: 'Milk', place: 'fridge', low: false, out: false, leftover: false }, { id: 'f2', ...h(HID), name: 'Eggs', place: 'fridge', qty: '6', low: false, out: false, leftover: false }, { id: 'f3', ...h(HID), name: 'Flour', place: 'pantry', low: false, out: false, leftover: false }],
    meals: [{ id: 'd1', ...h(HID), day, slot: 'dinner', title: 'Pancakes', cooked: false, ingredients: [{ name: 'Milk' }, { name: 'Eggs' }, { name: 'Flour' }] }],
    chores: [{ id: 'j1', ...h(HID), title: 'Pack away toys', emoji: '🧸', stars: 1, days: [0, 1, 2, 3, 4, 5, 6], sort: 0 }], ticks: [], star_balances: [] };
}
