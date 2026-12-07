// Shared 3D loyalty punch card: tied to signed-in account, or one-shot canvas glass shatter demo.
import { $, el, api } from './lib.js?v=19';
import { me } from './nav.js?v=19';

function runCanvasShatter(stage, card) {
  const rect = card.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const pad = 70;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = rect.width, h = rect.height;
  const cw = w + pad * 2, ch = h + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.className = 'pc-canvas';
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  canvas.style.cssText = `position:absolute;left:${-pad}px;top:${-pad}px;width:${cw}px;height:${ch}px;pointer-events:none;z-index:8;`;
  stage.append(canvas);

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  // Impact point at slot #10 (bottom-right star)
  const ix = pad + w * 0.85, iy = pad + h * 0.60;

  // Build radial glass shards using Voronoi-like jittered rings around impact point
  const rays = 14;
  const angles = Array.from({ length: rays }, (_, i) => (i / rays) * Math.PI * 2 + (Math.random() - 0.5) * 0.16);
  const clampPt = (x, y) => [Math.max(pad, Math.min(pad + w, x)), Math.max(pad, Math.min(pad + h, y))];

  function rayEdge(a) {
    const dx = Math.cos(a), dy = Math.sin(a);
    let t = Infinity;
    if (dx > 0.001) t = Math.min(t, (pad + w - ix) / dx);
    if (dx < -0.001) t = Math.min(t, (pad - ix) / dx);
    if (dy > 0.001) t = Math.min(t, (pad + h - iy) / dy);
    if (dy < -0.001) t = Math.min(t, (pad - iy) / dy);
    return [ix + dx * t, iy + dy * t];
  }

  const outer = angles.map(rayEdge);
  const mid = outer.map(([ox, oy]) => {
    const f = 0.28 + Math.random() * 0.24;
    return clampPt(ix + (ox - ix) * f, iy + (oy - iy) * f);
  });

  const shards = [];
  function addShard(pts, boost) {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const dx = cx - ix, dy = cy - iy;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = (boost ? 190 : 120) + Math.random() * (boost ? 140 : 85);
    shards.push({
      pts: pts.map(([x, y]) => [x - cx, y - cy]),
      x: cx, y: cy,
      vx: (dx / dist) * speed + (Math.random() - 0.5) * 40,
      vy: (dy / dist) * speed - (boost ? 55 : 25),
      rot: 0,
      vrot: (Math.random() - 0.5) * (boost ? 7.5 : 4.2),
      tilt: 1,
      vtilt: (Math.random() - 0.5) * 2.8,
      accent: Math.random() < 0.35
    });
  }

  for (let i = 0; i < rays; i++) {
    const j = (i + 1) % rays;
    addShard([[ix, iy], mid[i], mid[j]], true);
    addShard([mid[i], outer[i], outer[j], mid[j]], false);
  }

  const t0 = performance.now();
  const dur = 680;
  let last = t0;

  function draw(now) {
    const dt = Math.min(0.032, (now - last) / 1000);
    last = now;
    const elapsed = now - t0;
    const p = Math.min(1, elapsed / dur);
    ctx.clearRect(0, 0, cw, ch);

    // Crisp spiderweb crack + flash in the first 120ms
    if (elapsed < 130) {
      const a = 1 - elapsed / 130;
      const g = ctx.createRadialGradient(ix, iy, 1, ix, iy, 58 * (1 + (1 - a) * 0.6));
      g.addColorStop(0, `rgba(255,248,244,${(a * 0.9).toFixed(3)})`);
      g.addColorStop(0.35, `rgba(224,83,61,${(a * 0.55).toFixed(3)})`);
      g.addColorStop(1, 'rgba(224,83,61,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(ix, iy, 70, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = `rgba(255,235,228,${(a * 0.65).toFixed(3)})`;
      ctx.lineWidth = 0.9;
      for (const [ox, oy] of outer) {
        ctx.beginPath(); ctx.moveTo(ix, iy); ctx.lineTo(ox, oy); ctx.stroke();
      }
    }

    const alpha = p < 0.55 ? 1 : Math.max(0, 1 - (p - 0.55) / 0.45);
    for (const s of shards) {
      s.vy += 640 * dt; // gravity
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.vrot * dt;
      s.tilt = Math.cos(elapsed * 0.004 * s.vtilt);

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.scale(1, Math.max(0.22, Math.abs(s.tilt)));
      ctx.beginPath();
      s.pts.forEach(([px, py], idx) => (idx ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();

      ctx.fillStyle = s.accent
        ? `rgba(38, 22, 24, ${(alpha * 0.88).toFixed(3)})`
        : `rgba(20, 19, 25, ${(alpha * 0.86).toFixed(3)})`;
      ctx.fill();

      // Specular glass edge glint
      const glint = Math.max(0.18, Math.abs(Math.sin(s.rot * 2.2)));
      ctx.strokeStyle = s.accent
        ? `rgba(240, 117, 96, ${(alpha * glint * 0.85).toFixed(3)})`
        : `rgba(255, 255, 255, ${(alpha * glint * 0.42).toFixed(3)})`;
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.restore();
    }

    if (p < 1 && canvas.isConnected) requestAnimationFrame(draw);
    else canvas.remove();
  }
  requestAnimationFrame(draw);
}

export function mountLoyaltyCard(root, cfg = {}) {
  let stopped = false;
  const L = cfg.loyalty || {};
  const stage = $('.pc-stage', root) || root;
  const card = $('.punchcard', root);
  const grid = $('.punches', root);
  const prog = $('[data-loy-progress]', root);
  const tag = $('[data-loy-tag]', root);
  const sub = $('[data-loy-sub]', root);
  const copy = $('[data-loy-copy]', root);
  if (!card || !grid) return () => {};

  (async () => {
    const user = await me();
    if (stopped) return;
    let real = null;
    if (user) {
      try {
        const r = await api('/api/account/loyalty');
        if (r.loyalty) real = r.loyalty;
      } catch { /* fall back to demo */ }
    }
    if (stopped) return;

    const total = Math.max(2, real?.bookingsRequired || L.bookingsRequired || 10);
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

    // Demo mode: plays ONCE when scrolled into view (never loops).
    buildSlots(0, false);
    if (prog) prog.replaceChildren(el('strong', {}, `0 of ${total}`));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const wait = ms => new Promise(r => setTimeout(r, ms));
    async function playOnce() {
      if (stopped || !card.isConnected) return;
      await wait(450);
      const slots = [...grid.children];
      for (let i = 0; i < total - 1; i++) {
        if (stopped || !card.isConnected) return;
        slots[i].classList.add('on', 'punch-pop');
        if (prog) prog.replaceChildren(el('strong', {}, `${i + 1} of ${total}`));
        await wait(210);
      }
      if (stopped || !card.isConnected) return;

      // Hit #10: light up star & immediately shatter like shot glass, revealing fresh unused card underneath
      const last = slots[total - 1];
      last.classList.add('lit', 'punch-pop');
      card.classList.add('is-unlocked');
      if (prog) prog.replaceChildren(el('strong', {}, `${total} of ${total}`));
      await wait(110);
      if (stopped || !card.isConnected) return;

      runCanvasShatter(stage, card);
      // Immediately reveal fresh unused card underneath the flying glass shards
      card.classList.remove('is-unlocked');
      buildSlots(0, false);
      if (prog) prog.replaceChildren(el('strong', {}, `0 of ${total}`));
      card.classList.add('is-revealed');
      setTimeout(() => card.classList.remove('is-revealed'), 400);
    }

    // Trigger once when visible in viewport
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(entries => {
        if (!entries.some(e => e.isIntersecting)) return;
        io.disconnect();
        playOnce();
      }, { threshold: 0.35 });
      io.observe(stage);
    } else {
      playOnce();
    }
  })();

  return () => { stopped = true; };
}
