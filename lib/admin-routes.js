'use strict';
// Seller side API. Everything here requires the admin session.
const express = require('express');
const path = require('path');
const { readJson, writeJson } = require('./store');
const auth = require('./auth');
const clients = require('./clients');
const booking = require('./booking');
const projects = require('./projects');
const mail = require('./mail');

const CONFIG = path.join(__dirname, '..', 'config', 'studio.json');
const router = express.Router();

const wrap = fn => async (req, res) => {
  try { res.json(await fn(req, res)); }
  catch (err) { res.status(err.status || 500).json({ error: err.message || 'Something went wrong' }); }
};
const cents = v => (v === '' || v == null ? null : Math.round(Number(v) * 100));
const intOr = (v, d) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : d);

router.post('/login', auth.login);
router.post('/logout', auth.logout);
router.get('/me', (req, res) => res.json({ admin: auth.isAdmin(req), passwordSet: Boolean(process.env.ADMIN_PASSWORD) }));

router.use(auth.requireAdmin);

// ---------- overview ----------
router.get('/summary', wrap(() => {
  const all = booking.listBookings();
  const month = new Date().toISOString().slice(0, 7);
  return {
    ...clients.stats(),
    projects: projects.stats(),
    awaitingBalance: all.filter(b => b.status === 'deposit_paid').length,
    pending: all.filter(b => b.status === 'pending').length,
    paidThisMonthCents: all.filter(b => b.status === 'paid' && String(b.updatedAt || b.createdAt).startsWith(month)).reduce((s, b) => s + (b.totalCents || 0), 0),
    stripe: Boolean(process.env.STRIPE_SECRET_KEY)
  };
}));

// ---------- clients ----------
router.get('/clients', wrap(req => ({ clients: clients.list(req.query.q) })));
router.post('/clients', wrap(req => clients.createClient(req.body)));
router.get('/clients/:email', wrap(req => {
  const c = clients.get(req.params.email);
  if (!c) { const e = new Error('Client not found'); e.status = 404; throw e; }
  c.bookings = booking.listBookings().filter(b => b.email === c.email);
  return c;
}));
router.patch('/clients/:email', wrap(req => clients.updateClient(req.params.email, req.body)));
router.delete('/clients/:email', wrap(req => clients.deleteClient(req.params.email)));
router.post('/clients/:email/card', wrap(req => clients.regenerateCard(req.params.email)));

router.post('/clients/:email/sessions', wrap(req => clients.addSession(req.params.email, { ...req.body, amountCents: cents(req.body.amount) })));
router.patch('/clients/:email/sessions/:id', wrap(req => {
  const patch = { ...req.body };
  if ('amount' in patch) patch.amountCents = cents(patch.amount);
  return clients.updateSession(req.params.email, req.params.id, patch);
}));
router.delete('/clients/:email/sessions/:id', wrap(req => clients.removeSession(req.params.email, req.params.id)));

router.post('/clients/:email/locks', wrap(req => clients.grantLock(req.params.email, req.body)));
router.patch('/clients/:email/locks/:id', wrap(req => clients.updateLock(req.params.email, req.params.id, req.body)));

// ---------- projects (requests, threads, proposals) ----------
const origin = req => process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
const clientLink = (req, pr) => `${origin(req)}/project/${pr.userId ? pr.id : pr.token}`;
const notifyClient = (req, pr, subject, title, html, label = 'Open your project') =>
  mail.send({ to: pr.client.email, subject, title, html, cta: { label, url: clientLink(req, pr) } });

