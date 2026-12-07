// Seller side dashboard: overview, clients, sessions, rate locks, bookings, settings.
import { $, $$, el, api, money, dropZone, uploadFile, bytes } from './lib.js?v=32';

const view = $('#view');
let settingsCache = null;

const toastEl = $('#toast');
let tt;
function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('show'), 2600); }
const fmtDate = d => (d ? new Date(d.length === 10 ? `${d}T12:00:00Z` : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const today = () => new Date().toISOString().slice(0, 10);
const enc = s => encodeURIComponent(s);
const dollars = c => (Number.isInteger(c) ? money(c) : '');
const SRC = { direct: 'Direct', soundbetter: 'SoundBetter', manual: 'Manual' };

async function call(path, opts) {
  try { return await api(`/api/admin${path}`, opts); }
  catch (e) {
    if (e.status === 401) { showLogin(); throw e; }
    toast(e.message); throw e;
  }
}

// Two step confirm for destructive buttons, no browser dialogs.
function armed(btn, label, fn) {
  btn.addEventListener('click', async () => {
    if (!btn.classList.contains('arming')) {
      btn.classList.add('arming'); const orig = btn.textContent; btn.textContent = label;
      setTimeout(() => { btn.classList.remove('arming'); btn.textContent = orig; }, 3000);
      return;
    }
    await fn();
  });
}

function dots(n, total) {
  return el('span', { class: 'dots', title: `${n} of ${total}` }, Array.from({ length: total }, (_, i) => el('i', { class: i < n ? 'on' : '' })));
}
function lockPill(l) {
  if (!l) return el('span', { class: 'pill dim' }, 'None');
  return el('span', { class: 'pill gold' }, `${l.discountPercent}% off, ${l.remaining} left, until ${fmtDate(l.expiresAt)}`);
}
const statusPill = s => el('span', { class: `pill ${s === 'paid' ? 'green' : s === 'deposit_paid' ? 'gold' : s === 'cancelled' ? 'red' : 'dim'}` },
  { paid: 'Paid', deposit_paid: 'Deposit paid', pending: 'Awaiting payment', cancelled: 'Cancelled', demo: 'Preview mode' }[s] || s);

// ---------- auth ----------
let unreadTimer = null;
function showLogin(hint) {
  if (unreadTimer) { clearInterval(unreadTimer); unreadTimer = null; }
  $('#login').hidden = false;
  view.replaceChildren();
  $$('.admin-tabs, .admin-tabs-mobile').forEach(n => n.hidden = true);
  $('#logout').hidden = true;
  if (hint) $('#login-hint').textContent = hint;
  $('#pw').focus();
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  $('#login-error').textContent = '';
  try {
    await api('/api/admin/login', { method: 'POST', body: { password: $('#pw').value } });
    $('#pw').value = '';
    start();
  } catch (err) { $('#login-error').textContent = err.message; }
});
$('#logout').addEventListener('click', async () => { await api('/api/admin/logout', { method: 'POST' }); showLogin(); });

// ---------- router ----------
function route() {
  const h = location.hash.slice(1) || 'overview';
  const [name, arg] = h.split('=');
  $$('[data-view]').forEach(a => a.classList.toggle('on', a.dataset.view === (name === 'client' ? 'clients' : name === 'project' ? 'projects' : name)));
  window.scrollTo(0, 0);
  if (name === 'clients') return renderClients();
  if (name === 'client') return renderClient(decodeURIComponent(arg || ''));
  if (name === 'bookings') return renderBookings();
  if (name === 'projects') return renderProjects();
  if (name === 'project') return renderProject(decodeURIComponent(arg || ''));
  if (name === 'reviews') return renderReviews();
  if (name === 'course') return renderCourse();
  if (name === 'settings') return renderSettings();
  return renderOverview();
}
window.addEventListener('hashchange', route);

// ---------- overview ----------
async function renderOverview() {
  refreshUnread();
  const [s, cl] = await Promise.all([call('/summary'), call('/clients')]);
  const close = cl.clients.filter(c => !c.activeLock && c.punches >= c.bookingsRequired - 2 && c.countedSessions > 0).slice(0, 8);
  const locks = cl.clients.filter(c => c.activeLock).slice(0, 8);
  view.replaceChildren(
    el('div', { class: 'a-head' }, el('div', {}, el('h1', {}, 'Overview'), el('div', { class: 'sub' }, s.stripe ? 'Stripe is connected.' : 'Stripe is not connected yet, so checkout runs in preview mode.'))),
    el('div', { class: 'tiles' },
      tile(s.projects.newRequests, 'New requests'), tile(s.projects.unread, 'Unread messages'), tile(s.projects.active, 'Active projects'),
      tile(s.projects.balanceDue, 'Awaiting final balance'), tile(money(s.projects.paidThisMonthCents) || '$0', 'Received this month')),
    el('div', { class: 'two' },
      panel('Close to a reward', close.length ? table(['Client', 'Progress', ''], close.map(c => [clientCell(c), dots(c.punches, c.bookingsRequired), `${c.bookingsRequired - c.punches} to go`]), close.map(c => `#client=${enc(c.email)}`)) : empty('Nobody is one or two sessions away yet.')),
      panel('Rate locks running', locks.length ? table(['Client', 'Rate lock'], locks.map(c => [clientCell(c), lockPill(c.activeLock)]), locks.map(c => `#client=${enc(c.email)}`)) : empty('No open rate lock windows.'))),
    await projectsPanel('Needs your attention', { status: 'open' }, true)
  );
}
const tile = (v, k) => el('div', { class: 'tile' }, el('div', { class: 'v' }, String(v)), el('div', { class: 'k' }, k));
const empty = msg => el('div', { class: 'empty' }, msg);
function panel(title, body, actions) {
  return el('section', { class: 'panel' }, el('div', { class: 'panel-h' }, el('h2', {}, title), actions || ''), body);
}
function clientCell(c) {
  return el('div', {}, el('div', { class: 'strong' }, c.name || c.email), c.name ? el('div', { class: 'muted', style: 'font-size:13px' }, c.email) : '');
}
function table(head, rows, links) {
  const t = el('table', { class: 't' }, el('thead', {}, el('tr', {}, head.map(h => el('th', {}, h)))),
    el('tbody', {}, rows.map((r, i) => {
      const tr = el('tr', { class: links ? 'click' : '' }, r.map(c => el('td', {}, c)));
      if (links) tr.addEventListener('click', e => { if (!e.target.closest('button, a, input, select')) location.hash = links[i]; });
      return tr;
    })));
  return el('div', { class: 't-wrap' }, t);
}

// ---------- clients ----------
async function renderClients(q = '') {
  const data = await call(`/clients?q=${enc(q)}`);
  const search = el('input', { class: 'input', type: 'search', placeholder: 'Search name or email', value: q, style: 'width:260px' });
  let deb; search.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(async () => { await renderClients(search.value); const s = $('input[type=search]', view); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }, 200); });

  const add = el('form', { class: 'form-row', style: 'grid-template-columns: minmax(0,1fr) minmax(0,1fr) auto' },
    field('Email', el('input', { class: 'input', name: 'email', type: 'email', required: true, placeholder: 'client@email.com' })),
    field('Name', el('input', { class: 'input', name: 'name', placeholder: 'Artist or contact name' })),
    el('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Add client'));
  add.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(add);
    const c = await call('/clients', { method: 'POST', body: { email: fd.get('email'), name: fd.get('name') } });
    toast('Client added'); location.hash = `client=${enc(c.email)}`;
  });

  const rows = data.clients.map(c => [
    clientCell(c), dots(c.punches, c.bookingsRequired), String(c.countedSessions), lockPill(c.activeLock),
    fmtDate(c.lastSession), el('span', { class: 'num' }, dollars(c.totalSpentCents))
  ]);
  view.replaceChildren(
    el('div', { class: 'a-head' }, el('div', {}, el('h1', {}, 'Clients'), el('div', { class: 'sub' }, `${data.clients.length} client${data.clients.length === 1 ? '' : 's'}. Direct bookings appear here automatically once paid.`)), search),
    panel('Add a client', el('div', { class: 'panel-b' }, add)),
    panel('All clients', rows.length ? table(['Client', 'Card', 'Counted', 'Rate lock', 'Last session', 'Spent'], rows, data.clients.map(c => `#client=${enc(c.email)}`)) : empty(q ? 'No matches.' : 'No clients yet. Add one above, or they appear after their first paid booking.'))
  );
}
function field(label, input, cls = 'field-sm') { return el('div', { class: cls }, el('label', {}, label), input); }

