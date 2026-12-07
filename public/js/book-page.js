// Booking profile: standardized services, add-ons, interactive quote builder, samples, reviews and FAQ.
import { $, $$, el, api, icons, artwork, badges, money } from './lib.js?v=18';
import * as player from './player.js?v=18';
import { initNav, me } from './nav.js?v=18';

initNav();

// ---------- tabs (one panel at a time, kept in ?tab= so pressing Enter in the URL bar reloads) ----------
const tabs = $$('.pf-tabs [role="tab"]');
function show(name) {
  if (!tabs.some(t => t.dataset.tab === name)) name = 'services';
  tabs.forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
  $$('.pf-panel').forEach(p => { p.hidden = p.dataset.panel !== name; });
}
const readTab = () => new URLSearchParams(location.search).get('tab') || location.hash.slice(1);
tabs.forEach(t => t.addEventListener('click', () => {
  const url = t.dataset.tab === 'services' ? location.pathname : `${location.pathname}?tab=${encodeURIComponent(t.dataset.tab)}`;
  history.replaceState(null, '', url);
  show(t.dataset.tab);
}));
show(readTab());
addEventListener('popstate', () => show(readTab()));
addEventListener('hashchange', () => show(readTab()));

const [cfg, stats, hl, rv] = await Promise.all([
  api('/api/config'),
  api('/api/credits/stats'),
  api('/api/credits/highlights?limit=8'),
  api('/api/reviews').catch(() => ({ count: 0, average: null, reviews: [] }))
]);
$$('[data-soundbetter]').forEach(a => { a.href = cfg.soundbetterUrl; });
const L = cfg.loyalty || {};
$$('[data-loy]').forEach(n => { const v = L[n.dataset.loy]; if (v != null) n.textContent = v; });

const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
const fromPrice = s => Number.isInteger(s.rateCents) ? `From ${money(s.rateCents)} / ${s.unit}` : 'Custom quote';

// ---------- header meta ----------
$('#pf-meta').replaceChildren(...[
  rv.count ? el('span', { class: 'pf-rating' }, el('span', { class: 'stars', 'aria-hidden': 'true' }, stars(rv.average)), ` ${rv.average.toFixed(1)} (${rv.count})`) : null,
  el('span', {}, `${stats.totalCount} credits`),
  stats.certifiedUnits ? el('span', {}, `${Math.round(stats.certifiedUnits / 1e6)}M RIAA certified units`) : null,
  el('span', {}, 'Replies within 24h')
].filter(Boolean));
$('#rev-count').textContent = rv.count ? String(rv.count) : '';

// ---------- overview ----------
const facts = [
  ['Location', 'Los Angeles, CA'],
  ['Services', cfg.services.map(s => s.name).join(', ')],
  ['Add-ons', cfg.addOns.map(a => a.name).join(', ')],
  ['Credits', `${stats.totalCount} (Muso.ai)`],
  ['Artists', (cfg.featuredArtists || []).join(', ')],
  ['Included', cfg.includedDeliverables.join(', ')],
  ['Revisions', 'Two rounds per song'],
  ['Payment', `Stripe. ${cfg.payment?.depositPercent || 50}% deposit or paid in full`]
].filter(([, v]) => v);
$('#pf-facts').replaceChildren(...facts.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));

function playable(c, cls, queue) {
  const b = el('button', { class: cls, type: 'button', 'aria-label': `Play ${c.title} by ${c.artist}`, dataset: { id: c.id } },
    artwork(c.artworkUrl, ''), badges(c, { max: 1 }),
    el('span', { class: 'cv-meta' }, el('span', { class: 't' }, c.title.replace(/\s*\((feat|with)\.?[^)]*\)/i, '')), el('span', { class: 'a' }, c.artist)));
  b.addEventListener('click', () => player.play(c, queue));
  return b;
}
const selectedCredits = hl.credits.slice(0, 8);
$('#pf-selected').replaceChildren(...selectedCredits.map(c => playable(c, 'pf-cover-tile', selectedCredits)));

