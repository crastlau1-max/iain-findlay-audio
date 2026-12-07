import { api } from './lib.js?v=30';
import { initNav } from './nav.js?v=30';
import { mountLive } from './live.js?v=30';

initNav();

export async function mount() {
  const cfg = await api('/api/config');
  mountLive(cfg.twitchChannel);
}

if (!window.__spaBoot) mount();
