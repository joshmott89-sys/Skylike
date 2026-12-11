// Skylike: Settings → Advanced → Connect an AI. Each household gets a private connector link (MCP) that works in
// Claude, ChatGPT and Gemini. The AI can read the week and add things; it can't delete anything.
const MCP_BASE = SUPABASE_URL + '/functions/v1/mcp/';

function connectSettingsHTML() {
  if (!S._mcp) { S._mcp = {loading: true}; if (!DEMO) sb.rpc('mcp_link_get', {p_household: S.hid}).then(({data}) => { S._mcp = data || {}; render(); }); else S._mcp = {}; }
  const m = S._mcp, url = m.token ? MCP_BASE + m.token : '';
  const steps = (name, list, note) => `<details class="cnsteps"><summary>${name}</summary><ol class="steps">${list.map(s => `<li>${s}</li>`).join('')}</ol>${note ? `<p class="help">${note}</p>` : ''}</details>`;
  return `<div class="panel"><h2>Connect an AI</h2>
    <p class="help">Use Claude, Gemini or ChatGPT to manage Skylike: “What’s on this week?”, “Add swimming Saturday 9am for Violet”, “Put mince and tortillas on the shopping list”. It can read your calendar, to-dos, groceries, dinners and notes, and add new ones. It can’t delete or change anything.</p>
    ${m.loading ? '<p class="help">Loading…</p>' : url ? `
      <label class="lbl" for="mcp-url">Your family’s private link</label>
      <div class="row cnurl"><input class="input" id="mcp-url" readonly value="${esc(url)}" aria-label="Connector link"><button class="btn" data-act="mcp-copy">${icon('copy')}Copy</button></div>
      <p class="help">${m.used_at ? 'Last used ' + esc(ago((Date.now() - new Date(m.used_at)) / 60e3)) + '.' : 'Not used yet.'} Anyone with this link can add to your Skylike, so only paste it into your own AI apps.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn soft" data-act="mcp-new">${icon('refresh')}Make a new link</button><button class="btn ghost" data-act="mcp-off">Turn off</button></div>`
    : `<button class="btn" data-act="mcp-make">${icon('sparkle')}Make our private link</button>`}
  </div>
  <div class="panel"><h2>How to add it</h2><p class="help">Copy the link above first, then follow the steps for your AI app. Each grown-up adds it to their own app.</p>
    ${steps('Claude', ['Open <b>claude.ai</b> (web or the desktop app).', 'Go to <b>Settings → Connectors</b> and tap <b>Add custom connector</b>.', 'Name it <b>Skylike</b>, paste the link, and tap <b>Add</b>. No sign-in needed.', 'In a chat, open the tools menu and make sure <b>Skylike</b> is on. Then just ask.'], 'Once added, it works in the Claude phone app too. Some plans limit how many custom connectors you can add.')}
    ${steps('Gemini', ['Open <b>gemini.google.com</b> in a browser. (It can only be added there, not in the phone app.)', 'Go to <b>Settings → Connected apps</b>.', 'Under <b>Custom apps</b>, paste the link and add it.', 'Ask Gemini something like “@Skylike what’s on tomorrow?”.'], 'Gemini needs <b>Keep Activity</b> turned on for custom apps, and custom apps only work in English for now. Once added, it works in the Gemini phone app too.')}
    ${steps('ChatGPT', ['Open <b>chatgpt.com</b> in a browser.', 'Go to <b>Settings → Apps & Connectors → Advanced settings</b> and turn on <b>Developer mode</b>.', 'Back in <b>Apps & Connectors</b>, tap <b>Create</b>, name it <b>Skylike</b>, paste the link and set authentication to <b>None</b>.', 'In a chat, pick Skylike from the tools menu.'], 'ChatGPT’s menus change often; if these names don’t match, look for “connectors” or “developer mode” in Settings.')}
  </div>
  <div class="panel"><h2>Good to know</h2><ul class="cnlist">
    <li>Things the AI adds show on the wall screen and phones straight away, with the usual leave reminders.</li>
    <li>To-dos given to someone send them a phone notification, like normal.</li>
    <li>Planning a dinner replaces that night’s dinner, so the AI is told to only do it when asked.</li>
    <li>Lost the link or shared it by mistake? Tap <b>Make a new link</b>; the old one stops working at once.</li></ul></div>`;
}

Object.assign(A, {
  async 'mcp-make'() { if (DEMO) return toast('Sample data: nothing here is saved'); const {data, error} = await sb.rpc('mcp_link_token', {p_household: S.hid, p_new: false}); if (error) return toast("Couldn't make the link. Try again."); S._mcp = {token: data}; render(); toast('Link ready. Copy it into your AI app.', 3000); },
  async 'mcp-new'() {
    if (!confirmTap('mcp-new', 'Tap again to make a new link. The old one stops working.')) return;
    const {data, error} = await sb.rpc('mcp_link_token', {p_household: S.hid, p_new: true}); if (error) return toast("Couldn't make a new link."); S._mcp = {token: data}; render(); toast('New link made. Update it in your AI apps.', 4000);
  },
  async 'mcp-off'() {
    if (!confirmTap('mcp-off', 'Tap again to turn the AI link off.')) return;
    const {error} = await sb.rpc('mcp_link_off', {p_household: S.hid}); if (error) return toast("Couldn't turn it off."); S._mcp = {}; render(); toast('AI link turned off');
  },
  async 'mcp-copy'() { const u = MCP_BASE + (S._mcp || {}).token; try { await navigator.clipboard.writeText(u); toast('Link copied'); } catch { const i = $('#mcp-url'); if (i) { i.select(); } toast('Press and hold the link to copy it.'); } },
});