// ---------- interactive quote state (synced between cards & sidebar) ----------
const qState = {
  services: new Set(cfg.services.length ? [cfg.services[0].id] : []),
  addOns: new Set(),
  songs: 1
};

function quoteHref() {
  const params = new URLSearchParams();
  if (qState.services.size) params.set('services', [...qState.services].join(','));
  if (qState.songs > 1) params.set('songs', String(qState.songs));
  if (qState.addOns.size) params.set('addOns', [...qState.addOns].join(','));
  const qs = params.toString();
  return qs ? `/book/request?${qs}` : '/book/request';
}

function toggleService(id) {
  if (qState.services.has(id)) {
    if (qState.services.size > 1) qState.services.delete(id);
  } else {
    qState.services.add(id);
  }
  syncQuoteUI();
}

function toggleAddOn(id) {
  if (qState.addOns.has(id)) qState.addOns.delete(id);
  else qState.addOns.add(id);
  syncQuoteUI();
}

// ---------- services & add-ons ----------
const howItWorks = el('ol', { class: 'how-steps', 'aria-label': 'How booking works' }, [
  ['01', 'Send details', 'Share rough mixes, stems and references.'],
  ['02', 'Custom proposal', 'Clear pricing, turnaround and deliverables.'],
  ['03', 'Mix & revisions', 'Stream mixes inline and request revisions.'],
  ['04', 'Final release', 'Approve and unlock uncompressed masters.']
].map(([n, t, d]) => el('li', {}, el('span', { class: 'n' }, n), el('span', { class: 't' }, t), el('span', { class: 'd' }, d))));

const svcCard = s => {
  const toggleBtn = el('button', { class: 'btn btn-sm svc-toggle', type: 'button', dataset: { svcToggle: s.id } }, 'Select');
  toggleBtn.addEventListener('click', () => toggleService(s.id));
  return el('article', { class: 'pf-svc', dataset: { svcCard: s.id } },
    el('div', { class: 'pf-svc-top' },
      el('div', { class: 'pf-svc-title' },
        el('h3', { class: 'h3' }, s.name),
        s.turnaround ? el('span', { class: 'pf-pill' }, s.turnaround) : null),
      el('span', { class: 'pf-price' }, fromPrice(s))),
    s.summary ? el('p', {}, s.summary) : null,
    el('ul', { class: 'pf-incl' },
      ...cfg.includedDeliverables.map(d => el('li', { html: icons.check }, d)),
      el('li', { html: icons.check }, '2 revision rounds')),
    el('div', { class: 'pf-svc-foot' }, toggleBtn));
};

const addonCard = a => {
  const toggleBtn = el('button', { class: 'btn btn-sm addon-toggle', type: 'button', dataset: { addonToggle: a.id } }, '+ Add');
  toggleBtn.addEventListener('click', () => toggleAddOn(a.id));
  return el('article', { class: 'pf-addon-card', dataset: { addonCard: a.id } },
    el('div', { class: 'pf-svc-top' },
      el('div', { class: 'pf-svc-title' },
        el('h4', { class: 'h3' }, a.name),
        el('span', { class: 'pf-pill' }, `Per ${a.unit}`)),
      el('span', { class: 'pf-price' }, Number.isInteger(a.rateCents) ? `+${money(a.rateCents)} / ${a.unit}` : 'Custom quote')),
    a.summary ? el('p', {}, a.summary) : null,
    el('div', { class: 'pf-svc-foot' }, toggleBtn));
};

$('#pf-services').replaceChildren(
  ...cfg.services.map(svcCard),
  cfg.addOns.length ? el('div', { class: 'pf-addons-sec' },
    el('div', { class: 'pf-subhead', style: 'margin:0' },
      el('h3', { class: 'pf-h', style: 'margin:0' }, 'Optional add-ons'),
      el('span', { class: 'label' }, 'Pair with any service')),
    el('div', { class: 'pf-addons-grid' }, cfg.addOns.map(addonCard))) : null,
  el('div', { class: 'pf-addons-sec' },
    el('h3', { class: 'pf-h', style: 'margin:0' }, 'How it works'),
    howItWorks)
);