// ---------- client detail ----------
async function renderClient(email) {
  let c;
  try { c = await call(`/clients/${enc(email)}`); } catch { location.hash = 'clients'; return; }
  const cardUrl = `${location.origin}/card/${c.cardToken}`;

  // card summary
  const punches = el('div', { class: 'punches', style: `grid-template-columns: repeat(${Math.min(5, c.bookingsRequired)}, 1fr)` },
    Array.from({ length: c.bookingsRequired }, (_, i) => el('span', { class: `punch${i < c.punches ? ' on' : ''}${i === c.bookingsRequired - 1 ? ' reward' : ''}` }, i === c.bookingsRequired - 1 ? '★' : String(i + 1))));
  const linkInput = el('input', { class: 'input', readonly: true, value: cardUrl });
  const copy = el('button', { class: 'mini-btn gold', type: 'button' }, 'Copy');
  copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(cardUrl); toast('Card link copied'); } catch { linkInput.select(); } });
  const regen = el('button', { class: 'mini-btn', type: 'button' }, 'New link');
  armed(regen, 'Old link stops working', async () => { await call(`/clients/${enc(c.email)}/card`, { method: 'POST' }); toast('New card link made'); renderClient(c.email); });

  const summary = el('div', { class: 'card-mini' },
    el('div', { class: 'label' }, 'Punch card'),
    el('div', { class: 'big' }, `${c.punches} / ${c.bookingsRequired}`),
    punches,
    el('dl', { class: 'kv' },
      el('dt', {}, 'Counted sessions'), el('dd', {}, String(c.countedSessions)),
      el('dt', {}, 'All sessions'), el('dd', {}, String(c.totalSessions)),
      el('dt', {}, 'Windows earned'), el('dd', {}, String(c.windowsEarned)),
      el('dt', {}, 'Total spent'), el('dd', {}, dollars(c.totalSpentCents) || '$0'),
      el('dt', {}, 'Rate lock'), el('dd', {}, lockPill(c.activeLock))),
    el('div', { class: 'label', style: 'margin-top:16px' }, 'Private card link for this client'),
    el('div', { class: 'link-box' }, linkInput, copy, regen));

  // profile
  const prof = el('form', { class: 'panel-b', style: 'display:grid;gap:12px' },
    field('Name', el('input', { class: 'input', name: 'name', value: c.name || '' })),
    field('Billing email', el('input', { class: 'input', name: 'email', type: 'email', value: c.email })),
    field('Private notes', el('textarea', { class: 'input', name: 'notes', style: 'height:90px;padding:8px 10px' }, c.notes || '')),
    el('div', { class: 'a-actions' }, el('button', { class: 'btn btn-sm', type: 'submit' }, 'Save details')));
  prof.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(prof);
    const r = await call(`/clients/${enc(c.email)}`, { method: 'PATCH', body: { name: fd.get('name'), email: fd.get('email'), notes: fd.get('notes') } });
    toast('Saved'); if (r.email !== c.email) location.hash = `client=${enc(r.email)}`; else renderClient(r.email);
  });
  const del = el('button', { class: 'mini-btn danger', type: 'button' }, 'Delete client');
  armed(del, 'Click again to delete everything', async () => { await call(`/clients/${enc(c.email)}`, { method: 'DELETE' }); toast('Client deleted'); location.hash = 'clients'; });

  // add session
  const addForm = el('form', { class: 'form-row' },
    field('Date', el('input', { class: 'input', type: 'date', name: 'date', value: today() })),
    field('Project or song', el('input', { class: 'input', name: 'title', placeholder: 'Song title' })),
    field('Source', el('select', { class: 'select', name: 'source' }, Object.entries(SRC).map(([k, v]) => el('option', { value: k, selected: k === 'soundbetter' }, v)))),
    field('Amount', el('div', { class: 'money' }, el('span', {}, '$'), el('input', { class: 'input', name: 'amount', inputmode: 'decimal', placeholder: '0' }))),
    el('label', { class: 'inline-check' }, el('input', { type: 'checkbox', name: 'counts', checked: true }), 'Counts toward card'),
    el('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Add session'));
  addForm.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(addForm);
    const before = c.activeLock;
    const r = await call(`/clients/${enc(c.email)}/sessions`, { method: 'POST', body: { date: fd.get('date'), title: fd.get('title'), source: fd.get('source'), amount: fd.get('amount'), counts: fd.get('counts') === 'on' } });
    toast(!before && r.activeLock ? 'Session added. That completed the card and opened a rate lock.' : 'Session added');
    renderClient(c.email);
  });

  // sessions table
  const sessRows = c.sessions.map(s => {
    const counts = el('input', { type: 'checkbox', checked: s.counts, title: 'Counts toward the card' });
    counts.addEventListener('change', async () => { await call(`/clients/${enc(c.email)}/sessions/${s.id}`, { method: 'PATCH', body: { counts: counts.checked } }); renderClient(c.email); });
    const rm = el('button', { class: 'mini-btn danger', type: 'button' }, 'Remove');
    armed(rm, 'Confirm', async () => { await call(`/clients/${enc(c.email)}/sessions/${s.id}`, { method: 'DELETE' }); toast('Session removed'); renderClient(c.email); });
    return [fmtDate(s.date), el('div', {}, s.title, s.usedLockId ? el('span', { class: 'pill gold', style: 'margin-left:8px' }, 'Used rate lock') : ''), el('span', { class: `src-${s.source}` }, SRC[s.source] || s.source), el('span', { class: 'num' }, dollars(s.amountCents)), el('label', { class: 'inline-check', style: 'height:auto' }, counts), rm];
  });

  // rate locks
  const lockRows = c.rateLocks.slice().reverse().map(l => {
    const exp = el('input', { class: 'mini-input date', type: 'date', value: l.expiresAt.slice(0, 10) });
    const used = el('input', { class: 'mini-input', type: 'number', min: 0, value: l.used });
    const total = el('input', { class: 'mini-input', type: 'number', min: 0, value: l.total });
    const pct = el('input', { class: 'mini-input', type: 'number', min: 1, max: 100, value: l.discountPercent });
    const save = el('button', { class: 'mini-btn', type: 'button' }, 'Save');
    save.addEventListener('click', async () => {
      await call(`/clients/${enc(c.email)}/locks/${l.id}`, { method: 'PATCH', body: { expiresAt: `${exp.value}T23:59:59`, used: +used.value, total: +total.value, discountPercent: +pct.value } });
      toast('Rate lock updated'); renderClient(c.email);
    });
    const toggle = el('button', { class: `mini-btn ${l.revokedAt ? '' : 'danger'}`, type: 'button' }, l.revokedAt ? 'Restore' : 'Revoke');
    toggle.addEventListener('click', async () => { await call(`/clients/${enc(c.email)}/locks/${l.id}`, { method: 'PATCH', body: { revoke: !l.revokedAt } }); renderClient(c.email); });
    const state = { active: el('span', { class: 'pill green' }, 'Active'), used: el('span', { class: 'pill dim' }, 'Used up'), expired: el('span', { class: 'pill dim' }, 'Expired'), revoked: el('span', { class: 'pill red' }, 'Revoked') }[l.state];
    return [state, l.manual ? 'Granted by hand' : `Earned, card ${l.milestone}`, el('div', {}, pct, ' %'), el('div', {}, used, ' of ', total), exp, el('div', { class: 'a-actions' }, save, toggle)];
  });
  const grant = el('form', { class: 'form-row', style: 'grid-template-columns: repeat(3, 120px) minmax(0,1fr) auto' },
    field('Days', el('input', { class: 'input', name: 'days', type: 'number', value: settingsCache?.loyalty?.windowDays || 30 })),
    field('Projects', el('input', { class: 'input', name: 'total', type: 'number', value: settingsCache?.loyalty?.projectLimit || 3 })),
    field('Discount %', el('input', { class: 'input', name: 'discountPercent', type: 'number', value: settingsCache?.loyalty?.discountPercent || 25 })),
    field('Reason', el('input', { class: 'input', name: 'note', placeholder: 'Optional' })),
    el('button', { class: 'btn btn-sm', type: 'submit' }, 'Grant rate lock'));
  grant.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(grant);
    await call(`/clients/${enc(c.email)}/locks`, { method: 'POST', body: Object.fromEntries(fd) });
    toast('Rate lock granted'); renderClient(c.email);
  });

  view.replaceChildren(
    el('a', { class: 'back', href: '#clients' }, '← All clients'),
    el('div', { class: 'a-head' }, el('div', {}, el('h1', {}, c.name || c.email), el('div', { class: 'sub' }, `${c.email} · client since ${fmtDate(c.createdAt)}`)), del),
    el('div', { class: 'client-grid' },
      el('div', {}, summary, el('div', { style: 'height:18px' }), panel('Details', prof)),
      el('div', {},
        panel('Add a session', el('div', { class: 'panel-b' }, addForm, el('p', { class: 'help' }, 'Use this for SoundBetter projects or anything paid outside the site. Direct bookings are added automatically when paid.'))),
        panel(`Sessions (${c.sessions.length})`, sessRows.length ? table(['Date', 'Project', 'Source', 'Amount', 'Counts', ''], sessRows) : empty('No sessions yet.')),
        panel('Rate locks', el('div', {}, lockRows.length ? table(['Status', 'Type', 'Discount', 'Projects used', 'Expires', ''], lockRows) : empty('No rate locks yet.'), el('div', { class: 'panel-b', style: 'border-top:1px solid var(--line)' }, grant))),
        c.bookings?.length ? panel('Direct bookings', bookingsTable(c.bookings)) : ''))
  );
}

