'use strict';
const path = require('path');
const fs = require('fs');
const { loadEnv } = require('./lib/store');
loadEnv(path.join(__dirname, '.env'));

const express = require('express');
const catalog = require('./lib/catalog');
const booking = require('./lib/booking');
const twitch = require('./lib/twitch');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const PREVIEW_DIR = path.join(__dirname, 'data', 'audio-cache');
const PROFILE_ID = require('./config/studio.json').musoProfileId;
const isProd = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Baseline security headers on every response.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// Reject cross-site state-changing browser requests to /api (except Stripe webhooks and token-authenticated scripts).
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path === '/stripe/webhook' || req.get('x-admin-token')) return next();
  const origin = req.get('origin');
  if (!origin) return next();
  try {
    const allowed = new URL(process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).host;
    if (new URL(origin).host !== allowed) return res.status(403).json({ error: 'Cross-site request rejected' });
  } catch {
    return res.status(403).json({ error: 'Invalid origin' });
  }
  next();
});

// Stripe needs the raw body to verify signatures, so this route comes before express.json().
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const raw = req.body.toString('utf8');
  if (!booking.verifyStripeSignature(raw, req.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET)) {
    return res.status(400).json({ error: 'Invalid signature' });
  }
  try {
    res.json(booking.handleStripeEvent(JSON.parse(raw)));
  } catch (err) {
    console.error('[stripe] webhook error', err);
    res.status(500).json({ error: 'Webhook handling failed' });
  }
});

app.use(express.json({ limit: '64kb' }));

const auth = require('./lib/auth');
const clients = require('./lib/clients');
const requireAdmin = auth.requireAdmin;

// Seller side: /api/admin/* (login, clients, sessions, rate locks, bookings, settings)
app.use('/api/admin', require('./lib/admin-routes'));

// Client accounts: sign up, sign in, profile, password, verification and reset.
app.use('/api/account', require('./lib/account-routes'));

// Client side projects: request, thread, proposal, payment, delivery, review.
app.use('/api/projects', require('./lib/project-routes'));

// Public reviews for the booking page.
app.get('/api/reviews', (req, res) => res.json(require('./lib/reviews').publicList()));

// Public course enrollment / waitlist signup.
const courseSignups = require('./lib/course-signups');
const courseMail = require('./lib/mail');
const courseHits = new Map();
app.post('/api/course/signup', (req, res) => {
  const ip = req.ip || 'local';
  const now = Date.now();
  if (courseHits.size > 500) { for (const [k, t] of courseHits) if (now - t > 60000) courseHits.delete(k); }
  const prev = courseHits.get(ip) || 0;
  if (now - prev < 4000) return res.status(429).json({ error: 'Please wait a moment before submitting again.' });
  courseHits.set(ip, now);
  try {
    const item = courseSignups.add(req.body || {});
    if (process.env.ADMIN_EMAIL) {
      const origin = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
      courseMail.send({
        to: process.env.ADMIN_EMAIL,
        subject: `Course signup: ${item.name}`,
        title: 'New recording course inquiry',
        html: `<p><strong>${courseMail.esc(item.name)}</strong> (${courseMail.esc(item.email)})</p>${item.sessionStart ? `<p>Preferred date: ${courseMail.esc(item.sessionStart)}</p>` : ''}${item.experience ? `<p>Experience: ${courseMail.esc(item.experience)}</p>` : ''}${item.note ? `<p>${courseMail.esc(item.note).replace(/\n/g, '<br>')}</p>` : ''}`,
        cta: { label: 'Open Course tab', url: `${origin}/admin#course` }
      }).catch(() => {});
    }
    res.json({ ok: true, id: item.id });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message || 'Could not save signup.' });
  }
});

// Client side: private punch card by secret link. No lookup by email or name.
app.get('/api/card/:token', (req, res) => {
  const card = clients.byCardToken(String(req.params.token));
  if (!card) return res.status(404).json({ error: 'Card not found' });
  res.set('Cache-Control', 'no-store').json(card);
});

// ---------- health & site config ----------
app.get('/healthz', (req, res) => res.json({ ok: true }));
app.get('/api/config', (req, res) => res.json(booking.publicConfig()));