// ---------- sidebar quote builder ----------
$('#qb-services').replaceChildren(...cfg.services.map(s => {
  const b = el('button', { class: 'qb-pill', type: 'button', dataset: { qbSvc: s.id }, 'aria-pressed': 'false' }, s.name);
  b.addEventListener('click', () => toggleService(s.id));
  return b;
}));

const songVal = el('span', { class: 'qb-count', 'aria-live': 'polite' }, '1');
const setSongs = n => { qState.songs = Math.min(50, Math.max(1, n)); syncQuoteUI(); };
$('#qb-songs').replaceChildren(el('div', { class: 'stepper qb-stepper' },
  el('button', { type: 'button', 'aria-label': 'Fewer songs', onclick: () => setSongs(qState.songs - 1) }, '−'),
  songVal,
  el('button', { type: 'button', 'aria-label': 'More songs', onclick: () => setSongs(qState.songs + 1) }, '+')));

$('#qb-addons').replaceChildren(...cfg.addOns.map(a => {
  const input = el('input', { type: 'checkbox', dataset: { qbAddon: a.id } });
  input.addEventListener('change', () => toggleAddOn(a.id));
  return el('label', { class: 'qb-check' },
    input,
    el('span', { class: 'qb-check-name' }, a.name),
    el('span', { class: 'qb-check-unit' }, Number.isInteger(a.rateCents) ? `+${money(a.rateCents)}/${a.unit}` : `/${a.unit}`));
}));

