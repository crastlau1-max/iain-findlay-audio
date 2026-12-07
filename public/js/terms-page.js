// Dynamic hydration for /terms: loyalty rules, live rates, deliverables, stem checklist, and links.
import { $, $$, el, api, money } from './lib.js?v=30';
import { initNav } from './nav.js?v=30';
import { registerCleanup } from './router.js?v=30';

initNav();

export async function mount() {
  if (!$('.prose')) return;
  try {
    const c = await api('/api/config');
    if (!$('.prose')) return;
    const L = c.loyalty || {};
    $$('[data-loy]').forEach(n => { const v = L[n.dataset.loy]; if (v != null) n.textContent = v; });
    $$('[data-soundbetter]').forEach(a => { if (c.soundbetterUrl) a.href = c.soundbetterUrl; });
    const dep = c.payment?.depositPercent ?? 50;
    $$('[data-term="depositPercent"]').forEach(n => { n.textContent = String(dep); });
    if (c.city) $$('[data-term="city"]').forEach(n => { n.textContent = c.city; });
    const revRate = Number.isInteger(c.revisionRateCents) ? `${money(c.revisionRateCents)} / hour` : 'an agreed hourly rate';
    $$('[data-term="revisionRate"]').forEach(n => { n.textContent = revRate; });
    const drums = (c.addOns || []).find(a => a.id === 'live_drums');
    const drumRate = drums && Number.isInteger(drums.rateCents) ? `${money(drums.rateCents)} / ${drums.unit}` : 'a custom session rate';
    $$('[data-term="liveDrumsRate"]').forEach(n => { n.textContent = drumRate; });
    const deliv = $('[data-term="deliverables"]');
    if (deliv && Array.isArray(c.includedDeliverables) && c.includedDeliverables.length) {
      deliv.replaceChildren(...c.includedDeliverables.map(d => el('li', {}, d)));
    }
    const guides = $('[data-term="guidelines"]');
    if (guides && Array.isArray(c.intake?.guidelines) && c.intake.guidelines.length) {
      guides.replaceChildren(...c.intake.guidelines.map(g => el('li', {}, g)));
    }
  } catch {}
}

if (!window.__spaBoot) mount().then(registerCleanup);