// ---------- projects ----------
const SLABEL = { request: 'New request', proposal: 'Proposal sent', awaiting_payment: 'Awaiting payment', in_progress: 'In progress', delivered: 'Delivered', completed: 'Completed', cancelled: 'Cancelled' };
const sPill = s => el('span', { class: `pill ${s === 'request' ? 'gold' : s === 'completed' ? 'green' : s === 'cancelled' ? 'red' : s === 'delivered' ? 'gold' : 'dim'}` }, SLABEL[s] || s);
async function refreshUnread() {
  try { const { projects } = await call('/summary'); const b = $('#unread-badge'); if (b) { b.hidden = !projects.unread; b.textContent = projects.unread; } } catch {}
}
async function projectsPanel(title, query, compact) {
  const { projects } = await call(`/projects?${new URLSearchParams(query)}`);
  const rows = projects.map(p => [
    el('div', {}, el('div', { class: 'strong' }, p.title, p.unread ? el('span', { class: 'unread' }, String(p.unread)) : ''), el('div', { class: 'muted', style: 'font-size:13px' }, p.client.name || p.client.email)),
    sPill(p.status),
    el('div', { class: 'muted', style: 'font-size:13px;max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, p.lastMessage ? `${p.lastMessage.from === 'iain' ? 'You: ' : ''}${p.lastMessage.body}` : ''),
    el('span', { class: 'num' }, p.totalCents != null ? `${money(p.paidCents) || '$0'} of ${money(p.totalCents)}` : ''),
    fmtDate(p.updatedAt)]);
  return panel(title, rows.length ? table(['Project', 'Status', 'Latest', 'Paid', 'Updated'], rows, projects.map(p => `#project=${p.id}`)) : empty(compact ? 'Nothing waiting on you.' : 'No projects here yet. Requests from the site land here.'));
}
async function renderProjects(filter = 'open') {
  refreshUnread();
  const f = el('div', { class: 'filters tabs' }, [['open', 'Open'], ['request', 'New requests'], ['completed', 'Completed'], ['all', 'All']].map(([k, v]) =>
    el('button', { class: 'tab', type: 'button', 'aria-selected': String(k === filter), onclick: () => renderProjects(k) }, v)));
  view.replaceChildren(el('div', { class: 'a-head' }, el('div', {}, el('h1', {}, 'Projects'), el('div', { class: 'sub' }, 'Requests, conversations and proposals, like your SoundBetter inbox.')), f), await projectsPanel(filter === 'all' ? 'All projects' : 'Projects', { status: filter }));
}

const rich = text => { const f = document.createDocumentFragment(); String(text).split(/(https?:\/\/[^\s<]+)/g).forEach((p, i) => f.append(i % 2 ? el('a', { href: p, target: '_blank', rel: 'noopener' }, p) : p)); return f; };
const when = d => new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function renderProject(id) {
  let p;
  try { p = await call(`/projects/${id}`); } catch { location.hash = 'projects'; return; }
  refreshUnread();
  const r = p.request;
  const svcName = { mixing: 'Mixing', mastering: 'Mastering', production: 'Production' };

  // thread
  const thread = el('div', { class: 'thread', id: 'thread' }, p.messages.map(m =>
    el('div', { class: `msg ${m.from === 'iain' ? 'me' : m.from === 'system' ? 'sys' : 'them'}` }, rich(m.body),
      m.from !== 'system' ? el('div', { class: 'meta' }, `${m.from === 'iain' ? 'You' : (p.client.name || 'Client')} · ${when(m.at)}`) : el('span', { class: 'meta' }, ` · ${when(m.at)}`))));
  const ta = el('textarea', { class: 'input', maxlength: 4000, placeholder: 'Reply to the client. They get an email with a link back here.' });
  const send = el('button', { class: 'btn btn-primary', type: 'button' }, 'Send');
  const doSend = async () => { if (!ta.value.trim()) return; send.disabled = true; await call(`/projects/${p.id}/messages`, { method: 'POST', body: { body: ta.value } }).finally(() => send.disabled = false); renderProject(p.id); };
  send.addEventListener('click', doSend);
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) doSend(); });

  // proposal builder, prefilled from the request and your rates
  const rate = sid => (p.rates.services || []).find(x => x.id === sid)?.rateCents;
  const addonCfg = aid => (p.rates.addOns || []).find(x => x.id === aid);
  const reqAddOns = [...new Set([...(r.addOns || []), ...(r.liveDrums ? ['live_drums'] : [])])];
  const last = p.openProposal || [...p.proposals].reverse().find(x => x.status !== 'draft');
  const startLines = last ? last.lines.map(l => ({ label: l.label, qty: l.qty, price: l.unitCents / 100 }))
    : [
        ...r.services.map(sid => ({ label: svcName[sid], qty: r.songs, price: rate(sid) != null ? rate(sid) / 100 : '' })),
        ...reqAddOns.map(aid => {
          const a = addonCfg(aid);
          const qty = a?.unit === 'song' ? r.songs : 1;
          return { label: a?.name || aid, qty, price: a?.rateCents != null ? a.rateCents / 100 : '' };
        })
      ];
  const linesBox = el('div');
  const addLine = l => {
    const row = el('div', { class: 'pl' },
      field('Item', el('input', { class: 'input', 'data-k': 'label', value: l.label || '' })),
      field('Qty', el('input', { class: 'input', 'data-k': 'qty', type: 'number', min: 1, value: l.qty || 1 })),
      field('Price each', el('div', { class: 'money' }, el('span', {}, '$'), el('input', { class: 'input', 'data-k': 'price', inputmode: 'decimal', value: l.price ?? '' }))),
      el('button', { class: 'mini-btn danger', type: 'button', style: 'height:38px', title: 'Remove line', onclick: () => { row.remove(); preview(); } }, '×'));
    row.addEventListener('input', preview);
    linesBox.append(row);
  };
  startLines.forEach(addLine);
  const lock = p.loyalty?.activeLock;
  const dSource = el('select', { class: 'select', style: 'width:100%' },
    el('option', { value: 'none' }, 'No discount'), el('option', { value: 'custom' }, 'Custom discount'),
    lock ? el('option', { value: 'loyalty' }, `Rate lock: ${lock.discountPercent}% (${lock.remaining} left)`) : '');
  const dType = el('select', { class: 'select', style: 'width:100%' }, el('option', { value: 'percent' }, 'Percent off'), el('option', { value: 'amount' }, 'Dollars off'));
  const dValue = el('input', { class: 'input', inputmode: 'decimal', placeholder: '10' });
  const dNote = el('input', { class: 'input', placeholder: 'Shown to client, e.g. Returning client' });
  if (last?.discount?.source && last.discount.source !== 'none') { dSource.value = last.discount.source; dType.value = last.discount.type || 'percent'; dValue.value = last.discount.type === 'amount' ? last.discount.value / 100 : last.discount.value; dNote.value = last.discount.note || ''; }
  const deposit = el('input', { class: 'input', type: 'number', min: 0, max: 100, value: last?.depositPercent ?? p.rates.payment?.depositPercent ?? 50 });
  const days = el('input', { class: 'input', type: 'number', min: 1, value: last?.deliveryDays ?? 7 });
  const revs = el('input', { class: 'input', type: 'number', min: 0, value: last?.revisions ?? 2 });
  const note = el('textarea', { class: 'input', style: 'height:80px;padding:8px 10px', placeholder: 'Anything the client should know about this price or timeline' }, last?.note || '');
  const totalEl = el('span', { class: 'v' }); const breakdown = el('span', { class: 'muted', style: 'font-size:13px' });
  const readLines = () => [...linesBox.querySelectorAll('.pl')].map(row => Object.fromEntries([...row.querySelectorAll('[data-k]')].map(i => [i.dataset.k, i.value])));
  function preview() {
    const ls = readLines();
    const sub = ls.reduce((s2, l) => s2 + (parseInt(l.qty, 10) || 1) * Math.round((parseFloat(String(l.price).replace(/[$,]/g, '')) || 0) * 100), 0);
    let disc = 0;
    if (dSource.value === 'custom') disc = dType.value === 'amount' ? Math.round((parseFloat(dValue.value) || 0) * 100) : Math.round(sub * Math.min(100, parseFloat(dValue.value) || 0) / 100);
    if (dSource.value === 'loyalty' && lock) disc = Math.round(sub * lock.discountPercent / 100);
    disc = Math.min(sub, disc);
    const dp = Math.max(0, Math.min(100, parseInt(deposit.value, 10) || 0));
    totalEl.textContent = money(sub - disc) || '$0';
    breakdown.textContent = `${disc ? `${money(sub)} less ${money(disc)}` : 'No discount'}${dp && dp < 100 ? ` · deposit ${money(Math.round((sub - disc) * dp / 100))}` : ''}`;
    const custom = dSource.value === 'custom';
    [dType, dValue, dNote].forEach(x => { const f = x.closest('.field-sm'); if (f) f.hidden = !custom; });
  }
  [dSource, dType, dValue, deposit].forEach(x => x.addEventListener('input', preview));
  const sendProp = el('button', { class: 'btn btn-primary', type: 'button' }, last ? 'Send updated proposal' : 'Send proposal');
  sendProp.addEventListener('click', async () => {
    sendProp.disabled = true;
    try {
      await call(`/projects/${p.id}/proposals`, { method: 'POST', body: {
        lines: readLines().map(l => ({ ...l, price: String(l.price).replace(/[$,]/g, '') })),
        discount: { source: dSource.value, type: dType.value, value: dValue.value, note: dNote.value },
        depositPercent: deposit.value, deliveryDays: days.value, revisions: revs.value, note: note.value,
        deliverables: p.rates.includedDeliverables || [] } });
      toast('Proposal sent'); renderProject(p.id);
    } catch { sendProp.disabled = false; }
  });
  const canPropose = p.paidCents === 0 && !['completed', 'cancelled'].includes(p.status);
  const builder = canPropose ? panel(p.openProposal ? 'Edit the open proposal' : 'Send a proposal', el('div', { class: 'panel-b prop-builder' },
    linesBox,
    el('button', { class: 'mini-btn', type: 'button', onclick: () => { addLine({ label: '', qty: 1, price: '' }); preview(); } }, '+ Add line'),
    el('div', { class: 'disc' }, field('Discount', dSource), field('Type', dType), field('Amount', dValue)),
    field('Discount label', dNote),
    el('div', { class: 'row3' }, field('Deposit %', deposit), field('Delivery (days)', days), field('Revisions', revs)),
    el('div', { style: 'margin-top:12px' }, field('Note to client', note)),
    el('div', { class: 'prop-preview' }, el('div', {}, el('div', { class: 'label' }, 'Client pays'), breakdown), totalEl),
    el('div', { class: 'a-actions', style: 'margin-top:12px' }, sendProp,
      p.openProposal ? (() => { const w = el('button', { class: 'mini-btn danger', type: 'button' }, 'Withdraw proposal'); armed(w, 'Confirm withdraw', async () => { await call(`/projects/${p.id}/proposals/${p.openProposal.id}/withdraw`, { method: 'POST' }); renderProject(p.id); }); return w; })() : ''),
    el('p', { class: 'help' }, 'Prices are prefilled from your rates in Settings. Change anything for this client; the email and their project page show exactly these lines.'))) : '';
  requestAnimationFrame(preview);

  // status and money
  const acc = p.acceptedProposal;
  const moneyActs = el('div', { class: 'a-actions' });
  const statusBtn = (st, label, cls = 'mini-btn') => { const b = el('button', { class: cls, type: 'button' }, label); b.addEventListener('click', async () => { await call(`/projects/${p.id}/status`, { method: 'POST', body: { status: st } }); toast('Updated'); renderProject(p.id); }); return b; };
  if (p.status === 'in_progress') moneyActs.append(statusBtn('delivered', p.balanceCents ? 'Deliver final mix and request balance' : 'Mark delivered', 'mini-btn gold'));
  if (p.status === 'awaiting_payment' || p.status === 'proposal' && false) {}
  if (acc && p.balanceCents > 0) {
    const amt = el('input', { class: 'mini-input', style: 'width:100px', placeholder: (p.balanceCents / 100).toFixed(0) });
    const rec = el('button', { class: 'mini-btn', type: 'button' }, 'Record payment');
    rec.addEventListener('click', async () => { await call(`/projects/${p.id}/payments`, { method: 'POST', body: { amount: amt.value || p.balanceCents / 100, kind: 'manual', method: 'manual' } }); toast('Payment recorded'); renderProject(p.id); });
    moneyActs.append(el('span', { class: 'muted', style: 'font-size:13px' }, 'Paid outside Stripe? $'), amt, rec);
  }
  if (!['completed', 'cancelled'].includes(p.status)) { const c = el('button', { class: 'mini-btn danger', type: 'button' }, 'Close project'); armed(c, 'Confirm close', async () => { await call(`/projects/${p.id}/status`, { method: 'POST', body: { status: 'cancelled' } }); renderProject(p.id); }); moneyActs.append(c); }

  const linkIn = el('input', { class: 'input', readonly: true, value: p.clientLink });
  const notes = el('textarea', { class: 'input', style: 'height:80px;padding:8px 10px' }, p.notes || '');
  notes.addEventListener('change', () => call(`/projects/${p.id}/notes`, { method: 'POST', body: { notes: notes.value } }).then(() => toast('Notes saved')));

  view.replaceChildren(
    el('a', { class: 'back', href: '#projects' }, '← All projects'),
    el('div', { class: 'a-head' }, el('div', {}, el('h1', {}, r.title), el('div', { class: 'sub' }, `${p.client.name || ''} ${p.client.artist ? `(${p.client.artist}) ` : ''}${p.client.email} · `, el('a', { href: `#client=${enc(p.client.email)}`, class: 'gold' }, 'client card'))), sPill(p.status)),
    el('div', { class: 'pj-grid' },
      el('div', {},
        el('section', { class: 'pj-panel' }, el('div', { class: 'ph' }, 'Conversation'), thread, el('div', { class: 'composer' }, ta, send)),
        el('div', { style: 'height:16px' }), builder),
      el('div', {},
        el('section', { class: 'pj-panel' }, el('div', { class: 'ph' }, 'Request'), el('div', { class: 'pb' }, el('dl', { class: 'kv2' },
          el('dt', {}, 'Services'), el('dd', {}, r.services.map(x => svcName[x]).join(', ')),
          reqAddOns.length ? [el('dt', {}, 'Add-ons'), el('dd', {}, reqAddOns.map(aid => addonCfg(aid)?.name || aid).join(', '))] : '',
          el('dt', {}, 'Songs'), el('dd', {}, String(r.songs)),
          el('dt', {}, 'Deadline'), el('dd', {}, r.deadline || 'None given'),
          el('dt', {}, 'Budget'), el('dd', {}, r.budget || 'None given'),
          r.references ? [el('dt', {}, 'References'), el('dd', {}, rich(r.references))] : ''))),
        filesPanel(p),
        el('section', { class: 'pj-panel' }, el('div', { class: 'ph' }, 'Money'), el('div', { class: 'pb' },
          acc ? el('dl', { class: 'kv2' }, el('dt', {}, 'Accepted'), el('dd', {}, money(acc.totalCents)), el('dt', {}, 'Paid'), el('dd', {}, money(p.paidCents) || '$0'), el('dt', {}, 'Balance'), el('dd', {}, money(p.balanceCents) || '$0'))
            : el('p', { class: 'muted', style: 'margin:0;font-size:14px' }, p.openProposal ? `Proposal of ${money(p.openProposal.totalCents)} waiting on the client.` : 'No proposal accepted yet.'),
          p.payments.length ? el('ul', { class: 'prop-lines', style: 'margin-top:10px' }, p.payments.map(x => el('li', {}, el('span', {}, `${x.kind} · ${x.method} · ${fmtDate(x.at)}`), el('span', {}, money(x.amountCents))))) : '',
          el('div', { style: 'margin-top:12px' }, moneyActs))),
        el('section', { class: 'pj-panel' }, el('div', { class: 'ph' }, 'Loyalty'), el('div', { class: 'pb' },
          p.loyalty ? el('div', {}, dots(p.loyalty.punches, p.loyalty.bookingsRequired), el('span', { class: 'muted', style: 'margin-left:10px;font-size:13px' }, `${p.loyalty.punches} of ${p.loyalty.bookingsRequired}`), el('div', { style: 'margin-top:8px' }, lockPill(p.loyalty.activeLock)))
            : el('p', { class: 'muted', style: 'margin:0;font-size:14px' }, 'First project. They get a punch when this is paid in full.'))),
        el('section', { class: 'pj-panel' }, el('div', { class: 'ph' }, 'Client link'), el('div', { class: 'pb' }, el('div', { class: 'link-box', style: 'margin:0' }, linkIn,
          el('button', { class: 'mini-btn gold', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(p.clientLink); toast('Copied'); } catch { linkIn.select(); } } }, 'Copy')))),
        el('section', { class: 'pj-panel' }, el('div', { class: 'ph' }, 'Private notes'), el('div', { class: 'pb' }, notes))))
  );
  const t = $('#thread'); if (t) t.scrollTop = t.scrollHeight;
}

