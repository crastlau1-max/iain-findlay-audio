import { api } from './lib.js?v=12';
import { initNav } from './nav.js?v=12';
import { mountLive } from './live.js?v=12';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
