import { api } from './lib.js?v=7';
import { initNav } from './nav.js?v=7';
import { mountLive } from './live.js?v=7';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