function syncQuoteUI() {
  songVal.textContent = String(qState.songs);
  const selServices = cfg.services.filter(s => qState.services.has(s.id));
  const selAddOns = cfg.addOns.filter(a => qState.addOns.has(a.id));

  // Sync sidebar pills & checkboxes
  $$('[data-qb-svc]').forEach(b => {
    const on = qState.services.has(b.dataset.qbSvc);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  $$('[data-qb-addon]').forEach(inp => { inp.checked = qState.addOns.has(inp.dataset.qbAddon); });

  // Sync main service & add-on cards
  $$('[data-svc-card]').forEach(c => c.classList.toggle('is-selected', qState.services.has(c.dataset.svcCard)));
  $$('[data-svc-toggle]').forEach(b => {
    const on = qState.services.has(b.dataset.svcToggle);
    b.textContent = on ? 'Selected ✓' : 'Select';
    b.classList.toggle('btn-selected', on);
  });
  $$('[data-addon-card]').forEach(c => c.classList.toggle('is-selected', qState.addOns.has(c.dataset.addonCard)));
  $$('[data-addon-toggle]').forEach(b => {
    const on = qState.addOns.has(b.dataset.addonToggle);
    b.textContent = on ? 'Added ✓' : '+ Add';
    b.classList.toggle('btn-selected', on);
  });

  // Summary lines & estimate
  const lines = [];
  let total = 0, allPriced = selServices.length > 0;
  for (const s of selServices) {
    const lineCents = Number.isInteger(s.rateCents) ? s.rateCents * qState.songs : null;
    if (lineCents == null) allPriced = false; else total += lineCents;
    lines.push(el('li', {},
      el('span', {}, `${s.name}${qState.songs > 1 ? ` × ${qState.songs}` : ''}`),
      el('span', {}, lineCents != null ? money(lineCents) : 'Quote')));
  }
  for (const a of selAddOns) {
    const qty = a.unit === 'song' ? qState.songs : 1;
    const lineCents = Number.isInteger(a.rateCents) ? a.rateCents * qty : null;
    if (lineCents == null) allPriced = false; else total += lineCents;
    lines.push(el('li', {},
      el('span', {}, `${a.name}${qty > 1 ? ` × ${qty}` : ''}`),
      el('span', {}, lineCents != null ? money(lineCents) : 'Quote')));
  }
  const dep = cfg.payment?.depositPercent || 50;
  lines.push(el('li', { class: 'qb-total' },
    el('span', {}, allPriced ? `Est. total (${dep}% deposit)` : 'Pricing'),
    el('span', {}, allPriced ? money(total) : `Custom · ${dep}% deposit`)));

  $('#quote-lines').replaceChildren(...lines);
  $('#qb-cta').href = quoteHref();
}
syncQuoteUI();

player.onChange(({ id, playing }) => {
  $$('.pf-cover-tile').forEach(t => t.classList.toggle('is-playing', playing && t.dataset.id === id));
});

// ---------- reviews ----------
const fmtDate = d => new Date(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
$('#pf-reviews').replaceChildren(rv.count
  ? el('div', { class: 'pf-box pf-box-pad' },
      el('div', { class: 'rv-sum' }, el('span', { class: 'rv-avg' }, rv.average.toFixed(1)), el('span', { class: 'stars' }, stars(rv.average)), el('span', { class: 'label' }, `${rv.count} review${rv.count === 1 ? '' : 's'}`)),
      el('ul', { class: 'rv-list' }, rv.reviews.map(r => el('li', {},
        el('div', { class: 'rv-top' }, el('strong', {}, r.name), el('span', { class: 'stars', 'aria-label': `${r.stars} of 5` }, stars(r.stars)), el('span', { class: 'label' }, `${fmtDate(r.createdAt)}${r.source !== 'site' ? ` · ${r.source[0].toUpperCase()}${r.source.slice(1)}` : ''}`)),
        r.services?.length ? el('div', { class: 'label' }, r.services.map(s => s[0].toUpperCase() + s.slice(1)).join(', ')) : null,
        el('p', {}, r.text),
        r.reply ? el('div', { class: 'rv-reply' }, el('strong', {}, 'Iain: '), r.reply) : null))))
  : el('div', { class: 'pf-box pf-empty' }, el('p', {}, 'No direct reviews yet.'), el('a', { class: 'btn btn-sm', href: cfg.soundbetterUrl, target: '_blank', rel: 'noopener' }, 'Read reviews on SoundBetter')));

// ---------- FAQ ----------
const faq = [
  ['What files do I send?', el('ul', {}, (cfg.intake?.guidelines || []).map(g => el('li', {}, g)))],
  ['What is included?', cfg.includedDeliverables.join(', ') + '.'],
  ['Can you tune vocals before mixing?', 'Yes — add Vocal Tuning when requesting a quote for natural pitch correction and timing alignment on lead and background vocals.'],
  ['How many revisions?', 'Two rounds per song. More can be added to a proposal.'],
  ['How does payment work?', `Through Stripe after you accept a proposal: a ${cfg.payment?.depositPercent || 50}% deposit with the balance due on approval, or the full amount up front.`],
  ['How long does it take?', 'Each proposal states a delivery time. It starts once files and payment are in.'],
  ['Who owns the music?', 'You do. Files are yours once the project is paid in full.']
];
$('#pf-faq').replaceChildren(...faq.map(([q, a]) => el('details', {}, el('summary', {}, q), el('div', { class: 'ans' }, a))),
  el('p', { class: 'pf-more' }, el('a', { href: '/terms' }, 'Booking terms')));

// ---------- loyalty card (tied to signed-in account, or animated demo with shatter & reset) ----------
(async function initLoyaltyCard() {
  const stage = $('#loy-stage');
  const card = $('#loy-card');
  const grid = $('#loy-punches');
  const prog = $('#loy-progress');
  const tag = $('#loy-tag');
  const sub = $('#loy-sub');
  const copy = $('#loy-copy');
  if (!stage || !card || !grid) return;

  const user = await me();
  let real = null;
  if (user) {
    try {
      const r = await api('/api/account/loyalty');
      if (r.loyalty) real = r.loyalty;
    } catch { /* fall back to demo */ }
  }

  const total = Math.max(2, (real?.bookingsRequired || L.bookingsRequired || 10));
  const pct = real?.discountPercent || L.discountPercent || 25;
  const cols = Math.min(5, Math.ceil(total / Math.ceil(total / 5)));
  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;

  function buildSlots(filled, rewardLit) {
    grid.replaceChildren(...Array.from({ length: total }, (_, i) => {
      const isLast = i === total - 1;
      const isOn = !isLast && i < filled;
      const cls = `punch${isOn ? ' on' : ''}${isLast ? ' reward' : ''}${isLast && rewardLit ? ' lit' : ''}`;
      return el('span', { class: cls }, isLast ? '★' : String(i + 1));
    }));
  }

  if (real) {
    const active = real.activeLock;
    const filled = active ? total : real.punches;
    buildSlots(filled, Boolean(active));
    card.classList.toggle('is-unlocked', Boolean(active));
    if (tag) tag.textContent = active ? 'Active' : 'Your card';
    if (sub) sub.textContent = user.name || user.email;
    if (prog) prog.replaceChildren(el('strong', {}, active ? `${active.remaining} left` : `${real.punches} of ${total}`), active ? ` · ${pct}% off` : ' sessions');
    if (copy) {
      const msg = active
        ? `Your ${pct}% loyalty rate lock is active (${active.remaining} project${active.remaining === 1 ? '' : 's'} remaining). `
        : `${real.punches} of ${total} paid sessions toward your next ${pct}% rate lock. `;
      copy.replaceChildren(msg, real.cardUrl ? el('a', { href: real.cardUrl }, 'View full card') : el('a', { href: '/terms#loyalty' }, 'Terms'));
    }
    return;
  }

  // Demo mode: start unused, punch 1..9, hit 10 -> instant glass-card bullet shatter revealing fresh card behind it.
  buildSlots(0, false);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // Radial fracture geometry centered on slot #10 (bottom-right star at ~86%, 62%).
  const IX = 86, IY = 62;
  const ring = [
    [0, 0], [34, 0], [66, 0], [100, 0],
    [100, 32], [100, 64], [100, 100],
    [70, 100], [36, 100], [0, 100],
    [0, 68], [0, 34]
  ];
  const innerFrac = [0.36, 0.34, 0.38, 0.44, 0.48, 0.52, 0.48, 0.45, 0.38, 0.34, 0.36, 0.35];
  const inner = ring.map(([x, y], i) => [
    +(IX + (x - IX) * innerFrac[i]).toFixed(1),
    +(IY + (y - IY) * innerFrac[i]).toFixed(1)
  ]);

  const SHARDS = [];
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const [ix1, iy1] = inner[i], [ix2, iy2] = inner[j];
    const [ox1, oy1] = ring[i], [ox2, oy2] = ring[j];

    // Inner high-velocity splinter touching the bullet impact point
    const icx = (IX + ix1 + ix2) / 3, icy = (IY + iy1 + iy2) / 3;
    const idx = icx - IX, idy = icy - IY;
    const ilen = Math.hypot(idx, idy) || 1;
    SHARDS.push({
      clip: `polygon(${IX}% ${IY}%, ${ix1}% ${iy1}%, ${ix2}% ${iy2}%)`,
      dx1: `${(idx / ilen * 26).toFixed(1)}px`, dy1: `${(idy / ilen * 22 - 8).toFixed(1)}px`,
      dx2: `${(idx / ilen * 72).toFixed(1)}px`, dy2: `${(idy / ilen * 46 + 68).toFixed(1)}px`,
      rx: `${((i % 2 ? 1 : -1) * (42 + (i * 9) % 35))}deg`,
      ry: `${((i % 3 ? -1 : 1) * (35 + (i * 11) % 40))}deg`,
      rz: `${((i % 2 ? 1 : -1) * (24 + (i * 7) % 30))}deg`,
      delay: `${(i % 3) * 12}ms`,
      dur: `${520 + (i % 4) * 55}ms`
    });

    // Outer jagged glass plate
    const ocx = (ix1 + ix2 + ox1 + ox2) / 4, ocy = (iy1 + iy2 + oy1 + oy2) / 4;
    const odx = ocx - IX, ody = ocy - IY;
    const olen = Math.hypot(odx, ody) || 1;
    SHARDS.push({
      clip: `polygon(${ix1}% ${iy1}%, ${ox1}% ${oy1}%, ${ox2}% ${oy2}%, ${ix2}% ${iy2}%)`,
      dx1: `${(odx / olen * 18).toFixed(1)}px`, dy1: `${(ody / olen * 15 - 4).toFixed(1)}px`,
      dx2: `${(odx / olen * 52).toFixed(1)}px`, dy2: `${(ody / olen * 34 + 78).toFixed(1)}px`,
      rx: `${((i % 2 ? -1 : 1) * (24 + (i * 7) % 24))}deg`,
      ry: `${((i % 3 ? 1 : -1) * (22 + (i * 9) % 26))}deg`,
      rz: `${((i % 2 ? -1 : 1) * (14 + (i * 5) % 22))}deg`,
      delay: `${24 + (i % 4) * 14}ms`,
      dur: `${620 + (i % 4) * 60}ms`
    });
  }

  let hovered = false;
  stage.addEventListener('mouseenter', () => { hovered = true; });
  stage.addEventListener('mouseleave', () => { hovered = false; });

  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function waitUnpaused(ms) {
    await wait(ms);
    while (document.hidden || hovered) await wait(250);
  }

  function shatterFromFullCard() {
    // Capture the glowing 10/10 card as real fractured glass shards layered ABOVE the fresh card.
    const layer = el('div', { class: 'pc-shards', 'aria-hidden': 'true' });
    const flash = el('div', { class: 'pc-impact' });
    flash.style.left = `${IX}%`;
    flash.style.top = `${IY}%`;
    layer.append(flash);

    for (const s of SHARDS) {
      const clone = card.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
      clone.classList.add('pc-shard-card');
      clone.style.clipPath = s.clip;
      clone.style.setProperty('--dx1', s.dx1);
      clone.style.setProperty('--dy1', s.dy1);
      clone.style.setProperty('--dx2', s.dx2);
      clone.style.setProperty('--dy2', s.dy2);
      clone.style.setProperty('--srx', s.rx);
      clone.style.setProperty('--sry', s.ry);
      clone.style.setProperty('--srz', s.rz);
      clone.style.animationDelay = s.delay;
      clone.style.animationDuration = s.dur;
      layer.append(clone);
    }

    // Immediately swap the underlying card to a fresh unused one so it is revealed behind the flying glass!
    card.classList.remove('is-unlocked');
    buildSlots(0, false);
    if (prog) prog.replaceChildren(el('strong', {}, `0 of ${total}`));
    card.classList.add('is-revealed');

    stage.append(layer);
    setTimeout(() => { layer.remove(); card.classList.remove('is-revealed'); }, 900);
  }

  (async function loop() {
    while (true) {
      card.classList.remove('is-unlocked', 'is-revealed');
      buildSlots(0, false);
      if (prog) prog.replaceChildren(el('strong', {}, `0 of ${total}`));
      await waitUnpaused(850);

      // Punch 1 through N-1
      const slots = [...grid.children];
      for (let i = 0; i < total - 1; i++) {
        slots[i].classList.add('on', 'punch-pop');
        if (prog) prog.replaceChildren(el('strong', {}, `${i + 1} of ${total}`));
        await waitUnpaused(250);
      }

      // Punch 10: activate the glowing star and IMMEDIATELY shatter like shot glass
      const last = slots[total - 1];
      last.classList.add('lit', 'punch-pop');
      card.classList.add('is-unlocked');
      if (prog) prog.replaceChildren(el('strong', {}, `${total} of ${total}`), ` · ${pct}%`);
      await wait(140);
      shatterFromFullCard();
      await waitUnpaused(1150);
    }
  })();
})();
