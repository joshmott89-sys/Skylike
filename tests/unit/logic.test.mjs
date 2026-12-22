// The parts that decide what gets kept, merged and written. Run with: node --test tests/unit
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm';
import { calendarChanges } from '../../supabase/functions/calendar/changes.js';
import { wallOffset, zoneName } from '../../supabase/functions/calendar/zones.js';
import { simpleRepeat } from '../../supabase/functions/calendar/repeats.js';
const ctx = vm.createContext({ console, URL, Response, Headers, crypto, setTimeout, localStorage: { getItem: () => null }, S: {} });
vm.runInContext(fs.readFileSync(new URL('../../js/00-outbox.js', import.meta.url), 'utf8') + '\n;this.diff = settingsDiff; this.apply = settingsApply; this.obOp = obOp; var uid = () => "new-id";', ctx);
const plain = x => JSON.parse(JSON.stringify(x)), merge = (base, mine, theirs) => plain(ctx.apply(theirs, ctx.diff(base, mine)));

test('two screens adding different saved places keep both', () => {
  const base = { places: [{ id: 'a', name: 'School' }] };
  assert.deepEqual(merge(base, { places: [...base.places, { id: 'b', name: 'Pool' }] }, { places: [...base.places, { id: 'c', name: 'Gym' }] }).places.map(p => p.id), ['a', 'c', 'b']);
});
test('removing a place here keeps one added elsewhere', () => assert.deepEqual(merge({ places: [{ id: 'a' }] }, { places: [] }, { places: [{ id: 'a' }, { id: 'c' }] }).places, [{ id: 'c' }]));
test('different fields of the same group both survive', () => assert.deepEqual(merge({ kitchen: { servings: 4, budget: 0 } }, { kitchen: { servings: 5, budget: 0 } }, { kitchen: { servings: 4, budget: 90, prices: { milk: 3 } } }), { kitchen: { servings: 5, budget: 90, prices: { milk: 3 } } }));
test('a group that is new here does not replace one made elsewhere', () => assert.deepEqual(merge({}, { saver: { on: false } }, { saver: { after: 9 } }), { saver: { after: 9, on: false } }));
test('turning something off (null) and removing a key both stick', () => { assert.deepEqual(merge({ lock: { hash: 'x' }, a: 1 }, { lock: null, a: 1 }, { lock: { hash: 'x' }, a: 1, b: 2 }), { lock: null, a: 1, b: 2 }); assert.deepEqual(merge({ m: { x: 1, y: 2 } }, { m: { y: 2 } }, { m: { x: 1, y: 2, z: 3 } }), { m: { y: 2, z: 3 } }); });
test('the same change twice is harmless, and key order is not a change', () => { const o = ctx.diff({}, { places: [{ id: 'a' }] }); assert.deepEqual(plain(ctx.apply(ctx.apply({}, o), o)), { places: [{ id: 'a' }] }); assert.equal(ctx.diff({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } }).length, 0); });
test('a quick switch back leaves the first value', () => assert.deepEqual(plain(ctx.apply({ t: 1 }, [...ctx.diff({ t: 1 }, { t: 2 }), ...ctx.diff({ t: 2 }, { t: 1 })])), { t: 1 }));
test('only plain writes to family tables can wait', () => {
  const u = t => 'https://x.supabase.co/rest/v1/' + t, op = (t, init) => ctx.obOp(u(t), init);
  assert.equal(op('list_items?id=eq.1', { method: 'PATCH', body: '{"done":true}' }).path, '/rest/v1/list_items?id=eq.1');
  assert.equal(op('list_items?select=*', { method: 'GET' }), null); assert.equal(op('devices', { method: 'POST', body: '{}' }), null);
  assert.equal(op('chores', { method: 'POST', body: '{}', headers: { Prefer: 'return=representation' } }), null);
  assert.equal(JSON.parse(op('star_ledger', { method: 'POST', body: '{"delta":1}' }).body).id, 'new-id');
});

