// Skylike: "Ask Skylike". Chat or talk to the family hub: it answers from the household's own facts
// and adds events, to-dos, groceries, dinners and notes. Adds only, nothing is deleted.
// One or two simple adds go straight in (with Undo); bigger batches or a dinner swap wait for a tap.

const askDay = k => fmtDay(k, {weekday: 'short', day: 'numeric', month: 'short'});
const ASK_TYPES = {event: ['cal', 'Event'], todo: ['check', 'To-do'], grocery: ['cart', 'Groceries'], dinner: ['meal', 'Dinner'], note: ['note', 'Note']};

function askWho(name) {
  const n = String(name || '').trim().toLowerCase(); if (!n) return null;
  return S.members.find(m => m.name.toLowerCase() === n) || S.members.find(m => m.name.toLowerCase().startsWith(n) || n.startsWith(m.name.toLowerCase())) || null;
}
function askContext() {
  const today = dayKey(new Date()), name = id => (S.members.find(m => m.id === id) || {}).name || '';
  const days = {};
  for (let i = 0; i < 14; i++) {
    const k = addDaysKey(today, i), ev = eventsOnKey(k);
    if (ev.length) days[k] = ev.slice(0, 10).map(e => (e.all_day ? 'all day' : fmtHM(new Date(e.starts_at))) + ' ' + e.title + (e.location ? ' @ ' + e.location : '') + ((e.member_ids || []).length ? ' (' + e.member_ids.map(name).filter(Boolean).join(', ') + ')' : ''));
  }
  const t = listByKind('todo'), g = listByKind('grocery');
  return {
    people: S.members.map(m => ({name: m.name, kind: m.kind})),
    calendar_next_14_days: days,
    todos: t ? listItems(t.id, false).slice(0, 40).map(i => i.text + (i.assignee ? ' → ' + name(i.assignee) : '')) : [],
    grocery_list: g ? listItems(g.id, false).slice(0, 60).map(i => i.text) : [],
    dinners: (S.meals || []).filter(m => m.day >= today && m.day < addDaysKey(today, 8) && (m.slot || 'dinner') === 'dinner').map(m => m.day + ': ' + m.title),
    notes: (S.notes || []).slice(0, 6).map(n => n.text.slice(0, 120)),
    kids_at_school_today: typeof kidsAtSchool === 'function' ? kidsAtSchool(today).map(k => k.name) : [],
  };
}
function askLine(a) {
  const w = a.who && askWho(a.who);
  if (a.type === 'event') return `${a.title} · ${askDay(a.date)}${a.last_date && a.last_date !== a.date ? '–' + askDay(a.last_date) : ''}${a.all_day || !a.start ? '' : ' ' + a.start}${a.repeat ? ' · ' + repeatText(a.repeat, a.date) : ''}${w ? ' · ' + w.name : ''}`;
  if (a.type === 'todo') return a.text + (w ? ' → ' + w.name : '');
  if (a.type === 'grocery') return (a.items || []).join(', ');
  if (a.type === 'dinner') return `${askDay(a.date)}: ${a.title}`;
  return a.text || '';
}
const askChips = acts => `<ul class="askacts">${acts.map(a => `<li>${icon(ASK_TYPES[a.type][0])}<span><small>${ASK_TYPES[a.type][1]}</small>${esc(askLine(a))}</span></li>`).join('')}</ul>`;
const askNeedsTap = acts => acts.length > 2 || acts.some(a => a.type === 'dinner' || (a.type === 'grocery' && (a.items || []).length > 6));

