// Before/after pictures: runs the same screens, with the same sample data and clock, on the live version and this one,
// then reports what moved. Expects the live version on :8081 and this one on :8080 (the workflow starts both).
// Pictures are printed to the log between SHOT and SHOTEND lines, because that is where they get read from.
import { chromium } from 'playwright';
import sharp from 'sharp';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import fs from 'fs';
const ONLY = (process.env.SIZES || 'ipad,android,phone,iphone').split(',');
const SIZES = { ipad: [1180, 820, 'Wall iPad'], android: [1280, 800, 'Android tablet'], phone: [412, 915, 'Pixel phone'], iphone: [390, 844, 'iPhone'] };
const VIEWS = [
  ['home', 'view=family'], ['focus', 'view=focus'], ['planner', 'view=planner'], ['kids', 'view=kids'],
  ['cal-day', 'view=calendar', { calMode: 'day' }], ['cal-week', 'view=calendar', { calMode: 'week' }], ['cal-month', 'view=calendar', { calMode: 'month' }], ['cal-people', 'view=calendar', { calMode: 'people' }],
  ['lists-groceries', 'view=lists'], ['lists-todo', 'view=lists', {}, () => { S.listId = 'l2'; render(); }], ['notes', 'view=notes'], ['meals', 'view=meals'], ['spending', 'view=spend'], ['sitter', 'view=sitter'],
  ['settings', 'view=settings'], ['settings-calendar', 'view=settings&tab=calendar'], ['settings-kitchen', 'view=settings&tab=kitchen'], ['settings-screen', 'view=settings&tab=screen'], ['settings-devices', 'view=settings&tab=admin'],
  ['night-home', 'view=family&night'], ['event-add', 'view=calendar', { calMode: 'week' }, () => eventForm(null)], ['event-open', 'view=calendar', { calMode: 'week' }, () => A['open-event']({ dataset: { id: 'e4' } })],
  ['late-and-long', 'view=calendar', { calMode: 'week' }, () => { const k = dayKey(new Date()), at = (d, t) => zonedISO(addDaysKey(k, d), t), ev = (id, title, a, b, m) => ({ id, household_id: 'demo', title, starts_at: a, ends_at: b, all_day: false, location: null, notes: null, member_id: m, member_ids: [m], repeat: null });
    S.localEvents.push(ev('x1', 'School camp', at(1, '09:00'), at(3, '14:00'), 'm3'), ev('x2', "Jess's party", at(4, '20:00'), at(5, '01:00'), 'm2')); render(); if (innerWidth < 760) { setTimeout(() => { const g = [...document.querySelectorAll('main *')].filter(e => /Lunch with Jess/.test(e.textContent) && !e.children.length)[0]; if (g) g.scrollIntoView({ block: 'center' }); }, 300); } }],
  ['home-lists', 'view=family', { }, () => document.querySelector('.item').scrollIntoView({ block: 'center' }), { at: '14:00' }],
  ['delete-a-note', 'view=notes', {}, () => document.querySelector('.note .x').click(), { toast: 1 }],
  ['no-signal', 'view=lists', {}, () => { S.realtime = 'lost'; if (typeof OB_KEY === 'string') localStorage.setItem(OB_KEY, JSON.stringify([1, 2].map(id => ({ id, hid: S.hid, table: 'list_items' })))); renderRail(); if (typeof obNotice === 'function') obNotice(); }, { toast: 1 }],
  ['late-event', 'view=calendar', { calMode: 'week' }, () => { eventForm(null); const f = document.querySelector('form.evform'); f.title.value = "Jess's party"; f.start.value = '20:00'; f.end.value = '01:00'; f.end.dispatchEvent(new Event('change', { bubbles: true })); document.activeElement.blur(); }],
  ['repeating-event', 'view=calendar', { calMode: 'week' }, () => { const e = S.events.find(x => x.id === 'e4'); e.event_id = 'swim@1'; S.events.push({ ...e, id: 'e4b', event_id: 'swim@2', starts_at: new Date(Date.parse(e.starts_at) + 7 * 864e5).toISOString(), ends_at: new Date(Date.parse(e.ends_at) + 7 * 864e5).toISOString() }); eventForm(e); document.activeElement.blur(); }],
  ['import', 'view=calendar', { calMode: 'week' }, () => { window.SpeechRecognition = window.SpeechRecognition || function () {}; eventImportSheet(); }],
  ['found-events', 'view=calendar', { calMode: 'week' }, () => { S.aiOn = true; const D = n => addDaysKey('2027-02-01', n); callAI = async () => ({ events: [{ title: 'Swimming lessons', date: D(1), start: '15:30', end: '16:00', location: 'School pool', notes: 'Bring a towel and goggles', repeat: { freq: 'week', days: [2], until: 'term' } }, { title: 'Assembly', date: D(4), start: '08:45', location: 'Undercover area', repeat: { freq: 'fortnight', days: [5] } }, { title: 'School photos', date: D(9), notes: 'Full uniform' }, { title: 'Pupil-free day', date: D(28) }, { title: 'Faction carnival', date: D(39), start: '09:00', notes: 'Wear your faction colour' }, { title: 'Year 2 camp', date: D(51), last_date: D(53), notes: 'Permission slip due 5 March' }, { title: 'P&C meeting', date: D(8), start: '19:00', repeat: { freq: 'month', by: 'weekday' } }] });
    readEvents({ [typeof pdfToBase64 === 'function' ? 'pdf' : 'images']: 'x' }); }],
];
const weather = JSON.stringify((() => { const days = [...Array(10)].map((_, i) => `2026-11-${String(23 + i).padStart(2, '0')}`.replace(/2026-11-3([1-9])/, '2026-12-0$1')), hours = days.flatMap(d => [...Array(24)].map((_, h) => `${d}T${String(h).padStart(2, '0')}:00`));
  return { current: { temperature_2m: 24, weather_code: 1, is_day: 1 }, daily: { time: days, temperature_2m_max: days.map((_, i) => 27 + i % 4), temperature_2m_min: days.map((_, i) => 14 + i % 3), weather_code: days.map((_, i) => [1, 0, 3, 61][i % 4]), precipitation_probability_max: days.map(() => 10), precipitation_sum: days.map((_, i) => i % 4 === 3 ? 4 : 0), uv_index_max: days.map(() => 9) },
    hourly: { time: hours, precipitation_probability: hours.map(() => 5), precipitation: hours.map(() => 0), apparent_temperature: hours.map((_, i) => 15 + 10 * Math.sin(Math.PI * (i % 24) / 24)) } }; })());