// ---------- bookings ----------
function bookingsTable(list) {
  const rows = list.map(b => {
    const acts = el('div', { class: 'a-actions' });
    if (b.status === 'deposit_paid') {
      const link = el('button', { class: 'mini-btn gold', type: 'button' }, 'Copy balance link');
      link.addEventListener('click', async () => {
        const r = await call(`/bookings/${b.id}/balance-link`, { method: 'POST' });
        try { await navigator.clipboard.writeText(r.url); toast('Balance payment link copied. Send it to the client.'); } catch { prompt('Balance link', r.url); }
      });
      acts.append(link);
    }
    const mark = (status, label) => { const x = el('button', { class: 'mini-btn', type: 'button' }, label); x.addEventListener('click', async () => { await call(`/bookings/${b.id}/status`, { method: 'POST', body: { status } }); toast('Booking updated'); route(); }); return x; };
    if (b.status === 'pending' || b.status === 'demo') acts.append(mark('deposit_paid', 'Mark deposit paid'));
    if (b.status !== 'paid' && b.status !== 'cancelled') acts.append(mark('paid', 'Mark paid in full'));
    if (b.status !== 'cancelled' && b.status !== 'paid') { const x = el('button', { class: 'mini-btn danger', type: 'button' }, 'Cancel'); armed(x, 'Confirm cancel', async () => { await call(`/bookings/${b.id}/status`, { method: 'POST', body: { status: 'cancelled' } }); route(); }); acts.append(x); }
    const what = `${(b.services || []).map(s => s[0].toUpperCase() + s.slice(1)).join(' + ')} · ${b.songs} song${b.songs > 1 ? 's' : ''}`;
    return [fmtDate(b.createdAt), el('a', { href: `#client=${enc(b.email)}` }, b.name || b.email), el('div', {}, b.project || what, b.project ? el('div', { class: 'muted', style: 'font-size:12.5px' }, what) : ''),
      el('span', { class: 'num' }, Number.isInteger(b.totalCents) ? `${money(b.paidCents || 0)} of ${money(b.totalCents)}` : 'Rates not set'), statusPill(b.status), acts];
  });
  return table(['Created', 'Client', 'Project', 'Paid', 'Status', ''], rows);
}
async function renderBookings() {
  const { bookings } = await call('/bookings');
  view.replaceChildren(
    el('div', { class: 'a-head' }, el('div', {}, el('h1', {}, 'Bookings'), el('div', { class: 'sub' }, 'Every checkout started on the site. Marking a booking paid in full adds it to the client\'s card.'))),
    panel(`All bookings (${bookings.length})`, bookings.length ? bookingsTable(bookings) : empty('No bookings yet.')));
}

