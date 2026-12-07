// Recording course page (unified single-view layout). Everything comes from config/studio.json → course.
import { $, el, api, money } from './lib.js?v=24';
import { initNav } from './nav.js?v=24';
import { registerCleanup } from './router.js?v=24';

initNav();

export async function mount() {
  if (!$('#c-days')) return;

  const [cfg, stats] = await Promise.all([api('/api/config'), api('/api/credits/stats').catch(() => null)]);
  if (!$('#c-days')) return;

  const c = cfg.course || {};
  const tbd = () => el('span', { class: 'tbd' }, 'To be announced');
  const val = v => (v == null || v === '' || (Array.isArray(v) && !v.length) ? tbd() : v);
  const fmtDay = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const next = (c.sessions || []).find(s => s.start >= new Date().toISOString().slice(0, 10));
  const place = [c.venue, c.city].filter(Boolean).join(', ');

  // Header
  if (c.title) $('#c-title').textContent = c.title;
  $('#c-sub').textContent = [c.venue, c.city].filter(Boolean).join(' · ');
  $('#c-meta').replaceChildren(...[
    c.lengthDays && `${c.lengthDays} days`, c.classSize, Number.isInteger(c.priceCents) && `${money(c.priceCents)} per student`,
    next ? `Next class ${fmtDay(next.start)}` : 'Next class to be announced'
  ].filter(Boolean).map(t => el('span', {}, t)));

  // Three-day syllabus
  $('#c-days').replaceChildren(...(c.days || []).map((d, i) => el('article', { class: 'c-day' },
    el('div', { class: 'c-day-n' }, String(i + 1)),
    el('div', {},
      el('h3', { class: 'h3' }, d.title || `Day ${i + 1}`),
      el('div', { class: 'label' }, d.hours || c.dailyHours || 'Hours to be announced'),
      el('ul', { class: 'c-topics' }, (d.topics || []).map(t => el('li', {}, t)))))));

  // Upcoming dates
  const sessions = c.sessions || [];
  $('#c-dates').replaceChildren(sessions.length
    ? el('div', { class: 'pf-box pf-box-pad' }, el('ul', { class: 'c-sessions' }, sessions.map(s => el('li', {},
        el('div', {}, el('div', { class: 'c-when' }, s.end && s.end !== s.start ? `${fmtDay(s.start)} – ${fmtDay(s.end)}` : fmtDay(s.start)), s.note ? el('div', { class: 'label' }, s.note) : null),
        el('span', { class: `status${s.full ? '' : ' s-proposal'}` }, s.full ? 'Full' : s.seatsLeft != null ? `${s.seatsLeft} spots left` : 'Open'),
        s.full ? null : el('a', { class: 'btn btn-sm', href: '/book/request?course=1' }, 'Enroll')))))
    : el('div', { class: 'pf-box pf-empty' }, el('p', {}, 'Upcoming Burbank dates are being scheduled. Leave your email to get first access when seats open.'), el('a', { class: 'btn btn-primary btn-sm', href: '/book/request?course=1' }, 'Get notified when dates open')));

  // Unified location, prep & policies
  const infoRows = [
    ['Studio', place || null],
    ['Address', c.address],
    ['Parking', c.parking],
    ['Daily hours', c.dailyHours],
    ['Requirements', c.requirements],
    ['What to bring', c.bring],
    ['Included', c.included],
    ['Policies', (c.policies || []).length ? el('ul', { class: 'c-list' }, c.policies.map(p => el('li', {}, p))) : null]
  ];
  $('#c-info').replaceChildren(...infoRows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, val(v))]));

  // Optional equipment section (only shown when populated)
  if ((c.gear || []).length) {
    $('#c-gear-sec').hidden = false;
    $('#c-gear').replaceChildren(el('ul', { class: 'c-list' }, c.gear.map(g => el('li', {}, g))));
  }

  // Instructor
  const portrait = el('img', { src: '/assets/iain-findlay-portrait.jpg', alt: 'Iain Findlay' });
  const avatar = el('div', { class: 'pf-avatar c-avatar' }, portrait);
  portrait.addEventListener('error', () => { portrait.remove(); avatar.textContent = 'IF'; });
  $('#c-instructor').replaceChildren(el('div', { class: 'c-instructor' },
    avatar,
    el('div', {},
      el('h3', { class: 'pf-name', style: 'font-size:28px' }, 'Iain Findlay'),
      el('div', { class: 'pf-sub' }, 'Recording, mixing and mastering engineer · Los Angeles'),
      stats ? el('div', { class: 'pf-meta' }, el('span', {}, `${stats.totalCount} credits`), stats.certifiedUnits ? el('span', {}, `${Math.round(stats.certifiedUnits / 1e6)}M RIAA certified units`) : null) : null,
      (cfg.featuredArtists || []).length ? el('p', { class: 'c-artists' }, cfg.featuredArtists.slice(0, 8).join(', ')) : null,
      el('div', { class: 'c-links' }, el('a', { href: '/?credits=open#work' }, 'Credits'), el('a', { href: '/book' }, 'Booking profile')))));

  // FAQ
  $('#c-faq').replaceChildren(...(c.faq || []).map(f => el('details', {}, el('summary', {}, f.q), el('div', { class: 'ans' }, val(f.a)))));

  // Sticky details card
  $('#c-details').replaceChildren(...[
    ['Length', c.lengthDays ? `${c.lengthDays} days` : null],
    ['Location', place || null],
    ['Class size', c.classSize],
    ['Hours', c.dailyHours],
    ['Next class', next ? fmtDay(next.start) : null]
  ].map(([k, v]) => el('li', {}, el('span', {}, k), el('span', {}, val(v)))));
  if (Number.isInteger(c.priceCents)) $('#c-price').textContent = money(c.priceCents);
}

if (!window.__spaBoot) mount().then(registerCleanup);
