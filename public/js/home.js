// Studio Hub homepage: hero plaques, metrics, 5-track playable catalog preview, booking + 3D loyalty card, course & live.
const moved = { '#book': '/book', '#loyalty': '/book#loyalty', '#course': '/course', '#live': '/live' };
if (moved[location.hash]) location.replace(moved[location.hash].replace(/(#.*)?$/, m => location.search + m));

import { $, $$, el, api, icons, artwork, badges, money } from './lib.js?v=21';
import * as player from './player.js?v=21';
import { initNav, onStatus } from './nav.js?v=21';
import { mountLoyaltyCard } from './loyalty-card.js?v=21';
import { mountConsole } from './discography.js?v=21';
import { registerCleanup } from './router.js?v=21';

initNav();
const EQ_HTML = '<span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>';

export async function mount() {
  const wall = $('#plaques');
  if (!wall) return;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cleanups = [];

  const [cfg, stats, hl, top] = await Promise.all([
    api('/api/config'),
    api('/api/credits/stats'),
    api('/api/credits/highlights?limit=24'),
    api('/api/credits?sort=popularity&limit=60')
  ]);
  if (!wall.isConnected) return;
  window.__musoUrl = cfg.musoProfileUrl;
  if (cfg.heroImage) { const hi = $('.hero-photo img'); if (hi && !hi.src.endsWith(cfg.heroImage)) hi.src = cfg.heroImage; }

  // ---------- hero plaques ----------
  function pickPlaques(list, n) {
    const out = [], seen = new Set();
    for (const c of list) { const k = c.artist.split(',')[0]; if (!seen.has(k)) { seen.add(k); out.push(c); } if (out.length === n) return out; }
    for (const c of list) { if (!out.includes(c)) out.push(c); if (out.length === n) break; }
    return out;
  }
  const opening = pickPlaques(hl.credits, 6);
  const pool = [...opening];
  {
    const seenArt = new Set(opening.map(c => c.artworkUrl || c.id));
    for (const c of top.credits) {
      const key = c.artworkUrl || `${c.artist}|${c.album}`;
      if (seenArt.has(key)) continue;
      seenArt.add(key); pool.push(c);
      if (pool.length === 20) break;
    }
  }
  const leadPool = [opening[0], ...pool.filter(c => c !== opening[0] && (c.certifications?.riaa || c.certifications?.grammy))].slice(0, 6);
  const tiles = [];

  function face(c, kind) {
    return el('div', { class: 'face' },
      artwork(c.artworkUrl, c.album ? `${c.album} cover` : ''),
      badges(c, { max: kind === 'lead' ? 2 : 1 }),
      el('div', { class: 'meta' }, el('div', { class: 't' }, c.title.replace(/\s*\((feat|with)\.?[^)]*\)/i, '')), el('div', { class: 'a' }, `${c.artist} · ${c.year}`)),
      el('span', { class: 'play-hint', html: icons.play }));
  }
  function setTile(tile, c, animate) {
    tile._credit = c;
    tile.dataset.id = c.id;
    tile.setAttribute('aria-label', `Play ${c.title} by ${c.artist}`);
    const next = face(c, tile._kind);
    const old = tile.querySelector('.face');
    if (!animate || !old) { tile.replaceChildren(next); return; }
    next.classList.add('entering');
    tile.append(next);
    requestAnimationFrame(() => requestAnimationFrame(() => { next.classList.remove('entering'); old.classList.add('leaving'); }));
    setTimeout(() => old.remove(), 900);
  }
  wall.replaceChildren();
  opening.forEach((c, i) => {
    const kind = i === 0 ? 'lead' : i < 3 ? 'side' : 'small';
    const tile = el('button', { class: `plaque ${kind}`, type: 'button' });
    tile._kind = kind;
    tile.addEventListener('click', () => player.play(tile._credit, pool));
    setTile(tile, c, false);
    tiles.push(tile);
    wall.append(tile);
  });

  let paused = false, step = 0;
  wall.addEventListener('mouseenter', () => paused = true);
  wall.addEventListener('mouseleave', () => paused = false);
  wall.addEventListener('focusin', () => paused = true);
  wall.addEventListener('focusout', () => paused = false);
  const playingHere = () => { const { id, playing } = player.current(); return playing && tiles.some(t => t.dataset.id === id); };
  function rotate() {
    if (paused || document.hidden || playingHere() || !wall.isConnected) return;
    const visible = new Set(tiles.map(t => t._credit.id));
    step++;
    const useLead = step % 4 === 0 && leadPool.length > 1;
    const tile = useLead ? tiles[0] : tiles[1 + ((step - 1) % (tiles.length - 1))];
    const source = useLead ? leadPool : pool;
    const start = source.indexOf(tile._credit);
    for (let k = 1; k <= source.length; k++) {
      const c = source[(Math.max(start, 0) + k) % source.length];
      if (!visible.has(c.id)) { setTile(tile, c, true); break; }
    }
  }
  if (!reduceMotion) {
    const rotTimer = setInterval(rotate, 4200);
    cleanups.push(() => clearInterval(rotTimer));
  }
  $('#hear-btn')?.addEventListener('click', () => player.play(tiles[0]._credit, pool));

  if (!reduceMotion && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    wall.addEventListener('pointermove', e => {
      const p = e.target.closest('.plaque'); if (!p) return;
      const r = p.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      p.style.setProperty('--mx', `${x * 100}%`); p.style.setProperty('--my', `${y * 100}%`);
      const k = p.classList.contains('lead') ? 3 : 5;
      p.style.setProperty('--ry', `${(x - .5) * k}deg`); p.style.setProperty('--rx', `${(.5 - y) * k}deg`);
    });
    wall.addEventListener('pointerout', e => {
      const p = e.target.closest('.plaque'); if (!p || p.contains(e.relatedTarget)) return;
      p.style.setProperty('--rx', '0deg'); p.style.setProperty('--ry', '0deg');
    });
  }

  // ---------- metrics ----------
  const fmtInt = n => Math.floor(n).toLocaleString('en-US');
  const metrics = [
    ...(stats.spotifyStreams ? [{ k: 'Streams', ticker: true }] : []),
    { v: stats.totalCount, k: 'Credits' },
    ...(stats.certifiedUnits ? [{ v: stats.certifiedUnits / 1e6, k: 'RIAA certified units', suffix: 'M' }] : [{ v: stats.certifiedCount, k: 'RIAA certified records' }]),
    { v: stats.artistCount, k: 'Artists' },
    { v: new Date().getFullYear() - stats.firstYear, k: 'Years of credits' }
  ].slice(0, 5);
  const metricEls = metrics.map(m => {
    const v = el('div', { class: `v${m.ticker ? ' ticker' : ''}` });
    return { m, v, node: el('div', { class: 'metric' }, v, el('div', { class: 'k' }, m.k)) };
  });
  $('#metrics')?.replaceChildren(...metricEls.map(x => x.node));
  function paintMetric(x, t) {
    const { m, v } = x;
    if (m.ticker) v.textContent = `${fmtInt(stats.spotifyStreams * t)}+`;
    else v.textContent = `${Math.round(m.v * t)}${m.suffix || ''}`;
  }
  const ease = t => 1 - Math.pow(1 - t, 3);
  if (reduceMotion) metricEls.forEach(x => paintMetric(x, 1));
  else {
    const t0 = performance.now(), dur = 1200;
    (function tick(now) {
      const t = Math.min(1, (now - t0) / dur);
      metricEls.forEach(x => paintMetric(x, ease(t)));
      if (t < 1) requestAnimationFrame(tick);
    })(t0);
  }

  // ---------- 01 · expandable / contractable credits catalog ----------
  const hubList = $('#hub-credits');
  const compactBox = $('#hub-credits-compact');
  const consoleWrap = $('#hub-console-wrap');
  const consoleRoot = $('#hub-console');
  const toggleBtn = $('#hub-credits-toggle');
  const toggleFoot = $('#hub-credits-toggle-foot');
  const hubCredits = top.credits.filter(c => c.hasPreview).slice(0, 5);

  if (hubList) {
    const nowState = player.current();
    hubList.replaceChildren(...hubCredits.map((c, i) => {
      const playing = nowState.playing && nowState.id === c.id;
      const row = el('li', { class: `row${playing ? ' is-playing' : ''}`, dataset: { id: c.id }, tabindex: '0', 'aria-label': `${c.title} by ${c.artist}` },
        el('span', { class: 'idx' }, String(i + 1)),
        artwork(c.artworkUrl, ''),
        el('div', { style: 'min-width:0' }, c.certifications?.riaa || c.certifications?.grammy ? badges(c, { max: 1 }) : '', el('div', { class: 't', title: c.title }, c.title), el('div', { class: 'a' }, c.artist)),
        el('div', { class: 'al', title: c.album }, c.album),
        el('div', { class: 'ro', title: c.role }, c.role),
        el('div', { class: 'yr' }, c.year || ''),
        el('button', { class: 'play-btn', type: 'button', 'aria-label': `Play ${c.title}`, html: playing ? EQ_HTML : icons.play })
      );
      row.addEventListener('click', () => player.play(c, hubCredits));
      row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); player.play(c, hubCredits); } });
      return row;
    }));
    const meta = $('#hub-credits-meta');
    if (meta) meta.textContent = `Showing 5 of ${stats.totalCount} credits · Audio keeps playing as you browse`;
    if (toggleBtn) toggleBtn.textContent = `Show all ${stats.totalCount} credits`;
  }

  let expanded = false;
  let consoleMounted = false;
  function setExpanded(next, scrollToSection = false) {
    expanded = next;
    if (expanded && !consoleMounted && consoleRoot) {
      consoleMounted = true;
      mountConsole(consoleRoot, { bounded: true, perPage: 50 });
    }
    if (compactBox) compactBox.hidden = expanded;
    if (consoleWrap) consoleWrap.hidden = !expanded;
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', String(expanded));
      toggleBtn.textContent = expanded ? 'Collapse credits' : `Show all ${stats.totalCount} credits`;
    }
    if (scrollToSection) $('#work')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  toggleBtn?.addEventListener('click', () => setExpanded(!expanded, expanded));
  toggleFoot?.addEventListener('click', () => setExpanded(true, true));
  if (new URLSearchParams(location.search).get('credits') === 'open' || location.hash === '#work') {
    setExpanded(true, true);
  }

  // Sync play state for plaques + hub rows
  const unsubPlayer = player.onChange(({ id, playing }) => {
    tiles.forEach(p => {
      const on = playing && p.dataset.id === id;
      p.classList.toggle('is-playing', on);
      p.querySelectorAll('.play-hint').forEach(h => h.innerHTML = on ? EQ_HTML : icons.play);
    });
    if (hubList) {
      $$('.row', hubList).forEach(r => {
        const on = playing && r.dataset.id === id;
        r.classList.toggle('is-playing', on);
        const b = r.querySelector('.play-btn');
        if (b) b.innerHTML = on ? EQ_HTML : icons.play;
      });
    }
  });
  cleanups.push(unsubPlayer);

  // ---------- 02 · booking services + live 3D loyalty card ----------
  const svcList = $('#svc-cards');
  if (svcList) {
    svcList.replaceChildren(...cfg.services.map(sv => el('a', { class: 'hub-svc-row', href: `/book/request?services=${encodeURIComponent(sv.id)}` },
      el('div', {},
        el('div', { class: 'name' }, sv.name),
        sv.summary ? el('div', { class: 'sub' }, sv.summary) : null),
      el('span', { class: 'rate' }, Number.isInteger(sv.rateCents) ? `From ${money(sv.rateCents)}` : (sv.turnaround || 'Custom quote')),
      el('span', { class: 'arr', 'aria-hidden': 'true' }, '→'))));
  }
  if (cfg.addOns?.length && $('#hub-addons-note')) {
    $('#hub-addons-note').textContent = `Optional add-ons: ${cfg.addOns.map(a => a.name).join(' · ')}`;
  }
  const L = cfg.loyalty || {};
  $$('[data-loy]').forEach(n => { const v = L[n.dataset.loy]; if (v != null) n.textContent = v; });
  const loyRoot = $('#hub-loyalty');
  if (loyRoot) cleanups.push(mountLoyaltyCard(loyRoot, cfg));

  // ---------- 03 · course & live rooms ----------
  const c = cfg.course;
  const courseSlot = $('#course-callout');
  if (courseSlot && c) {
    const details = [c.venue && c.city ? `${c.venue}, ${c.city}` : c.venue || c.city, c.lengthDays ? `${c.lengthDays} days` : null, Number.isInteger(c.priceCents) ? money(c.priceCents) : null].filter(Boolean).join(' · ');
    courseSlot.replaceChildren(
      el('div', { class: 'qb-head' },
        el('span', { class: 'label', style: 'text-transform:uppercase;letter-spacing:.08em' }, 'In-studio workshop'),
        c.classSize ? el('span', { class: 'label' }, c.classSize) : null),
      el('h3', { class: 'h2', style: 'font-size:clamp(28px,3vw,38px);margin-top:8px' }, c.title || 'Recording course'),
      details ? el('p', { class: 'hub-room-copy' }, details) : null,
      c.days?.length ? el('ul', { class: 'hub-room-days' }, c.days.map((d, i) =>
        el('li', {}, el('strong', {}, `0${i + 1}`), el('span', {}, (d.topics || []).join(', '))))) : null,
      el('div', { class: 'hub-room-foot' }, el('a', { class: 'btn btn-primary btn-sm', href: '/course' }, 'View syllabus')));
  }

  onStatus(s => {
    const badge = $('#hub-live-state');
    const copy = $('#hub-live-copy');
    if (!badge) return;
    const live = Boolean(s && s.live);
    badge.classList.toggle('is-live', live);
    badge.querySelector('span').textContent = live ? `Live${s.viewers ? ` · ${s.viewers}` : ''}` : 'Off-Air';
    if (copy && live && s.title) copy.textContent = s.title;
  });

  document.querySelectorAll('[data-soundbetter]').forEach(a => a.href = cfg.soundbetterUrl);
  return () => cleanups.forEach(fn => { try { fn(); } catch {} });
}

if (!window.__spaBoot) mount().then(registerCleanup);