// ---------- reviews ----------
async function renderReviews() {
  const { reviews } = await call('/reviews');
  const addForm = el('form', { class: 'panel-b', style: 'display:grid;gap:12px' },
    el('div', { class: 'settings-grid' },
      field('Client name', el('input', { class: 'input', name: 'name', required: true, placeholder: 'Jordan Lee' }), 'field'),
      field('Artist / project (optional)', el('input', { class: 'input', name: 'artist', placeholder: 'Artist name' }), 'field'),
      field('Stars', el('select', { class: 'input', name: 'stars' }, [5, 4, 3, 2, 1].map(n => el('option', { value: String(n) }, `${'★'.repeat(n)} (${n})`))), 'field'),
      field('Source', el('select', { class: 'input', name: 'source' },
        [['soundbetter', 'SoundBetter'], ['site', 'Direct'], ['other', 'Other']].map(([v, l]) => el('option', { value: v }, l))), 'field'),
      field('Date', el('input', { class: 'input', name: 'date', type: 'date', value: today() }), 'field')),
    field('Review text', el('textarea', { class: 'input', name: 'text', rows: 3, required: true, placeholder: 'Paste or write the review...' }), 'field'),
    el('div', {}, el('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Add review')));
  addForm.addEventListener('submit', async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(addForm));
    await call('/reviews', { method: 'POST', body });
    toast('Review added'); renderReviews();
  });

  const rows = reviews.map(r => {
    const replyInput = el('input', { class: 'input', value: r.reply || '', placeholder: 'Write a public reply...', style: 'min-width:200px;height:32px;font-size:13px' });
    const saveReply = el('button', { class: 'mini-btn', type: 'button' }, 'Save reply');
    saveReply.addEventListener('click', async () => { await call(`/reviews/${r.id}`, { method: 'PATCH', body: { reply: replyInput.value } }); toast('Reply saved'); renderReviews(); });
    const toggle = el('button', { class: 'mini-btn', type: 'button' }, r.hidden ? 'Show' : 'Hide');
    toggle.addEventListener('click', async () => { await call(`/reviews/${r.id}`, { method: 'PATCH', body: { hidden: !r.hidden } }); toast(r.hidden ? 'Review visible' : 'Review hidden'); renderReviews(); });
    const del = el('button', { class: 'mini-btn danger', type: 'button' }, 'Delete');
    armed(del, 'Confirm delete', async () => { await call(`/reviews/${r.id}`, { method: 'DELETE' }); toast('Review deleted'); renderReviews(); });
    return [
      fmtDate(r.createdAt),
      el('div', {}, el('div', { class: 'strong' }, r.name), el('div', { class: 'muted', style: 'font-size:12.5px' }, `${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)} · ${r.source}`)),
      el('div', { style: 'max-width:380px' }, el('div', { style: 'font-size:13.5px;white-space:pre-wrap' }, r.text), el('div', { style: 'display:flex;gap:6px;margin-top:8px' }, replyInput, saveReply)),
      el('span', { class: `pill ${r.hidden ? 'dim' : 'green'}` }, r.hidden ? 'Hidden' : 'Public'),
      el('div', { class: 'a-actions' }, toggle, del)
    ];
  });

  view.replaceChildren(
    el('div', { class: 'a-head' }, el('div', {}, el('h1', {}, 'Reviews'), el('div', { class: 'sub' }, 'Client reviews shown on /book. Add SoundBetter reviews or reply to completed projects.'))),
    panel('Add external review', addForm),
    panel(`All reviews (${reviews.length})`, reviews.length ? table(['Date', 'Client', 'Review & reply', 'Visibility', ''], rows) : empty('No reviews yet.'))
  );
}

