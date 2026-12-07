import { api } from './lib.js?v=15';
import { initNav } from './nav.js?v=15';
import { mountLive } from './live.js?v=15';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
