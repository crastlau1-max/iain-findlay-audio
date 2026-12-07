import { api } from './lib.js?v=16';
import { initNav } from './nav.js?v=16';
import { mountLive } from './live.js?v=16';

initNav();
const cfg = await api('/api/config');
mountLive(cfg.twitchChannel);
