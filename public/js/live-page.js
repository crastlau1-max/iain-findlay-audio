import { api } from './lib.js?v=14';
import { initNav } from './nav.js?v=14';
import { mountLive } from './live.js?v=14';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
