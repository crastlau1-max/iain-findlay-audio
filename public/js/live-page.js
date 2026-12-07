import { api } from './lib.js?v=13';
import { initNav } from './nav.js?v=13';
import { mountLive } from './live.js?v=13';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
