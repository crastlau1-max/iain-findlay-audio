import { api } from './lib.js?v=17';
import { initNav } from './nav.js?v=17';
import { mountLive } from './live.js?v=17';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