// ---------- course ----------
async function renderCourse() {
  const { course: c, signups = [] } = await call('/course');

  const signupRows = signups.map(s => {
    const sel = el('select', { class: 'input', style: 'height:32px;font-size:12.5px;padding:0 24px 0 8px' },
      ['new', 'contacted', 'enrolled', 'archived'].map(st => el('option', { value: st, selected: s.status === st }, st[0].toUpperCase() + st.slice(1))));
    sel.addEventListener('change', async () => {
      await call(`/course/signups/${s.id}`, { method: 'PATCH', body: { status: sel.value } });
      toast('Status updated');
    });
    const del = el('button', { class: 'mini-btn danger', type: 'button', title: 'Remove signup' }, '×');
    del.addEventListener('click', async () => {
      if (!confirm(`Remove signup from ${s.name}?`)) return;
      await call(`/course/signups/${s.id}`, { method: 'DELETE' });
      toast('Signup removed'); renderCourse();
    });
    return el('div', { class: 'signup-row' },
      el('div', { style: 'min-width:0' },
        el('div', { class: 'strong' }, s.name, ' ', el('a', { class: 'muted', style: 'font-weight:400;font-size:13px', href: `mailto:${s.email}` }, s.email)),
        el('div', { class: 'muted', style: 'font-size:12.5px;margin-top:2px' },
          [s.sessionStart ? `Preferred: ${s.sessionStart}` : 'Waitlist / next open date', s.experience, s.phone, fmtDate(s.createdAt)].filter(Boolean).join(' · ')),
        s.note ? el('div', { style: 'font-size:13px;color:var(--text-2);margin-top:4px;white-space:pre-wrap' }, s.note) : null),
      el('div', { class: 'signup-act' }, sel, del));
  });
  const signupsPanel = panel(`Signups & waitlist (${signups.length})`, el('div', { class: 'panel-b' },
    signups.length ? el('div', { class: 'cs-list' }, signupRows) : el('p', { class: 'muted', style: 'margin:0;font-size:14px' }, 'No course inquiries yet. Submissions from /course appear here.')));

  const sessionsBox = el('div', { class: 'cs-list' });
  const addSessionRow = (s = {}) => {
    const row = el('div', { class: 'cs-row' },
      field('Start date', el('input', { class: 'input', 'data-k': 'start', type: 'date', value: s.start || '' })),
      field('End date', el('input', { class: 'input', 'data-k': 'end', type: 'date', value: s.end || '' })),
      field('Spots left', el('input', { class: 'input', 'data-k': 'seatsLeft', type: 'number', min: 0, placeholder: 'Open', value: s.seatsLeft ?? '' })),
      field('Note (optional)', el('input', { class: 'input', 'data-k': 'note', placeholder: 'e.g. Weekend cohort', value: s.note || '' })),
      el('label', { class: 'cs-full' }, el('input', { type: 'checkbox', 'data-k': 'full', checked: Boolean(s.full) }), ' Full'),
      el('button', { class: 'mini-btn danger', type: 'button', style: 'height:38px', title: 'Remove date', onclick: () => row.remove() }, '×'));
    sessionsBox.append(row);
  };
  (c.sessions || []).forEach(addSessionRow);

  const daysBox = el('div', { class: 'cs-list' });
  const addDayRow = (d = {}) => {
    const row = el('div', { class: 'day-edit-row' },
      field('Day title', el('input', { class: 'input', 'data-k': 'title', placeholder: 'Day one', value: d.title || '' })),
      field('Hours (optional)', el('input', { class: 'input', 'data-k': 'hours', placeholder: 'Uses daily hours', value: d.hours || '' })),
      field('Topics (one per line)', el('textarea', { class: 'input', 'data-k': 'topics', rows: 3, placeholder: 'Signal flow\nConsole\nMicrophones', value: (d.topics || []).join('\n') })),
      el('button', { class: 'mini-btn danger', type: 'button', style: 'height:38px', title: 'Remove day', onclick: () => row.remove() }, '×'));
    daysBox.append(row);
  };
  (c.days || []).forEach(addDayRow);

  const faqBox = el('div', { class: 'cs-list' });
  const addFaqRow = (f = {}) => {
    const row = el('div', { class: 'faq-edit-row' },
      field('Question', el('input', { class: 'input', 'data-k': 'q', placeholder: 'Question...', value: f.q || '' })),
      field('Answer (leave blank for "To be announced")', el('textarea', { class: 'input', 'data-k': 'a', rows: 2, placeholder: 'Answer...', value: f.a || '' })),
      el('button', { class: 'mini-btn danger', type: 'button', style: 'height:38px', title: 'Remove FAQ', onclick: () => row.remove() }, '×'));
    faqBox.append(row);
  };
  (c.faq || []).forEach(addFaqRow);

  const form = el('form', {},
    panel('Upcoming class dates', el('div', { class: 'panel-b', style: 'display:grid;gap:12px' },
      sessionsBox,
      el('div', {}, el('button', { class: 'mini-btn', type: 'button', onclick: () => addSessionRow() }, '+ Add class date')))),
    panel('Curriculum (days & topics)', el('div', { class: 'panel-b', style: 'display:grid;gap:12px' },
      daysBox,
      el('div', {}, el('button', { class: 'mini-btn', type: 'button', onclick: () => addDayRow({ title: `Day ${daysBox.children.length + 1}` }) }, '+ Add day')))),
    panel('Course details & location', el('div', { class: 'panel-b' },
      el('div', { class: 'settings-grid' },
        field('Title', el('input', { class: 'input', name: 'title', value: c.title || '' }), 'field'),
        field('Price per student', el('div', { class: 'money' }, el('span', {}, '$'), el('input', { class: 'input', name: 'price', inputmode: 'decimal', placeholder: '1500', value: Number.isInteger(c.priceCents) ? c.priceCents / 100 : '' })), 'field'),
        field('Length (days)', el('input', { class: 'input', name: 'lengthDays', type: 'number', min: 1, max: 30, value: c.lengthDays || 3 }), 'field'),
        field('Class size', el('input', { class: 'input', name: 'classSize', placeholder: '8–10 students', value: c.classSize || '' }), 'field'),
        field('Daily hours', el('input', { class: 'input', name: 'dailyHours', placeholder: 'e.g. 10:00 AM – 6:00 PM', value: c.dailyHours || '' }), 'field'),
        field('Studio / venue', el('input', { class: 'input', name: 'venue', value: c.venue || '' }), 'field'),
        field('City', el('input', { class: 'input', name: 'city', value: c.city || '' }), 'field'),
        field('Street address', el('input', { class: 'input', name: 'address', placeholder: 'Leave blank for TBA', value: c.address || '' }), 'field'),
        field('Parking', el('input', { class: 'input', name: 'parking', placeholder: 'e.g. Free lot on-site', value: c.parking || '' }), 'field'),
        field('Requirements', el('input', { class: 'input', name: 'requirements', placeholder: 'e.g. Open to all levels', value: c.requirements || '' }), 'field'),
        field('What to bring', el('input', { class: 'input', name: 'bring', placeholder: 'e.g. Notebook, headphones', value: c.bring || '' }), 'field'),
        field('What\'s included', el('input', { class: 'input', name: 'included', placeholder: 'e.g. Lunch, studio multitracks', value: c.included || '' }), 'field')))),
    panel('Equipment & policies', el('div', { class: 'panel-b settings-grid' },
      field('Studio equipment (one per line)', el('textarea', { class: 'input', name: 'gear', rows: 4, placeholder: 'SSL 4000G+\nNeve 1073...', value: (c.gear || []).join('\n') }), 'field'),
      field('Policies (one per line)', el('textarea', { class: 'input', name: 'policies', rows: 4, value: (c.policies || []).join('\n') }), 'field'))),
    panel('Course FAQ', el('div', { class: 'panel-b', style: 'display:grid;gap:12px' },
      faqBox,
      el('div', {}, el('button', { class: 'mini-btn', type: 'button', onclick: () => addFaqRow() }, '+ Add question')))),
    el('div', { class: 'a-actions' }, el('button', { class: 'btn btn-primary', type: 'submit' }, 'Save course')));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const sessions = [...sessionsBox.children].map(r => ({
      start: $('[data-k="start"]', r).value,
      end: $('[data-k="end"]', r).value,
      seatsLeft: $('[data-k="seatsLeft"]', r).value,
      note: $('[data-k="note"]', r).value,
      full: $('[data-k="full"]', r).checked
    })).filter(s => s.start);
    const days = [...daysBox.children].map(r => ({
      title: $('[data-k="title"]', r).value,
      hours: $('[data-k="hours"]', r).value,
      topics: $('[data-k="topics"]', r).value.split(/\r?\n/).map(x => x.trim()).filter(Boolean)
    })).filter(d => d.title.trim() || d.topics.length);
    const faq = [...faqBox.children].map(r => ({
      q: $('[data-k="q"]', r).value,
      a: $('[data-k="a"]', r).value
    })).filter(f => f.q.trim());
    const body = {
      ...fd,
      price: fd.price.trim() === '' ? null : fd.price.replace(/[$,\s]/g, ''),
      gear: fd.gear.split(/\r?\n/).map(x => x.trim()).filter(Boolean),
      policies: fd.policies.split(/\r?\n/).map(x => x.trim()).filter(Boolean),
      sessions, days, faq
    };
    await call('/course', { method: 'PUT', body });
    toast('Course saved'); renderCourse();
  });

  view.replaceChildren(
    el('div', { class: 'a-head' },
      el('div', {}, el('h1', {}, 'Recording course'), el('div', { class: 'sub' }, 'Signups, dates, curriculum, venue, pricing and FAQ shown on /course.')),
      el('a', { class: 'btn btn-sm', href: '/course', target: '_blank', rel: 'noopener' }, 'View /course →')),
    signupsPanel, form);
}

