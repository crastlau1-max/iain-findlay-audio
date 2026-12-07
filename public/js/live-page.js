import { api } from './lib.js?v=19';
import { initNav } from './nav.js?v=19';
import { mountLive } from './live.js?v=19';

initNav();

export async function mount() {
  const cfg = await api('/api/config');
  mountLive(cfg.twitchChannel);
}

if (!window.__spaBoot) mount();
