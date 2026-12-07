import { api } from './lib.js?v=6';
import { initNav } from './nav.js?v=6';
import { mountLive } from './live.js?v=6';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
