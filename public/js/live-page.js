import { api } from './lib.js?v=10';
import { initNav } from './nav.js?v=10';
import { mountLive } from './live.js?v=10';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
