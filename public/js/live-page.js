import { api } from './lib.js?v=8';
import { initNav } from './nav.js?v=8';
import { mountLive } from './live.js?v=8';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
