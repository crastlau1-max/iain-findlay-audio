// Booking profile: standardized services, add-ons, interactive quote builder, loyalty card, reviews and FAQ.
import { $, $$, el, api, icons, artwork, badges, money } from './lib.js?v=20';
import * as player from './player.js?v=20';
import { initNav } from './nav.js?v=20';
import { mountLoyaltyCard } from './loyalty-card.js?v=20';
import { registerCleanup } from './router.js?v=20';

initNav();

export async function mount() {
  const tabs = $$('.pf-tabs [role="tab"]');
  if (!tabs.length) return;
  const cleanups = [];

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
  const onHash = () => show(readTab());
  addEventListener('hashchange', onHash);
  cleanups.push(() => removeEventListener('hashchange', onHash));

  const [cfg, stats, hl, rv] = await Promise.all([
    api('/api/config'),
    api('/api/credits/stats'),
    api('/api/credits/highlights?limit=8'),
    api('/api/reviews').catch(() => ({ count: 0, average: null, reviews: [] }))
  ]);
  if (!$('#pf-services')) return () => cleanups.forEach(fn => fn());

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

  // ---------- interactive quote state ----------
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
    if (qState.services.has(id)) { if (qState.services.size > 1) qState.services.delete(id); }
    else qState.services.add(id);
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
      el('div', { class: 'pf-addon-head' },
        el('h4', { class: 'h3' }, a.name),
        el('div', { class: 'pf-addon-meta' },
          el('span', { class: 'pf-price' }, Number.isInteger(a.rateCents) ? `+${money(a.rateCents)} / ${a.unit}` : 'Custom quote'),
          el('span', { class: 'pf-pill' }, `Per ${a.unit}`))),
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

    $$('[data-qb-svc]').forEach(b => {
      const on = qState.services.has(b.dataset.qbSvc);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $$('[data-qb-addon]').forEach(inp => { inp.checked = qState.addOns.has(inp.dataset.qbAddon); });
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

  cleanups.push(player.onChange(({ id, playing }) => {
    $$('.pf-cover-tile').forEach(t => t.classList.toggle('is-playing', playing && t.dataset.id === id));
  }));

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

  // ---------- 3D loyalty card ----------
  const loyRoot = $('#loyalty');
  if (loyRoot) cleanups.push(mountLoyaltyCard(loyRoot, cfg));

  return () => cleanups.forEach(fn => { try { fn(); } catch {} });
}

if (!window.__spaBoot) mount().then(registerCleanup);