// ---------- credits ----------
app.get('/api/credits', (req, res) => {
  const { category, q, sort, limit, offset } = req.query;
  res.json(catalog.query({ category, q, sort, limit, offset }));
});
app.get('/api/credits/highlights', (req, res) => res.json({ credits: catalog.highlights(Number(req.query.limit) || 16) }));
app.get('/api/credits/stats', (req, res) => res.json(catalog.stats()));
app.get('/api/credits/status', (req, res) => res.json(catalog.status()));
app.post('/api/credits/sync', requireAdmin, async (req, res) => {
  const result = await catalog.syncMuso({ profileId: PROFILE_ID, force: true });
  catalog.startEnrichment();
  res.status(result.ok ? 200 : 502).json({ ...result, status: catalog.status() });
});

// Same origin audio previews so the Web Audio meters can read the signal.
const { freshPreview } = require('./lib/deezer');
const ALLOWED_PREVIEW_HOSTS = /(^|\.)(itunes\.apple\.com|mzstatic\.com|scdn\.co|dzcdn\.net)$/i;
app.get('/api/preview/:id', async (req, res) => {
  const id = String(req.params.id).replace(/[^a-z0-9-]/gi, '');
  const src = catalog.findPreview(id);
  if (!src) return res.status(404).json({ error: 'No preview for this credit' });
  const cached = req.query.refresh ? null : ['m4a', 'mp3'].map(ext => path.join(PREVIEW_DIR, `${id}.${ext}`)).find(f => fs.existsSync(f));
  try {
    let file = cached;
    if (!file) {
      // Deezer preview links are signed and expire, so look up a fresh one.
      const href = src.startsWith('deezer:') ? await freshPreview(src.slice(7)) : src;
      if (!href) return res.status(404).json({ error: 'Preview no longer available' });
      const url = new URL(href);
      if (url.protocol !== 'https:' || !ALLOWED_PREVIEW_HOSTS.test(url.hostname)) return res.status(400).json({ error: 'Preview host not allowed' });
      const upstream = await fetch(url);
      if (!upstream.ok) return res.status(502).json({ error: `Preview source returned ${upstream.status}` });
      const isMp3 = /mpeg|mp3/.test(upstream.headers.get('content-type') || '') || /\.mp3(\?|$)/.test(url.pathname);
      fs.mkdirSync(PREVIEW_DIR, { recursive: true });
      file = path.join(PREVIEW_DIR, `${id}.${isMp3 ? 'mp3' : 'm4a'}`);
      fs.writeFileSync(file, Buffer.from(await upstream.arrayBuffer()));
    }
    res.set('Cache-Control', 'public, max-age=604800');
    res.sendFile(path.basename(file), { root: PREVIEW_DIR, headers: { 'Content-Type': file.endsWith('.mp3') ? 'audio/mpeg' : 'audio/mp4' } }, err => {
      // A cached file that can't be read is fetched again once.
      if (err && !res.headersSent && cached && !req.query.refresh) return res.redirect(307, `/api/preview/${id}?refresh=1`);
      if (err && !res.headersSent) res.status(502).json({ error: 'Preview unavailable' });
    });
  } catch (err) {
    res.status(502).json({ error: 'Preview unavailable', detail: err.message });
  }
});