router.get('/projects', wrap(req => ({ projects: projects.list(req.query) })));
router.get('/projects/:id', wrap(req => {
  const pr = projects.get(req.params.id);
  if (!pr) { const e = new Error('Project not found'); e.status = 404; throw e; }
  if (pr.unreadByAdmin) projects.markRead(pr.id, 'admin');
  const v = projects.view(projects.get(pr.id), 'admin');
  v.clientLink = clientLink(req, pr);
  v.rates = readJson(CONFIG, {});
  return v;
}));
router.post('/projects/:id/files', wrap(async req => {
  const files = require('./files');
  const pr = projects.get(req.params.id);
  if (!pr) { const e = new Error('Project not found'); e.status = 404; throw e; }
  const file = await files.receive(req, pr.id, req.query.name, projects.fileCount(pr.id));
  projects.addFile(pr.id, file, 'iain');
  notifyClient(req, pr, `New file for ${pr.request.title}`, 'Iain uploaded a file', `<p>${mail.esc(file.name)}</p>`, 'Open your project');
  return file;
}));
router.get('/projects/:id/files/:fileId', (req, res) => {
  const pr = projects.get(req.params.id);
  require('./files').send(res, req.params.id, pr && projects.findFile(pr, req.params.fileId), { inline: req.query.inline === '1' });
});
router.post('/projects/:id/messages', wrap(req => {
  const pr = projects.addMessage(req.params.id, 'iain', req.body.body);
  notifyClient(req, pr, `New message about ${pr.request.title}`, 'Iain sent you a message', `<p>${mail.esc(req.body.body).replace(/\n/g, '<br>')}</p>`, 'Reply');
  return { ok: true };
}));
router.post('/projects/:id/proposals', wrap(req => {
  const b = req.body || {};
  const input = {
    lines: (b.lines || []).map(l => ({ label: l.label, qty: l.qty, unitCents: cents(l.price) })),
    discount: b.discount?.source === 'custom' ? { ...b.discount, value: b.discount.type === 'amount' ? cents(b.discount.value) : Number(b.discount.value) } : b.discount,
    depositPercent: b.depositPercent, deliveryDays: b.deliveryDays, revisions: b.revisions, deliverables: b.deliverables, note: b.note
  };
  const p = projects.sendProposal(req.params.id, input);
  const pr = projects.get(req.params.id);
  notifyClient(req, pr, `Your proposal for ${pr.request.title}`, `Proposal: ${projects.fmt(p.totalCents)}`,
    `<p>${p.lines.map(l => `${mail.esc(l.label)}${l.qty > 1 ? ` × ${l.qty}` : ''}: ${projects.fmt(l.unitCents * l.qty)}`).join('<br>')}</p>${p.discountCents ? `<p>Discount: −${projects.fmt(p.discountCents)}</p>` : ''}<p><strong>Total ${projects.fmt(p.totalCents)}</strong>, delivery in ${p.deliveryDays} days.</p>${p.note ? `<p>${mail.esc(p.note).replace(/\n/g, '<br>')}</p>` : ''}`, 'Review and accept');
  return p;
}));
router.post('/projects/:id/proposals/:pid/withdraw', wrap(req => projects.withdrawProposal(req.params.id, req.params.pid)));
router.post('/projects/:id/payments', wrap(req => projects.recordPayment(req.params.id, { amountCents: cents(req.body.amount), kind: req.body.kind || 'manual', method: req.body.method || 'manual' })));
router.post('/projects/:id/status', wrap(req => {
  const pr = projects.setStatus(req.params.id, req.body.status);
  if (pr.status === 'delivered') {
    const bal = projects.balanceCents(pr);
    const body = bal
      ? `<p>Have a listen and let me know if it's approved. The remaining balance of ${projects.fmt(bal)} releases the uncompressed masters and stems.</p>`
      : `<p>Have a listen and let me know if it's approved so I can mark the project complete.</p>`;
    notifyClient(req, pr, `Your final mix is ready: ${pr.request.title}`, 'Your final mix is ready', body, bal ? 'Approve and pay balance' : 'Listen and approve');
  }
  return projects.view(pr, 'admin');
}));
router.post('/projects/:id/notes', wrap(req => projects.setNotes(req.params.id, req.body.notes)));

// ---------- bookings (legacy instant checkout) ----------
// ---------- reviews ----------
const reviews = require('./reviews');
router.get('/reviews', wrap(() => ({ reviews: reviews.listAll() })));
router.post('/reviews', wrap(req => reviews.add({ ...req.body, source: req.body.source || 'soundbetter' })));
router.patch('/reviews/:id', wrap(req => reviews.update(req.params.id, req.body)));
router.delete('/reviews/:id', wrap(req => reviews.remove(req.params.id)));

router.get('/bookings', wrap(() => ({ bookings: booking.listBookings() })));
router.post('/bookings/:id/status', wrap(req => booking.setBookingStatus(req.params.id, req.body.status)));
router.post('/bookings/:id/balance-link', wrap(async req => {
  const origin = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
  const r = await booking.createBalanceCheckout(req.params.id, origin);
  if (r.error) { const e = new Error(r.error); e.status = r.status; throw e; }
  return r;
}));