function askHTML() {
  const A2 = S._ask, me = meMember();
  const log = A2.log.map(m => m.who === 'me' ? `<div class="askm me">${esc(m.text)}</div>`
    : `<div class="askm">${esc(m.text)}${m.acts && m.acts.length ? askChips(m.acts) : ''}${m.pending ? `<div class="row askgo"><button class="btn" data-act="ask-do">${icon('check')}Add ${m.acts.length === 1 ? 'it' : 'these'}</button><button class="btn ghost" data-act="ask-skip">Not now</button></div>` : ''}${m.undo ? `<div class="row askgo"><span class="askok">${icon('check')}Added</span><button class="btn soft sm" data-act="ask-undo">Undo</button></div>` : ''}</div>`).join('');
  const ideas = ['What’s on tomorrow?', 'Swimming Saturday 9am for Violet', 'Add milk, bread and bananas', `${S.members.find(m => m.kind !== 'kid' && m.id !== (me || {}).id)?.name || 'Tilly'}: book the car service`];
  return `<div class="askhd"><h2>${icon('sparkle')}Ask Skylike</h2><button class="btn ghost sm" data-act="close-sheet" aria-label="Close">${icon('x')}</button></div>
    <div class="asklog" id="asklog" aria-live="polite">${log || `<p class="muted">Ask about your week, or tell me what to add. I can add events, to-dos, groceries, dinners and notes.</p><div class="askideas">${ideas.map(t => `<button class="chip" data-act="ask-idea" data-t="${esc(t)}"><span class="ct">${esc(t)}</span></button>`).join('')}</div>`}
    ${A2.busy ? '<div class="askm askdots" role="status"><span></span><span></span><span></span></div>' : ''}</div>
    <form class="askf" data-form="ask"><input class="input" name="text" placeholder="Ask or tell Skylike…" autocomplete="off" maxlength="600" enterkeyhint="send" aria-label="Ask Skylike">${canListen() ? `<button type="button" class="fmic" data-act="ask-mic" aria-label="Say it">${icon('mic')}</button>` : ''}<button class="btn" aria-label="Send" ${A2.busy ? 'disabled' : ''}>${icon('right')}</button></form>`;
}
function askShow(focus) {
  sheet(askHTML(), {focus: !!focus});
  const s = $('#sheet-root .sheet'); if (s) s.classList.add('asksheet');
  const l = $('#asklog'); if (l) l.scrollTop = l.scrollHeight;
}

async function askSend(text) {
  text = String(text || '').trim(); if (!text || S._ask.busy) return;
  if (!S.aiOn && !DEMO) { S._ask.log.push({who: 'me', text}, {who: 'ai', text: 'Ask Skylike uses your free Gemini key. Add one in Settings → Kitchen and try again.'}); return askShow(); }
  const A2 = S._ask; A2.log.forEach(m => { m.pending = false; m.undo = null; });
  A2.log.push({who: 'me', text}); A2.busy = true; askShow();
  const now = new Date(), me = meMember();
  const r = await callAI({action: 'assist', message: text, history: A2.log.slice(0, -1).slice(-6).map(m => ({who: m.who, text: m.text})), context: askContext(),
    today: dayKey(now), weekday: now.toLocaleDateString('en-AU', {weekday: 'long'}), now: now.toTimeString().slice(0, 5), me: me ? me.name : ''});
  A2.busy = false;
  if (!S._ask) return;
  if (r.error) { A2.log.push({who: 'ai', text: /busy|high demand|503|overload/i.test(r.error) ? 'The free AI is busy right now. Try again in a minute.' : r.error}); return askShow(); }
  const acts = (r.actions || []).filter(a => ASK_TYPES[a.type] && (a.type !== 'event' || (a.title && /^\d{4}-\d\d-\d\d$/.test(a.date || ''))) && (a.type !== 'dinner' || (a.title && /^\d{4}-\d\d-\d\d$/.test(a.date || ''))));
  acts.forEach(a => { if (a.type === 'event') { const f = repeatFound(a.repeat, a.date, a.last_date); a.date = f.day; a.repeat = f.repeat; } });
  const msg = {who: 'ai', text: r.reply, acts}; A2.log.push(msg);
  if (acts.length && !askNeedsTap(acts)) { msg.undo = await askApply(acts); if (!msg.undo) msg.text += ' (That didn’t save. Try again.)'; }
  else if (acts.length) msg.pending = true;
  askShow();
}

