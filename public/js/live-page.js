import { api } from './lib.js?v=9';
import { initNav } from './nav.js?v=9';
import { mountLive } from './live.js?v=9';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
