import { api } from './lib.js?v=23';
import { initNav } from './nav.js?v=23';
import { mountLive } from './live.js?v=23';

initNav();

export async function mount() {
  const cfg = await api('/api/config');
  mountLive(cfg.twitchChannel);
}

if (!window.__spaBoot) mount();