// things that look wrong on any screen: sideways scrolling, controls cut off, words cut off, controls on top of each other
const askew = () => {
  const out = [], W = innerWidth, name = el => (el.getAttribute('aria-label') || el.textContent || el.placeholder || el.className || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  if (document.documentElement.scrollWidth > W + 1) out.push('page scrolls sideways');
  const root = document.querySelector('#sheet-root .sheet') || document.body, els = [...root.querySelectorAll('button,input:not([type=hidden]),select,textarea,a')].filter(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 1 && r.height > 1 && c.visibility !== 'hidden' && c.opacity !== '0' && !e.closest('[hidden]'); });
  const box = els.map(e => [e, e.getBoundingClientRect()]);
  box.forEach(([e, r]) => { if (r.right > W + 1 || r.left < -1) out.push('off the side: ' + name(e)); if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX === 'hidden' && !e.matches('.pill,.pill *')) out.push('words cut off: ' + name(e));
    if (e.placeholder && !e.value && e.tagName === 'INPUT') { const c = document.createElement('canvas').getContext('2d'), s = getComputedStyle(e); c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; const room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); if (c.measureText(e.placeholder).width > room + 1) out.push('label cut off: ' + e.placeholder); } });
  for (let i = 0; i < box.length; i++) for (let j = i + 1; j < box.length; j++) { const [a, r] = box[i], [b, q] = box[j]; if (a.contains(b) || b.contains(a)) continue; const w = Math.min(r.right, q.right) - Math.max(r.left, q.left), h = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top); if (w > 3 && h > 3 && a.closest('main') && b.closest('main') && !a.matches('.pill') && !b.matches('.pill')) out.push(`on top of each other: ${name(a)} / ${name(b)}`); }
  return [...new Set(out)];
};
const b = await chromium.launch();
const open = async (port, w, h, [, q, ls, fn, o = {}]) => {
  const c = await b.newContext({ viewport: { width: w, height: h }, timezoneId: 'Australia/Perth', reducedMotion: 'reduce', serviceWorkers: 'block' }), p = await c.newPage();
  p.on('pageerror', e => console.log(`ERROR ${port} ${q}: ${e.message}`));
  await p.clock.install({ time: new Date(`2026-11-23T${o.at || '07:20'}:00+08:00`) });
  await p.addInitScript(v => Object.entries(v || {}).forEach(([k, x]) => localStorage.setItem('skylike:' + k, JSON.stringify(x))), ls);
  await p.route(/open-meteo/, r => r.fulfill({ body: weather, contentType: 'application/json' })); await p.route(/photon|nominatim|osrm/, r => r.fulfill({ body: '{}', contentType: 'application/json' }));
  await p.goto(`http://localhost:${port}/index.html?demo&${q}`); await p.clock.runFor(6000); await p.evaluate(() => document.fonts.ready);
  if (fn) { await p.evaluate(fn); await p.clock.runFor(1000); }
  await p.evaluate(keep => { if (!keep) document.querySelectorAll('.toast').forEach(t => t.remove()); else document.querySelectorAll('.toast').forEach(t => { if (/Sample data/.test(t.textContent)) t.remove(); });
    document.querySelectorAll('input[placeholder]').forEach(i => { i.placeholder = i.placeholder.replace(/Dancing for \w+/, 'Dancing for Ruby'); }); }, o.toast);
  return p;
};
fs.mkdirSync('shots', { recursive: true });
const emit = (name, buf) => { console.log('SHOT shots/' + name); const s = buf.toString('base64'); for (let i = 0; i < s.length; i += 4000) console.log(s.slice(i, i + 4000)); console.log('SHOTEND'); };
const label = (t, w, h, size, fill = '#10293A') => Buffer.from(`<svg width="${w}" height="${h}"><text x="2" y="${h * .72}" font-family="DejaVu Sans, sans-serif" font-weight="700" font-size="${size}" fill="${fill}">${t.replace(/&/g, '&amp;')}</text></svg>`);
let bad = 0;
for (const s of ONLY) {
  const [w, h, title] = SIZES[s], pairs = [];
  for (const v of VIEWS) {
    const got = [];
    for (const port of [8081, 8080]) { const p = await open(port, w, h, v); const png = await p.screenshot(), a = await p.evaluate(askew); await p.setViewportSize({ width: w, height: 2800 }); await p.clock.runFor(1500); const tall = await p.screenshot(); got.push({ png, a, tall }); await p.context().close(); }
    const diff = (x, y) => { const A = PNG.sync.read(x), B = PNG.sync.read(y); return pixelmatch(A.data, B.data, null, A.width, A.height, { threshold: .1 }) / (A.width * A.height) * 100; };
    const d = diff(got[0].png, got[1].png), t = diff(got[0].tall, got[1].tall), fresh = got[1].a.filter(x => !got[0].a.includes(x)), fixed = got[0].a.filter(x => !got[1].a.includes(x)), still = got[1].a.filter(x => got[0].a.includes(x));
    console.log(`SCREEN ${s} ${v[0]} changed=${d.toFixed(2)}% whole-page=${t.toFixed(2)}%`);
    fresh.forEach(x => { bad++; console.log(`  NEW PROBLEM ${x}`); }); fixed.forEach(x => console.log(`  fixed ${x}`)); still.forEach(x => console.log(`  was already there: ${x}`));
    pairs.push({ name: v[0], d, t, before: got[0].png, after: got[1].png, tallB: got[0].tall, tallA: got[1].tall });
  }
  // one sheet per size: every screen, before beside after
  const phone = w < 600, tw = phone ? 230 : 460, th = Math.round(tw * h / w), cols = phone ? 4 : 2, gap = 14, cell = tw * 2 + gap * 3, rowH = th + 46, rows = Math.ceil(pairs.length / cols), comp = [];
  for (const [i, p] of pairs.entries()) { const x = (i % cols) * cell + gap, y = 60 + Math.floor(i / cols) * rowH; comp.push({ input: label(`${p.name}: before | after${p.d > .02 ? ' (changed)' : ''}`, tw * 2, 26, 15, p.d > .02 ? '#A3470B' : '#46606F'), left: x, top: y });
    for (const [n, im] of [p.before, p.after].entries()) comp.push({ input: await sharp(im).resize(tw, th).toBuffer(), left: x + n * (tw + 6), top: y + 28 }); }
  emit(`sheet-${s}.jpg`, await sharp({ create: { width: cell * cols + gap, height: 60 + rows * rowH, channels: 3, background: '#E8EFF1' } }).composite([{ input: label(`${title}, ${w} by ${h}`, 900, 44, 26), left: gap, top: 8 }, ...comp]).jpeg({ quality: 72 }).toBuffer());
  for (const p of pairs) if ((process.env.FULL || '').split(',').includes(p.name)) { emit(`${s}-${p.name}-before.jpg`, await sharp(p.before).jpeg({ quality: 84 }).toBuffer()); emit(`${s}-${p.name}-after.jpg`, await sharp(p.after).jpeg({ quality: 84 }).toBuffer()); }
}
await b.close();
console.log(bad ? `\n${bad} new layout problem(s)` : '\nNO NEW LAYOUT PROBLEMS');
process.exit(bad ? 1 : 0);