const from = new Date('2026-12-20T00:00:00Z'), to = new Date('2028-01-01T00:00:00Z'), win = { from, to };
const row = (e, o = {}) => ({ calendar_id: 'c1', event_id: e, title: 'Swim', starts_at: '2026-12-24T01:00:00.000Z', ends_at: '2026-12-24T02:00:00.000Z', all_day: false, location: null, ...o });
const kept = (e, o = {}) => ({ id: 'id-' + e, ...row(e, { starts_at: '2026-12-24T01:00:00+00:00', ends_at: '2026-12-24T02:00:00+00:00' }), ...o });
test('calendar: nothing changed, nothing written', () => assert.deepEqual(calendarChanges([row('a'), row('b')], [kept('a'), kept('b')], new Set(['c1']), win), { write: [], remove: [] }));
test('calendar: writes only the new and the changed', () => assert.deepEqual(calendarChanges([row('a'), row('b', { title: 'Swimming' }), row('n')], [kept('a'), kept('b')], new Set(['c1']), win).write.map(r => r.event_id), ['b', 'n']));
test('calendar: removes what is gone, but not from a calendar that did not answer', () => { assert.deepEqual(calendarChanges([], [kept('a')], new Set(['c1']), win).remove, ['id-a']); assert.deepEqual(calendarChanges([], [kept('a')], new Set(), win).remove, []); });
test('calendar: the same event twice is written once, and older events are left alone', () => { assert.equal(calendarChanges([row('a'), row('a')], [], new Set(['c1']), win).write.length, 1); assert.deepEqual(calendarChanges([], [kept('a', { starts_at: '2026-12-01T00:00:00Z' })], new Set(['c1']), win).remove, []); });

test('time zones: Perth all year, Sydney with and without daylight saving, and the hour that happens twice', () => {
  const h = (tz, ...t) => wallOffset(tz, Date.UTC(...t)) / 3600;
  assert.deepEqual([h('Australia/Perth', 2027, 0, 5, 9), h('Australia/Perth', 2027, 6, 5, 9), h('Australia/Sydney', 2027, 0, 5, 9), h('Australia/Sydney', 2027, 6, 5, 9)], [8, 8, 11, 10]);
  assert.deepEqual([h('Australia/Sydney', 2027, 3, 4, 1), h('Australia/Sydney', 2027, 3, 4, 2, 30), h('Australia/Sydney', 2027, 3, 4, 4), h('Australia/Sydney', 2027, 9, 3, 1), h('Australia/Sydney', 2027, 9, 3, 4)], [11, 11, 10, 10, 11]);
});
test('time zones: a proper name, with or without a path in front, and nothing else', () => assert.deepEqual(['Australia/Perth', '/example.org/20240101_1/Australia/Perth', 'W. Australia Standard Time', 'Nowhere/Land', '', null].map(zoneName), ['Australia/Perth', 'Australia/Perth', '', '', '', '']));
test('repeat rules: kept when Skylike can say the same thing, listed date by date when it cannot', () => {
  const r = (freq, parts = {}, o = {}, until = '') => simpleRepeat({ freq, parts, interval: 1, ...o }, '2027-02-02', until); // a Tuesday, the first of its month
  assert.deepEqual(r('WEEKLY'), { freq: 'week', days: [2] }); assert.deepEqual(r('WEEKLY', { BYDAY: ['TH', 'TU'] }, {}, '2027-04-08'), { freq: 'week', days: [2, 4], until: '2027-04-08' });
  assert.deepEqual(r('WEEKLY', {}, { interval: 2, count: 5 }), { freq: 'fortnight', days: [2], count: 5 }); assert.deepEqual(r('MONTHLY', { BYDAY: ['1TU'] }), { freq: 'month', by: 'weekday' }); assert.deepEqual(r('MONTHLY'), { freq: 'month', by: 'date' }); assert.deepEqual(r('YEARLY', { BYMONTH: [2] }), { freq: 'year' });
  for (const x of [r('WEEKLY', {}, { interval: 3 }), r('MONTHLY', { BYDAY: ['-1TU'] }), r('WEEKLY', { BYDAY: ['MO'] }), r('WEEKLY', { BYDAY: ['TU', 'SU'] }, { interval: 2 }), r('DAILY', { BYHOUR: [9] }), r('MONTHLY', { BYDAY: ['TU'], BYSETPOS: [1] }), r('WEEKLY', {}, { count: 1 })]) assert.equal(x, null);
});
