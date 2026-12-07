import { $, api } from './lib.js?v=27';
import { initNav } from './nav.js?v=27';
import { mountConsole, syncLine } from './discography.js?v=27';

initNav();

export async function mount() {
  const cfg = await api('/api/config');
  window.__musoUrl = cfg.musoProfileUrl;
  const root = $('#console');
  if (!root) return;
  root.addEventListener('catalog', e => {
    const note = $('#sync-note'), cnt = $('#count');
    if (note) note.innerHTML = syncLine(e.detail, cfg.musoProfileUrl);
    if (cnt) cnt.textContent = e.detail.totalCount;
  }, { once: true });
  mountConsole(root, { bounded: false, perPage: 50 });
}

if (!window.__spaBoot) mount();
