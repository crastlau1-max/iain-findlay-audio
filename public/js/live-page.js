import { api } from './lib.js?v=29';
import { initNav } from './nav.js?v=29';
import { mountLive } from './live.js?v=29';

initNav();

export async function mount() {
  const cfg = await api('/api/config');
  mountLive(cfg.twitchChannel);
}

if (!window.__spaBoot) mount();