// ---------- settings (rates, turnaround, descriptions, deposit, loyalty, intake) ----------
router.get('/settings', wrap(() => {
  const c = readJson(CONFIG, {});
  return { services: c.services, addOns: c.addOns, depositPercent: c.payment?.depositPercent ?? 50, loyalty: c.loyalty, dropboxUrl: c.intake?.dropboxUrl || '', soundbetterUrl: c.soundbetterUrl };
}));
router.put('/settings', wrap(req => {
  const c = readJson(CONFIG, {});
  const b = req.body || {};
  const rate = (item, v) => {
    if (!v) return;
    if ('rate' in v) {
      item.rateCents = cents(v.rate);
      if (item.rateCents != null && (!Number.isInteger(item.rateCents) || item.rateCents < 0)) { const e = new Error(`Invalid rate for ${item.name}`); e.status = 400; throw e; }
      item.rateLabel = item.rateCents == null ? `[$RATE / ${item.unit}]` : `$${(item.rateCents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })} / ${item.unit}`;
    }
    if (typeof v.turnaround === 'string') item.turnaround = v.turnaround.trim().slice(0, 40) || undefined;
    if (typeof v.summary === 'string') item.summary = v.summary.trim().slice(0, 240) || undefined;
  };
  (c.services || []).forEach(s => rate(s, b.services?.[s.id]));
  (c.addOns || []).forEach(a => rate(a, b.addOns?.[a.id]));
  if (b.depositPercent != null) {
    const d = intOr(b.depositPercent, 50);
    if (d < 10 || d > 100) { const e = new Error('Deposit must be between 10% and 100%'); e.status = 400; throw e; }
    c.payment.depositPercent = d;
    c.payment.options[0].label = `${d}% deposit`;
  }
  if (b.loyalty) {
    c.loyalty = {
      bookingsRequired: Math.max(1, intOr(b.loyalty.bookingsRequired, c.loyalty.bookingsRequired)),
      windowDays: Math.max(1, intOr(b.loyalty.windowDays, c.loyalty.windowDays)),
      projectLimit: Math.max(1, intOr(b.loyalty.projectLimit, c.loyalty.projectLimit)),
      discountPercent: Math.min(100, Math.max(1, intOr(b.loyalty.discountPercent, c.loyalty.discountPercent)))
    };
  }
  if (typeof b.dropboxUrl === 'string') c.intake.dropboxUrl = b.dropboxUrl.trim() || '[DROPBOX_FILE_REQUEST_URL]';
  writeJson(CONFIG, c);
  return { ok: true };
}));

// ---------- course ----------
const cleanOpt = (v, n = 400) => { const s = String(v ?? '').trim().slice(0, n); return s || null; };
router.get('/course', wrap(() => ({ course: readJson(CONFIG, {}).course || {} })));
router.put('/course', wrap(req => {
  const c = readJson(CONFIG, {});
  const cur = c.course || {};
  const b = req.body || {};
  const next = { ...cur };
  for (const [k, max] of [['title', 120], ['venue', 120], ['city', 80], ['address', 200], ['parking', 240], ['classSize', 60], ['dailyHours', 80], ['requirements', 500], ['bring', 500], ['included', 500]]) {
    if (k in b) next[k] = cleanOpt(b[k], max);
  }
  if ('price' in b) {
    const p = cents(b.price);
    if (p != null && (!Number.isInteger(p) || p < 0)) { const e = new Error('Invalid course price'); e.status = 400; throw e; }
    next.priceCents = p;
  }
  if ('lengthDays' in b) next.lengthDays = Math.max(1, Math.min(30, intOr(b.lengthDays, cur.lengthDays || 3)));
  if (Array.isArray(b.sessions)) {
    next.sessions = b.sessions
      .filter(s => s && /^\d{4}-\d{2}-\d{2}$/.test(s.start || ''))
      .map(s => ({
        start: s.start,
        end: /^\d{4}-\d{2}-\d{2}$/.test(s.end || '') ? s.end : s.start,
        seatsLeft: s.seatsLeft === '' || s.seatsLeft == null ? null : Math.max(0, intOr(s.seatsLeft, 0)),
        full: Boolean(s.full),
        note: String(s.note || '').trim().slice(0, 160)
      }))
      .sort((a, b2) => a.start.localeCompare(b2.start));
  }
  if (Array.isArray(b.gear)) next.gear = b.gear.map(x => String(x || '').trim().slice(0, 160)).filter(Boolean).slice(0, 60);
  if (Array.isArray(b.policies)) next.policies = b.policies.map(x => String(x || '').trim().slice(0, 240)).filter(Boolean).slice(0, 20);
  if (Array.isArray(b.faq)) {
    next.faq = b.faq
      .filter(f => f && String(f.q || '').trim())
      .map(f => ({ q: String(f.q).trim().slice(0, 200), a: cleanOpt(f.a, 1000) }))
      .slice(0, 20);
  }
  c.course = next;
  writeJson(CONFIG, c);
  return { ok: true, course: next };
}));

module.exports = router;