// ---------- settings ----------
async function renderSettings() {
  const [s, creditStatus] = await Promise.all([call('/settings'), api('/api/credits/status').catch(() => null)]);
  settingsCache = s;
  const avail = s.availability || { status: 'open', label: 'Booking open', note: '' };
  const svcRow = item => el('div', { class: 'svc-edit-row' },
    field(`${item.name} (per ${item.unit})`,
      el('div', { class: 'money' }, el('span', {}, '$'), el('input', { class: 'input', name: `services.${item.id}.rate`, inputmode: 'decimal', placeholder: 'Custom quote', value: Number.isInteger(item.rateCents) ? item.rateCents / 100 : '' })), 'field'),
    field('Turnaround', el('input', { class: 'input', name: `services.${item.id}.turnaround`, placeholder: '3–5 days', value: item.turnaround || '' }), 'field'),
    field('Short description', el('input', { class: 'input', name: `services.${item.id}.summary`, placeholder: 'Shown on / and /book', value: item.summary || '' }), 'field'));

  const addonsBox = el('div', { class: 'cs-list' });
  const addAddonRow = (a = {}) => {
    const row = el('div', { class: 'addon-edit-row', dataset: { addonId: a.id || '' } },
      field('Name', el('input', { class: 'input', 'data-k': 'name', placeholder: 'e.g. Rush Delivery', value: a.name || '' })),
      field('Unit', el('input', { class: 'input', 'data-k': 'unit', placeholder: 'song / session', value: a.unit || 'song' })),
      field('Rate', el('div', { class: 'money' }, el('span', {}, '$'), el('input', { class: 'input', 'data-k': 'rate', inputmode: 'decimal', placeholder: 'Custom quote', value: Number.isInteger(a.rateCents) ? a.rateCents / 100 : '' }))),
      field('Short description', el('input', { class: 'input', 'data-k': 'summary', placeholder: 'Shown on /book', value: a.summary || '' })),
      el('label', { class: 'cs-full' }, el('input', { type: 'checkbox', 'data-k': 'visible', checked: !a.hidden }), ' Show'),
      el('button', { class: 'mini-btn danger', type: 'button', style: 'height:38px', title: 'Remove add-on', onclick: () => row.remove() }, '×'));
    addonsBox.append(row);
  };
  (s.addOns || []).forEach(addAddonRow);

  const availSel = el('select', { class: 'input', name: 'availability.status' }, [
    ['open', 'Booking open'],
    ['limited', 'Limited slots'],
    ['waitlist', 'Waitlist only']
  ].map(([v, t]) => el('option', { value: v, selected: avail.status === v }, t)));

  const form = el('form', {},
    panel('Booking availability', el('div', { class: 'panel-b settings-grid' },
      field('Status', availSel, 'field'),
      field('Status label', el('input', { class: 'input', name: 'availability.label', placeholder: 'e.g. Booking for May', value: avail.label || '' }), 'field'),
      field('Optional note', el('input', { class: 'input', name: 'availability.note', placeholder: 'e.g. Next open slot: May 12', value: avail.note || '' }), 'field'))),
    panel('Services & add-ons', el('div', { class: 'panel-b', style: 'display:grid;gap:14px' },
      ...s.services.map(svcRow),
      el('div', { class: 'help', style: 'margin:4px 0 0;font-weight:600;color:var(--text-2)' }, 'Optional add-ons (uncheck "Show" to temporarily hide without deleting)'),
      addonsBox,
      el('div', {}, el('button', { class: 'mini-btn', type: 'button', onclick: () => addAddonRow({ unit: 'song' }) }, '+ Add add-on')),
      el('p', { class: 'help', style: 'margin:0' }, 'Leave a rate blank to show "Custom quote" on the site. Stripe checkout activates once every chosen service has a rate and Stripe is connected.'))),
    panel('Deliverables & stem checklist', el('div', { class: 'panel-b settings-grid' },
      field('Included with every mix (one per line)', el('textarea', { class: 'input', name: 'includedDeliverables', rows: 5, value: (s.includedDeliverables || []).join('\n') }), 'field'),
      field('Stem export guidelines (one per line)', el('textarea', { class: 'input', name: 'guidelines', rows: 5, value: (s.guidelines || []).join('\n') }), 'field'))),
    panel('Payment & policies', el('div', { class: 'panel-b settings-grid' },
      field('Deposit percent', el('input', { class: 'input', name: 'depositPercent', type: 'number', min: 10, max: 100, value: s.depositPercent }), 'field'),
      field('Extra revision rate (per hour, shown on /terms)', el('div', { class: 'money' }, el('span', {}, '$'), el('input', { class: 'input', name: 'revisionRate', inputmode: 'decimal', placeholder: 'Agreed rate', value: Number.isInteger(s.revisionRateCents) ? s.revisionRateCents / 100 : '' })), 'field'),
      field('Dropbox file request link', el('input', { class: 'input', name: 'dropboxUrl', placeholder: 'https://www.dropbox.com/request/...', value: s.dropboxUrl.startsWith('[') ? '' : s.dropboxUrl }), 'field'))),
    panel('Loyalty card', el('div', { class: 'panel-b' },
      el('div', { class: 'settings-grid' },
        field('Sessions to fill a card', el('input', { class: 'input', name: 'loyalty.bookingsRequired', type: 'number', min: 1, value: s.loyalty.bookingsRequired }), 'field'),
        field('Rate lock window (days)', el('input', { class: 'input', name: 'loyalty.windowDays', type: 'number', min: 1, value: s.loyalty.windowDays }), 'field'),
        field('Discounted projects per window', el('input', { class: 'input', name: 'loyalty.projectLimit', type: 'number', min: 1, value: s.loyalty.projectLimit }), 'field'),
        field('Discount percent', el('input', { class: 'input', name: 'loyalty.discountPercent', type: 'number', min: 1, max: 100, value: s.loyalty.discountPercent }), 'field')),
      el('p', { class: 'help' }, 'The punch card, the loyalty section and the terms page all update to match. Windows already open keep their original terms.'))),
    panel('Profile, links & featured artists', el('div', { class: 'panel-b', style: 'display:grid;gap:14px' },
      el('div', { class: 'settings-grid' },
        field('City', el('input', { class: 'input', name: 'city', placeholder: 'Los Angeles', value: s.city || '' }), 'field'),
        field('Twitch handle', el('input', { class: 'input', name: 'twitchChannel', placeholder: 'alrightiain', value: s.twitchChannel || '' }), 'field'),
        field('SoundBetter URL', el('input', { class: 'input', name: 'soundbetterUrl', placeholder: 'https://soundbetter.com/...', value: s.soundbetterUrl || '' }), 'field'),
        field('Muso.ai profile URL', el('input', { class: 'input', name: 'musoProfileUrl', placeholder: 'https://muso.ai/profile/...', value: s.musoProfileUrl || '' }), 'field')),
      field('Featured artists (one per line)', el('textarea', { class: 'input', name: 'featuredArtists', rows: 4, value: (s.featuredArtists || []).join('\n') }), 'field'))),
    el('div', { class: 'a-actions' }, el('button', { class: 'btn btn-primary', type: 'submit' }, 'Save settings')));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const body = { services: {}, loyalty: {}, availability: {} };
    for (const [k, v] of new FormData(form)) {
      const [g, key, prop] = k.split('.');
      if (prop && g === 'services') {
        body.services[key] ||= {};
        body.services[key][prop] = prop === 'rate' ? (v.trim() === '' ? null : v.replace(/[$,\s]/g, '')) : v;
      } else if (key && (g === 'loyalty' || g === 'availability')) body[g][key] = v;
      else if (k === 'includedDeliverables' || k === 'guidelines' || k === 'featuredArtists') {
        body[k] = v.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      } else if (k === 'revisionRate') {
        body.revisionRate = v.trim() === '' ? null : v.replace(/[$,\s]/g, '');
      } else body[k] = v;
    }
    body.addOnsList = [...addonsBox.children].map(r => ({
      id: r.dataset.addonId || '',
      name: $('[data-k="name"]', r).value,
      unit: $('[data-k="unit"]', r).value,
      rate: $('[data-k="rate"]', r).value.trim() === '' ? null : $('[data-k="rate"]', r).value.replace(/[$,\s]/g, ''),
      summary: $('[data-k="summary"]', r).value,
      hidden: !$('[data-k="visible"]', r).checked
    })).filter(a => a.name.trim());
    await call('/settings', { method: 'PUT', body });
    toast('Settings saved'); renderSettings();
  });

  // Studio & portrait photo uploader
  const mediaCard = (slot, title, desc, currentUrl) => {
    const img = el('img', { class: 'media-thumb', src: currentUrl, alt: title });
    const fileInput = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
    const upBtn = el('button', { class: 'mini-btn', type: 'button', onclick: () => fileInput.click() }, 'Replace photo');
    const rstBtn = el('button', { class: 'mini-btn', type: 'button' }, 'Reset default');
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      upBtn.disabled = true; upBtn.textContent = 'Uploading…';
      try {
        const res = await fetch(`/api/admin/media/${slot}`, { method: 'POST', headers: { 'Content-Type': file.type || 'image/jpeg' }, body: file });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Upload failed');
        img.src = data.url;
        toast(`${title} updated`);
      } catch (err) { toast(err.message); }
      finally { upBtn.disabled = false; upBtn.textContent = 'Replace photo'; fileInput.value = ''; }
    });
    rstBtn.addEventListener('click', async () => {
      const r = await call(`/media/${slot}`, { method: 'DELETE' });
      img.src = r.url;
      toast(`${title} reset to default`);
    });
    return el('div', { class: 'media-card' },
      img,
      el('div', { class: 'media-info' },
        el('div', { class: 'strong' }, title),
        el('div', { class: 'muted', style: 'font-size:12.5px;margin-top:2px' }, desc),
        el('div', { class: 'media-acts' }, fileInput, upBtn, rstBtn)));
  };
  const mediaPanel = panel('Studio & portrait photos', el('div', { class: 'panel-b settings-grid' },
    mediaCard('hero', 'Studio hero photo', 'Shown on the homepage and page banners (JPG, PNG, or WebP).', s.heroImage),
    mediaCard('portrait', 'Engineer portrait', 'Shown on /book and /course instructor header.', s.portraitImage)));

  const syncBtn = el('button', { class: 'btn btn-sm', type: 'button' }, 'Sync credits now');
  syncBtn.addEventListener('click', async () => {
    syncBtn.disabled = true; syncBtn.textContent = 'Syncing...';
    try {
      const r = await api('/api/credits/sync', { method: 'POST' });
      toast(r.message || `Synced ${r.count || ''} credits.`);
      renderSettings();
    } catch (err) { toast(err.message); syncBtn.disabled = false; syncBtn.textContent = 'Sync credits now'; }
  });
  const syncPanel = panel('Credits catalog', el('div', { class: 'panel-b', style: 'display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap' },
    el('div', {},
      el('div', { class: 'strong' }, creditStatus ? `${creditStatus.totalCount || 0} credits (${creditStatus.mode || 'snapshot'})` : 'Catalog status unavailable'),
      el('div', { class: 'muted', style: 'font-size:13px;margin-top:4px' }, creditStatus?.syncedAt ? `Last updated ${fmtDate(creditStatus.syncedAt)}` : 'Using local snapshot unless MUSO_API_KEY is set.')),
    syncBtn));

  view.replaceChildren(el('div', { class: 'a-head' }, el('div', {}, el('h1', {}, 'Settings'), el('div', { class: 'sub' }, 'Availability, rates, deliverables, links, photos and program rules. Changes go live immediately.'))), form, mediaPanel, syncPanel);
}