// Covers are downloaded once and served from this server, so pages never depend on
// a third party image host being reachable when someone visits.
const COVER_DIR = path.join(__dirname, 'data', 'cover-cache');
const ALLOWED_COVER_HOSTS = /(^|\.)(scdn\.co|mzstatic\.com|dzcdn\.net|tidal\.com)$/i;
async function cacheCover(id, src) {
  const file = path.join(COVER_DIR, `${id}.img`);
  if (fs.existsSync(file)) return file;
  const url = new URL(src);
  if (url.protocol !== 'https:' || !ALLOWED_COVER_HOSTS.test(url.hostname)) throw new Error('Cover host not allowed');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Cover source returned ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 500) throw new Error('Cover too small');
  fs.mkdirSync(COVER_DIR, { recursive: true });
  fs.writeFileSync(file, buf);
  return file;
}
app.get('/api/cover/:id', async (req, res) => {
  const id = String(req.params.id).replace(/[^a-z0-9-]/gi, '');
  const src = catalog.findCover(id);
  if (!src) return res.status(404).end();
  if (src.startsWith('/')) return res.redirect(302, src); // a file you placed in public/covers
  try {
    const file = await cacheCover(id, src);
    res.set('Cache-Control', 'public, max-age=2592000');
    const head = Buffer.alloc(4);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, head, 0, 4, 0); } finally { fs.closeSync(fd); }
    res.type(head.toString('hex').startsWith('89504e47') ? 'png' : 'jpg');
    res.sendFile(path.basename(file), { root: COVER_DIR });
  } catch {
    res.redirect(302, src); // fall back to the original host
  }
});
// Download every cover in the background after start, gently.
async function warmCovers() {
  for (const c of catalog.getCatalog().credits) {
    const src = catalog.findCover(c.id);
    if (!src || src.startsWith('/') || fs.existsSync(path.join(COVER_DIR, `${c.id}.img`))) continue;
    try { await cacheCover(c.id, src); } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
}

// ---------- booking ----------
app.post('/api/booking/quote', (req, res) => {
  // Quotes never reveal loyalty status. Eligibility is applied privately at checkout.
  const q = booking.buildQuote(req.body);
  res.json(q);
});
app.post('/api/booking/checkout', async (req, res) => {
  try {
    const origin = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    const result = await booking.createCheckout(req.body, origin);
    res.status(result.status).json(result);
  } catch (err) {
    console.error('[checkout]', err.message);
    res.status(502).json({ error: 'Checkout could not be started. Please try again or book through SoundBetter.' });
  }
});
app.post('/api/booking/:id/balance', requireAdmin, async (req, res) => {
  try {
    const origin = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
    const result = await booking.createBalanceCheckout(req.params.id, origin);
    res.status(result.status).json(result);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// ---------- twitch ----------
app.get('/api/twitch/status', async (req, res) => {
  const cfg = booking.publicConfig();
  const s = await twitch.status(cfg.twitchChannel);
  res.json({ ...s, canSimulate: !isProd || Boolean(process.env.ALLOW_STREAM_SIMULATION) });
});
app.post('/api/twitch/simulate', (req, res, next) => (isProd && !process.env.ALLOW_STREAM_SIMULATION ? requireAdmin(req, res, next) : next()), async (req, res) => {
  twitch.simulate(req.body || {});
  res.json(await twitch.status(booking.publicConfig().twitchChannel));
});

// Uploaded studio & portrait media (managed via /admin → Settings).
app.use('/media', express.static(path.join(__dirname, 'data', 'media'), { maxAge: '30d' }));

// ---------- pages ----------
// Pages, scripts and styles are checked with the server on every load so a deploy shows up at once.
// Images and fonts can be cached for an hour.
app.use(express.static(PUBLIC, {
  extensions: ['html'], maxAge: isProd ? '1h' : 0,
  setHeaders: (res, file) => { if (/\.(html|js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); }
}));
app.get('/credits', (req, res) => res.sendFile('credits.html', { root: PUBLIC }));
app.get('/terms', (req, res) => res.sendFile('terms.html', { root: PUBLIC }));
for (const page of ['book', 'course', 'live']) app.get(`/${page}`, (req, res) => res.sendFile(`${page}.html`, { root: PUBLIC }));
app.get('/book/request', (req, res) => res.sendFile('request.html', { root: PUBLIC }));
for (const page of ['signin', 'account']) app.get(`/${page}`, (req, res) => res.set('X-Robots-Tag', 'noindex').sendFile(`${page}.html`, { root: PUBLIC }));
app.get('/admin', (req, res) => res.set('X-Robots-Tag', 'noindex').sendFile('admin.html', { root: PUBLIC }));
app.get('/project/:token', (req, res) => res.set('X-Robots-Tag', 'noindex').set('Referrer-Policy', 'no-referrer').sendFile('project.html', { root: PUBLIC }));
app.get('/card/:token', (req, res) => res.set('X-Robots-Tag', 'noindex').sendFile('card.html', { root: PUBLIC }));
app.get('/robots.txt', (req, res) => {
  const base = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /account\nDisallow: /signin\nDisallow: /project/\nDisallow: /card/\nDisallow: /api/\n\nSitemap: ${base}/sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const base = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  const urls = ['/', '/credits', '/book', '/book/request', '/course', '/live', '/terms'];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${base}${u}</loc></url>`).join('\n')}\n</urlset>\n`;
  res.type('application/xml').send(xml);
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((req, res) => res.status(404).sendFile('404.html', { root: PUBLIC }));

app.listen(PORT, () => {
  console.log(`Iain Findlay site running on http://localhost:${PORT}`);
  catalog.syncMuso({ profileId: PROFILE_ID }).finally(() => catalog.startEnrichment());
  const streams = require('./lib/streams');
  const checkStreams = () => streams.refresh({ credits: catalog.getCatalog().credits }).catch(err => console.warn('[streams]', err.message));
  setTimeout(checkStreams, 5000);
  setTimeout(() => warmCovers().catch(() => {}), 3000);
  setInterval(checkStreams, 6 * 60 * 60 * 1000).unref();
  setInterval(() => catalog.syncMuso({ profileId: PROFILE_ID }), 6 * 60 * 60 * 1000).unref();
});