// Applies the adds; returns what to remove on Undo, or null if nothing saved.
async function askApply(acts) {
  if (DEMO) { toast('Sample data: nothing here is saved'); return null; }
  const me = meMember(), undo = {events: [], items: [], notes: []}, nowISO = new Date().toISOString(); let fails = 0;
  for (const a of acts) {
    const w = askWho(a.who);
    if (a.type === 'event') {
      const allDay = !!(a.all_day || !a.start || a.last_date), last = a.last_date && a.last_date > a.date ? a.last_date : a.date;
      let sa, ea;
      if (allDay) { sa = a.date + 'T00:00:00Z'; ea = addDaysKey(last, 1) + 'T00:00:00Z'; }
      else { sa = zonedISO(a.date, a.start); ea = endISO(a.date, a.start, a.end); }
      const row = {id: uid(), household_id: S.hid, title: String(a.title).slice(0, 120), starts_at: sa, ends_at: ea, all_day: allDay, location: a.location || null, notes: a.notes || null, member_id: w ? w.id : null, member_ids: w ? [w.id] : [], repeat: a.repeat || null};
      const {error} = await sb.from('local_events').insert(row); if (error) { fails++; continue; }
      S.localEvents.push(row); undo.events.push(row.id);
    } else if (a.type === 'todo' || a.type === 'grocery') {
      const l = listByKind(a.type); if (!l) { fails++; continue; }
      const have = listItems(l.id, false).map(i => i.text.toLowerCase());
      const texts = a.type === 'todo' ? [a.text] : (a.items || []).filter(t => !have.includes(String(t).toLowerCase()));
      const rows = texts.filter(Boolean).map((t, i) => ({id: uid(), household_id: S.hid, list_id: l.id, text: String(t).charAt(0).toUpperCase() + String(t).slice(1, 200), added_by: me ? me.id : null, assignee: a.type === 'todo' && w && w.kind !== 'kid' ? w.id : null, sort: Date.now() / 1000 + i, done: false, created_at: nowISO}));
      if (!rows.length) continue;
      const {error} = await sb.from('list_items').insert(rows); if (error) { fails++; continue; }
      S.items.push(...rows); undo.items.push(...rows.map(r => r.id));
    } else if (a.type === 'dinner') {
      const row = {household_id: S.hid, day: a.date, slot: 'dinner', title: String(a.title).slice(0, 120), url: null, ingredients: [], real: false, double_batch: false, cooked: false, leftovers_of: null, emoji: null, est_cost: null, notes: null};
      const {data, error} = await sb.from('meals').upsert(row, {onConflict: 'household_id,day,slot'}).select().single(); if (error) { fails++; continue; }
      S.meals = S.meals.filter(m => !(m.day === a.date && (m.slot || 'dinner') === 'dinner')).concat(data);
    } else if (a.type === 'note') {
      const row = {id: uid(), household_id: S.hid, text: String(a.text).slice(0, 400), color: 'yellow', author_id: me ? me.id : null, created_at: nowISO};
      const {error} = await sb.from('notes').insert(row); if (error) { fails++; continue; }
      S.notes.unshift(row); undo.notes.push(row.id);
    }
  }
  render();
  if (fails === acts.length) return null;
  return undo;
}
async function askUndo(u) {
  if (u.events.length) { S.localEvents = S.localEvents.filter(e => !u.events.includes(e.id)); await db(sb.from('local_events').delete().in('id', u.events)); }
  if (u.items.length) { S.items = S.items.filter(i => !u.items.includes(i.id)); await db(sb.from('list_items').delete().in('id', u.items)); }
  if (u.notes.length) { S.notes = S.notes.filter(n => !u.notes.includes(n.id)); await db(sb.from('notes').delete().in('id', u.notes)); }
  render();
}

Object.assign(A, {
  ask() { S._ask = S._ask || {log: [], busy: false}; askShow(true); },
  'ask-idea'(el) { askSend(el.dataset.t); },
  'ask-mic'(el) { listen(t => askSend(t), el); },
  async 'ask-do'() {
    const m = [...S._ask.log].reverse().find(x => x.pending); if (!m) return;
    m.pending = false; askShow(); m.undo = await askApply(m.acts);
    if (!m.undo) m.text += ' (That didn’t save. Try again.)'; askShow();
  },
  'ask-skip'() { const m = [...S._ask.log].reverse().find(x => x.pending); if (m) { m.pending = false; m.text += ' (Skipped.)'; } askShow(); },
  async 'ask-undo'() {
    const m = [...S._ask.log].reverse().find(x => x.undo); if (!m) return;
    const u = m.undo; m.undo = null; m.acts = []; m.text += ' (Undone.)'; askShow(); await askUndo(u);
  },
});
Object.assign(F, {
  ask(f) { const t = f.text.value; f.text.value = ''; askSend(t); },
});