// ---------- start ----------
async function start() {
  const me = await api('/api/admin/me');
  if (!me.admin) return showLogin(me.passwordSet ? undefined : 'Admin is locked until you add ADMIN_PASSWORD to your .env file and restart the server.');
  $('#login').hidden = true;
  $$('.admin-tabs, .admin-tabs-mobile').forEach(n => n.hidden = false);
  $('#logout').hidden = false;
  call('/settings').then(s => { settingsCache = s; }).catch(() => {});
  route();
  refreshUnread();
  if (unreadTimer) clearInterval(unreadTimer);
  unreadTimer = setInterval(() => { if (!document.hidden) refreshUnread(); }, 30000);
}
start();

const AUDIO_EXT = /\.(wav|mp3|m4a|aac|flac|ogg|aif|aiff)$/i;
// Files on a project: download or audition what the client sent, upload mixes and deliveries.
function filesPanel(p) {
  const list = el('ul', { class: 'file-list', style: 'margin:0' }, (p.files || []).map(f => {
    const url = `/api/admin/projects/${p.id}/files/${f.id}`;
    const isAudio = AUDIO_EXT.test(f.name);
    return el('li', { class: isAudio ? 'has-audio' : '' },
      el('div', { class: 'file-row-top' },
        el('a', { class: 'fn', href: url, download: f.name }, f.name),
        el('span', { class: 'fs' }, bytes(f.size)),
        el('span', { class: 'file-meta' }, f.from === 'client' ? 'Client' : 'You')),
      isAudio ? el('audio', { class: 'file-audio', controls: true, preload: 'none', src: `${url}?inline=1` }) : null);
  }));
  const drop = dropZone({ label: 'Drop mixes or deliveries, or browse' });
  const send = el('button', { class: 'mini-btn gold', type: 'button' }, 'Upload to client');
  send.addEventListener('click', async () => {
    const picked = drop.files();
    if (!picked.length) return;
    send.disabled = true;
    for (const [i, f] of picked.entries()) {
      send.textContent = `Uploading ${i + 1} of ${picked.length}`;
      try { await uploadFile(`/api/admin/projects/${p.id}/files`, f); } catch (e) { toast(`${f.name}: ${e.message}`); }
    }
    renderProject(p.id);
  });
  return el('section', { class: 'pj-panel' }, el('div', { class: 'ph' }, 'Files'),
    el('div', { class: 'pb', style: 'display:grid;gap:12px' }, p.files?.length ? list : el('p', { class: 'muted', style: 'margin:0;font-size:14px' }, 'No files yet.'), drop.node, el('div', {}, send)));
}
