// Navbar: live status pill (fixed slot, never shifts) and mobile menu.
import { $, api } from './lib.js?v=30';
import { initRouter } from './router.js?v=30';

const subscribers = new Set();
let last = null;

export function renderPill(s) {
  const pill = $('#status-pill');
  if (!pill) return;
  const live = Boolean(s && s.live);
  pill.classList.toggle('is-live', live);
  pill.querySelector('.txt').textContent = live ? 'Live' : 'Off-Air';
  pill.title = live ? `Streaming now on twitch.tv/${s.channel}` : 'Not streaming right now';
  pill.setAttribute('aria-label', live ? 'Live on Twitch now. Opens the stream' : '');
  pill.setAttribute('aria-hidden', String(!live));
  pill.tabIndex = live ? 0 : -1;
  if (s && s.channel) pill.href = `https://www.twitch.tv/${s.channel}`;
}

export async function refreshStatus() {
  try {
    last = await api('/api/twitch/status');
    renderPill(last);
    subscribers.forEach(fn => fn(last));
  } catch { /* keep the previous state */ }
  return last;
}

export function onStatus(fn) { subscribers.add(fn); if (last) fn(last); }

// Signed in user, shared by every page. Resolves to null when signed out.
let mePromise = null;
export function me() {
  mePromise ||= api('/api/account/me').then(r => r.user).catch(() => null);
  return mePromise;
}

function ensureAccountSlot() {
  const right = $('.nav-right');
  if (!right || $('#acct-slot')) return null;
  const slot = document.createElement('span');
  slot.id = 'acct-slot'; slot.className = 'acct-slot';
  right.insertBefore(slot, $('.nav-book', right) || right.firstChild);
  return slot;
}

function accountLinks(user) {
  const label = user ? 'Account' : 'Sign in';
  const href = user ? '/account' : `/signin?next=${encodeURIComponent(location.pathname + location.search)}`;
  const slot = $('#acct-slot') || ensureAccountSlot();
  if (slot && !$('#nav-acct')) {
    const a = document.createElement('a');
    a.id = 'nav-acct'; a.className = 'nav-acct'; a.href = href; a.textContent = label;
    if (location.pathname === '/account' || location.pathname === '/signin') a.setAttribute('aria-current', 'page');
    slot.append(a);
  }
  const menu = $('#mobile-menu');
  if (menu && !$('#menu-acct')) {
    const a = document.createElement('a');
    a.id = 'menu-acct'; a.href = href; a.textContent = label;
    if (location.pathname === '/account' || location.pathname === '/signin') a.setAttribute('aria-current', 'page');
    menu.append(a);
  }
}

function attachCounters(root = document) {
  root.querySelectorAll('textarea[maxlength]:not([data-counted])').forEach(t => {
    t.dataset.counted = '1';
    const max = Number(t.getAttribute('maxlength'));
    const c = document.createElement('div');
    c.className = 'char-count'; c.setAttribute('aria-live', 'polite');
    const paint = () => { c.textContent = `${t.value.length.toLocaleString()} / ${max.toLocaleString()}`; c.classList.toggle('near', t.value.length > max * 0.9); };
    t.addEventListener('input', paint);
    t.after(c); paint();
  });
}

function bindTablists() {
  document.querySelectorAll('[role="tablist"]:not([data-tabbound])').forEach(list => {
    list.dataset.tabbound = '1';
    list.addEventListener('keydown', e => {
      const tabs = [...list.querySelectorAll('[role="tab"]:not([hidden])')];
      const idx = tabs.indexOf(document.activeElement);
      if (idx < 0) return;
      let next = idx;
      if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      else return;
      e.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    });
  });
}

let revealObserver = null;
function bindReveals() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
  const targets = document.querySelectorAll('section.block, .course-band, .how-steps, .pf-svc, .c-day');
  if (!targets.length) return;
  revealObserver ||= new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      revealObserver.unobserve(entry.target);
    });
  }, { threshold: 0.06, rootMargin: '0px 0px -24px 0px' });
  targets.forEach(el => {
    if (el.dataset.revealBound) return;
    el.dataset.revealBound = '1';
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return;
    el.classList.add('reveal');
    revealObserver.observe(el);
  });
}

let navBound = false;
function syncSiteLinks() {
  api('/api/config').then(c => {
    if (c.soundbetterUrl) document.querySelectorAll('[data-soundbetter], footer a[href*="soundbetter.com"]').forEach(a => { a.href = c.soundbetterUrl; });
    if (c.musoProfileUrl) document.querySelectorAll('footer a[href*="muso.ai"]').forEach(a => { a.href = c.musoProfileUrl; });
    if (c.twitchChannel) document.querySelectorAll('footer a[href*="twitch.tv"]').forEach(a => { a.href = `https://www.twitch.tv/${c.twitchChannel}`; });
    if (c.heroImage) document.querySelectorAll('.pf-cover img').forEach(img => { if (!img.src.endsWith(c.heroImage)) img.src = c.heroImage; });
  }).catch(() => {});
}
export function initNav() {
  if (navBound) return;
  navBound = true;
  initRouter();
  ensureAccountSlot();
  me().then(accountLinks);
  syncSiteLinks();
  attachCounters();
  bindTablists();
  bindReveals();
  new MutationObserver(() => { attachCounters(); bindTablists(); bindReveals(); }).observe(document.body, { childList: true, subtree: true });
  const btn = $('#menu-btn');
  const menu = $('#mobile-menu');
  if (btn && menu) {
    btn.addEventListener('click', () => {
      const open = menu.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(open));
    });
    menu.addEventListener('click', e => { if (e.target.closest('a')) { menu.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); } });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && menu.classList.contains('open')) {
        menu.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); btn.focus();
      }
    });
  }
  refreshStatus();
  setInterval(refreshStatus, 60000);
}
