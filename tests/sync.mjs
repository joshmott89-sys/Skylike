// Live updates, no signal, opening without internet, settings from two screens, and Undo, against the stand-in database.
// Runs the real app, signed in. Starts its own web server so it can "lose the internet".
import { chromium } from 'playwright';
import http from 'http'; import fs from 'fs'; import path from 'path';
import { fakeSupabase, sampleFamily, HID, OTHER } from './fake-supabase.mjs';
const ROOT = process.env.ROOT || new URL('..', import.meta.url).pathname, TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', webmanifest: 'application/manifest+json' };
let siteDown = false, version = null; const sockets = new Set();
const site = http.createServer((q, r) => { if (siteDown) return q.socket.destroy(); let f = decodeURIComponent(q.url.split('?')[0]); if (f.endsWith('/')) f += 'index.html';
  fs.readFile(path.join(ROOT, f), (e, d) => { if (e) { r.writeHead(404); return r.end(); } if (version && f === '/index.html') d = Buffer.from(String(d).replace(/const APP_VERSION = '[^']+'/, `const APP_VERSION = '${version}'`)); r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'text/plain', 'cache-control': 'no-cache' }); r.end(d); }); });
site.on('connection', s => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
await new Promise(r => site.listen(0, r)); const BASE = `http://localhost:${site.address().port}/`;
const dropSite = on => { siteDown = on; if (on) sockets.forEach(s => s.destroy()); };
const fails = []; const check = (ok, what, extra = '') => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ' ' + extra}`); };
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth' }).format(new Date());
const b = await chromium.launch(); const SB = 'https://sroxxxuurhdugvfmwwyw.supabase.co';

async function device(db, { kind = 'tablet', view = 'lists', sw = false, w = 1180, h = 820 } = {}) {
  const c = await b.newContext({ viewport: { width: w, height: h }, timezoneId: 'Australia/Perth', serviceWorkers: sw ? 'allow' : 'block' }), D = { c, off: false, errs: [], socks: new Set() };
  await c.addInitScript(([s, kind, hid]) => { if (localStorage.getItem('seeded')) return; localStorage.setItem('seeded', '1'); localStorage.setItem('skylike-auth', JSON.stringify(s)); for (const [k, v] of Object.entries({ hid, deviceKind: kind, deviceSetup: 1, toured: 1, briefHide: new Date().toISOString().slice(0, 10), pushOff: true })) localStorage.setItem('skylike:' + k, JSON.stringify(v)); }, [db.session(), kind, HID]);
  await c.route(/open-meteo|photon|nominatim|osrm/, r => r.fulfill({ body: '{}', contentType: 'application/json' }));
  await c.route(SB + '/**', async r => { const q = r.request(), res = D.off ? null : await db.handle(q.method(), q.url(), q.headers(), q.postData() || ''); return res ? r.fulfill(res) : r.abort('internetdisconnected'); });
  await c.routeWebSocket(/supabase\.co\/realtime/, ws => { if (D.off) return ws.close(); const s = db.socket(m => ws.send(m)); D.socks.add(ws); ws.onMessage(m => s.message(m)); ws.onClose(() => { s.close(); D.socks.delete(ws); }); });
  D.open = async (q = '') => { const p = D.p = await c.newPage(); p.on('pageerror', e => { D.errs.push(e.message); console.log('page error:', String(e.stack).split('\n').slice(0, 5).join(' < ')); }); p.on('dialog', d => d.accept()); p.on('console', m => { if (m.type() === 'warning') console.log('warn:', m.text().slice(0, 700)); }); await p.goto(BASE + '?view=' + view + q).catch(e => console.log('open said:', e.message.split('\n')[0])); // when the saved copy opens instead, Playwright still reports the failed download
    await p.waitForSelector('#main', { timeout: 15000 }); return p; };
  D.live = () => D.p.waitForFunction(() => S.realtime === 'live' && S.lastData, null, { timeout: 15000 });
  D.lose = () => { D.off = true; D.socks.forEach(s => s.close()); D.socks.clear(); }; D.regain = async () => { D.off = false; await D.p.evaluate(() => window.dispatchEvent(new Event('online'))); };
  D.until = (fn, arg) => D.p.waitForFunction(fn, arg, { timeout: 8000 }).then(() => true, () => false);
  await D.open(); await D.live(); return D;
}
const settle = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await settle(60); } return false; };

const parts = {
  async live() { // 1. deletions, additions and changes reach every screen
    const db = fakeSupabase(sampleFamily(day)), wall = await device(db, { view: 'notes' }), phone = await device(db, { kind: 'phone', view: 'notes', w: 412, h: 915 });
    await phone.p.click('.note .x'); check(await wall.until(() => !S.notes.length && !document.querySelector('.note')), 'a note deleted on the phone leaves the wall');
    await phone.p.click('.toast.undo button'); check(await wall.until(() => S.notes.length === 1), 'Undo brings the note back on both'); check(await waitFor(() => db.table('notes').length === 1 && db.table('notes')[0].text === 'Plumber on Thursday' && db.table('notes')[0].pinned === false), 'and it is saved again, word for word');
    db.remove('events_cache', 'e1'); check(await wall.until(() => !S.events.length), 'a deleted event leaves the wall'); db.insert('ticks', { id: 't1', household_id: HID, member_id: 'm3', kind: 'chore', ref: 'j1', day, stars: 1 }); check(await wall.until(() => S.ticks.length === 1), "a kids' tick arrives"); db.remove('ticks', 't1'); check(await wall.until(() => !S.ticks.length), "an unticked kids' job clears on the wall");
    const n = await wall.p.evaluate(() => JSON.stringify([S.items.length, S.lists.length])); db.insert('list_items', { id: 'other1', household_id: OTHER, list_id: 'x', text: 'not ours' }); db.remove('list_items', 'other1'); await settle(300); check(n === await wall.p.evaluate(() => JSON.stringify([S.items.length, S.lists.length])), "another family's changes do nothing here");
    check(!wall.errs.length && !phone.errs.length, 'no errors', [...wall.errs, ...phone.errs].join('; '));
  },
  async nosignal() { // 2. changes made without signal are kept, survive closing the app, and arrive in order, once
    const db = fakeSupabase(sampleFamily(day)), phone = await device(db, { kind: 'phone', w: 412, h: 915 }), p = phone.p;
    phone.lose(); await p.click('[data-act="toggle-item"][data-id="i1"]'); await p.fill('#list-add', 'Coffee'); await p.press('#list-add', 'Enter'); await p.click('[data-act="del-item"][data-id="i2"]');
    check(await phone.until(() => obMine().length >= 3), 'three changes wait on the phone'); check(await p.evaluate(() => [...document.querySelectorAll('.toast')].some(t => /saved on this device/.test(t.textContent))), 'it says they are saved on the device'); check(!db.table('list_items').find(i => i.id === 'i1').done, 'nothing has reached the server yet');
    await p.reload(); await p.waitForSelector('#main', { timeout: 8000 }).catch(async e => { console.log('after reload:', await p.evaluate(() => JSON.stringify({ hid: S.hid, session: !!S.session, home: !!S.household, body: document.body.innerText.slice(0, 200) }))); throw e; }); check(await phone.until(() => S.items.find(i => i.id === 'i1')?.done && S.items.some(i => i.text === 'Coffee') && !S.items.some(i => i.id === 'i2')), 'still there after closing and opening, with no signal');
    await phone.regain(); check(await waitFor(() => { const L = db.table('list_items'); return L.find(i => i.id === 'i1').done && L.filter(i => i.text === 'Coffee').length === 1 && !L.some(i => i.id === 'i2'); }), 'all three arrive when the signal is back');
    check(await phone.until(() => !obMine().length && S.items.find(i => i.id === 'i1').done), 'and the tick does not undo itself');
    // the answer got lost, so it is sent twice: still one row
    const r = await p.evaluate(async () => { obAdd({ method: 'POST', path: '/rest/v1/notes', table: 'notes', prefer: '', body: JSON.stringify({ id: 'dup', household_id: S.hid, text: 'x', color: 'sand' }) }, false); await obFlush(); obAdd({ method: 'POST', path: '/rest/v1/notes', table: 'notes', prefer: '', body: JSON.stringify({ id: 'dup', household_id: S.hid, text: 'x', color: 'sand' }) }, false); return obFlush(); });
    check(r.sent === 1 && !r.lost && db.table('notes').filter(n => n.id === 'dup').length === 1, 'sent twice, saved once');
    db.fail = 503; await p.evaluate(() => A['toggle-item']({ dataset: { id: 'i1' } })); check(await phone.until(() => obMine().length === 1), 'a busy server: the change waits'); db.fail = null; await p.evaluate(() => obFlush()); check(await waitFor(() => !db.table('list_items').find(i => i.id === 'i1').done), 'then arrives');
    check(!phone.errs.length, 'no errors', phone.errs.join('; '));
  },
  async wall() { // 3. a week of taps across tables with no signal, then what the kids' stars and pantry look like
    const db = fakeSupabase(sampleFamily(day)), t = await device(db, { view: 'kids' }), p = t.p; t.lose();
    await p.click('[data-act="kid-chore"]'); await p.evaluate(() => { A['star-adj']({ dataset: { id: 'm3', d: '1' } }); saveLocalEvent({ id: uid(), _new: true, title: 'Picnic', starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 36e5).toISOString(), member_ids: [] }); A['pantry-low']({ dataset: { id: 'f1' } }); });
    check(await t.until(() => obMine().length === 4), 'a tick, a star, an event and a fridge item wait', await p.evaluate(() => obMine().length)); check(await p.evaluate(() => /4 to send/.test(document.querySelector('.syncdot').textContent)), 'the wall says how many are waiting');
    await t.regain(); check(await waitFor(() => db.table('ticks').length === 1 && db.table('star_ledger').length === 1 && db.table('local_events').length === 1 && db.table('pantry')[0].low === true), 'all four arrive'); check(await t.until(() => document.querySelector('.syncdot').textContent.trim() === 'Live'), 'and it says Live again');
  },
  async settings() { // 4. two screens changing settings at once
    const db = fakeSupabase(sampleFamily(day)), a = await device(db), z = await device(db); z.lose();
    await z.p.evaluate(() => { saveSettings({ places: settings().places.concat({ id: 'p3', name: 'Gym' }) }, true); }); await a.p.evaluate(() => saveSettings({ places: settings().places.concat({ id: 'p2', name: 'Pool' }), kitchen: { ...kset(), budget: 90 } }, true)); await z.p.evaluate(() => { saveSettings({ kitchen: { ...kset(), servings: 5 } }, true); }); await z.regain();
    const s = () => db.table('households')[0].settings; check(await waitFor(() => s().places.length === 3 && s().kitchen.servings === 5 && s().kitchen.budget === 90), 'both saved places, the servings and the budget all survive', JSON.stringify(s()));
    check(await a.until(() => settings().places.length === 3 && settings().kitchen.servings === 5) && await z.until(() => settings().places.length === 3 && settings().kitchen.budget === 90), 'and both screens show them all');
    await Promise.all([a.p.evaluate(() => saveSettings({ idleReturn: 7 }, true)), z.p.evaluate(() => saveSettings({ leaveBuffer: 21 }, true))]); check(s().idleReturn === 7 && s().leaveBuffer === 21, 'the same moment: both kept');
  },
  async offline() { // 5. opens without internet, the 3am refresh, and a new version still gets through
    const db = fakeSupabase(sampleFamily(day)), t = await device(db, { sw: true }); await t.p.waitForFunction(async () => { const c = await caches.open('skylike-now'); return !!(await c.match(new URL('set', location.origin + '/').href)); }, null, { timeout: 20000 });
    await t.p.evaluate(() => { const s = JSON.parse(localStorage.getItem('skylike-auth')); s.expires_at = 1; localStorage.setItem('skylike-auth', JSON.stringify(s)); }); // the hour-long pass has run out too
    console.log('dbg', await t.p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); const o = { ctl: !!navigator.serviceWorker.controller, act: r && r.active && r.active.state, scope: r && r.scope, isSecure: isSecureContext }; for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).length; return JSON.stringify(o); }));
    t.lose(); dropSite(true); console.log('dbg fetch', await t.p.evaluate(() => fetch('./').then(r => r.status + ' ' + r.url, e => e.message))); console.log('dbg reload', await t.p.reload().then(r => 'ok ' + (r && r.fromServiceWorker()), e => e.message.split('\n')[0]), await t.p.evaluate(() => document.title + '|' + location.href).catch(e => e.message)); { const x = await t.c.newPage(); console.log('dbg new page', await x.goto(BASE).then(r => 'ok ' + (r && r.fromServiceWorker()), e => e.message.split('\n')[0]), await x.evaluate(() => document.title + '|' + location.href)); await x.close(); }
    await t.p.close(); let p = await t.open(); check(await t.until(() => S.items.length === 3 && S.pantry.length === 3 && S.meals.length === 1), 'opens with no internet, with the lists, fridge and dinners'); check(await p.evaluate(() => document.fonts.ready.then(() => document.fonts.check('16px Nunito'))) && await p.evaluate(() => getComputedStyle(document.querySelector('.rail')).display !== 'none' && document.querySelector('.rail').getBoundingClientRect().width > 80), 'and looks right');
    await p.click('[data-act="toggle-item"][data-id="i1"]'); check(await t.until(() => obMine().length === 1), 'a tick waits');
    await p.evaluate(() => { window._here = 1; return nightReload(); }); check(await p.evaluate(() => window._here === 1), '3am with the wifi down: the screen stays as it was');
    dropSite(false); await t.regain(); check(await waitFor(() => db.table('list_items')[0].done), 'the tick arrives when the internet is back'); version = '99.1-0001'; await Promise.all([p.waitForNavigation(), p.evaluate(() => { nightReload(); })]); await p.waitForSelector('#main'); check(await p.evaluate(() => APP_VERSION) === '99.1-0001', '3am with wifi: refreshes to the newest version'); version = null;
    check(!t.errs.length, 'no errors', t.errs.join('; '));
  },
  async kitchen() { // 6. cooked, unticked, Undo
    const db = fakeSupabase(sampleFamily(day)), t = await device(db, { view: 'meals' }), p = t.p; await p.evaluate(k => A['meal-cooked']({ dataset: { k } }), day);
    check(await waitFor(() => db.table('pantry').length === 3 && db.table('pantry').every(x => x.low)), 'cooking pancakes marks milk, eggs and flour low, and removes nothing', JSON.stringify(db.table('pantry').map(x => [x.name, x.low]))); await p.evaluate(k => A['meal-cooked']({ dataset: { k } }), day); check(await waitFor(() => db.table('pantry').every(x => !x.low)), 'unticking puts them back');
    await p.evaluate(() => { closeSheet(); A['del-row']({ dataset: { table: 'pantry', id: 'f1' } }); }); check(await waitFor(() => db.table('pantry').length === 2), 'one tap removes a fridge item'); await p.click('.toast.undo button'); check(await waitFor(() => db.table('pantry').some(x => x.id === 'f1' && x.name === 'Milk')), 'Undo puts it back');
    await p.evaluate(() => { S.view = 'lists'; S.listId = 'l2'; render(); }); await p.click('[data-act="del-item"][data-id="i3"]'); await waitFor(() => db.table('list_items').length === 2); db.log.length = 0; await p.click('.toast.undo button'); await waitFor(() => db.table('list_items').some(i => i.id === 'i3' && !i.done)); const w = db.log.filter(x => x.t === 'list_items'); check(w.length === 2 && JSON.parse(w[0].body)[0].done === true && JSON.parse(w[1].body).done === false, "a to-do given to someone comes back without a second notification", JSON.stringify(w));
  },
  async events() { // 7. late and long events, the repeat note, House hidden
    const db = fakeSupabase(sampleFamily(day)), t = await device(db, { view: 'calendar' }), p = t.p, add = async (start, end) => { await p.evaluate(() => { closeSheet(); eventForm(null); }); await p.fill('#ev-title', 'Party'); await p.evaluate(([s, e]) => { const f = document.querySelector('form.evform'); f.calendar.value = 'skylike'; f.start.value = s; f.end.value = e; f.end.dispatchEvent(new Event('change', { bubbles: true })); }, [start, end]); const hint = await p.evaluate(() => { const h = document.querySelector('.evnext'); return h.hidden ? '' : h.textContent; }); const n = db.table('local_events').length; await p.click('form.evform button.btn:not([type=button])'); await waitFor(() => db.table('local_events').length > n); const e = db.table('local_events').at(-1); return [hint, (Date.parse(e.ends_at) - Date.parse(e.starts_at)) / 36e5]; };
    let r = await add('20:00', '01:00'); check(r[1] === 5 && r[0] === 'Ends 1am the next day', '8 pm to 1 am is saved as five hours, and says so', r.join()); r = await add('10:00', '11:30'); check(r[1] === 1.5 && r[0] === '', 'an ordinary event is unchanged', r.join()); r = await add('10:00', '10:00'); check(r[1] === 1, 'the same time twice is an hour', r.join());
    const shown = await p.evaluate(() => { const k = dayKey(new Date()), D = n => addDaysKey(k, n), ev = (id, a, b) => ({ id, household_id: S.hid, title: id, starts_at: a, ends_at: b, all_day: false, member_ids: [] }); S.localEvents = [ev('camp', zonedISO(D(1), '09:00'), zonedISO(D(3), '14:00')), ev('party', zonedISO(D(1), '20:00'), zonedISO(D(2), '01:00')), ev('shift', zonedISO(D(1), '22:00'), zonedISO(D(2), '07:00')), ev('midnight', zonedISO(D(1), '20:00'), zonedISO(D(2), '00:00'))]; return [1, 2, 3, 4].map(n => eventsOnKey(D(n)).map(e => e.title).sort()); });
    check(JSON.stringify(shown) === JSON.stringify([['camp', 'midnight', 'party', 'shift'], ['camp (day 2 of 3)', 'shift (until 7:00am)'], ['camp (until 2:00pm)'], []]), 'a three-day event shows on all three days, a late party only on its night', JSON.stringify(shown));
    const edited = await p.evaluate(async () => { eventForm(evById('L-camp')); const f = document.querySelector('form.evform'), l = f.querySelector('.evlast'); const seen = !l.hidden; f.title.value = 'camp'; await F['ev-save'](f); return [seen, (Date.parse(rowOfLocalId('L-camp').ends_at) - Date.parse(rowOfLocalId('L-camp').starts_at)) / 36e5]; }); check(edited[0] && edited[1] === 53, 'editing a three-day event keeps it three days', edited.join());
    const note = await p.evaluate(() => { S.calendars.push({ id: 'c2', google_id: 'two', name: 'Two', enabled: true }); const mk = (id, n) => ({ id, calendar_id: 'two', event_id: 'swim@' + n, title: 'Swim', starts_at: new Date(Date.now() + n * 864e5).toISOString(), ends_at: new Date(Date.now() + n * 864e5 + 36e5).toISOString(), all_day: false }); S.events.push(mk('s1', 1), mk('s2', 8), { ...mk('o1', 3), event_id: 'once@3' }); const has = id => { eventForm(evById(id)); return !!document.querySelector('.evonly'); }; return [has('s1'), has('o1')]; }); check(note[0] && !note[1], 'editing one date of a repeating event says so, and a one-off does not', note.join());
    check(await p.evaluate(() => !document.querySelector('[data-view="house"]') && !V.house), 'House is hidden'); check(!t.errs.length, 'no errors', t.errs.join('; '));
  }
};
const pick = process.argv.slice(2);
await Promise.all(Object.entries(parts).filter(([n]) => !pick.length || pick.includes(n)).filter(([n]) => n !== 'offline').map(async ([n, f]) => { try { await f(); } catch (e) { check(false, `${n} stopped: ${e.message.split('\n')[0]}`); } }));
if (!pick.length || pick.includes('offline')) { try { await parts.offline(); } catch (e) { check(false, `offline stopped: ${e.message.split('\n')[0]}`); } } // on its own: it takes the web server down
await b.close(); site.close(); sockets.forEach(s => s.destroy());
console.log(fails.length ? `\n${fails.length} check(s) failed` : '\nALL CLEAN'); process.exit(fails.length ? 1 : 0);
