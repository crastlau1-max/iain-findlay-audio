// Persistent-audio client-side router for main public pages.
// Keeps <header> and the <audio> transport deck mounted so playback never interrupts on navigation.
import { $, $$ } from './lib.js?v=21';

const ROUTES = {
  '/': './home.js?v=21',
  '/credits': './credits-page.js?v=21',
  '/book': './book-page.js?v=21',
  '/course': './course-page.js?v=21',
  '/live': './live-page.js?v=21',
  '/terms': null
};

let cleanup = null;
let navSeq = 0;

export function registerCleanup(fn) {
  cleanup = typeof fn === 'function' ? fn : null;
}

function normPath(p) {
  return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
}

function syncHeader(pathname) {
  $$('.nav-links a, #mobile-menu a').forEach(a => {
    const href = normPath(new URL(a.href, location.origin).pathname);
    if (href === pathname) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const bookBtn = $('.nav-book');
  if (bookBtn) {
    if (pathname === '/book') { bookBtn.href = '/book/request'; bookBtn.textContent = 'Request a quote'; }
    else { bookBtn.href = '/book'; bookBtn.textContent = 'Book'; }
  }
  const menu = $('#mobile-menu'), btn = $('#menu-btn');
  if (menu?.classList.contains('open')) {
    menu.classList.remove('open');
    btn?.setAttribute('aria-expanded', 'false');
  }
}

async function navigate(url, { push = true } = {}) {
  const target = new URL(url, location.origin);
  const path = normPath(target.pathname);
  if (!(path in ROUTES)) { location.href = target.href; return; }
  if (push && target.pathname === location.pathname && target.search === location.search && target.hash) {
    const el = document.getElementById(target.hash.slice(1));
    if (el) { el.scrollIntoView({ behavior: 'smooth' }); history.pushState(null, '', target.href); return; }
  }

  const seq = ++navSeq;
  try {
    const res = await fetch(target.pathname + target.search, { headers: { Accept: 'text/html' } });
    if (!res.ok || seq !== navSeq) { if (seq === navSeq) location.href = target.href; return; }
    const html = await res.text();
    if (seq !== navSeq) return;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const nextMain = doc.querySelector('main');
    const curMain = document.querySelector('main');
    if (!nextMain || !curMain) { location.href = target.href; return; }

    const swap = () => {
      try { cleanup?.(); } catch {}
      cleanup = null;
      curMain.replaceWith(document.importNode(nextMain, true));
      document.title = doc.title || document.title;
      if (push) history.pushState(null, '', target.href);
      syncHeader(path);
      if (target.hash) {
        const anchor = document.getElementById(target.hash.slice(1));
        if (anchor) anchor.scrollIntoView();
        else window.scrollTo(0, 0);
      } else {
        window.scrollTo(0, 0);
      }
    };

    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await document.startViewTransition(swap).updateCallbackDone;
    } else {
      swap();
    }

    const modPath = ROUTES[path];
    if (modPath) {
      window.__spaBoot = true;
      const mod = await import(modPath);
      window.__spaBoot = false;
      if (seq === navSeq && typeof mod.mount === 'function') {
        const c = await mod.mount();
        if (seq === navSeq) registerCleanup(c);
      }
    }
  } catch {
    location.href = target.href;
  }
}

let bound = false;
export function initRouter() {
  if (bound) return;
  bound = true;
  document.addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a || a.target || a.hasAttribute('download')) return;
    let url;
    try { url = new URL(a.href, location.origin); } catch { return; }
    if (url.origin !== location.origin) return;
    const path = normPath(url.pathname);
    if (!(path in ROUTES)) return;
    // Clicking Credits in the nav expands & scrolls to the inline Credits catalog on the homepage
    if (path === '/credits' && a.closest('.nav-links, #mobile-menu')) {
      e.preventDefault();
      if (normPath(location.pathname) === '/') {
        const toggle = $('#hub-credits-toggle');
        if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
        else $('#work')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const menu = $('#mobile-menu'), btn = $('#menu-btn');
        if (menu?.classList.contains('open')) { menu.classList.remove('open'); btn?.setAttribute('aria-expanded', 'false'); }
      } else {
        navigate('/?credits=open#work', { push: true });
      }
      return;
    }
    if (path === normPath(location.pathname) && url.search === location.search && !url.hash) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    e.preventDefault();
    navigate(url.href, { push: true });
  });
  window.addEventListener('popstate', () => {
    const path = normPath(location.pathname);
    if (path in ROUTES) navigate(location.href, { push: false });
  });
}
