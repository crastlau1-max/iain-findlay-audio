// Recording course page (unified single-view layout). Everything comes from config/studio.json → course.
import { $, el, api, money } from './lib.js?v=28';
import { initNav } from './nav.js?v=28';
import { registerCleanup } from './router.js?v=28';

initNav();

export async function mount() {
  if (!$('#c-days')) return;

  const [cfg, stats] = await Promise.all([api('/api/config'), api('/api/credits/stats').catch(() => null)]);
  if (!$('#c-days')) return;

  const c = cfg.course || {};
  if (cfg.heroImage) { const cov = $('.pf-cover img'); if (cov && !cov.src.endsWith(cfg.heroImage)) cov.src = cfg.heroImage; }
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

  // Inline enrollment / waitlist form
  const sessions = c.sessions || [];
  const openSessions = sessions.filter(s => !s.full);
  const signupWrap = $('#c-signup-wrap');
  function openSignup(sessionStart = '') {
    if (!signupWrap) return;
    signupWrap.hidden = false;
    const errBox = el('div', { class: 'form-error', role: 'alert' });
    const sessionSelect = openSessions.length ? el('select', { class: 'input', name: 'sessionStart' },
      el('option', { value: '' }, 'Any upcoming date / waitlist'),
      ...openSessions.map(s => el('option', { value: s.start, selected: s.start === sessionStart },
        s.end && s.end !== s.start ? `${fmtDay(s.start)} – ${fmtDay(s.end)}` : fmtDay(s.start)))) : null;
    const submitBtn = el('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, openSessions.length ? 'Request a seat' : 'Join waitlist');
    const form = el('form', { class: 'pf-box pf-box-pad c-signup-form' },
      el('div', { class: 'c-signup-head' },
        el('div', {},
          el('h3', { class: 'h3', style: 'margin:0' }, openSessions.length ? 'Reserve your seat' : 'Join the course waitlist'),
          el('div', { class: 'label', style: 'margin-top:4px' }, openSessions.length ? 'No payment due yet — Iain will confirm availability by email.' : 'Get first access as soon as new Burbank dates are announced.')),
        el('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { signupWrap.hidden = true; } }, 'Close')),
      el('div', { class: 'c-signup-grid' },
        el('div', { class: 'field' }, el('label', { for: 'cs-name' }, 'Full name'), el('input', { id: 'cs-name', class: 'input', name: 'name', required: true, autocomplete: 'name', placeholder: 'Your name' })),
        el('div', { class: 'field' }, el('label', { for: 'cs-email' }, 'Email'), el('input', { id: 'cs-email', class: 'input', name: 'email', type: 'email', required: true, autocomplete: 'email', placeholder: 'you@example.com' })),
        el('div', { class: 'field' }, el('label', { for: 'cs-phone' }, 'Phone (optional)'), el('input', { id: 'cs-phone', class: 'input', name: 'phone', type: 'tel', autocomplete: 'tel', placeholder: '(555) 123-4567' })),
        el('div', { class: 'field' }, el('label', { for: 'cs-exp' }, 'Experience level'),
          el('select', { id: 'cs-exp', class: 'input', name: 'experience' },
            ['Beginner', 'Home studio / Intermediate', 'Working engineer / Producer'].map(x => el('option', { value: x }, x))))),
      sessionSelect ? el('div', { class: 'field', style: 'margin-top:12px' }, el('label', {}, 'Preferred date'), sessionSelect) : null,
      el('div', { class: 'field', style: 'margin-top:12px' }, el('label', { for: 'cs-note' }, 'Goals or questions (optional)'), el('textarea', { id: 'cs-note', class: 'input', name: 'note', rows: 2, placeholder: 'What do you want to get out of the course?' })),
      errBox,
      el('div', { style: 'margin-top:14px;display:flex;gap:10px;align-items:center' }, submitBtn));

    form.addEventListener('submit', async e => {
      e.preventDefault();
      errBox.textContent = '';
      submitBtn.disabled = true; submitBtn.textContent = 'Sending…';
      try {
        const body = Object.fromEntries(new FormData(form));
        await api('/api/course/signup', { method: 'POST', body });
        signupWrap.replaceChildren(el('div', { class: 'pf-box pf-box-pad' },
          el('h3', { class: 'h3', style: 'margin:0' }, 'You\'re on the list'),
          el('p', { class: 'label', style: 'margin:8px 0 0;font-size:14px' }, 'Thanks — Iain\'s team has your inquiry and will reach out by email with next steps.')));
      } catch (err) {
        errBox.textContent = err.message || 'Could not submit right now.';
        submitBtn.disabled = false; submitBtn.textContent = openSessions.length ? 'Request a seat' : 'Join waitlist';
      }
    });
    signupWrap.replaceChildren(form);
    signupWrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
    $('#cs-name')?.focus();
  }

  const sideBtn = $('#c-enroll-btn');
  if (sideBtn) {
    sideBtn.textContent = openSessions.length ? 'Enroll' : 'Join waitlist';
    sideBtn.onclick = () => openSignup(openSessions[0]?.start || '');
  }

  // Upcoming dates
  $('#c-dates').replaceChildren(sessions.length
    ? el('div', { class: 'pf-box pf-box-pad' }, el('ul', { class: 'c-sessions' }, sessions.map(s => el('li', {},
        el('div', {}, el('div', { class: 'c-when' }, s.end && s.end !== s.start ? `${fmtDay(s.start)} – ${fmtDay(s.end)}` : fmtDay(s.start)), s.note ? el('div', { class: 'label' }, s.note) : null),
        el('span', { class: `status${s.full ? '' : ' s-proposal'}` }, s.full ? 'Full' : s.seatsLeft != null ? `${s.seatsLeft} spots left` : 'Open'),
        s.full ? null : el('button', { class: 'btn btn-sm', type: 'button', onclick: () => openSignup(s.start) }, 'Enroll')))))
    : el('div', { class: 'pf-box pf-empty' }, el('p', {}, 'Upcoming Burbank dates are being scheduled. Leave your email to get first access when seats open.'), el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => openSignup('') }, 'Get notified when dates open')));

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

  // Compact instructor header inside sidebar above Details
  const portrait = el('img', { src: cfg.portraitImage || '/assets/iain-findlay-portrait.jpg', alt: 'Iain Findlay' });
  const avatar = el('div', { class: 'pf-avatar c-avatar-sm' }, portrait);
  portrait.addEventListener('error', () => { portrait.remove(); avatar.textContent = 'IF'; });
  $('#c-instructor').replaceChildren(
    avatar,
    el('div', { style: 'min-width:0' },
      el('div', { class: 'c-inst-kicker' }, 'Instructor'),
      el('div', { class: 'c-inst-name' }, 'Iain Findlay'),
      el('div', { class: 'label' }, stats ? `${stats.totalCount} credits · ${cfg.city || 'Los Angeles'}` : (cfg.city || 'Los Angeles'))));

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
